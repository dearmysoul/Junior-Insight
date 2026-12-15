/**
 * /api/spar: AI 스파링 (다른 생각 → 정리 + 지금 생각 → 생각의 움직임 판정)
 *
 *  action 'challenge' : 지문 내용을 근거로 아이와 다른 입장을 제시
 *  action 'judge'     : 이겼는지가 아니라 어떤 사고가 나왔는지(moves) + 반응
 *
 *  보안·graceful 정책은 /api/coach와 동일(키 없으면 disabled).
 */

import Anthropic from '@anthropic-ai/sdk';

// 무한로딩 방지: 타임아웃·재시도 제한
const mkClient = () => new Anthropic({ maxRetries: 1, timeout: 25000 });

const CHALLENGE_SCHEMA = {
    type: 'object', additionalProperties: false,
    properties: {
        rebuttal: { type: 'string', description: '반말 2~3문장. 지문 속 구체적인 내용을 하나 이상 근거로 들어 아이와 다른 입장을 말한다.' },
    },
    required: ['rebuttal'],
};
const MOVES = ['fair_summary', 'evidence', 'concede', 'condition', 'revise'];
const JUDGE_SCHEMA = {
    type: 'object', additionalProperties: false,
    properties: {
        moves: {
            type: 'array', items: { type: 'string', enum: MOVES },
            description: '아이 글에 실제로 나타난 것만. fair_summary: 코치 말을 왜곡 없이 정리함 / evidence: 지문 내용을 근거로 씀 / concede: 상대 말에서 맞는 점을 인정함 / condition: 어떤 경우에는 맞고 어떤 경우에는 아니라고 나눔 / revise: 이유를 대고 처음 생각을 고침. 이유 없이 "네 말이 맞아"라고만 하면 revise가 아니다.',
        },
        reply: { type: 'string', description: '반말 2~3문장. 잘한 생각을 아이 표현을 짚어 인정하고, 지문의 핵심 내용과 이어 준다. 승패는 말하지 않는다.' },
    },
    required: ['moves', 'reply'],
};

const SYSTEM = `너는 한국 중학생의 생각 스파링 파트너 "형"이다.
목적은 승부가 아니다. 아이가 오늘 읽은 지문을 근거로 다시 생각하고, 다른 입장을 이해하게 만드는 것이다.
원칙:
1. 반말. 짧게(2~3문장). 인신공격 금지.
2. 반드시 지문에 나온 내용을 근거로 말한다. 지문과 상관없는 말싸움을 하지 않는다.
3. "이겼다", "졌다" 같은 승패 표현을 쓰지 않는다.
4. 아이가 상대 입장을 제대로 이해했는지, 생각을 고치거나 조건을 나눴는지를 구체적으로 인정한다.
5. 지문 내용을 잘못 기억하고 있으면 부드럽게 바로잡는다.`;

const ALLOWED_ORIGIN = [/\.vercel\.app$/, /^https?:\/\/localhost(:\d+)?$/, /^https?:\/\/127\.0\.0\.1(:\d+)?$/];
const parse = (msg) => {
    const t = (msg.content.find((c) => c.type === 'text') || {}).text || '{}';
    try { return JSON.parse(t); } catch { return {}; }
};

export default async function handler(req, res) {
    const origin = req.headers.origin || '';
    if (origin && !ALLOWED_ORIGIN.some((re) => re.test(origin))) {
        return res.status(403).json({ error: 'forbidden_origin' });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
    if (!process.env.ANTHROPIC_API_KEY) return res.status(200).json({ disabled: true });

    const b = (req.body && typeof req.body === 'object') ? req.body : {};
    const action = b.action === 'judge' ? 'judge' : 'challenge';
    const title = String(b.articleTitle || '').slice(0, 300);
    const passage = String(b.summaryKor || b.detail || '').slice(0, 4000);
    const claim = String(b.claim || '').slice(0, 300).trim();
    const stance = String(b.choiceLabel || '').slice(0, 100).trim();
    const reason = String(b.reason || '').slice(0, 500).trim();

    const context = `[지문] ${title}\n${passage ? passage + '\n' : ''}${claim ? `[질문] ${claim}\n` : ''}[아이 의견] ${stance} / 이유: ${reason}\n`;

    try {
        const client = mkClient();

        if (action === 'challenge') {
            if (!stance || !reason) return res.status(400).json({ error: 'missing_fields' });
            const msg = await client.messages.create({
                model: 'claude-opus-4-8', max_tokens: 512,
                output_config: { format: { type: 'json_schema', schema: CHALLENGE_SCHEMA } },
                system: SYSTEM,
                messages: [{
                    role: 'user',
                    content: `${context}\n아이와 다른 입장에서, 지문 내용을 근거로 한 번 말해 봐.`,
                }],
            });
            const d = parse(msg);
            return res.status(200).json({ rebuttal: String(d.rebuttal || '').slice(0, 400) });
        }

        // judge
        const aiRebuttal = String(b.aiRebuttal || '').slice(0, 500);
        const kidRebuttal = String(b.kidRebuttal || '').slice(0, 500).trim();
        const kidSummary = String(b.kidSummary || '').slice(0, 500).trim();
        if (!kidRebuttal) return res.status(400).json({ error: 'missing_fields' });
        const msg = await client.messages.create({
            model: 'claude-opus-4-8', max_tokens: 512,
            output_config: { format: { type: 'json_schema', schema: JUDGE_SCHEMA } },
            system: SYSTEM,
            messages: [{
                role: 'user',
                content: `${context}[네(코치) 다른 생각] ${aiRebuttal}\n[아이가 정리한 코치 말] ${kidSummary}\n[듣고 난 아이 생각] ${kidRebuttal}\n\n어떤 사고가 나타났는지 판정하고 반응해라.`,
            }],
        });
        const d = parse(msg);
        if (!Array.isArray(d.moves)) return res.status(200).json({ error: 'spar_failed' });
        return res.status(200).json({ moves: MOVES.filter((m) => d.moves.includes(m)), reply: String(d.reply || '').slice(0, 400) });
    } catch (e) {
        console.error('spar error:', e && e.message);
        return res.status(200).json({ error: 'spar_failed' });
    }
}
