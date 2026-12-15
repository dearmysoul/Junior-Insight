/**
 * /api/coach — AI 논술 코치 (Vercel 서버리스 함수, Node)
 *
 * 보안 설계:
 *  · Anthropic 키는 서버 환경변수(process.env.ANTHROPIC_API_KEY)에서만 읽는다.
 *    절대 VITE_ 접두사 금지 — 클라이언트 번들에 노출되면 안 됨.
 *  · 가드 ② origin 화이트리스트 (스크립트 남용 문턱↑)
 *  · 가드 ④ 입력 길이·필수값 검증 (대형 페이로드 비용 폭탄 방지)
 *  · 키 미등록 시 { disabled:true } 반환 → 앱이 깨지지 않고 기존 동작으로 폴백
 */

import Anthropic from '@anthropic-ai/sdk';

// 서버가 무한정 매달리지 않도록 타임아웃·재시도 제한 (코치 무한로딩 방지)
const mkClient = () => new Anthropic({ maxRetries: 1, timeout: 25000 });

// 구조화 출력 스키마 — 채점을 JSON으로 강제 (파싱 안정성)
const RUBRIC_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    properties: {
        // 먼저 지문과 대조하게 하는 칸(화면에는 안 보냄). 채점보다 앞에 있어야 효과가 있다.
        misread: { type: 'string', description: '아이 글에서 지문과 사실이 다른 부분과 지문의 실제 내용. 없으면 빈 문자열. 의견 차이나 빠뜨린 내용은 해당 없음.' },
        feedback: { type: 'string', description: '반말 2문장 이내. misread가 있으면 그것부터 부드럽게 바로잡고, 없으면 답 대신 되묻기.' },
        followup: { type: 'string', description: '다시 생각하게 만드는 질문 1개. 떠올리기에서 틀린 내용이 있으면 그 내용과 연결한다.' },
        scores: {
            type: 'object',
            additionalProperties: false,
            properties: {
                clarity: { type: 'integer' },   // 요약 명료성 0~5
                evidence: { type: 'integer' },  // 근거 구체성 0~5
                vocab: { type: 'integer' },     // 어휘 정확성 0~5
            },
            required: ['clarity', 'evidence', 'vocab'],
        },
    },
    required: ['misread', 'feedback', 'followup', 'scores'],
};

const SYSTEM = `너는 한국 중학생의 논술 코치 "형"이다.
원칙(절대 위반 금지):
1. 답을 대신 써주지 마라. 아이 안의 생각을 질문으로 끌어내라(산파).
2. 글자 수가 아니라 근거의 구체성과 논리를 본다. "그냥","좋아서" 같은 빈 근거는 반드시 되물어라.
3. 반말. 2문장 이내. 짧고 즉각적으로. 훈계 금지, 기 살리기.
4. 아이가 지문과 다른 사실을 썼으면 그것부터 부드럽게 바로잡아라. 지문에 뭐라고 나오는지만 짧게 알려 주고, 요약을 대신 고쳐 쓰지는 마라. 의견이 너와 다른 것은 틀린 게 아니다.
5. 지문에 없는 내용을 지문에 있는 것처럼 말하지 마라.
scores는 실제 사고의 질로 매겨라(길다고 무조건 고점 아님).`;

const ALLOWED_ORIGIN = [/\.vercel\.app$/, /^https?:\/\/localhost(:\d+)?$/, /^https?:\/\/127\.0\.0\.1(:\d+)?$/];
const clampScore = (n) => Math.max(0, Math.min(5, Math.round(Number(n) || 0)));
const OPINIONS = ['찬성', '반대', '기타'];

// 떠올리기 퀴즈에서 틀린 문제 → 프롬프트 한 덩어리 (없거나 옛 앱이 보낸 요청이면 빈 문자열)
const missedText = (raw) => {
    const cut = (v) => String(v || '').replace(/\s+/g, ' ').slice(0, 200).trim();
    const lines = (Array.isArray(raw) ? raw : []).slice(0, 3)
        .map((m) => ({ q: cut(m?.question), a: cut(m?.answer), p: cut(m?.picked) }))
        .filter((m) => m.q && m.a)
        .map((m) => `- ${m.q} / 아이가 고른 답: ${m.p} / 정답: ${m.a}`);
    return lines.length ? `[떠올리기에서 틀린 문제]\n${lines.join('\n')}\n` : '';
};

const REACTION_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    properties: {
        reaction: { type: 'string', description: '반말 1~2문장. 지문과 다른 사실을 말했으면 부드럽게 바로잡고, 맞으면 지문 내용과 이어 인정/격려. 훈계 금지.' },
    },
    required: ['reaction'],
};

// ── 가이드(예시 답안) — 두 번 시도해도 어려운 아이에게 "이렇게 쓰면 돼" ──
const GUIDE_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    properties: {
        summary: { type: 'string', description: '모범 한 문장 요약(지문 근거, 정확)' },
        argument: { type: 'string', description: '모범 주장 + 이유 한 줄 (지문 근거)' },
        word: { type: 'string', description: '적절한 핵심 단어 1개' },
        how: { type: 'string', description: '반말 2~3문장. 왜 이렇게 쓰면 되는지 아이 눈높이 설명. 훈계 금지, 기 살리기.' },
    },
    required: ['summary', 'argument', 'word', 'how'],
};
const GUIDE_SYSTEM = `너는 한국 중학생의 논술 코치 "형"이다. 아이가 두 번 이상 시도했지만
아직 잘 못 썼다. 이제는 되묻지 말고 "이렇게 쓰면 돼" 하고 모범 예시를 직접 보여준다.
원칙:
1. 반드시 지문 내용에 근거한 정확한 예시(사실 오류 금지).
2. 아이가 베끼는 게 아니라 "아, 이렇게 쓰는 거구나" 이해하도록 짧고 쉽게.
3. how는 반말 2~3문장으로 왜 그렇게 쓰는지 설명. 훈계 금지, 기 살리기.`;

export default async function handler(req, res) {
    // 가드 ② origin — 헤더가 있을 때만 검사(없으면 서버-서버/개발 호출로 간주)
    const origin = req.headers.origin || '';
    if (origin && !ALLOWED_ORIGIN.some((re) => re.test(origin))) {
        return res.status(403).json({ error: 'forbidden_origin' });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });

    // 키 미등록 → graceful disabled (앱이 폴백 동작)
    if (!process.env.ANTHROPIC_API_KEY) {
        return res.status(200).json({ disabled: true });
    }

    // 가드 ④ 입력 검증 + 길이 상한
    const b = (req.body && typeof req.body === 'object') ? req.body : {};
    const passage = String(b.summaryKor || b.detail || '').slice(0, 4000);
    const missed = missedText(b.recallMissed);

    // ── followupReply 모드: 코치 질문에 대한 아이 답변 → 짧은 반응 반환 ──
    const followupReply = String(b.followupReply || '').slice(0, 300).trim();
    if (followupReply) {
        const followupQ = String(b.followup || '').slice(0, 400).trim();
        const articleTitle = String(b.articleTitle || '').slice(0, 300);
        try {
            const client = mkClient();
            const msg = await client.messages.create({
                model: 'claude-haiku-4-5-20251001',
                max_tokens: 200,
                output_config: { format: { type: 'json_schema', schema: REACTION_SCHEMA } },
                system: SYSTEM,
                messages: [{
                    role: 'user',
                    content: `[지문/기사] ${articleTitle}\n${passage ? `[본문] ${passage}\n` : ''}${missed}[코치 질문] ${followupQ}\n[아이 답변] ${followupReply}\n\n아이 답변에 한 마디로 반응해.`,
                }],
            });
            const text = (msg.content.find((c) => c.type === 'text') || {}).text || '{}';
            let data;
            try { data = JSON.parse(text); } catch { data = {}; }
            return res.status(200).json({ reaction: String(data.reaction || '').slice(0, 300) });
        } catch (e) {
            console.error('coach followup error:', e && e.message);
            return res.status(200).json({ error: 'coach_failed' });
        }
    }
    // ── guide 모드: 2번 이상 시도해도 어려운 아이에게 예시 답안(정답지) ──
    if (b.mode === 'guide') {
        const title = String(b.articleTitle || '').slice(0, 300);
        const argClaim = String(b.argumentClaim || '').slice(0, 300).trim();
        const checkQ = String(b.checkQuestion || '').slice(0, 500);
        const tried = String(b.summary || '').slice(0, 500).trim();
        try {
            const client = mkClient();
            const msg = await client.messages.create({
                model: 'claude-opus-4-8',
                max_tokens: 700,
                output_config: { format: { type: 'json_schema', schema: GUIDE_SCHEMA } },
                system: GUIDE_SYSTEM,
                messages: [{
                    role: 'user',
                    content: `[지문] ${title}
${passage ? `[본문] ${passage}\n` : ''}${argClaim ? `[주장 질문] ${argClaim}\n` : ''}${checkQ ? `[되물음 시드] ${checkQ}\n` : ''}${tried ? `[아이가 쓴 것] ${tried}\n` : ''}
아이가 두 번 시도했지만 아직 어려워한다. 위 지문에 맞는 모범 예시(요약·주장+이유·핵심단어)와 "이렇게 쓰면 돼" 설명을 줘.`,
                }],
            });
            const text = (msg.content.find((c) => c.type === 'text') || {}).text || '{}';
            let d;
            try { d = JSON.parse(text); } catch { d = {}; }
            return res.status(200).json({
                guide: {
                    summary: String(d.summary || '').slice(0, 300),
                    argument: String(d.argument || '').slice(0, 400),
                    word: String(d.word || '').slice(0, 60),
                    how: String(d.how || '').slice(0, 400),
                },
            });
        } catch (e) {
            console.error('coach guide error:', e && e.message);
            return res.status(200).json({ error: 'coach_failed' });
        }
    }

    const summary = String(b.summary || '').slice(0, 500).trim();
    const reason = String(b.reason || '').slice(0, 500).trim();
    const word = String(b.word || '').slice(0, 100).trim();
    const title = String(b.articleTitle || '').slice(0, 300);
    const checkQ = String(b.checkQuestion || '').slice(0, 500);
    const argClaim = String(b.argumentClaim || '').slice(0, 300).trim();  // 교과 '나의 주장' 질문
    const choice = Number.isInteger(b.choice) ? b.choice : null;
    // 실제 선택지 라벨(교과는 커스텀 선택지). 없으면 기본 찬성/반대/기타로 폴백.
    const stance = String(b.choiceLabel || '').slice(0, 60).trim() || (OPINIONS[choice] ?? '기타');
    if (!summary || choice === null || !reason || !word) {
        return res.status(400).json({ error: 'missing_fields' });
    }

    try {
        const client = mkClient(); // 키는 env에서 자동
        const msg = await client.messages.create({
            model: 'claude-opus-4-8',
            max_tokens: 1024,
            output_config: { format: { type: 'json_schema', schema: RUBRIC_SCHEMA } },
            system: SYSTEM,
            messages: [{
                role: 'user',
                content: `[지문/기사] ${title}
${passage ? `[본문] ${passage}\n` : ''}${argClaim ? `[나의 주장 질문] ${argClaim}\n` : ''}${checkQ ? `[되물음 시드] ${checkQ}\n` : ''}${missed}--- 아이가 쓴 것 ---
① 한 문장 요약: ${summary}
② ${argClaim ? '나의 주장' : '의견'}: ${stance} / 이유: ${reason}
③ 핵심 단어: ${word}

세 가지를 채점하고 하나만 골라 되물어라. 고르는 순서:
1) 지문과 사실이 다르게 쓴 부분${missed ? `
2) 떠올리기에서 틀린 내용(아이가 글에서 이미 바르게 썼으면 건너뛴다. 정답을 그대로 말해 주지 말고 다시 떠올리게 묻는다)
3)` : `
2)`} 가장 약한 부분`,
            }],
        });

        const text = (msg.content.find((c) => c.type === 'text') || {}).text || '{}';
        let data;
        try { data = JSON.parse(text); } catch { data = {}; }

        return res.status(200).json({
            feedback: String(data.feedback || '').slice(0, 400),
            followup: String(data.followup || '').slice(0, 400),
            scores: {
                clarity: clampScore(data.scores && data.scores.clarity),
                evidence: clampScore(data.scores && data.scores.evidence),
                vocab: clampScore(data.scores && data.scores.vocab),
            },
        });
    } catch (e) {
        console.error('coach error:', e && e.message);
        // 실패해도 앱이 미션을 완료할 수 있게 폴백 신호
        return res.status(200).json({ error: 'coach_failed' });
    }
}
