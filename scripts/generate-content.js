/**
 * generate-content.js — 요일제 콘텐츠 생성기
 *
 *  요일 → pickPlan → lesson(교과) or news(뉴스)
 *   · lesson: 성취기준 고정 → Claude 생성 → 팩트체크(사실+한자) → 저장
 *   · news / 키 미등록 / 미온보딩 교과 → buildNews() 뉴스 폴백
 *
 *  ANTHROPIC_API_KEY 없으면 교과 생성을 건너뛰고 뉴스로 폴백(안전).
 *  GitHub Actions에서는 secrets.ANTHROPIC_API_KEY 로 주입.
 */

import { writeFileSync, mkdirSync, readFileSync } from 'fs';
import { archivePayload, rebuildIndex, readArchived } from './archive.js';
const WEEKDAY_KOR_SHORT = ['일', '월', '화', '수', '목', '금', '토'];
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import Anthropic from '@anthropic-ai/sdk';
import { pickPlan, planForSubject, applyItem, kstDateStr } from './curriculum.js';
import { buildNews, fetchWeather } from './fetch-news.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ── 지문 생성 스키마 (구조화 출력) ─────────────────────────────
const LESSON_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    properties: {
        title_kor: { type: 'string', description: "소재 이름이 반드시 들어간 제목. 예: '노아의 방주: 왜 배에 동물을 태웠을까?'" },
        summary_kor: { type: 'string', description: '지문 5단락, \\n\\n 구분, 총 900~1200자' },
        one_line: { type: 'string', description: '소재의 뜻을 한 문장으로 정리(40~80자). 몇 달 뒤에도 이것만은 기억해야 할 내용' },
        recall_quiz: {
            type: 'array',
            description: '지문을 덮고 떠올리는 문제 정확히 3개. 순서대로 (1) 소재가 무엇인지 (2) 원인이나 과정 (3) 의미나 오늘날의 쓰임',
            items: {
                type: 'object', additionalProperties: false,
                properties: {
                    question: { type: 'string', description: '지문을 보지 않아도 이해되는 완결된 질문' },
                    answer: { type: 'string', description: '정답(30자 이내). 지문에 근거가 분명해야 한다' },
                    wrong: { type: 'array', items: { type: 'string' }, description: '헷갈릴 만하지만 분명히 틀린 보기 정확히 2개. 정답과 길이와 말투를 맞춘다' },
                    why: { type: 'string', description: '정답인 이유 한 문장' },
                },
                required: ['question', 'answer', 'wrong', 'why'],
            },
        },
        keywords: { type: 'array', items: { type: 'string' } },
        hanja_terms: {
            type: 'array',
            items: {
                type: 'object', additionalProperties: false,
                properties: {
                    word: { type: 'string' },
                    hanja: { type: 'string' },
                    gloss: { type: 'string', description: '훈음 · 훈음 → 뜻' },
                },
                required: ['word', 'hanja', 'gloss'],
            },
        },
        check_question: { type: 'string', description: '답을 묻지 말고 지문 근거로 생각하게' },
        argument: {
            type: 'object', additionalProperties: false,
            description: '"나의 주장" 미션용 — 지문 내용에 맞는 열린 질문 + 선택지 (억지 찬반 금지)',
            properties: {
                claim: { type: 'string', description: '지문 내용에 맞는, 정답이 하나로 정해지지 않는 한 줄 질문. 지문 성격에 따라 쟁점(찬반)·판단·해석 어느 형태든 가능 (예: "게임 확률 공개, 꼭 필요할까?" / "예측과 대응 중 무엇이 더 중요할까?")' },
                options: {
                    type: 'array', items: { type: 'string' },
                    description: '질문에 맞는 선택지 2~3개. 질문이 찬반이면 찬/반, 판단·선택형이면 실제 선택지. 마지막에 "잘 모르겠다"·"둘 다 중요" 같은 유보 선택지를 둘 수 있다(필수 아님).',
                },
            },
            required: ['claim', 'options'],
        },
    },
    required: ['title_kor', 'summary_kor', 'one_line', 'recall_quiz', 'keywords', 'hanja_terms', 'check_question', 'argument'],
};

// ── 팩트체크 스키마 ──────────────────────────────────────────
const FACTCHECK_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    properties: {
        ok: { type: 'boolean', description: '지문에 사실 오류가 전혀 없는가' },
        severe: { type: 'boolean', description: '아이가 명백히 잘못 배울 수준의 핵심 오류가 있는가(주체·존재 여부·인과가 반대, 세기 단위의 연대 착오 등). 표현상 근사·시대 구분의 애매함·사소한 뉘앙스는 severe 아님' },
        anchor: { type: 'string', description: '지문이 근거한 검증 가능한 핵심 사실' },
        issues: { type: 'array', items: { type: 'string' } },
        hanja_ok: { type: 'boolean', description: '모든 한자·훈음이 정확한가' },
    },
    required: ['ok', 'severe', 'anchor', 'issues', 'hanja_ok'],
};

/* ── 교과 통과 정책 (완화) ──────────────────────────────────
   팩트체크에서 문제가 나와도 바로 뉴스로 버리지 않는다:
     1) 지적된 부분만 1회 수정 재생성 → 재검사
     2) 그래도 '심각한(severe)' 사실오류면 그때만 뉴스 폴백
     3) 한자만 틀리면 지문은 살리고 한자 풀이(hanja_terms)만 제거
   옛 동작(사소한 오류도 폴백)으로 되돌리려면 STRICT_FACTCHECK=true. */
const STRICT_FACTCHECK = false;
const MAX_FIX_PASSES = 1;
const MIN_PASSAGE_CHARS = 900;   // 모델이 글자 수 지시보다 짧게 쓰는 경향이 있어 코드로 확인

const GEN_SYSTEM = `너는 한국 중학교 2022 개정 교육과정 기반 학습 콘텐츠 작가다.
규칙(위반 금지):
1. 반드시 주어진 성취기준 단원 범위 안에서만 쓴다.
2. 검증 가능한 사실만. 연도·수치·인명은 확실한 것만(불확실하면 쓰지 마라).
3. 목표는 기본 상식이다. 주어진 [소재] 자체를 정면으로 설명하라. 소재와 관련된 희귀한
   일화나 잡학으로 새지 마라. 이 소재를 처음 듣는 중학생이 읽고 나서 친구에게
   "그게 뭐냐면" 하고 설명할 수 있어야 한다.
   지문은 5단락, 단락마다 5~7문장(220자 이상), 총 1100자 안팎. 900자 미만은 실패다:
   ① 이것이 무엇인지 한 문장으로 분명히 말하고 시작 ② 배경(언제, 어디서, 왜)
   ③ 핵심 내용이나 과정 ④ 왜 중요한가 ⑤ 오늘날 뉴스나 대화에서 어떻게 쓰이는가.
   읽기 싫어하는 학생이 읽으니 문장은 짧게, 장면이 그려지게 쓰고 교과서 문체는 피하라.
   신화와 종교 이야기는 "성경에 따르면"처럼 출처를 밝혀 전승과 역사적 사실을 구분하고,
   특정 종교를 권하거나 깎아내리지 마라.
4. 난이도 '중상'. 한자어를 자연스럽게 쓰고, 그중 3~4개를 hanja_terms로 풀이(한자·훈음·뜻).
5. check_question은 답을 묻지 말고 지문 근거로 생각하게 하라.
6. argument는 '나의 주장' 미션용 질문이다. 지문 내용에 맞는, 정답이 하나로
   정해지지 않는 열린 질문 하나(claim)와 아이가 고를 선택지 2~3개(options)를 만든다.
   지문 성격에 맞춰라(억지 찬반 금지):
   · 쟁점형(비문학·사회 등): 찬반이 갈리는 질문 + 찬/반/유보 선택지
     (예: '확률 공개, 꼭 필요할까?' → 필요하다/필요없다/잘 모르겠다)
   · 판단·선택형(과학·설명문 등): 지문 근거로 판단·선택하는 질문 + 실제 선택지
     (예: '재해를 줄이려면 예측과 대응 중 무엇이 더 중요할까?' → 예측/대응/둘 다 중요)
   · 해석·공감형(문학): 인물·화자에 대한 해석/입장 질문 + 선택지
   어떤 형태든 아이가 지문 근거로 자기 입장을 고르고 이유를 댈 수 있어야 한다
   (단순 사실 확인 질문 금지).
7. recall_quiz와 one_line은 지문의 핵심만 다룬다. 연도나 숫자를 외우게 하는 문제는 피하라.`;

const FACT_SYSTEM = `너는 교육 콘텐츠 팩트체커다. 주어진 지문에서
(1) 사실 오류(연도·수치·인명·인과), (2) 한자어의 한자·훈음 오류,
(3) 떠올리기 문제의 정답이 틀렸거나 오답 보기도 맞는 말이 되는 오류를 검사한다.
(3)은 사실 오류로 취급한다. 신화·종교·문학은 원전의 내용과 맞는지를 본다.
확실히 검증되는 앵커 사실을 anchor에, 발견한 문제를 issues에 나열한다.
- ok: 사실 오류가 하나도 없으면 true, 하나라도 있으면 false.
- severe: 아이가 그 문장 때문에 명백히 틀린 사실을 배울 정도의 핵심 오류일 때만 true.
  (사건 주체·존재 여부·인과가 반대이거나, 세기 단위의 연대 착오 등)
  표현상의 근사·시대 구분의 애매함·사소한 뉘앙스 차이는 issues에 적되 severe=false로 둔다.
- hanja_ok: 한자·훈음이 모두 정확하면 true.`;

const clampArr = (a, n) => (Array.isArray(a) ? a.slice(0, n) : []);
const parse = (msg) => {
    const t = (msg.content.find((c) => c.type === 'text') || {}).text || '{}';
    try { return JSON.parse(t); } catch { return {}; }
};

// 토큰 사용량 누적(모니터링용). msg.usage는 API가 돌려주는 실측값.
const addUsage = (metrics, msg) => {
    const u = (msg && msg.usage) || {};
    metrics.tokensIn = (metrics.tokensIn || 0) + (u.input_tokens || 0);
    metrics.tokensOut = (metrics.tokensOut || 0) + (u.output_tokens || 0);
};

/** 지문 1편을 팩트체크(사실+한자)한다. */
async function runFactcheck(client, d, metrics) {
    const fc = await client.messages.create({
        model: 'claude-opus-4-8',
        max_tokens: 2048,
        output_config: { format: { type: 'json_schema', schema: FACTCHECK_SCHEMA } },
        system: FACT_SYSTEM,
        messages: [{
            role: 'user',
            content: `[제목] ${d.title_kor}
[지문] ${d.summary_kor}
[한 줄 정리] ${d.one_line}
[떠올리기 문제] ${JSON.stringify(d.recall_quiz)}
[한자어] ${JSON.stringify(d.hanja_terms)}`,
        }],
    });
    addUsage(metrics, fc);
    return parse(fc);
}

/** 팩트체커가 지적한 부분만 고쳐 지문을 1회 재생성. 실패하면 원본 유지. */
async function correctLesson(client, d, issues, plan, metrics) {
    const res = await client.messages.create({
        model: 'claude-opus-4-8',
        max_tokens: 8000,
        output_config: { format: { type: 'json_schema', schema: LESSON_SCHEMA } },
        system: GEN_SYSTEM,
        messages: [{
            role: 'user',
            content: `아래 지문에서 검토자가 지적한 문제만 정확히 고쳐 다시 써라.
지적되지 않은 부분·구성·형식·난이도는 그대로 유지한다.
확실하지 않은 사실은 단정하지 말고 안전한 표현으로 바꾼다.

[교과] ${plan.subject}
[주제] ${plan.unit.code} · ${plan.unit.statement}

[원본 제목] ${d.title_kor}
[원본 지문] ${d.summary_kor}
[원본 한 줄 정리] ${d.one_line}
[원본 떠올리기 문제] ${JSON.stringify(d.recall_quiz)}
[원본 한자어] ${JSON.stringify(d.hanja_terms)}

[검토자 지적]
${(issues || []).map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
        }],
    });
    addUsage(metrics, res);
    const fixed = parse(res);
    return (fixed.title_kor && fixed.summary_kor) ? fixed : d;
}

/**
 * 교과 지문 생성 + 팩트체크. 키 없으면 null(→뉴스 폴백).
 * @param {object} [metrics] 있으면 model·토큰·팩트체크 결과를 채워 넣는다(모니터링).
 * @returns {Promise<object|null>} lesson article
 */
export async function generateLesson(plan, today, metrics = {}, pastForSubject = []) {
    metrics.model = 'claude-opus-4-8';
    if (!process.env.ANTHROPIC_API_KEY) { metrics.factcheck = 'no_key'; return null; }
    const client = new Anthropic();

    // 과거에 다룬 이 과목 지문 목록(제목·소재) — 겹치면 안 됨
    const avoid = (pastForSubject || []).slice(-80)
        .map((e) => `- [${e.topic || '?'}] ${e.title}`).join('\n');

    // 1) 생성
    const gen = await client.messages.create({
        model: 'claude-opus-4-8',
        max_tokens: 8000,
        output_config: { format: { type: 'json_schema', schema: LESSON_SCHEMA } },
        system: GEN_SYSTEM,
        messages: [{
            role: 'user',
            content: `[교과] ${plan.subject}
[주제] ${plan.unit.code} · ${plan.unit.statement}
[소재] ${plan.topic}
[꼭 담을 내용] ${plan.points}
${avoid ? `\n[이미 다룬 지문]\n${avoid}\n같은 소재가 목록에 있으면 복습이다. 핵심은 그대로 두고 예시와 질문을 새롭게 하라.\n` : ''}${plan.generalKnowledge
    ? '※ 일반상식: 어른들이 당연히 안다고 여기는 기본 교양이다. 이 소재의 가장 널리 알려진 내용을 빠짐없이 다뤄라.'
    : plan.classicWork
        ? '※ 문학: 작가와 시대, 주요 인물, 줄거리(결말 포함), 주제를 알려 준다. 원문 문장을 길게 옮기지 말고 네 말로 풀어 써라.'
        : '위 성취기준에 맞는 지문 1편을 규칙대로 써라.'}`,
        }],
    });
    addUsage(metrics, gen);
    let d = parse(gen);
    if (!d.title_kor || !d.summary_kor) { metrics.factcheck = 'gen_fail'; return null; }

    // 짧으면 팩트체크 전에 1회 늘려 쓴다. 더 길어졌을 때만 채택.
    if (d.summary_kor.length < MIN_PASSAGE_CHARS) {
        console.warn(`📏 지문 ${d.summary_kor.length}자 → 늘려 쓰기`);
        const longer = await correctLesson(client, d, [
            `지문이 ${d.summary_kor.length}자로 너무 짧다. 5단락을 유지하면서 단락마다 이해를 돕는 구체적인 설명, 장면, 예시를 2~3문장씩 보태 총 1100자 안팎으로 늘려라. 같은 말을 반복하지 마라.`,
        ], plan, metrics);
        if (longer.summary_kor.length > d.summary_kor.length) d = longer;
    }
    metrics.chars = d.summary_kor.length;

    // 2) 팩트체크 (사실 + 한자)
    let v = await runFactcheck(client, d, metrics);

    const factBad = (fc) => fc.ok === false;
    const factSevere = (fc) => STRICT_FACTCHECK ? factBad(fc) : (factBad(fc) && fc.severe === true);
    const hanjaBad = (fc) => fc.hanja_ok === false;

    // 3) 문제가 있으면 지적된 부분만 1회 수정 → 재검사 (웬만하면 통과시키기)
    let fixed = false;
    if ((factBad(v) || hanjaBad(v)) && MAX_FIX_PASSES > 0) {
        console.warn('🔧 팩트체크 지적 → 수정 재생성:', (v.issues || []).join('; '));
        d = await correctLesson(client, d, v.issues, plan, metrics);
        v = await runFactcheck(client, d, metrics);
        fixed = true;
    }

    // 4) 최종 판정: '심각한' 사실오류일 때만 뉴스 폴백. 나머지는 지문을 살린다.
    if (factSevere(v)) {
        metrics.factcheck = 'fact_fail';
        metrics.issues = (v.issues || []).slice(0, 5);
        console.warn('⚠️ 심각한 사실오류 → 뉴스 폴백:', (v.issues || []).join('; '));
        return null;
    }

    // 5) 한자만 여전히 틀리면 지문은 살리고 한자 풀이만 제거(오답 노출 방지, 지문 유지)
    let hanjaChecked = true;
    if (hanjaBad(v)) {
        d.hanja_terms = [];
        hanjaChecked = false;
        console.warn('✂️ 한자 검증 실패 → 한자 풀이만 제거하고 지문 유지');
    }

    // 통과 — 경미한 이슈는 로그로 남기되 지문을 유지한다.
    const minorIssues = (v.issues || []).filter(Boolean);
    metrics.factcheck = fixed ? 'verified_after_fix' : (minorIssues.length ? 'passed_minor' : 'verified');
    if (minorIssues.length) metrics.issues = minorIssues.slice(0, 5);

    return {
        id: `lesson-${today.replace(/-/g, '')}-01`,
        type: 'lesson',
        subject: plan.subject,
        unit: `${plan.unit.statement} [${plan.unit.code}]`,
        title_kor: d.title_kor,
        source: `교육과정 학습 · ${plan.subject}`,
        country: 'KR',
        category: plan.topicCategory || 'Society',
        summary_kor: d.summary_kor,
        one_line: d.one_line || '',
        recall_quiz: clampArr(d.recall_quiz, 3).filter((q) => q && q.question && q.answer && q.wrong?.length),
        keywords: clampArr(d.keywords, 6),
        hanja_terms: clampArr(d.hanja_terms, 5),
        check_question: d.check_question || '',
        argument: (d.argument && d.argument.claim && Array.isArray(d.argument.options))
            ? { claim: d.argument.claim, options: clampArr(d.argument.options, 3) }
            : null,
        factcheck: { status: metrics.factcheck, anchor: v.anchor || '', hanja_checked: hanjaChecked },
        difficulty: plan.difficulty || 3,
        date: today,
        importance: 100,
    };
}

/* ── 뉴스 재해석 (교과 미통과 시에만) ─────────────────────────
   뉴스는 교과 지문이 통과하지 못한 날에만 노출한다. 그 뉴스만 Haiku로
   아이 눈높이 본문(summary_kor)+키워드를 붙인다(제목만 나오던 문제 해결).
   교과 지문은 지금처럼 Opus. */
const NEWS_MODEL = 'claude-haiku-4-5';
const NEWS_SCHEMA = {
    type: 'object', additionalProperties: false,
    properties: {
        items: {
            type: 'array',
            items: {
                type: 'object', additionalProperties: false,
                properties: {
                    summary_kor: { type: 'string', description: '아이 눈높이 2~3문단, 쉬운 말. 한자어는 괄호로 뜻풀이' },
                    keywords: { type: 'array', items: { type: 'string' } },
                    difficulty: { type: 'integer', enum: [1, 2, 3] },
                },
                required: ['summary_kor', 'keywords', 'difficulty'],
            },
        },
    },
    required: ['items'],
};
const NEWS_SYSTEM = `너는 청소년(중학생) 눈높이 뉴스 해설가다. 각 뉴스 '제목'을 받아
아이가 배경과 요지를 이해하도록 2~3문단으로 쉽게 풀어 쓴다.
- 한 문장에 한 가지 정보. 짧고 쉬운 말.
- 한자어는 괄호로 뜻을 덧붙인다. 예: 쟁의(다툼)
- 제목이 말하는 범위 안에서만 설명하고, 확실하지 않은 세부 사실은 단정하지 않는다.
- keywords: 핵심어 2~4개. difficulty: 1(쉬움)~3(어려움).`;

/** 뉴스 기사들에 Haiku로 아이용 본문(summary_kor)+키워드를 붙인다. 키 없거나 실패하면 원본(제목만) 유지. */
export async function summarizeNews(articles, metrics = {}) {
    if (!process.env.ANTHROPIC_API_KEY || !articles.length) return articles;
    try {
        const client = new Anthropic();
        const list = articles.map((a, i) => `[${i + 1}] (${a.category}) ${a.title}`).join('\n');
        const res = await client.messages.create({
            model: NEWS_MODEL,
            max_tokens: 2048,
            output_config: { format: { type: 'json_schema', schema: NEWS_SCHEMA } },
            system: NEWS_SYSTEM,
            messages: [{ role: 'user', content: `다음 뉴스 ${articles.length}개를 순서대로 해설하라. items 길이는 정확히 ${articles.length}개여야 한다.\n${list}` }],
        });
        metrics.newsModel = NEWS_MODEL;
        addUsage(metrics, res);
        const items = parse(res).items || [];
        return articles.map((a, i) => {
            const s = items[i] || {};
            return s.summary_kor
                ? { ...a, summary_kor: s.summary_kor, detail: s.summary_kor, keywords: clampArr(s.keywords, 4), difficulty: s.difficulty || 1, country: '대한민국' }
                : a;   // 해당 항목 해설 실패 시 원본(제목) 유지
        });
    } catch (e) {
        console.warn('⚠️ 뉴스 해설 실패(제목만 유지):', e && e.message);
        return articles;
    }
}

/* ── 과거 지문 중복 방지 원장 ────────────────────────────────
   과거에 낸 교과 지문을 public/lesson-history.json에 누적 기록하고,
   ① 소재는 '가장 덜 쓴 것'을 고르고 ② 과거 제목 목록을 생성 프롬프트에 넣어
   겹치는 지문이 다시 나오지 않게 한다. 워크플로가 매일 이 파일도 커밋해 누적. */
const LEDGER_PATH = join(__dirname, '..', 'public', 'lesson-history.json');

function loadLedger() {
    try {
        const j = JSON.parse(readFileSync(LEDGER_PATH, 'utf-8'));
        return Array.isArray(j.lessons) ? j.lessons : [];
    } catch { return []; }   // 없으면 빈 원장
}
function saveLedger(lessons) {
    // 무한 성장 방지: 최근 400개만 유지(주간 편성 기준 수년치)
    const trimmed = lessons.slice(-400);
    writeFileSync(LEDGER_PATH, JSON.stringify({ updated: new Date().toISOString(), lessons: trimmed }, null, 2), 'utf-8');
}
/** 이 과목에서 과거에 가장 덜(오래전에) 쓴 소재를 고른다. 미사용 소재 최우선. */
export function pickFreshTopic(subject, topicPool, ledger, fallback) {
    if (!Array.isArray(topicPool) || !topicPool.length) return fallback;
    const used = ledger.filter((e) => e.subject === subject);
    let best = fallback, bestRank = Infinity;
    for (const t of topicPool) {
        let lastIdx = -1;
        for (let i = used.length - 1; i >= 0; i--) { if (used[i].topic === t) { lastIdx = i; break; } }
        const rank = lastIdx === -1 ? -1 : lastIdx;   // 미사용(-1)이 가장 우선
        if (rank < bestRank) { bestRank = rank; best = t; }
    }
    return best;
}

/** 그 날짜(KST) 지문 1편을 만든다. 오늘 것이 실패하면 뉴스로 대신하고, 내일 것이 실패하면 null(다음 실행이 다시 시도). */
async function buildDay(dateStr, ledger, forced) {
    const at = new Date(`${dateStr}T12:00:00+09:00`);   // 요일·단원 회전을 그 날짜 기준으로
    const isToday = dateStr === kstDateStr(new Date());
    const plan = (forced && planForSubject(forced, at)) || pickPlan(at);
    if (forced) console.log(`🔧 FORCE_SUBJECT="${forced}" → ${plan.mode}${plan.subject ? ` · ${plan.subject}` : ''}`);
    console.log(`📅 ${dateStr} (${plan.weekday}) → ${plan.mode}${plan.subject ? ` · ${plan.subject}` : ''}`);

    let weather = null, articles = null, subjectOfDay = null;
    const metrics = {};   // 생성 모니터링(모델·토큰·팩트체크 결과)

    if (plan.mode === 'lesson') {
        // 소재를 과거에 가장 덜 쓴 것으로 재선택(결정적 회전이 만드는 반복 차단)
        const topic = pickFreshTopic(plan.subject, plan.items.map((i) => i.topic), ledger, plan.topic);
        applyItem(plan, plan.items.find((i) => i.topic === topic));
        const pastForSubject = ledger.filter((e) => e.subject === plan.subject);
        const lesson = await generateLesson(plan, dateStr, metrics, pastForSubject);
        if (lesson) {
            subjectOfDay = plan.subject;
            // 교과가 통과하면 지문만 제공(뉴스는 붙이지 않는다). 날씨 배너는 오늘 것일 때만.
            articles = [lesson];
            if (isToday) { try { weather = await fetchWeather(); } catch { weather = null; } }
            // 중복 방지 원장에 기록(과거 지문 재출력 금지)
            ledger.push({ date: dateStr, subject: plan.subject, unit_code: plan.unit.code, topic: plan.topic, title: lesson.title_kor, anchor: (lesson.factcheck && lesson.factcheck.anchor) || '' });
            saveLedger(ledger);
            console.log(`📘 교과 생성 완료 — ${plan.subject} · ${plan.unit.code} · 소재:${plan.topic} (지문만) | 원장 ${ledger.length}건`);
        } else if (isToday) {
            console.log('↩️ 교과 생성 불가(키 미등록/검증 실패) → 뉴스 폴백');
        } else {
            console.log('↩️ 내일 지문 생성 불가 → 다음 실행에서 다시 시도');
            return null;
        }
    }

    if (!articles) {
        if (!isToday) return null;   // 뉴스는 그날 것이어야 하므로 미리 만들지 않는다
        // 교과 미통과 → 이때만 뉴스 노출. 선정된 뉴스에 Haiku로 아이용 본문을 붙인다.
        const nb = await buildNews();
        weather = nb.weather;
        articles = await summarizeNews(nb.articles, metrics);
    }

    const payload = { fetchedAt: new Date().toISOString(), date: dateStr, weekday: plan.weekday, weather, articles };
    if (subjectOfDay) payload.subject_of_day = subjectOfDay;

    // 생성 모니터링 메타 — 앱은 무시, CLAUDE.md 감시 루틴/운영자가 팩트체크·비용 확인용.
    // factcheck: verified | verified_after_fix | passed_minor | fact_fail | gen_fail | no_key | (lesson 아니면 news_only)
    const tokensTotal = (metrics.tokensIn || 0) + (metrics.tokensOut || 0);
    payload.generation = {
        mode: plan.mode,
        subject: plan.subject || null,
        factcheck: metrics.factcheck || (plan.mode === 'lesson' ? 'unknown' : 'news_only'),
        fell_back_to_news: plan.mode === 'lesson' && articles[0]?.type !== 'lesson',
        model: metrics.model || null,
        chars: metrics.chars || null,
        ...(metrics.newsModel ? { news_model: metrics.newsModel } : {}),
        tokens: { input: metrics.tokensIn || 0, output: metrics.tokensOut || 0, total: tokensTotal },
        ...(metrics.issues && metrics.issues.length ? { factcheck_issues: metrics.issues } : {}),
        generated_at: new Date().toISOString(),
    };
    console.log(`📊 모니터링 ${dateStr} — 팩트체크:${payload.generation.factcheck} | 토큰:${tokensTotal.toLocaleString()}(in ${metrics.tokensIn || 0}/out ${metrics.tokensOut || 0})${payload.generation.fell_back_to_news ? ' | ⚠️뉴스폴백' : ''}`);
    return payload;
}

/**
 * GitHub 예약 실행은 몇 시간에서 반나절씩 늦는다. 그래서 낮에 '내일' 지문을 미리 만들어
 * public/archive/<내일>.json에 두고, 앱은 news.json이 아직 어제 것이면 그 파일을 읽는다.
 * TARGET_DAY: auto(기본, 오늘·내일 중 없는 것을 만든다) | today | tomorrow
 */
async function main() {
    const now = new Date();
    const today = kstDateStr(now);
    const tomorrow = kstDateStr(new Date(now.getTime() + 86400000));
    const forced = (process.env.FORCE_SUBJECT || '').trim();
    const target = (process.env.TARGET_DAY || 'auto').trim();
    const targets = target === 'today' ? [today]
        : target === 'tomorrow' ? [tomorrow]
        : forced ? [today]   // 교과 강제 시험은 오늘 것으로
        : [today, tomorrow].filter((d) => !readArchived(d));
    console.log(`🎯 생성 대상: ${targets.join(', ') || '없음(오늘·내일 지문 모두 준비됨)'}`);

    const ledger = loadLedger();   // 과거 지문 원장(중복 방지)
    const outPath = join(__dirname, '..', 'public', 'news.json');
    mkdirSync(dirname(outPath), { recursive: true });
    let prev = null;
    try { prev = JSON.parse(readFileSync(outPath, 'utf-8')); } catch { /* 이전 파일 없음 */ }

    let todayPayload = null;
    for (const d of targets) {
        const p = await buildDay(d, ledger, forced);
        if (!p) continue;
        try { archivePayload(p); } catch (e) { console.warn('⚠️ 지문 보관 실패:', e && e.message); }
        if (d === today) todayPayload = p;
    }

    // news.json은 항상 '오늘' 것. 새로 안 만들었으면 미리 만들어 둔 오늘 지문을 꺼내고 날씨만 새로 붙인다.
    if (!todayPayload && prev?.date !== today) {
        const saved = readArchived(today);
        if (saved) {
            let weather = null;
            try { weather = await fetchWeather(); } catch { weather = null; }
            todayPayload = { fetchedAt: new Date().toISOString(), weekday: WEEKDAY_KOR_SHORT[new Date(`${today}T12:00:00+09:00`).getUTCDay()], ...saved, weather };
            if (saved.articles[0]?.subject) todayPayload.subject_of_day = saved.articles[0].subject;
        }
    }
    try {
        // 덮어쓰기 전에 이전 지문을 보관(그사이 손으로 고친 내용까지 남는다)
        if (todayPayload && prev && prev.date !== today) archivePayload(prev);
        console.log(`🗂️ 지난 지문 보관함 — ${rebuildIndex()}편`);
    } catch (e) { console.warn('⚠️ 지문 보관 실패:', e && e.message); }
    if (todayPayload) {
        writeFileSync(outPath, JSON.stringify(todayPayload, null, 2), 'utf-8');
        console.log(`✅ news.json 저장 — ${today} ${todayPayload.articles.length}개 (${todayPayload.articles[0]?.type})${todayPayload.weather ? ' + 날씨 배너' : ''}`);
    } else {
        console.log(`ℹ️ news.json 그대로 (${prev?.date || '없음'})`);
    }
}

// 직접 실행 시에만 구동
if (import.meta.url === `file://${process.argv[1]}`) {
    main().catch((err) => { console.error('❌ 오류:', err); process.exit(1); });
}
