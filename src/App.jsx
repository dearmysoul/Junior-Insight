import { useState, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
    BookOpen, PenTool, BarChart2, TrendingUp, Award,
    CheckCircle, Brain, Save, ExternalLink, Highlighter,
    Flame, BookMarked, Star, Sparkles, ArrowLeft,
    Zap, Target, Trophy, Clock, ChevronDown, ChevronUp,
} from 'lucide-react';
import { loadEntries, loadStats, saveEntry, saveStats } from './supabase.js';
import {
    ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
    BarChart, Bar, Cell, LabelList,
} from 'recharts';

/** 코치 API 호출 — 타임아웃(기본 30초)으로 무한로딩 방지. 실패/시간초과 시 null 반환. */
async function timedPost(url, body, ms = 30000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    try {
        const x = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: ctrl.signal,
        });
        return x.ok ? await x.json() : null;
    } catch {
        return null;   // 네트워크 오류·타임아웃(abort) 모두 graceful null
    } finally {
        clearTimeout(timer);
    }
}
const coachFetch = (body, ms) => timedPost('/api/coach', body, ms);

/* ──────────────────────────────────────────────
   앱 버전 — 코드 변경 시 이 숫자만 올리면
   브라우저 캐시가 자동으로 무효화됩니다
   ────────────────────────────────────────────── */
const APP_VERSION = '41';
const CACHE_KEY = `ji_news_cache_v${APP_VERSION}`;

/** KST(Asia/Seoul) 기준 오늘 날짜 YYYY-MM-DD.
 *  콘텐츠 생성기(generate-content.js)도 KST로 날짜를 찍으므로,
 *  news.json 날짜 매칭·요일 표시를 같은 기준(KST)으로 맞춘다. */
const kstDateStr = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);

// 이전 버전 캐시 자동 삭제
(() => {
    try {
        // 뉴스 캐시: 현재 버전 외 모두 삭제
        Object.keys(localStorage)
            .filter(k => k.startsWith('ji_news_cache') && k !== CACHE_KEY)
            .forEach(k => localStorage.removeItem(k));
        // entries의 newsId가 숫자였던 구버전 데이터 초기화
        const entries = JSON.parse(localStorage.getItem('ji_entries') || '[]');
        if (entries.length > 0 && typeof entries[0].newsId === 'number') {
            localStorage.removeItem('ji_entries');
            localStorage.removeItem('ji_stats');
        }
    } catch { /* 무시 */ }
})();

/* ──────────────────────────────────────────────
   Google News RSS → 뉴스 데이터
   ────────────────────────────────────────────── */
const CATEGORIES = ['Tech & Economy', 'Environment', 'Economy', 'Society', 'World'];

/** 순수 '날씨' 기사 판별 — 선정 단계에서 날씨 카드를 1개로 제한하기 위한 플래그
 *  (기후·에너지 등 실질 환경 기사와 구분) */
const WEATHER_RE = /날씨|기상|기온|강수|강우|강설|호우|대설|태풍|장마|폭염|한파|황사|미세먼지|폭우|소나기|안개|천둥|번개|눈 예보|비 예보|낮 최고|밤 최저|아침 기온|나들이|주말 날씨|오늘 날씨|내일 날씨|이번 주 날씨/;
function isWeather(title) {
    return WEATHER_RE.test((title || '').toLowerCase());
}

/** 날씨 제목 → 배너용 이모지 (학습 카드 아님, 상단 알림 전용) */
function weatherEmoji(title) {
    const t = (title || '').toLowerCase();
    if (/눈|대설|한파|영하/.test(t)) return '❄️';
    if (/태풍/.test(t)) return '🌀';
    if (/폭우|호우|장마/.test(t)) return '🌧️';
    if (/비|소나기|강수/.test(t)) return '🌦️';
    if (/미세먼지|황사/.test(t)) return '😷';
    if (/구름|흐림|흐리/.test(t)) return '⛅';
    if (/폭염|무더위|맑음|맑고|더위/.test(t)) return '☀️';
    return '🌤️';
}
/** RSS 날씨 기사 → 배너 객체 */
function buildWeatherBanner(item) {
    if (!item) return null;
    return { emoji: weatherEmoji(item.title), summary: item.title };
}

/** 카테고리 키워드 매핑
 *  Tech & Economy를 Environment보다 먼저 매칭 → 게임·IT 기사가 날씨/환경 키워드에
 *  가로채이지 않게 하고, 게임/e스포츠 등 아이 관심 소재를 IT로 편입한다. */
function detectCategory(title) {
    const t = title.toLowerCase();
    // Tech: IT·AI·플랫폼·서비스 + 게임/e스포츠 (아이 관심 소재)
    if (/ai|인공지능|반도체|로봇|챗gpt|gpt|소프트웨어|테크|디지털|플랫폼|스타트업|빅테크|메타|구글|애플|네이버|카카오|유튜브|먹통|서비스장애|스트리밍|넷플릭스|틱톡|인스타그램|트위터|오픈ai|클라우드|사이버|해킹|게임|e스포츠|e-스포츠|게이밍|콘솔|플레이스테이션|엑스박스|닌텐도|스팀|가챠|확률형|메타버스|가상현실/.test(t)) return 'Tech & Economy';
    // Environment: 기후·에너지 + 날씨
    if (/기후|환경|탄소|온난화|재활용|에너지|원전|신재생|풍력|태양광|탄소중립|해수면|오염|생태|날씨|기상|기온|강수|강우|강설|호우|대설|태풍|장마|폭염|한파|황사|미세먼지|폭우|홍수|가뭄|소나기|안개|천둥|번개|눈 예보|비 예보|낮 최고|밤 최저|아침 기온|나들이|주말 날씨|오늘 날씨|내일 날씨|이번 주 날씨/.test(t)) return 'Environment';
    // Economy: 경제·금융·시장
    if (/경제|금리|주가|환율|무역|gdp|물가|부동산|투자|주식|채권|증시|코스피|코스닥|원화|달러|수출|수입|관세|대출|금융|은행|보험|펀드|집값|전세|월세|세금|재정|예산|적자|흑자|성장률|소비|인플레|디플레|매출|영업이익|ipo|상장|합병|인수/.test(t)) return 'Economy';
    // Society: 국내 정치·사회·범죄·의료·교육·입법·교통·문화·연예·스포츠
    if (/사회|교육|복지|안전|노동|건강|의료|급여|비급여|본인부담|건강보험|병원|수술|약값|출산|저출산|육아|학교|대학|입시|수능|청년|노인|고령|장애|빈곤|범죄|절도|강도|검거|체포|구속|탈주|마약|살인|폭행|성범죄|사고|화재|재난|소방|경찰|법원|재판|판결|선고|구형|징역|집행유예|무죄|유죄|벌금|항소|상고|헌재|헌법재판소|선거|투표|정치|정부|국회|대통령|대선|총선|장관|의원|여야|탄핵|내란|계엄|특검|수사|기소|행정|공무원|차별|인권|여성|아동|가족|주민|시민|서울|부산|경기|인천|대구|광주|대전|울산|세종|민주당|국민의힘|정당|국무|시장|도지사|국방|외교|통일|북한|남북|입법|법안|개정|시행|조례|지자체|귀경|귀성|귀향|정체|교통|고속도로|도로|열차|버스|지하철|공항|항공|철도|지연|결항|연휴|명절|설|추석|연예|스포츠|야구|축구|농구|배구|올림픽|월드컵|경기|선수|감독|드라마|영화|음악|콘서트|공연|시상식|배우|가수|아이돌|먹방|유튜브|채널|방송|예능|뉴스|기자|취재|인터뷰|사망|부고|장례|기념|추모|수상|대상|수상자|개막|폐막|전시|박람회|스타|유명인|충주|빈사리|추노|먹방/.test(t)) return 'Society';
    return 'World';
}

/** 하루치 기사 선정 — 날씨 최대 1개 / 아이 관심(Tech) 최소 1개 / World 최소 1개 /
 *  동일 카테고리 최대 2개 / 총 6개. (fetch-news.js의 selectDaily와 동일 규칙) */
function selectDaily(pool) {
    const TARGET = 6, MAX_WEATHER = 1, MAX_PER_CAT = 2;
    const out = [];
    const catCount = {};
    let weather = 0;
    const take = (a) => {
        out.push(a);
        catCount[a.category] = (catCount[a.category] || 0) + 1;
        if (a.isWeather) weather++;
    };
    const canTake = (a) => !out.includes(a)
        && !(a.isWeather && weather >= MAX_WEATHER)
        && (catCount[a.category] || 0) < MAX_PER_CAT;

    const interest = pool.find(a => a.category === 'Tech & Economy' && !a.isWeather);
    if (interest) take(interest);
    const world = pool.find(a => a.category === 'World' && canTake(a));
    if (world) take(world);
    for (const a of pool) { if (out.length >= TARGET) break; if (canTake(a)) take(a); }
    if (out.length < TARGET) {
        for (const a of pool) {
            if (out.length >= TARGET) break;
            if (out.includes(a)) continue;
            if (a.isWeather && weather >= MAX_WEATHER) continue;
            take(a);
        }
    }
    return out.slice(0, TARGET);
}

/** news.json의 다양한 category 값을 앱 내부 카테고리로 정규화 */
function normalizeCategory(raw) {
    if (!raw) return 'World';
    const r = raw.toLowerCase();
    if (['tech & economy', 'tech', 'technology', 'science', 'it', 'ai', '기술', '과학'].includes(r)) return 'Tech & Economy';
    if (['environment', 'climate', 'nature', '환경', '기후'].includes(r)) return 'Environment';
    if (['economy', 'business', 'finance', 'market', '경제', '금융', '비즈니스'].includes(r)) return 'Economy';
    if (['society', 'social', 'culture', 'education', 'health', 'sports', '사회', '문화', '교육', '건강', '스포츠', '정치', 'politics'].includes(r)) return 'Society';
    // International, World, 국제 → World
    return 'World';
}

/** 의견 선택지: 뉴스 기본(찬성/반대/기타) */
function makeOpinionOptions() {
    return ['찬성한다', '반대한다', '기타 의견이 있다'];
}
/** 교과 지문에 argument(쟁점)가 없을 때의 중립 선택지 — 찬반이 어색한 문학·설명문 대비 */
function makeLessonOptions() {
    return ['공감이 간다', '아쉽거나 반대다', '다르게 생각한다'];
}

/** RSS description에서 본문 텍스트 추출 (HTML 태그 제거) */
function extractDescription(descHtml) {
    const tmp = document.createElement('div');
    tmp.innerHTML = descHtml;
    tmp.querySelectorAll('ul, li').forEach(el => el.remove());
    const text = tmp.textContent.trim();
    return text.length > 10 ? text : null;
}

/** 생성기 JSON({date, articles}) → 앱 내부 필드. 오늘 지문과 보관된 지난 지문이 함께 쓴다. */
function normalizeArticles(data) {
    // 날씨는 학습 카드에서 제외 — 상단 배너로만 (구버전 news.json 안전 필터 포함).
    // 단, 교과 지문(type:'lesson')은 제목에 '태풍·장마' 등 날씨 단어가 들어가도
    // 절대 걸러내지 않는다(교과 콘텐츠는 날씨 기사가 아님).
    return data.articles
        .filter(a => a.type === 'lesson' || !isWeather(a.title_kor || a.title))
        .map((a, idx) => ({
            // ChatGPT 필드 → 앱 내부 필드 정규화
            id: a.id || a.url || `${a.title}_${a.date}`,
            title: a.title_kor || a.title,           // 한국어 제목 우선
            title_orig: a.title,                      // 원문 제목 보존
            source: a.source,
            country: a.country || '',
            category: normalizeCategory(a.category),
            // 교과 학습 필드 (있으면 렌더, 없으면 무시 — 뉴스와 하위 호환)
            type: a.type || 'news',            // "lesson" | "news"
            subject: a.subject || null,        // "국어 · 비문학" 등
            unit: a.unit || null,              // 성취 단원
            hanjaTerms: a.hanja_terms || [],   // [{word,hanja,gloss}]
            checkQuestion: a.check_question || null, // 코치 되물음 시드
            oneLine: a.one_line || null,       // 이것만은 기억할 한 문장
            recallQuiz: a.recall_quiz || [],   // 지문 덮고 떠올리기 [{question,answer,wrong,why}]
            argument: (a.argument && a.argument.claim && a.argument.options?.length)
                ? { claim: a.argument.claim, options: a.argument.options }
                : null, // "나의 주장" 쟁점(있으면 lesson)
            detail: a.summary_kor || a.detail || a.title, // ChatGPT 요약 우선
            summary_kor: a.summary_kor || null,
            keywords: a.keywords || [],
            difficulty: a.difficulty || 1,
            url: a.url,
            date: a.date || data.date,
            importance: a.importance || Math.max(60, 100 - idx * 5),
            // 쟁점(argument)이 있으면 그 입장 선택지를, 없으면 교과=중립/뉴스=찬반
            opinionOptions: (a.argument?.options?.length
                ? a.argument.options
                : ((a.type || 'news') === 'lesson' ? makeLessonOptions() : makeOpinionOptions())),
        }));
}

/** 보관된 지문 목록 [{date,id,subject,title}] 최신순. 없거나 실패하면 빈 배열. */
async function fetchArchiveIndex() {
    try {
        const res = await fetch(`${import.meta.env.BASE_URL}archive/index.json?t=${Date.now()}`);
        const data = res.ok ? await res.json() : null;
        return Array.isArray(data?.items) ? data.items : [];
    } catch { return []; }
}
/** 보관된 지문 1편. 실패하면 null. */
async function fetchArchived(item) {
    try {
        const res = await fetch(`${import.meta.env.BASE_URL}archive/${item.date}.json`);
        return res.ok ? normalizeArticles(await res.json()).find((a) => a.id === item.id) || null : null;
    } catch { return null; }
}

/**
 * news.json 로드. 오늘(KST) 콘텐츠면 staleDate는 null,
 * 지난 콘텐츠면 staleDate에 그 날짜를 담아 반환한다(RSS까지 실패했을 때의 대체용).
 */
async function fetchNewsJson() {
    try {
        const res = await fetch(`${import.meta.env.BASE_URL}news.json?t=${Date.now()}`);
        if (!res.ok) return null;
        let data = await res.json();
        const today = kstDateStr();
        // 생성기는 전날 낮에 다음 날 지문을 archive/<날짜>.json에 미리 만들어 둔다.
        // news.json이 아직 어제 것이면 그 파일을 쓴다(날씨는 그날 실행이 붙이므로 이때는 없음).
        if (data?.date !== today) {
            try {
                const r2 = await fetch(`${import.meta.env.BASE_URL}archive/${today}.json?t=${Date.now()}`);
                const ahead = r2.ok ? await r2.json() : null;
                if (ahead?.date === today && ahead.articles?.length) data = ahead;
            } catch { /* 없으면 지난 news.json으로 대체 */ }
        }
        if (data?.date && Array.isArray(data.articles) && data.articles.length > 0) {
            const articles = normalizeArticles(data);
            if (articles.length === 0) return null;
            const staleDate = data.date === today ? null : data.date;
            // 상단 날씨 배너: 최상위 weather 필드 우선, 없으면 null. 지난 날씨는 보여 주지 않는다.
            const weather = !staleDate && data.weather?.summary ? data.weather : null;
            return { articles, weather, staleDate };
        }
        return null;
    } catch {
        return null;
    }
}

/** Google News RSS 파싱 (CORS proxy 순차 시도) */
async function fetchGoogleNews() {
    const gnews = 'https://news.google.com/rss?hl=ko&gl=KR&ceid=KR:ko';
    const proxies = [
        `https://corsproxy.io/?url=${encodeURIComponent(gnews)}`,
        `https://api.allorigins.win/raw?url=${encodeURIComponent(gnews)}`,
        `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(gnews)}`,
    ];
    let res, lastErr;
    for (const rssUrl of proxies) {
        try {
            // 응답 없는 프록시에 걸려 무한로딩되지 않도록 5초 제한
            res = await fetch(rssUrl, { signal: AbortSignal.timeout(5000) });
            if (res.ok) break;
        } catch (e) { lastErr = e; }
    }
    if (!res || !res.ok) throw new Error(`RSS fetch failed: ${lastErr?.message || 'all proxies failed'}`);
    const xml = await res.text();
    const doc = new DOMParser().parseFromString(xml, 'text/xml');
    const items = doc.querySelectorAll('item');
    const articles = [];

    // 상위 20개 파싱 (World 보장을 위해 여유 있게 수집)
    const pool = [];
    items.forEach((item, i) => {
        if (i >= 20) return;
        const rawTitle = item.querySelector('title')?.textContent || '';
        const dashIdx = rawTitle.lastIndexOf(' - ');
        const title = dashIdx > 0 ? rawTitle.slice(0, dashIdx).trim() : rawTitle.trim();
        const source = dashIdx > 0 ? rawTitle.slice(dashIdx + 3).trim() : 'Google 뉴스';
        const link = item.querySelector('link')?.textContent || '';
        const pubDate = item.querySelector('pubDate')?.textContent || '';
        const descHtml = item.querySelector('description')?.textContent || '';
        const date = pubDate ? new Date(pubDate).toISOString().slice(0, 10) : kstDateStr();
        const category = detectCategory(title);
        const detail = extractDescription(descHtml) || title;
        pool.push({ i, date, title, source, category, url: link, detail, isWeather: isWeather(title) });
    });

    // 날씨는 학습 카드에서 완전 제외 → 상단 배너로만
    const weather = buildWeatherBanner(pool.find(a => a.isWeather));
    // 관심 카테고리(Tech) 보장 선정 (날씨 제외한 풀에서)
    const selected6 = selectDaily(pool.filter(a => !a.isWeather));

    selected6.forEach((a, idx) => {
        articles.push({
            // id = URL 기반 고유 식별자 (날마다 같은 숫자가 다른 기사에 재사용되는 버그 방지)
            id: a.url || `${a.title}_${a.date}`,
            date: a.date, title: a.title, source: a.source,
            category: a.category, url: a.url, detail: a.detail,
            opinionOptions: makeOpinionOptions(),
            importance: Math.max(60, 100 - idx * 5),
        });
    });

    // 프록시가 200으로 오류 페이지를 주는 경우도 실패로 처리
    if (articles.length === 0) throw new Error('RSS returned no articles');
    return { articles, weather };
}

/* ── 레벨 체계 ────────────────────────────────────────────────
   5개 티어(칭호) × 각 5레벨 = 25레벨. 25 초과는 '편집장 ★N'(명예의 전당, 끝없는 성장).
   레벨 = 순수 누적 XP 파생 → 출석일 게이트 없음(노력하면 바로 오름), 과거 XP도 자동 반영.
   곡선: 초반엔 1~2일에 한 번 레벨업, 점점 완만히 상승. */
const LEVEL_TITLES = ['', '새싹', '탐험가', '기자', '논설가', '편집장'];
const LEVELS_PER_TIER = 5;

// 레벨 L에 도달하는 데 필요한 누적 XP (L1=0)
function xpFloor(L) {
    if (L <= 1) return 0;
    return Math.round(8 * Math.pow(L - 1, 1.85));
}
// 누적 XP → 현재 레벨(1 이상, 상한 없음)
function levelFromXp(xp) {
    const x = Math.max(0, Number(xp) || 0);
    let L = 1;
    while (L < 300 && xpFloor(L + 1) <= x) L++;
    return L;
}
// 레벨/진행 정보 — 칭호 + 다음 레벨 진행바용
function levelInfo(xp) {
    const x = Math.max(0, Number(xp) || 0);
    const level = levelFromXp(x);
    const curFloor = xpFloor(level);
    const nextFloor = xpFloor(level + 1);
    const into = Math.max(0, x - curFloor);
    const need = Math.max(1, nextFloor - curFloor);
    const pct = Math.min(100, Math.round((into / need) * 100));
    const tierIdx = Math.min(5, Math.ceil(Math.min(level, 25) / LEVELS_PER_TIER));
    const baseTitle = LEVEL_TITLES[tierIdx] || '편집장';
    const stars = level > 25 ? level - 25 : 0;   // 편집장 이후 별(명예의 전당)
    const title = stars > 0 ? `${baseTitle} ${stars <= 5 ? '★'.repeat(stars) : `★×${stars}`}` : baseTitle;
    return { level, title, baseTitle, tierIdx, stars, curFloor, nextFloor, into, need, pct, toNext: Math.max(0, nextFloor - x) };
}

/* ──────────────────────────────────────────────
   HANJA TOOLTIP
   ────────────────────────────────────────────── */
// controlled: 열림 상태를 상위(HanjaPassage)가 소유 → 지문 전체에서 한 번에 하나만 열림
function HanjaTooltip({ term, id, openId, setOpenId, children }) {
    const open = openId === id;
    return (
        <span className="relative inline">
            <button
                type="button"
                // 다른 한자어를 누르면 openId가 그 쪽으로 바뀌어 기존 버블은 자동으로 닫힘.
                // stopPropagation: 바깥 클릭 닫기 리스너가 이 클릭까지 삼켜 즉시 닫지 않도록.
                onClick={(e) => { e.stopPropagation(); setOpenId(open ? null : id); }}
                className="underline decoration-dotted decoration-primary underline-offset-2 text-primary/90 font-medium cursor-pointer"
                aria-expanded={open}
            >
                {children}
            </button>
            {open && (
                <span
                    role="tooltip"
                    className="absolute bottom-full left-0 z-20 bg-card border border-border rounded-lg p-2.5 shadow-lg w-56 leading-relaxed pointer-events-none"
                >
                    <span className="block font-bold text-[14px] text-foreground">{term.hanja}</span>
                    <span className="block text-[12px] text-muted-foreground mt-0.5">{term.gloss}</span>
                </span>
            )}
        </span>
    );
}

/** 텍스트에서 hanjaTerms 단어를 찾아 툴팁으로 교체 */
function HanjaText({ text, terms, keyPrefix, openId, setOpenId }) {
    if (!terms || terms.length === 0) return <>{text}</>;
    const escaped = terms.map((t) => t.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const re = new RegExp(`(${escaped.join('|')})`, 'g');
    const parts = text.split(re);
    return (
        <>
            {parts.map((part, i) => {
                const match = terms.find((t) => t.word === part);
                return match
                    ? <HanjaTooltip key={i} id={`${keyPrefix}-${i}`} term={match} openId={openId} setOpenId={setOpenId}>{part}</HanjaTooltip>
                    : <span key={i}>{part}</span>;
            })}
        </>
    );
}

/** 지문 전체(여러 단락)를 감싸 한자어 툴팁의 열림 상태를 하나만 유지.
 *  다른 한자어 클릭 시 기존 버블이 닫히고, 지문 밖 클릭 시에도 닫힘. */
function HanjaPassage({ summaryKor, terms }) {
    const [openId, setOpenId] = useState(null);
    useEffect(() => {
        if (openId === null) return;
        const close = () => setOpenId(null);
        document.addEventListener('click', close);
        return () => document.removeEventListener('click', close);
    }, [openId]);
    return (
        <div className="text-[16px] text-foreground leading-[1.9] tracking-tight space-y-3">
            {summaryKor.split('\n').filter((p) => p.trim()).map((para, pi) => (
                <p key={pi}>
                    <HanjaText text={para.trim()} terms={terms} keyPrefix={`p${pi}`} openId={openId} setOpenId={setOpenId} />
                </p>
            ))}
        </div>
    );
}

/* ──────────────────────────────────────────────
   SMALL COMPONENTS
   ────────────────────────────────────────────── */
function Badge({ category }) {
    const map = {
        'Tech & Economy': { Icon: Zap,        bg: '#fff7ed', text: '#c2410c', border: '#fed7aa' },
        'Environment':    { Icon: Target,      bg: '#f0fdf4', text: '#15803d', border: '#bbf7d0' },
        'Economy':        { Icon: TrendingUp,  bg: '#eff6ff', text: '#1d4ed8', border: '#bfdbfe' },
        'Society':        { Icon: BookOpen,    bg: '#f5f3ff', text: '#6d28d9', border: '#ddd6fe' },
        'World':          { Icon: Clock,       bg: '#f9fafb', text: '#4b5563', border: '#e5e7eb' },
    };
    const { Icon, bg, text, border } = map[category] ?? map['World'];
    return (
        <span style={{ backgroundColor: bg, color: text, borderColor: border }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[13px] font-semibold tracking-tight border">
            <Icon size={11} aria-hidden="true" />
            {category}
        </span>
    );
}

/** 교과 배지 — 5교과 색코딩 (lesson 전용). subject 문자열로 분기 */
function SubjectBadge({ subject }) {
    const s = subject || '';
    const cfg =
        /비문학|독서/.test(s) ? { Icon: BookOpen,   bg: '#f4f2ff', text: '#6d28d9', border: '#ddd6fe' } :
        /과학/.test(s)        ? { Icon: Sparkles,   bg: '#ecfeff', text: '#0e7490', border: '#a5f3fc' } :
        /역사/.test(s)        ? { Icon: Clock,      bg: '#fffbeb', text: '#92400e', border: '#fde68a' } :
        /문학/.test(s)        ? { Icon: PenTool,    bg: '#fff1f2', text: '#be185d', border: '#fbcfe8' } :
        /사회/.test(s)        ? { Icon: Award,      bg: '#f0fdf4', text: '#15803d', border: '#bbf7d0' } :
        /일반상식|상식/.test(s) ? { Icon: Star,      bg: '#eef2ff', text: '#4338ca', border: '#c7d2fe' } :
                                { Icon: BookMarked, bg: '#f5f3ff', text: '#6d28d9', border: '#ddd6fe' };
    const { Icon, bg, text, border } = cfg;
    return (
        <span style={{ backgroundColor: bg, color: text, borderColor: border }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[13px] font-semibold tracking-tight border">
            <Icon size={11} aria-hidden="true" />
            {subject}
        </span>
    );
}

function Toast({ message, show }) {
    return (
        <div className={`toast-wrap ${show ? 'show' : ''}`} role="status" aria-live="polite">
            <div className="flex items-center gap-2 bg-foreground text-background px-5 py-3 rounded-xl text-[15px] font-semibold tracking-tight"
                style={{ boxShadow: '0 8px 30px -6px rgba(0,0,0,.25)' }}>
                <Sparkles size={15} aria-hidden="true" className="text-chart-1 shrink-0" />
                {message}
            </div>
        </div>
    );
}

function Stat({ icon: Icon, label, value, unit, color }) {
    return (
        <div className="bg-card rounded-lg border border-border p-4">
            <div className="flex items-center gap-2 mb-2">
                <span className={`w-7 h-7 rounded-md flex items-center justify-center ${color}`}>
                    <Icon size={14} className="text-white" aria-hidden="true" />
                </span>
                <span className="text-[11.5px] font-bold text-muted-foreground uppercase tracking-wider">{label}</span>
            </div>
            <p className="text-2xl font-extrabold tracking-tight text-card-foreground leading-none">{value}
                <span className="text-xs font-medium text-muted-foreground ml-1">{unit}</span>
            </p>
        </div>
    );
}

function SkillRow({ label, score, xp, from, note }) {
    return (
        <div className="mb-4 last:mb-0">
            <div className="flex justify-between text-[15px] mb-1.5">
                <span className="text-muted-foreground font-medium tracking-tight">{label}</span>
                <span className="font-bold text-card-foreground tabular-nums">
                    {note !== undefined ? note : xp !== undefined ? `${xp} XP` : `${score}%`}
                </span>
            </div>
            <div className="w-full h-2 bg-accent/40 rounded-full overflow-hidden">
                <div className={`h-full rounded-full progress-fill ${from}`} style={{ width: `${score}%` }} />
            </div>
        </div>
    );
}

function StepLabel({ n, text, color, required }) {
    return (
        <div className="flex items-center gap-2 mb-2">
            <span className={`w-6 h-6 rounded-md ${color} text-white flex items-center justify-center text-[13px] font-bold shrink-0`}>{n}</span>
            <span className="font-bold text-card-foreground text-[16px] tracking-tight">{text}</span>
            {required
                ? <span className="text-destructive text-[13px] font-semibold">필수</span>
                : <span className="text-muted-foreground text-[13px]">선택</span>}
        </div>
    );
}

/* ──────────────────────────────────────────────
   학습 기록(버전 스냅샷) 유틸
   한 미션의 매 제출을 버전으로 누적 — 무엇을 썼고, 어떤 피드백을 받아
   어떻게 고쳐 썼는지(followup·스파링 포함) 전 과정을 보존한다.
   ────────────────────────────────────────────── */
const OPINION_FALLBACK = ['찬성한다', '반대한다', '기타 의견이 있다'];
function buildVersion(form, coachResult, opinionOptions, versionNum, recall = null) {
    return {
        version: versionNum,
        at: Date.now(),
        summary: form.summary.trim(),
        choice: form.choice,
        choiceLabel: (opinionOptions || OPINION_FALLBACK)[form.choice] ?? '기타',
        reason: form.reason.trim(),
        word: form.word.trim(),
        feedback: coachResult ? coachResult.feedback : null,
        followup: coachResult ? coachResult.followup : null,
        scores: coachResult ? coachResult.scores : null,
        followupReply: null,      // 코치 질문에 아이가 답한 내용
        followupReaction: null,   // 그에 대한 코치 반응
        recall,                   // 지문 덮고 떠올리기 결과 { correct, total, missed:[{question,answer,picked}] }
        spar: null,               // { aiChallenge, kidSummary, kidRebuttal, verdict:{moves,reply} } (옛 기록은 verdict.won)
    };
}
/** history 배열의 마지막(현재) 버전에 patch를 병합한 새 배열 반환 */
function patchLatestVersion(history, patch) {
    if (!Array.isArray(history) || history.length === 0) return history;
    const h = history.slice();
    h[h.length - 1] = { ...h[h.length - 1], ...patch };
    return h;
}
/** 그날 지문/기사 원본 스냅샷 — news.json은 매일 새로 생성되므로 미션 시점에 보존.
 *  한자 퀴즈·성장 포트폴리오가 과거 기록에도 동작하게 한다. */
function buildSource(a) {
    if (!a) return null;
    return {
        title: a.title,
        type: a.type || 'news',
        subject: a.subject || null,
        unit: a.unit || null,
        category: a.category || null,
        summaryKor: a.summary_kor || a.detail || null,
        hanjaTerms: Array.isArray(a.hanjaTerms) ? a.hanjaTerms : [],
        keywords: Array.isArray(a.keywords) ? a.keywords : [],
        checkQuestion: a.checkQuestion || null,
        oneLine: a.oneLine || null,
        recallQuiz: Array.isArray(a.recallQuiz) ? a.recallQuiz : [],
        argument: a.argument || null,
        url: a.url || null,
        sourceName: a.source || null,
    };
}

/* ──────────────────────────────────────────────
   MAIN APP
   ────────────────────────────────────────────── */
export default function App() {
    const [tab, setTab] = useState('news');
    const [selected, setSelected] = useState(null);
    const [toast, setToast] = useState({ show: false, msg: '' });
    // 3가지 입력 모두 필수
    const [form, setForm] = useState({ summary: '', choice: null, reason: '', word: '' });
    // AI 코치 — 제출 후 피드백(피드백 있으면 화면 유지, 다시쓰기 가능)
    const [coach, setCoach] = useState(null);           // { feedback, followup, scores } | null
    const [recall, setRecall] = useState(null);         // 떠올리기 결과 { correct, total, missed } | null(아직 안 함)
    const [coaching, setCoaching] = useState(false);    // 코치 호출 중
    const [coachReaction, setCoachReaction] = useState(null);       // 코치 followup 답장 반응 (string)
    const [followupReacting, setFollowupReacting] = useState(false); // followup 답장 호출 중
    const [guide, setGuide] = useState(null);       // 예시 답안(정답지) — 2회 이상 시도해도 어려울 때
    const [guiding, setGuiding] = useState(false);  // 가이드 호출 중
    const [lastEntry, setLastEntry] = useState(null);   // 스파링 재반박 저장용 최근 entry

    /* ── Google News 실시간 fetch ── */
    const [news, setNews] = useState([]);
    const [weather, setWeather] = useState(null);   // 상단 날씨 배너 (학습 아님)
    const [newsLoading, setNewsLoading] = useState(true);
    const [newsError, setNewsError] = useState(null);
    const [staleDate, setStaleDate] = useState(null);   // 지난 콘텐츠로 대체 중이면 그 날짜

    useEffect(() => {
        let cancelled = false;
        const now = new Date();
        const todaySix = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 6, 0, 0, 0);

        // 로컬 캐시 확인
        try {
            const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
            if (cached && cached.fetchedAt >= todaySix.getTime() && cached.articles?.length > 0) {
                if (!cancelled) { setNews(cached.articles); setWeather(cached.weather || null); setNewsLoading(false); return; }
            }
        } catch { /* 무시 */ }

        setNewsLoading(true);

        // ① news.json 우선 시도 (Cowork가 매일 생성 — summary_kor 포함)
        // ② news.json 날짜 불일치 시에만 RSS proxy fallback
        // ③ RSS도 실패하면 지난 news.json을 그대로 보여 준다(에러 화면 방지)
        // ※ news.json 성공 시 RSS를 시도하지 않아 캐시 오염 방지
        const loadNews = async () => {
            const fromJsonResult = await fetchNewsJson();
            if (fromJsonResult && !fromJsonResult.staleDate) return { ...fromJsonResult, fromJson: true };
            try {
                return { ...(await fetchGoogleNews()), fromJson: false };
            } catch (err) {
                // fromJson: false → 지난 콘텐츠는 캐시하지 않아 새로고침하면 오늘 것을 다시 찾는다
                if (fromJsonResult) return { ...fromJsonResult, fromJson: false };
                throw err;
            }
        };

        loadNews()
            .then(({ articles, weather: w, fromJson, staleDate: stale }) => {
                if (!cancelled) {
                    setNews(articles);
                    setWeather(w || null);
                    setStaleDate(stale || null);
                    setNewsError(null);
                    // news.json 출처인 경우에만 캐시 저장 (RSS는 summary_kor 없어 저장 제외)
                    if (fromJson && now >= todaySix) {
                        try { localStorage.setItem(CACHE_KEY, JSON.stringify({ fetchedAt: Date.now(), articles, weather: w || null })); } catch { /* 무시 */ }
                    }
                }
            })
            .catch((err) => { if (!cancelled) setNewsError(err.message); })
            .finally(() => { if (!cancelled) setNewsLoading(false); });
        return () => { cancelled = true; };
    }, []);

    const [archive, setArchive] = useState([]);   // 지난 지문 목록
    useEffect(() => { fetchArchiveIndex().then(setArchive); }, []);

    const [entries, setEntries] = useState([]);
    const [stats, setStats] = useState({ streak: 0, total: 0, xp: 0, level: 1, lastDate: '' });
    const [dbLoading, setDbLoading] = useState(true);

    // Supabase에서 초기 데이터 로드
    useEffect(() => {
        Promise.all([loadEntries(), loadStats()]).then(([e, s]) => {
            setEntries(e);
            if (s) {
                // 마지막 활동일이 오늘/어제/이틀 전이 아니면 streak 초기화 (1일 유예기간 적용)
                const todayKr = new Date().toLocaleDateString('ko-KR');
                const yd = new Date(); yd.setDate(yd.getDate() - 1);
                const yesterdayKr = yd.toLocaleDateString('ko-KR');
                const td = new Date(); td.setDate(td.getDate() - 2);
                const twoDaysAgoKr = td.toLocaleDateString('ko-KR');
                const last = s.lastDate || '';
                const correctedStreak = (last === todayKr || last === yesterdayKr || last === twoDaysAgoKr) ? s.streak : 0;
                // 레벨은 저장값 대신 누적 XP에서 파생 → 새 곡선이 과거 성과에 소급 적용
                setStats({ ...s, level: levelFromXp(s.xp), streak: correctedStreak });
            }
            setDbLoading(false);
        });
    }, []);

    // 지문 스냅샷 백필 — source 없는 기존 기록이 오늘 뉴스 피드에 아직 있으면
    // 그 지문·한자어를 채워 저장(코치 재호출 없이). 스냅샷 기능 이전에 푼 미션 보정.
    useEffect(() => {
        if (news.length === 0 || entries.length === 0) return;
        const byId = new Map(news.map((n) => [n.id, n]));
        const toFix = entries.filter((e) => !e.source && byId.has(e.newsId));
        if (toFix.length === 0) return;
        const patched = toFix.map((e) => ({ ...e, source: buildSource(byId.get(e.newsId)) }));
        patched.forEach(saveEntry);
        const map = new Map(patched.map((e) => [e.newsId, e]));
        setEntries((prev) => prev.map((e) => map.get(e.newsId) || e));
    }, [news, entries]);

    const flash = useCallback((msg) => {
        setToast({ show: true, msg });
        setTimeout(() => setToast((p) => ({ ...p, show: false })), 2800);
    }, []);

    const goTab = useCallback((t) => {
        setTab(t);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }, []);

    // 미션하기 버튼 클릭
    const startMission = useCallback((n) => {
        setSelected(n);
        setCoach(null);   // 새 미션 시작 시 이전 코치 피드백 초기화
        setGuide(null);
        // 이미 완료한 기사면 기존 입력값 불러오기
        const existing = entries.find(e => e.newsId === n.id);
        setRecall(existing?.history?.[0]?.recall || null);
        if (existing) {
            setForm({
                summary: existing.summary,
                choice: existing.choice,
                reason: existing.reason,
                word: existing.word,
            });
        } else {
            setForm({ summary: '', choice: null, reason: '', word: '' });
        }
        setTab('write');
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }, [entries]);

    const submit = useCallback(async () => {
        // 3개 미션 입력값 모두 필수
        if (!form.summary.trim()) { flash('① 한 문장 요약을 작성해주세요'); return; }
        if (form.choice === null) { flash(selected.type === 'lesson' ? '② 나의 주장(입장)을 선택해주세요' : '② 나의 의견을 선택해주세요'); return; }
        if (!form.reason.trim()) { flash(selected.type === 'lesson' ? '② 주장의 근거를 적어주세요' : '② 의견의 이유를 적어주세요'); return; }
        if (!form.word.trim()) { flash('③ 핵심 단어를 입력해주세요'); return; }

        // ── AI 코치 호출 (키 미등록/실패 시 graceful 폴백) ──
        setCoaching(true);
        let coachResult = null;
        try {
            const r = await coachFetch({
                articleTitle: selected.title,
                summaryKor: selected.summary_kor,
                detail: selected.detail,
                checkQuestion: selected.checkQuestion,
                argumentClaim: selected.argument?.claim || null,   // 교과 '나의 주장' 질문
                choiceLabel: selected.opinionOptions?.[form.choice] ?? null, // 실제 선택지 라벨(교과 커스텀 선택지 오독 방지)
                summary: form.summary, choice: form.choice,
                reason: form.reason, word: form.word,
                recallMissed: recall?.missed || [],   // 떠올리기에서 틀린 문제 → 되묻는 질문에 연결
            });
            if (r && r.scores) coachResult = r;   // disabled/error/coach_failed는 무시
        } finally {
            setCoaching(false);
        }

        const todayStr = new Date().toLocaleDateString('ko-KR');
        // 버전 스냅샷 누적 — 다시 쓰기면 기존 history에 새 버전 추가(이전 버전·피드백 보존)
        const existingEntry = entries.find(e => e.newsId === selected.id);
        const priorHistory = Array.isArray(existingEntry?.history) ? existingEntry.history : [];
        const history = [...priorHistory, buildVersion(form, coachResult, selected.opinionOptions, priorHistory.length + 1, recall)];
        const newEntry = {
            id: Date.now(), date: todayStr,
            newsId: selected.id, newsTitle: selected.title, newsCategory: selected.category,
            summary: form.summary.trim(), choice: form.choice,
            reason: form.reason.trim(), word: form.word.trim(),
            opinionOptions: selected.opinionOptions,
            // 코치 결과 (있을 때만) — 없으면 saveEntry가 컬럼을 보내지 않음
            feedback: coachResult ? coachResult.feedback : null,
            followup: coachResult ? coachResult.followup : null,
            scoreClarity: coachResult ? coachResult.scores.clarity : null,
            scoreEvidence: coachResult ? coachResult.scores.evidence : null,
            scoreVocab: coachResult ? coachResult.scores.vocab : null,
            history,   // 버전별 전체 학습 기록
            source: existingEntry?.source || buildSource(selected),   // 그날 지문·한자어 스냅샷
        };

        // Supabase에 저장 (upsert)
        saveEntry(newEntry);
        setLastEntry(newEntry);   // 스파링 재반박 저장용

        // 로컬 state 업데이트
        setEntries((p) => {
            const existing = p.findIndex(e => e.newsId === selected.id);
            if (existing >= 0) {
                const updated = [...p];
                updated[existing] = newEntry;
                return updated;
            }
            return [newEntry, ...p];
        });

        // XP 계산 — 코치 있으면 사고 질(점수 합), 없으면 폴백(길이 기반)
        const xp = coachResult
            ? coachResult.scores.clarity + coachResult.scores.evidence + coachResult.scores.vocab
            : (form.summary.trim().length >= 20 ? 5 : 1) + (form.reason.trim().length >= 15 ? 5 : 1) + 5;

        setStats((p) => {
            const nx = p.xp + xp;
            const lastDate = p.lastDate || '';
            const yesterday = new Date();
            yesterday.setDate(yesterday.getDate() - 1);
            const yesterdayStr = yesterday.toLocaleDateString('ko-KR');
            const twoDaysAgo = new Date();
            twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);
            const twoDaysAgoStr = twoDaysAgo.toLocaleDateString('ko-KR');
            // 1일 유예기간: 이틀 전까지 활동했으면 streak 유지
            let newStreak = lastDate === todayStr    ? p.streak
                : lastDate === yesterdayStr          ? p.streak + 1
                : lastDate === twoDaysAgoStr         ? p.streak + 1
                : 1;
            // 레벨 = 순수 누적 XP 파생 (출석일 게이트 없음)
            const nl = levelFromXp(nx);
            const prevInfo = levelInfo(p.xp);
            const newInfo = levelInfo(nx);
            const up = nl > prevInfo.level;
            const tierUp = newInfo.baseTitle !== prevInfo.baseTitle;   // 칭호(티어) 승급
            const next = { ...p, total: p.total + 1, xp: nx, level: nl, streak: newStreak, lastDate: todayStr };
            // Supabase에 stats 저장
            saveStats(next);
            setTimeout(() => flash(
                tierUp ? `🎉 ${newInfo.title} 승급! LV.${nl} (+${xp} XP)`
                    : up ? `레벨 업! LV.${nl} ${newInfo.baseTitle} (+${xp} XP)`
                        : `미션 완료! +${xp} XP`
            ), 100);
            return next;
        });
        if (coachResult) {
            // 코치 피드백을 인라인으로 — 화면 유지, 아이가 보고 [다시 쓰기] 가능
            setCoach(coachResult);
            window.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
            // 코치 비활성(키 미등록)·실패 → 기존 동작(완료 후 뉴스로)
            setForm({ summary: '', choice: null, reason: '', word: '' });
            setTab('news');
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    }, [form, selected, entries, flash, recall]);

    // 코치 피드백 보고 다시 도전 (입력값 유지)
    const redoMission = useCallback(() => {
        setCoach(null);
        setCoachReaction(null);
        setGuide(null);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }, []);
    // 완료하고 뉴스 목록으로
    const finishMission = useCallback(() => {
        setCoach(null);
        setCoachReaction(null);
        setGuide(null);
        setForm({ summary: '', choice: null, reason: '', word: '' });
        setTab('news');
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }, []);

    // 예시 답안(정답지) 요청 — 2회 이상 시도해도 어려워할 때
    const onGuide = useCallback(async () => {
        if (!selected || guiding) return;
        setGuiding(true);
        try {
            const r = await coachFetch({
                mode: 'guide',
                articleTitle: selected.title,
                summaryKor: selected.summary_kor,
                detail: selected.detail,
                argumentClaim: selected.argument?.claim || null,
                checkQuestion: selected.checkQuestion,
                summary: form.summary,
            });
            if (r && r.guide) {
                setGuide(r.guide);
                // 최신 버전에 가이드 저장(학습 기록 보존)
                setLastEntry((prev) => {
                    if (!prev) return prev;
                    const updated = { ...prev, history: patchLatestVersion(prev.history, { guide: r.guide }) };
                    saveEntry(updated);
                    setEntries((p) => p.map((e) => (e.newsId === updated.newsId ? updated : e)));
                    return updated;
                });
            } else {
                flash('예시 답안을 불러오지 못했어. 잠시 후 다시 시도해줘.');
            }
        } finally {
            setGuiding(false);
        }
    }, [selected, form, guiding, flash]);

    // 코치 followup 질문에 아이가 답할 때 — 짧은 반응 + 보너스 XP
    const onFollowupReply = useCallback(async (replyText, followupQ) => {
        if (!replyText.trim() || !selected) return;
        setFollowupReacting(true);
        try {
            const r = await coachFetch({
                followupReply: replyText,
                followup: followupQ,
                articleTitle: selected.title,
                summaryKor: selected.summary_kor,
                detail: selected.detail,
                recallMissed: recall?.missed || [],
            });
            if (r && r.reaction) {
                setCoachReaction(r.reaction);
                // 최신 버전에 followup 답장·코치 반응 저장
                setLastEntry((prev) => {
                    if (!prev) return prev;
                    const updated = { ...prev, history: patchLatestVersion(prev.history, { followupReply: replyText.trim(), followupReaction: r.reaction }) };
                    saveEntry(updated);
                    setEntries((p) => p.map((e) => (e.newsId === updated.newsId ? updated : e)));
                    return updated;
                });
                setStats((p) => { const next = { ...p, xp: p.xp + 3 }; saveStats(next); return next; });
                flash('잘 답했어! +3 XP');
            }
        } finally {
            setFollowupReacting(false);
        }
    }, [selected, flash, recall]);

    // 스파링 완료 — AI 반박·재반박·판정 전체를 최신 버전에 저장 + 보너스 XP
    const onSparComplete = useCallback((spar) => {
        setLastEntry((prev) => {
            if (!prev) return prev;
            const updated = {
                ...prev,
                rebuttal: spar.kidRebuttal,   // 하위호환: 기존 rebuttal 컬럼 유지
                history: patchLatestVersion(prev.history, { spar }),
            };
            saveEntry(updated);
            setEntries((p) => p.map((e) => (e.newsId === updated.newsId ? updated : e)));
            return updated;
        });
        // 이겼는지가 아니라 생각이 어떻게 움직였는지로 보상(입장 수정이 가장 크다)
        const xp = 2 + spar.verdict.moves.reduce((sum, m) => sum + (SPAR_MOVES[m]?.xp || 0), 0);
        setStats((p) => { const next = { ...p, xp: p.xp + xp }; saveStats(next); return next; });
        flash(`스파링 완료! +${xp} XP`);
    }, [flash]);

    // 지문 덮고 떠올리기 / 지난 지문 복습: 맞힌 개수만큼 XP
    const addRecallXp = useCallback((correct) => {
        if (!correct) return;
        setStats((p) => { const next = { ...p, xp: p.xp + correct }; saveStats(next); return next; });
        flash(`기억해 냈어! +${correct} XP`);
    }, [flash]);

    const lvlTitle = levelInfo(stats.xp).title;

    const navItems = [
        { id: 'news', Icon: BookOpen, label: '뉴스' },
        { id: 'dashboard', Icon: BarChart2, label: '성장' },
    ];

    return (
        <div className="min-h-screen bg-background text-foreground">
            <Toast message={toast.msg} show={toast.show} />

            <nav className="
        fixed z-40
        bottom-0 left-0 right-0 h-14
        md:top-0 md:bottom-0 md:right-auto md:w-52 md:h-screen
        bg-card/95 backdrop-blur-md
        border-t border-border md:border-t-0 md:border-r
        flex md:flex-col items-center justify-around md:justify-start md:pt-5 md:px-3 md:gap-1
      " role="navigation" aria-label="메인 내비게이션">
                {/* 데스크톱 브랜드 */}
                <div className="hidden md:flex items-center gap-2.5 w-full px-1 mb-6">
                    <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-primary text-primary-foreground font-black text-[15px] shrink-0">J</span>
                    <div className="min-w-0">
                        <p className="text-[13px] font-extrabold text-card-foreground leading-none tracking-tight">Junior Insight</p>
                        <p className="text-[11px] font-medium text-muted-foreground leading-none mt-0.5">문해력 성장소</p>
                    </div>
                </div>
                {navItems.map(({ id, Icon, label }) => {
                    const active = tab === id || (id === 'news' && tab === 'write');
                    return (
                        <button key={id} onClick={() => goTab(id)}
                            className={`
                flex flex-col md:flex-row items-center justify-center md:justify-start
                gap-0.5 md:gap-3 rounded-lg cursor-pointer
                w-14 h-11 md:w-full md:h-10 md:px-3
                transition-colors duration-200
                ${active ? 'bg-primary/12 text-primary' : 'text-muted-foreground hover:text-foreground hover:bg-accent/30'}
              `}
                            aria-label={label} aria-current={active ? 'page' : undefined}
                        >
                            <Icon size={20} strokeWidth={active ? 2.4 : 1.8} aria-hidden="true" />
                            <span className="text-[11.5px] md:text-[14px] font-medium leading-none">{label}</span>
                        </button>
                    );
                })}
            </nav>

            <main className="
        pb-20 md:pb-8 md:ml-52
        px-4 pt-4 sm:px-6 sm:pt-6 md:px-8 md:pt-8
        transition-all duration-300
      ">

                {tab === 'news' && (
                    <NewsFeed
                        news={news}
                        weather={weather}
                        loading={newsLoading}
                        error={newsError}
                        staleDate={staleDate}
                        entries={entries}
                        archive={dbLoading ? [] : archive}
                        onMission={startMission}
                        onReviewed={addRecallXp}
                    />
                )}
                {tab === 'write' && selected && (
                    <WriteView
                        news={selected}
                        form={form}
                        setForm={setForm}
                        recall={recall}
                        onRecallDone={(r) => { setRecall(r); addRecallXp(r.correct); }}
                        submit={submit}
                        coach={coach}
                        coaching={coaching}
                        coachReaction={coachReaction}
                        followupReacting={followupReacting}
                        onFollowupReply={onFollowupReply}
                        guide={guide}
                        guiding={guiding}
                        onGuide={onGuide}
                        attempts={entries.find(e => e.newsId === selected.id)?.history?.length ?? 0}
                        onRedo={redoMission}
                        onDone={finishMission}
                        onSparComplete={onSparComplete}
                        goBack={() => goTab('news')}
                        isDone={entries.some(e => e.newsId === selected.id)}
                    />
                )}
                {tab === 'dashboard' && (
                    <Dashboard stats={stats} entries={entries} lvlTitle={lvlTitle} />
                )}
            </main>
        </div>
    );
}

/* ============================================
   NEWS FEED
   ============================================ */
function NewsFeed({ news, weather, loading, error, staleDate, entries, archive, onMission, onReviewed }) {
    const today = kstDateStr();
    const todayKr = new Date().toLocaleDateString('ko-KR');
    // 오늘 완료한 모든 entries
    const todayEntries = entries.filter(e => e.date === todayKr);
    // 카드 완료 표시: 오늘 날짜 + newsId 매칭
    // 지난 콘텐츠를 보여 줄 때는 날짜와 무관하게 이미 한 미션이면 완료로 표시
    const doneIds = new Set((staleDate ? entries : todayEntries).map(e => e.newsId));
    // 지금 화면에 없는 지난 지문
    const past = archive.filter(a => a.date < today && !news.some(n => n.id === a.id));   // 미리 만든 내일 지문 제외
    // 배너 완료 여부: 오늘 완료한 항목이 1개라도 있으면 true (놓친 지문을 뒤늦게 한 것은 제외)
    const isTodayDone = todayEntries.some(e => !past.some(a => a.id === e.newsId));

    // 트랙 분리 — 오늘의 지문(교과/일반상식) vs 뉴스
    const lessons = news.filter(n => n.type === 'lesson');
    const newsItems = news.filter(n => n.type !== 'lesson');
    const lesson = lessons.find(n => n.subject) || lessons[0] || null;
    const weekdayKor = ['일', '월', '화', '수', '목', '금', '토'][(staleDate ? new Date(`${staleDate}T00:00:00`) : new Date()).getDay()];

    // 둘 다 있을 때만 토글 노출. 한쪽만 있으면 그쪽으로 고정.
    const [track, setTrack] = useState('lesson');   // 'lesson' | 'news'
    const effectiveTrack = lessons.length === 0 ? 'news'
        : newsItems.length === 0 ? 'lesson'
        : track;
    const showToggle = lessons.length > 0 && newsItems.length > 0;
    const shown = effectiveTrack === 'lesson' ? lessons : newsItems;
    const heroTitle = `${staleDate ? '지난' : '오늘의'} ${effectiveTrack === 'lesson' ? '학습' : '뉴스'}`;
    const [, staleMonth, staleDay] = (staleDate || '').split('-').map(Number);

    return (
        <div className="animate-fade-in space-y-4">
            {/* 날씨 배너 — 학습 아님, 상단 알림 전용 */}
            {weather && (
                <div className="flex items-center gap-2.5 bg-card border border-border rounded-xl px-4 py-2.5 text-[15px]" role="status" aria-live="polite">
                    <span className="text-lg shrink-0" aria-hidden="true">{weather.emoji}</span>
                    <span className="font-bold text-card-foreground shrink-0">오늘의 날씨</span>
                    <span className="text-muted-foreground truncate">· {weather.summary}</span>
                </div>
            )}

            {!loading && <ReviewCard entries={entries} onReviewed={onReviewed} />}

            {/* 페이지 타이틀 */}
            <div className="flex items-end justify-between pb-2 border-b border-border">
                <div>
                    <p className="text-[12px] font-bold text-muted-foreground uppercase tracking-widest mb-1">
                        {weekdayKor}요일{effectiveTrack === 'lesson' && lesson?.subject ? ` · ${lesson.subject}` : ''}
                    </p>
                    <h2 className="text-[22px] sm:text-2xl font-extrabold tracking-tight text-foreground">{heroTitle}</h2>
                </div>
                {isTodayDone && (
                    <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-secondary pb-0.5">
                        <CheckCircle size={14} aria-hidden="true" /> 오늘 완료
                    </span>
                )}
            </div>

            {/* 트랙 토글 — 오늘의 지문 / 뉴스 (둘 다 있을 때만) */}
            {showToggle && (
                <div className="inline-flex p-1 rounded-lg bg-accent/40 border border-border gap-1" role="tablist" aria-label="콘텐츠 트랙">
                    {[
                        ['lesson', '오늘의 지문', lessons.length],
                        ['news', '뉴스', newsItems.length],
                    ].map(([key, label, count]) => (
                        <button
                            key={key}
                            type="button"
                            role="tab"
                            aria-selected={effectiveTrack === key}
                            onClick={() => setTrack(key)}
                            className={`px-3.5 py-1.5 rounded-md text-[14px] font-bold tracking-tight transition-colors duration-200 cursor-pointer
                                ${effectiveTrack === key
                                    ? 'bg-card text-foreground shadow-sm border border-border'
                                    : 'text-muted-foreground hover:text-foreground'}`}
                        >
                            {label} <span className="tabular-nums opacity-70">{count}</span>
                        </button>
                    ))}
                </div>
            )}

            {/* Loading */}
            {loading && (
                <div className="space-y-3">
                    {[1, 2, 3].map(i => (
                        <div key={i} className="bg-card border border-border p-4 rounded-lg animate-pulse">
                            <div className="h-3 bg-accent/40 rounded w-20 mb-3" />
                            <div className="h-5 bg-accent/40 rounded w-3/4 mb-2" />
                            <div className="h-8 bg-accent/20 rounded w-24 mt-3" />
                        </div>
                    ))}
                </div>
            )}

            {/* Error */}
            {error && (
                <div className="bg-destructive/10 border border-destructive/30 text-destructive p-4 rounded-lg text-[15px]">
                    뉴스를 불러오지 못했습니다: {error}
                </div>
            )}

            {/* 오늘 콘텐츠가 아직 없어 지난 콘텐츠로 대체 중 */}
            {staleDate && (
                <p className="bg-accent/40 border border-border text-foreground px-4 py-3 rounded-lg text-[15px]" role="status">
                    오늘 지문은 아직 준비 중이야. 그동안 {staleMonth}월 {staleDay}일 지문을 읽어 봐.
                </p>
            )}

            {/* Cards */}
            {!loading && (
            <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
            {shown.map((n, i) => {
                const done = doneIds.has(n.id);
                return (
                    <article key={n.id}
                        className={`bg-card border rounded-lg p-4 sm:p-5 animate-slide-up transition-colors duration-200 flex flex-col
                            ${done ? 'border-secondary/40 bg-secondary/5' : 'border-border hover:border-primary/30'}`}
                        style={{ animationDelay: `${i * 60}ms` }}
                    >
                        {/* 상단: 뱃지 + 완료표시 */}
                        <div className="flex flex-wrap items-center gap-2 mb-2">
                            {n.subject ? <SubjectBadge subject={n.subject} /> : <Badge category={n.category} />}
                            {done && (
                                <span className="ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[13px] font-semibold bg-secondary/15 text-secondary border border-secondary/30">
                                    <CheckCircle size={11} aria-hidden="true" /> 완료
                                </span>
                            )}
                        </div>

                        {/* 제목 → 클릭 시 상세(요약+미션) 화면으로 이동 */}
                        <button
                            onClick={() => onMission(n)}
                            className="block w-full text-left text-[17px] sm:text-[18px] font-bold text-card-foreground leading-snug tracking-tight hover:text-primary transition-colors duration-200 mb-3 cursor-pointer flex-1"
                            aria-label={`${n.title} 읽기 및 미션`}
                        >
                            {n.title}
                        </button>

                        {/* 하단: 출처 */}
                        <div className="flex items-center justify-between mt-auto">
                            <span className="text-[13px] text-muted-foreground">
                                {n.source}{n.country ? ` · ${n.country}` : ''}
                            </span>
                            <span className="text-[13px] text-primary/70 font-medium flex items-center gap-1">
                                <PenTool size={11} aria-hidden="true" />
                                {done ? '수정하기' : '미션하기'}
                            </span>
                        </div>
                    </article>
                );
            })}
            </div>
            )}

            {!loading && <MissedLessons past={past} entries={entries} onMission={onMission} />}
        </div>
    );
}

/** 피드 하단: 아직 하지 않은 지난 지문. 고르면 오늘 지문과 똑같이 읽기·떠올리기·미션을 한다. */
function MissedLessons({ past, entries, onMission }) {
    const [count, setCount] = useState(5);
    const [opening, setOpening] = useState(null);   // 불러오는 중인 지문 id
    const [failed, setFailed] = useState(false);
    const missed = useMemo(() => {
        const done = new Set(entries.map(e => e.newsId));
        return past.filter(a => !done.has(a.id));
    }, [past, entries]);
    if (missed.length === 0) return null;

    const open = async (item) => {
        setOpening(item.id);
        setFailed(false);
        const article = await fetchArchived(item);
        setOpening(null);
        if (article) onMission(article);
        else setFailed(true);
    };
    return (
        <section className="pt-4" aria-labelledby="missed-title">
            <h2 id="missed-title" className="text-[18px] font-extrabold tracking-tight text-foreground mb-3">놓친 지문</h2>
            {failed && (
                <p className="bg-destructive/10 border border-destructive/30 text-destructive p-3 rounded-lg text-[15px] mb-3" role="alert">
                    지문을 불러오지 못했어. 잠시 후 다시 눌러 줘.
                </p>
            )}
            <ul className="bg-card border border-border rounded-lg divide-y divide-border">
                {missed.slice(0, count).map((a) => {
                    const [, m, d] = a.date.split('-').map(Number);
                    return (
                        <li key={a.id}>
                            <button type="button" onClick={() => open(a)} disabled={opening !== null}
                                className="w-full text-left px-4 py-3 min-h-[48px] cursor-pointer hover:bg-accent/30 transition-colors duration-200 disabled:opacity-60">
                                <span className="block text-[13px] text-muted-foreground tabular-nums">
                                    {m}월 {d}일{a.subject ? ` · ${a.subject}` : ''}{opening === a.id ? ' · 여는 중' : ''}
                                </span>
                                <span className="block text-[16px] font-bold text-card-foreground leading-snug">{a.title}</span>
                            </button>
                        </li>
                    );
                })}
            </ul>
            {missed.length > count && (
                <button type="button" onClick={() => setCount(count + 10)}
                    className="mt-3 w-full sm:w-auto px-4 py-2.5 rounded-lg border border-border bg-card font-bold text-[15px] text-foreground hover:border-primary/40 cursor-pointer min-h-[44px]">
                    더 보기
                </button>
            )}
        </section>
    );
}

/* ============================================
   WRITE (MISSION) VIEW
   3개 미션 모두 필수 입력, 6개 뉴스 중 1개 완료 = 오늘 미션 완료
   ============================================ */
/* ── 떠올리기(인출 연습) ──────────────────────────────────────
   읽은 직후 지문을 덮고 3문제, 이후 1·3·7·21일 뒤에 같은 문제로 복습한다.
   문제는 지문과 함께 미리 만들어져 있어 AI 호출이 없다. */
function RecallQuiz({ quiz, oneLine, onDone, doneLabel }) {
    const questions = useMemo(() => quiz.map((q) => ({ ...q, options: shuffleArr([q.answer, ...q.wrong]) })), [quiz]);
    const [qi, setQi] = useState(0);
    const [picked, setPicked] = useState(null);
    const [correct, setCorrect] = useState(0);
    const [missed, setMissed] = useState([]);
    const finished = qi >= questions.length;
    const q = questions[qi];

    if (finished) {
        return (
            <div className="space-y-3">
                <p className="text-[17px] font-bold text-foreground">{questions.length}문제 중 {correct}개를 기억했어.</p>
                {oneLine && (
                    <div className="bg-accent/40 border border-border rounded-lg p-3">
                        <p className="text-[13px] font-bold text-primary mb-1">이것만은 기억하자</p>
                        <p className="text-[16px] text-foreground leading-relaxed">{oneLine}</p>
                    </div>
                )}
                <button type="button" onClick={() => onDone({ correct, total: questions.length, missed })}
                    className="w-full py-3 rounded-lg font-bold text-[16px] bg-primary text-primary-foreground hover:opacity-90 cursor-pointer press min-h-[48px]">
                    {doneLabel}
                </button>
            </div>
        );
    }
    return (
        <div className="space-y-3">
            <p className="text-[13px] text-muted-foreground tabular-nums">{qi + 1} / {questions.length}</p>
            <p className="text-[17px] font-bold text-foreground leading-snug">{q.question}</p>
            <div className="space-y-2">
                {q.options.map((o) => {
                    const state = picked === null ? 'idle' : o === q.answer ? 'correct' : o === picked ? 'wrong' : 'dim';
                    return (
                        <button key={o} type="button" disabled={picked !== null}
                            onClick={() => { setPicked(o); if (o === q.answer) setCorrect((c) => c + 1); else setMissed((m) => [...m, { question: q.question, answer: q.answer, picked: o }]); }}
                            className={`w-full text-left p-3 rounded-lg border text-[15px] font-medium min-h-[48px] transition-colors
                                ${state === 'idle' ? 'bg-card border-border text-foreground hover:border-primary/40 cursor-pointer'
                                    : state === 'correct' ? 'bg-primary/12 border-primary text-foreground font-bold'
                                    : state === 'wrong' ? 'bg-destructive/10 border-destructive text-foreground'
                                    : 'bg-card border-border text-muted-foreground'}`}>
                            {o}
                        </button>
                    );
                })}
            </div>
            {picked !== null && (
                <>
                    <p className="text-[15px] text-foreground leading-relaxed" role="status">
                        <span className="font-bold">{picked === q.answer ? '맞았어.' : `정답은 "${q.answer}".`}</span> {q.why}
                    </p>
                    <button type="button" onClick={() => { setQi(qi + 1); setPicked(null); }}
                        className="w-full py-2.5 rounded-lg font-bold text-[15px] bg-primary text-primary-foreground hover:opacity-90 cursor-pointer press min-h-[44px]">
                        {qi + 1 >= questions.length ? '결과 보기' : '다음 문제'}
                    </button>
                </>
            )}
        </div>
    );
}

const RECALL_KEY = 'ji_recall_review_v1';
const RECALL_DAYS = [1, 3, 7, 21];
const kstDay = (ms) => Math.floor((ms + 9 * 3600 * 1000) / 86400000);
/** 복습할 때가 된 지난 지문 중 가장 많이 밀린 1편 */
function dueRecall(entries, review) {
    const today = kstDay(Date.now());
    let best = null, bestLate = -1;
    entries.forEach((e) => {
        const readAt = e.history?.[0]?.at;
        if (!readAt || !e.source?.recallQuiz?.length) return;
        const r = review[e.newsId] || { step: 0, last: readAt };
        if (r.step >= RECALL_DAYS.length) return;   // 복습 완료
        const late = today - kstDay(r.last) - RECALL_DAYS[r.step];
        if (late > bestLate) { bestLate = late; best = e; }
    });
    return best;
}
/** 피드 상단: 지난 지문 복습 카드(하루에 밀린 것부터 1편씩) */
function ReviewCard({ entries, onReviewed }) {
    const [review, setReview] = useState(() => { try { return JSON.parse(localStorage.getItem(RECALL_KEY)) || {}; } catch { return {}; } });
    const [open, setOpen] = useState(false);
    const entry = useMemo(() => {
        const doneToday = Object.values(review).some((r) => kstDay(r.last) === kstDay(Date.now()));
        return doneToday ? null : dueRecall(entries, review);
    }, [entries, review]);
    if (!entry) return null;

    const finish = ({ correct, total }) => {
        const step = review[entry.newsId]?.step || 0;
        // 다 맞히면 다음 간격으로, 하나라도 틀리면 1일 뒤부터 다시
        const next = { ...review, [entry.newsId]: { step: correct === total ? step + 1 : 0, last: Date.now() } };
        try { localStorage.setItem(RECALL_KEY, JSON.stringify(next)); } catch { /* 무시 */ }
        setReview(next);
        setOpen(false);
        onReviewed?.(correct);
    };
    return (
        <section className="bg-card border border-border rounded-xl p-4" aria-label="지난 지문 복습">
            <p className="text-[13px] font-bold text-primary mb-1">기억나?</p>
            <p className="text-[16px] font-bold text-foreground leading-snug mb-3">{entry.newsTitle}</p>
            {open
                ? <RecallQuiz key={entry.newsId} quiz={entry.source.recallQuiz} oneLine={entry.source.oneLine} onDone={finish} doneLabel="복습 끝내기" />
                : (
                    <button type="button" onClick={() => setOpen(true)}
                        className="w-full sm:w-auto px-4 py-2.5 rounded-lg font-bold text-[15px] bg-primary text-primary-foreground hover:opacity-90 cursor-pointer press min-h-[44px]">
                        안 보고 떠올려 보기
                    </button>
                )}
        </section>
    );
}

/* AI 스파링: 다른 생각 만나기 → 상대 말 정리 + 지금 내 생각 → 생각의 움직임 판정. 자체 상태 관리 */
const SPAR_MOVES = {
    fair_summary: { label: '상대 말을 정확히 이해함', xp: 2 },
    evidence: { label: '지문에서 근거를 찾음', xp: 1 },
    concede: { label: '맞는 점을 인정함', xp: 2 },
    condition: { label: '어떤 경우에 맞는지 나눔', xp: 2 },
    revise: { label: '근거를 대고 생각을 고침', xp: 4 },
};
function MoveTags({ moves }) {
    const known = (moves || []).filter((m) => SPAR_MOVES[m]);
    if (known.length === 0) return null;
    return (
        <div className="flex flex-wrap gap-1.5">
            {known.map((m) => (
                <span key={m} className="text-[13px] font-semibold px-2 py-1 rounded-md bg-primary/10 border border-primary/30 text-foreground">{SPAR_MOVES[m].label}</span>
            ))}
        </div>
    );
}
function SparPanel({ news, form, onComplete }) {
    const [phase, setPhase] = useState('idle');   // idle | challenge | done
    const [loading, setLoading] = useState(false);
    const [aiRebuttal, setAiRebuttal] = useState('');
    const [kidSummary, setKidSummary] = useState('');
    const [kidText, setKidText] = useState('');
    const [verdict, setVerdict] = useState(null);  // { moves, reply }
    const [unavailable, setUnavailable] = useState(false);

    const base = {
        articleTitle: news.title, summaryKor: news.summary_kor, detail: news.detail,
        claim: news.argument?.claim || '', choiceLabel: news.opinionOptions?.[form.choice] || '', reason: form.reason,
    };
    const startSpar = async () => {
        setLoading(true);
        const r = await timedPost('/api/spar', { ...base, action: 'challenge' });
        setLoading(false);
        if (r && r.rebuttal) { setAiRebuttal(r.rebuttal); setPhase('challenge'); }
        else setUnavailable(true);   // 키 미등록/실패 → 스파링 숨김
    };
    const ready = kidSummary.trim() && kidText.trim();
    const send = async () => {
        if (!ready) return;
        setLoading(true);
        const r = await timedPost('/api/spar', { ...base, action: 'judge', aiRebuttal, kidSummary, kidRebuttal: kidText });
        setLoading(false);
        const v = r && Array.isArray(r.moves) ? { moves: r.moves, reply: r.reply } : { moves: [], reply: '끝까지 생각해 본 것만으로 충분해. 지금은 판정을 불러오지 못했어.' };
        setVerdict(v); setPhase('done');
        onComplete?.({ aiChallenge: aiRebuttal, kidSummary: kidSummary.trim(), kidRebuttal: kidText.trim(), verdict: v });
    };

    if (unavailable) return null;

    if (phase === 'idle') {
        return (
            <button type="button" onClick={startSpar} disabled={loading}
                className="w-full py-3 rounded-lg font-bold text-[16px] border border-primary/40 text-primary bg-primary/5 hover:bg-primary/10 cursor-pointer press min-h-[48px] disabled:opacity-60 disabled:cursor-wait">
                {loading ? '코치가 다른 생각을 준비하는 중…' : '스파링: 나와 다른 생각 만나기'}
            </button>
        );
    }
    const inputCls = 'w-full p-3 rounded-md border border-input bg-background text-[15px] leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary resize-none';
    return (
        <div className="bg-card border border-border rounded-xl p-4 space-y-3 animate-slide-up">
            <div>
                <p className="text-[14px] font-bold text-foreground">코치의 다른 생각</p>
                <p className="text-[15px] text-foreground mt-1 leading-relaxed">{aiRebuttal}</p>
            </div>
            {phase === 'challenge' && (
                <>
                    <label className="block">
                        <span className="block text-[14px] font-semibold text-foreground mb-1.5">코치 말을 네 말로 정리하면?</span>
                        <textarea rows={2} value={kidSummary} onChange={(e) => setKidSummary(e.target.value)} placeholder="코치는 ~라고 생각한다" className={inputCls} />
                    </label>
                    <label className="block">
                        <span className="block text-[14px] font-semibold text-foreground mb-1.5">듣고 나니 지금 네 생각은?</span>
                        <textarea rows={3} value={kidText} onChange={(e) => setKidText(e.target.value)} placeholder="그대로여도 좋고, 바뀌어도 좋아. 지문에서 이유를 찾아 봐." className={inputCls} />
                    </label>
                    <button type="button" onClick={send} disabled={loading || !ready}
                        className="w-full py-2.5 rounded-lg font-bold text-[15px] bg-primary text-primary-foreground hover:opacity-90 cursor-pointer press min-h-[44px] disabled:opacity-50 disabled:cursor-not-allowed">
                        {loading ? '코치가 읽는 중…' : '내 생각 보내기'}
                    </button>
                </>
            )}
            {phase === 'done' && verdict && (
                <div className="rounded-lg p-3 bg-accent/40 border border-border space-y-2">
                    <MoveTags moves={verdict.moves} />
                    <p className="text-[15px] text-foreground leading-relaxed">{verdict.reply}</p>
                </div>
            )}
        </div>
    );
}

function WriteView({ news, form, setForm, recall, onRecallDone, submit, coach, coaching, coachReaction, followupReacting, onFollowupReply, guide, guiding, onGuide, attempts, onRedo, onDone, onSparComplete, goBack, isDone }) {
    const isLesson = news.type === 'lesson';
    const textNoun = isLesson ? '지문' : '기사';
    const claim = news.argument?.claim;
    const clearForm = () => setForm({ summary: '', choice: null, reason: '', word: '' });
    const [followupText, setFollowupText] = useState('');
    useEffect(() => { if (!coach) setFollowupText(''); }, [coach]);
    // 읽기 → 지문 덮고 떠올리기 → 미션(요약·주장·스파링). 떠올리기를 마쳐야 미션이 열린다.
    const [recalling, setRecalling] = useState(false);
    const needsRecall = news.recallQuiz?.length > 0 && !recall && !isDone;
    if (needsRecall && recalling) {
        return (
            <div className="animate-slide-right pb-20 md:pb-0 max-w-xl">
                <button onClick={() => setRecalling(false)}
                    className="flex items-center gap-1 text-[15px] font-medium text-muted-foreground hover:text-foreground transition-colors duration-200 mb-4 cursor-pointer h-11">
                    <ArrowLeft size={15} aria-hidden="true" /> 지문 다시 읽기
                </button>
                <div className="bg-card border border-border rounded-xl p-5">
                    <h2 className="text-[20px] font-extrabold tracking-tight text-foreground mb-4">지문을 덮고 떠올려 보자</h2>
                    <RecallQuiz quiz={news.recallQuiz} oneLine={news.oneLine} doneLabel="미션 하러 가기"
                        onDone={(r) => { onRecallDone(r); window.scrollTo({ top: 0 }); }} />
                </div>
            </div>
        );
    }
    return (
        <div className="animate-slide-right pb-20 md:pb-0">
            {/* 뒤로가기 */}
            <button onClick={goBack}
                className="flex items-center gap-1 text-[15px] font-medium text-muted-foreground hover:text-foreground transition-colors duration-200 mb-4 cursor-pointer h-11"
                aria-label="뉴스 목록으로 돌아가기">
                <ArrowLeft size={15} aria-hidden="true" /> 뉴스 목록으로
            </button>

            {/* ── 2분할 레이아웃: 모바일=세로, md 이상=좌우 ── */}
            <div className="flex flex-col md:flex-row gap-4 items-start">

                {/* ══ 좌측: 기사 요약 영역 ══ */}
                <div className="w-full md:w-[46%] md:sticky md:top-6 md:max-h-[calc(100vh-3rem)] md:overflow-y-auto flex-shrink-0">
                    <div className="bg-card border border-border rounded-xl p-5">
                        {/* 뱃지 + 국가 */}
                        <div className="flex flex-wrap items-center gap-2 mb-3">
                            {news.subject ? <SubjectBadge subject={news.subject} /> : <Badge category={news.category} />}
                            {news.country && (
                                <span className="text-[13px] text-muted-foreground">· {news.country}</span>
                            )}
                        </div>

                        {/* 성취 단원 (lesson 전용) */}
                        {news.unit && (
                            <p className="text-[13px] text-muted-foreground mb-2 flex items-start gap-1">
                                <Target size={12} aria-hidden="true" className="shrink-0 mt-0.5 text-primary/70" />
                                <span>성취 단원 · {news.unit}</span>
                            </p>
                        )}

                        {/* 제목 */}
                        <p className="text-[17px] font-bold text-card-foreground leading-snug tracking-tight mb-4">
                            {news.title}
                        </p>

                        {/* 요약 본문 */}
                        {news.summary_kor ? (
                            <div className="mb-4">
                                <p className="text-[13px] font-bold text-primary mb-2 uppercase tracking-wider flex items-center gap-1">
                                    <BookOpen size={11} aria-hidden="true" /> {isLesson ? '지문 읽기' : '기사 요약'}
                                </p>
                                <HanjaPassage summaryKor={news.summary_kor} terms={news.hanjaTerms} />
                            </div>
                        ) : (
                            news.detail && news.detail !== news.title && (
                                <p className="text-[16px] text-muted-foreground leading-[1.9] mb-4 tracking-tight">
                                    {news.detail}
                                </p>
                            )
                        )}

                        {/* 키워드 */}
                        {news.keywords?.length > 0 && (
                            <div className="flex flex-wrap gap-1 mb-4">
                                <span className="text-[11.5px] text-muted-foreground font-medium self-center mr-0.5">핵심어:</span>
                                {news.keywords.map((kw, ki) => (
                                    <span key={ki} className="text-[11.5px] px-2 py-0.5 rounded-full bg-primary/10 text-primary font-semibold border border-primary/20">
                                        #{kw}
                                    </span>
                                ))}
                            </div>
                        )}

                        {/* 한자어 풀이 (lesson 전용) */}
                        {news.hanjaTerms?.length > 0 && (
                            <div className="mb-4 bg-accent/40 border border-border rounded-lg p-3">
                                <p className="text-[13px] font-bold text-primary mb-2 uppercase tracking-wider flex items-center gap-1">
                                    <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-primary text-white text-[11.5px] font-black not-italic">漢</span>
                                    한자어 풀이
                                </p>
                                <div className="space-y-2">
                                    {news.hanjaTerms.map((h, hi) => (
                                        <div key={hi} className="text-[14.5px] leading-relaxed">
                                            <span className="font-bold text-card-foreground">{h.word}</span>
                                            {h.hanja && (
                                                <span className="ml-1 px-1.5 py-px rounded border border-primary/25 bg-card text-primary font-bold text-[14px]">{h.hanja}</span>
                                            )}
                                            {h.gloss && <span className="block text-muted-foreground text-[13px] mt-0.5">{h.gloss}</span>}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* 원문 링크 — 교과 콘텐츠(lesson)는 원문 없음 */}
                        {news.url && news.type !== 'lesson' && (
                            <a href={news.url} target="_blank" rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[14px] text-primary hover:underline font-medium">
                                <ExternalLink size={11} aria-hidden="true" /> 원문 읽기
                            </a>
                        )}
                    </div>
                </div>

                {/* ══ 우측: 미션 입력 영역 ══ */}
                {needsRecall ? (
                    <div className="w-full md:flex-1 bg-card border border-border rounded-xl p-5">
                        <p className="text-[17px] font-bold text-foreground mb-1">다 읽었으면 지문을 덮고 세 문제</p>
                        <p className="text-[15px] text-muted-foreground leading-relaxed mb-4">떠올려 본 내용이 훨씬 오래 남아. 끝나면 미션이 열려.</p>
                        <button type="button" onClick={() => { setRecalling(true); window.scrollTo({ top: 0 }); }}
                            className="w-full py-3 rounded-lg font-bold text-[16px] bg-primary text-primary-foreground hover:opacity-90 cursor-pointer press min-h-[48px]">
                            다 읽었어
                        </button>
                    </div>
                ) : (
                <div className="w-full md:flex-1 space-y-3">
                    {/* 미션 1: 한 문장 요약 */}
                    <div className="bg-card border border-border rounded-lg p-4">
                        <div className="flex items-center gap-2.5 mb-3">
                            <span className="w-7 h-7 rounded-md bg-primary flex items-center justify-center shrink-0">
                                <Brain size={13} className="text-white" aria-hidden="true" />
                            </span>
                            <p className="font-bold text-[15px] text-card-foreground tracking-tight flex-1">미션 1 · 한 문장 요약</p>
                            {form.summary.trim() && <CheckCircle size={16} className="text-primary shrink-0" />}
                        </div>
                        <p className="text-[14px] font-semibold text-foreground mb-2">{isLesson ? '이 지문의 핵심은?' : '이 기사의 핵심 내용은?'} <span className="text-destructive">*</span></p>
                        <textarea rows={3}
                            className="w-full p-3 rounded-md border border-input bg-background text-[15px] leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent resize-none"
                            placeholder={`${textNoun}의 핵심을 한 문장으로 줄여보세요.`}
                            value={form.summary}
                            onChange={(e) => setForm({ ...form, summary: e.target.value })}
                        />
                    </div>

                    {/* 미션 2: 나의 의견 */}
                    <div className="bg-card border border-border rounded-lg p-4">
                        <div className="flex items-center gap-2.5 mb-3">
                            <span className="w-7 h-7 rounded-md bg-primary flex items-center justify-center shrink-0">
                                <PenTool size={13} className="text-white" aria-hidden="true" />
                            </span>
                            <p className="font-bold text-[15px] text-card-foreground tracking-tight flex-1">미션 2 · {isLesson ? '나의 주장' : '나의 의견'}</p>
                            {form.choice !== null && form.reason.trim() && <CheckCircle size={16} className="text-primary shrink-0" />}
                        </div>
                        <p className="text-[14px] font-semibold text-foreground mb-2">{claim || (isLesson ? '이 지문을 읽고, 네 생각에 가장 가까운 건?' : '이 기사에 대해 어떻게 생각하나요?')} <span className="text-destructive">*</span></p>
                        <div className="space-y-1.5 mb-3" role="radiogroup" aria-label="의견 선택">
                            {news.opinionOptions.map((opt, i) => {
                                const on = form.choice === i;
                                return (
                                    <button key={i} type="button" role="radio" aria-checked={on}
                                        onClick={() => setForm({ ...form, choice: i })}
                                        className={`w-full text-left p-2.5 rounded-md border-2 text-[14px] font-medium flex items-center justify-between cursor-pointer transition-all duration-200 min-h-[40px] tracking-tight
                                            ${on ? 'border-primary bg-primary/8 text-foreground' : 'border-border text-muted-foreground hover:border-ring hover:bg-accent/30'}`}>
                                        <span>{opt}</span>
                                        {on && <CheckCircle size={14} className="text-primary shrink-0 ml-2" aria-hidden="true" />}
                                    </button>
                                );
                            })}
                        </div>
                        <p className="text-[14px] font-semibold text-foreground mb-2">{isLesson ? '왜 그렇게 생각해? (근거)' : '그 의견을 선택한 이유는?'} <span className="text-destructive">*</span></p>
                        <textarea
                            rows={3}
                            className="w-full p-3 rounded-md border border-input bg-background text-[15px] tracking-tight text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent resize-none leading-relaxed"
                            placeholder={isLesson ? '지문에서 근거를 찾아 적어줘' : '이유를 자세히 적어주세요'}
                            value={form.reason}
                            onChange={(e) => setForm({ ...form, reason: e.target.value })}
                        />
                    </div>

                    {/* 미션 3: 핵심 단어 */}
                    <div className="bg-card border border-border rounded-lg p-4">
                        <div className="flex items-center gap-2.5 mb-3">
                            <span className="w-7 h-7 rounded-md bg-primary flex items-center justify-center shrink-0">
                                <Highlighter size={13} className="text-white" aria-hidden="true" />
                            </span>
                            <p className="font-bold text-[15px] text-card-foreground tracking-tight flex-1">미션 3 · 핵심 단어</p>
                            {form.word.trim() && <CheckCircle size={16} className="text-primary shrink-0" />}
                        </div>
                        <p className="text-[14px] font-semibold text-foreground mb-2">{isLesson ? '가장 중요한 단어는?' : '이 기사에서 가장 중요한 단어는?'} <span className="text-destructive">*</span></p>
                        <input type="text"
                            className="w-full p-3 rounded-md border border-input bg-background text-[15px] tracking-tight text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
                            placeholder="핵심 단어를 하나 적어주세요"
                            value={form.word}
                            onChange={(e) => setForm({ ...form, word: e.target.value })}
                        />
                    </div>

                    {/* 코치 피드백 (제출 후 등장) */}
                    {coach ? (
                        <div className="space-y-3 animate-slide-up">
                            <div className="bg-accent/40 border border-border rounded-xl p-4 flex gap-3">
                                <img src={`${import.meta.env.BASE_URL}avatar.png`} alt="코치" className="w-9 h-9 rounded-full shrink-0 object-cover bg-accent" />
                                <div className="min-w-0 w-full">
                                    <p className="text-[15px] font-bold text-foreground">🤖 코치 형</p>
                                    {coach.feedback && <p className="text-[15px] text-foreground mt-1 leading-relaxed">{coach.feedback}</p>}
                                    {coach.scores && (
                                        <div className="flex gap-2 mt-3">
                                            {[['요약 명료성', coach.scores.clarity], ['근거 구체성', coach.scores.evidence], ['어휘 정확성', coach.scores.vocab]].map(([lbl, val]) => (
                                                <div key={lbl} className="flex-1 bg-card border border-border rounded-lg py-2 px-1 text-center">
                                                    <p className="text-[19px] font-extrabold text-card-foreground tabular-nums leading-none">{val}<span className="text-[13px] text-muted-foreground font-semibold">/5</span></p>
                                                    <p className="text-[11px] text-muted-foreground font-semibold mt-1 tracking-tight">{lbl}</p>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                    {/* followup 질문 + 답장 UI */}
                                    {coach.followup && (
                                        <div className="mt-3 space-y-2">
                                            <p className="text-[15px] text-primary font-medium leading-relaxed">💬 {coach.followup}</p>
                                            {!coachReaction ? (
                                                <>
                                                    <textarea
                                                        rows={2}
                                                        value={followupText}
                                                        onChange={(e) => setFollowupText(e.target.value)}
                                                        placeholder="코치 질문에 답해봐…"
                                                        className="w-full p-3 rounded-md border border-input bg-background text-[15px] leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary resize-none"
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={() => onFollowupReply(followupText, coach.followup)}
                                                        disabled={followupReacting || !followupText.trim()}
                                                        className="w-full py-2.5 rounded-lg font-bold text-[15px] bg-primary text-primary-foreground hover:opacity-90 cursor-pointer press min-h-[44px] disabled:opacity-50 disabled:cursor-not-allowed"
                                                    >
                                                        {followupReacting ? '코치가 읽는 중…' : '답하기 →'}
                                                    </button>
                                                </>
                                            ) : (
                                                <div className="flex gap-2 pt-1">
                                                    <span className="w-7 h-7 rounded-full shrink-0 bg-gradient-to-br from-primary to-primary/60 flex items-center justify-center text-[14px]">🤖</span>
                                                    <p className="text-[15px] text-foreground leading-relaxed">{coachReaction}</p>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                            {/* 두 번 이상 시도해도 어려우면 예시 답안(정답지) */}
                            {(() => {
                                const s = coach.scores;
                                const weak = !s || (s.clarity + s.evidence + s.vocab) < 9;
                                if (guide) {
                                    return (
                                        <div className="bg-secondary/10 border border-secondary/30 rounded-xl p-4 space-y-2 animate-slide-up">
                                            <p className="text-[15px] font-bold text-foreground">🔑 이렇게 쓰면 돼</p>
                                            <div className="space-y-1.5 text-[15px] text-foreground leading-relaxed">
                                                <p><span className="font-semibold text-muted-foreground">요약 예시</span> · {guide.summary}</p>
                                                <p><span className="font-semibold text-muted-foreground">주장 예시</span> · {guide.argument}</p>
                                                <p><span className="font-semibold text-muted-foreground">핵심 단어</span> · {guide.word}</p>
                                            </div>
                                            {guide.how && <p className="text-[14px] text-primary leading-relaxed pt-1">💡 {guide.how}</p>}
                                            <p className="text-[13px] text-muted-foreground pt-1">예시를 보고, 네 말로 다시 써보자.</p>
                                        </div>
                                    );
                                }
                                if (attempts >= 2 && weak) {
                                    return (
                                        <button type="button" onClick={onGuide} disabled={guiding}
                                            className="w-full py-3 rounded-lg font-bold text-[15px] border-2 border-secondary/40 bg-secondary/10 text-foreground hover:bg-secondary/20 cursor-pointer press min-h-[48px] disabled:opacity-60">
                                            {guiding ? '예시 답안 준비 중…' : '🔑 이렇게 쓰는 거야 (예시 답안 보기)'}
                                        </button>
                                    );
                                }
                                return null;
                            })()}
                            {/* 스파링 — 의견 미션이 있는 기사에서 코치 확장 */}
                            <SparPanel news={news} form={form} onComplete={onSparComplete} />
                            <div className="flex gap-2">
                                <button type="button" onClick={onRedo}
                                    className="flex-1 py-3 rounded-lg font-bold text-[16px] border border-border bg-card text-muted-foreground hover:bg-accent/30 cursor-pointer press min-h-[48px]">
                                    다시 쓰기 ↻
                                </button>
                                <button type="button" onClick={onDone}
                                    className="flex-[1.4] py-3 rounded-lg font-bold text-[16px] bg-primary text-primary-foreground hover:opacity-90 cursor-pointer press min-h-[48px] flex items-center justify-center gap-2">
                                    <CheckCircle size={16} aria-hidden="true" /> 완료하고 나가기
                                </button>
                            </div>
                        </div>
                    ) : (
                        /* 제출 버튼 (코치 호출 중이면 로딩) — 다시 쓰기 + 제출하기 */
                        <div className="space-y-2">
                            <div className="flex gap-2">
                                <button type="button" onClick={clearForm} disabled={coaching}
                                    className="flex-1 py-3.5 rounded-lg font-bold text-[16px] border border-border bg-card text-muted-foreground hover:bg-accent/30 cursor-pointer press min-h-[52px] disabled:opacity-60">
                                    다시 쓰기
                                </button>
                                <button type="button" onClick={submit} disabled={coaching}
                                    className="flex-[1.6] py-3.5 rounded-lg font-bold tracking-tight transition-opacity duration-200 flex items-center justify-center gap-2 cursor-pointer press min-h-[52px] bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-60 disabled:cursor-wait">
                                    <Save size={17} aria-hidden="true" />
                                    {coaching ? '코치가 읽는 중…' : (isDone ? '수정 저장하기' : '제출하기 →')}
                                </button>
                            </div>
                            {!coaching && (
                                <p className="text-center text-[13px] text-muted-foreground">제출하면 코치가 등장 🤖</p>
                            )}
                        </div>
                    )}
                </div>
                )}

            </div>
        </div>
    );
}

/* ============================================
   DASHBOARD
   ============================================ */
/* 성장 추세 — 완료한 미션들의 코치 점수(명료성·근거·어휘)를 시간순으로 보여줌 */
function GrowthTrend({ entries }) {
    // 코치 점수 있는 항목만, 시간순(오래된→최근). entries는 최신순이라 뒤집는다.
    const scored = useMemo(
        () => entries.filter((e) => e.scoreClarity != null).slice().reverse(),
        [entries],
    );
    // 어휘 누적 — 중복 제거한 수집 단어 수
    const vocabCount = useMemo(() => {
        const set = new Set();
        entries.forEach((e) => { const w = (e.word || '').trim(); if (w) set.add(w); });
        return set.size;
    }, [entries]);
    // Recharts용 데이터 (미션 순번 + 3개 점수)
    const data = useMemo(() => scored.map((e, i) => ({
        idx: i + 1, 명료성: e.scoreClarity, 근거: e.scoreEvidence, 어휘: e.scoreVocab,
    })), [scored]);
    const n = scored.length;

    const tipStyle = { background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 };

    return (
        <div className="bg-card p-4 sm:p-5 rounded-lg border border-border">
            <h3 className="font-bold text-[16px] tracking-tight mb-1 flex items-center gap-2 text-card-foreground">
                <TrendingUp size={16} className="text-chart-1" aria-hidden="true" /> 성장 추세
            </h3>
            <p className="text-[13px] text-muted-foreground mb-3">완료한 미션의 코치 점수(0~5)가 어떻게 변해왔는지.</p>

            {n < 2 ? (
                <div className="text-center py-8 text-muted-foreground bg-background rounded-lg border border-dashed border-border">
                    <p className="text-[14px] font-medium">미션을 2개 이상 완료하면</p>
                    <p className="text-[13px] mt-0.5">여기에 성장 그래프가 그려져요 📈</p>
                </div>
            ) : (
                <div className="w-full" style={{ height: 220 }}>
                    <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -14 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                            <XAxis dataKey="idx" interval="preserveStartEnd" tickLine={false}
                                axisLine={{ stroke: 'var(--border)' }} tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }} />
                            <YAxis domain={[0, 5]} ticks={[0, 1, 2, 3, 4, 5]} width={28} tickLine={false} axisLine={false}
                                tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }} />
                            <Tooltip contentStyle={tipStyle} labelStyle={{ color: 'var(--muted-foreground)' }} labelFormatter={(v) => `미션 ${v}`} />
                            <Legend wrapperStyle={{ fontSize: 12 }} />
                            <Line type="monotone" dataKey="명료성" stroke="var(--chart-1)" strokeWidth={2} dot={{ r: 2 }} activeDot={{ r: 4 }} />
                            <Line type="monotone" dataKey="근거" stroke="var(--chart-2)" strokeWidth={2} dot={{ r: 2 }} activeDot={{ r: 4 }} />
                            <Line type="monotone" dataKey="어휘" stroke="var(--chart-3)" strokeWidth={2} dot={{ r: 2 }} activeDot={{ r: 4 }} />
                        </LineChart>
                    </ResponsiveContainer>
                </div>
            )}

            {/* 어휘 누적 */}
            <div className="mt-4 flex items-center gap-2 bg-background border border-border rounded-lg px-3 py-2.5">
                <span className="w-7 h-7 rounded-md bg-chart-4 flex items-center justify-center shrink-0">
                    <BookMarked size={14} className="text-white" aria-hidden="true" />
                </span>
                <p className="text-[13px] text-muted-foreground">모은 핵심 어휘 <span className="text-[17px] font-extrabold text-card-foreground tabular-nums ml-1">{vocabCount}</span><span className="text-[12px] ml-0.5">개</span></p>
            </div>
        </div>
    );
}

/* 영역별 역량 가로 막대 (코치 점수 평균, 0~5 공통 축) */
function GrowthBars({ clarity, evidence, vocab }) {
    const data = [
        { dim: '명료성', v: clarity, color: 'var(--chart-1)' },
        { dim: '근거', v: evidence, color: 'var(--chart-2)' },
        { dim: '어휘', v: vocab, color: 'var(--chart-3)' },
    ];
    return (
        <div className="w-full" style={{ height: 150 }}>
            <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data} layout="vertical" margin={{ top: 4, right: 30, bottom: 0, left: 6 }} barCategoryGap={16}>
                    <CartesianGrid horizontal={false} stroke="var(--border)" strokeDasharray="3 3" />
                    <XAxis type="number" domain={[0, 5]} ticks={[0, 1, 2, 3, 4, 5]} tickLine={false}
                        axisLine={{ stroke: 'var(--border)' }} tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }} />
                    <YAxis type="category" dataKey="dim" width={54} tickLine={false} axisLine={false}
                        tick={{ fontSize: 13, fill: 'var(--muted-foreground)' }} />
                    <Tooltip cursor={{ fill: 'var(--accent)', fillOpacity: 0.3 }}
                        contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }}
                        formatter={(val) => [`${Number(val).toFixed(1)} / 5`, '평균']} />
                    <Bar dataKey="v" radius={[0, 6, 6, 0]}>
                        {data.map((d, i) => <Cell key={i} fill={d.color} />)}
                        <LabelList dataKey="v" position="right" formatter={(v) => Number(v).toFixed(1)}
                            style={{ fill: 'var(--card-foreground)', fontSize: 12, fontWeight: 700 }} />
                    </Bar>
                </BarChart>
            </ResponsiveContainer>
        </div>
    );
}

/* 성장 미러 — 초기 글 vs 최근 글을 비교해 AI가 성장을 짚어줌 */
function GrowthMirror({ entries }) {
    const [state, setState] = useState('idle');   // idle | loading | done | unavailable
    const [result, setResult] = useState(null);

    const sorted = [...entries].sort((a, b) => (a.id || 0) - (b.id || 0)); // 오래된→최신
    const n = sorted.length;
    const enough = n >= 4;
    const take = Math.min(3, Math.max(1, Math.floor(n / 2)));
    const earlyEntries = sorted.slice(0, take);
    const recentEntries = sorted.slice(-take);
    const avgScore = (list) => {
        const scored = list.filter((e) => e.scoreClarity != null);
        if (!scored.length) return null;
        return Math.round(scored.reduce((a, e) => a + (e.scoreClarity + e.scoreEvidence + e.scoreVocab), 0) / scored.length);
    };
    const earlyScore = avgScore(earlyEntries);
    const recentScore = avgScore(recentEntries);
    // 차원별(명료성·근거·어휘) 처음→최근 평균 — 코치 점수 있는 항목만
    const avgDim = (list, key) => {
        const scored = list.filter((e) => e.scoreClarity != null);
        if (!scored.length) return null;
        return Math.round(scored.reduce((a, e) => a + (e[key] ?? 0), 0) / scored.length * 10) / 10;
    };
    const dimRows = [['명료성', 'scoreClarity'], ['근거', 'scoreEvidence'], ['어휘', 'scoreVocab']]
        .map(([label, key]) => ({ label, early: avgDim(earlyEntries, key), recent: avgDim(recentEntries, key) }));
    const firstSummary = earlyEntries[0]?.summary || '';
    const lastSummary = recentEntries[recentEntries.length - 1]?.summary || '';

    const seeGrowth = async () => {
        setState('loading');
        const r = await timedPost('/api/growth', {
            early: earlyEntries.map((e) => e.summary),
            recent: recentEntries.map((e) => e.summary),
            earlyScore, recentScore,
        });
        if (r && r.comment) { setResult(r); setState('done'); }
        else setState('unavailable');
    };

    if (!enough) {
        return (
            <div className="bg-card p-4 sm:p-5 rounded-lg border border-border">
                <h3 className="font-bold text-[16px] tracking-tight mb-1 flex items-center gap-2 text-card-foreground">
                    <TrendingUp size={16} className="text-secondary" aria-hidden="true" /> 성장 미러
                </h3>
                <p className="text-[14px] text-muted-foreground">미션을 <span className="font-semibold text-foreground">{4 - n}개</span> 더 쌓으면, 처음 글과 최근 글을 비교해 얼마나 늘었는지 보여줄게! <span className="tabular-nums">({n}/4)</span></p>
            </div>
        );
    }

    return (
        <div className="bg-card p-4 sm:p-5 rounded-lg border border-border">
            <h3 className="font-bold text-[16px] tracking-tight mb-3 flex items-center gap-2 text-card-foreground">
                <TrendingUp size={16} className="text-secondary" aria-hidden="true" /> 성장 미러
            </h3>

            {/* 점수 변화 (코치 점수 있을 때) */}
            {earlyScore != null && recentScore != null && (
                <div className="flex items-center justify-center gap-3 mb-3 text-center">
                    <div><p className="text-[11.5px] text-muted-foreground font-semibold">처음</p><p className="text-xl font-extrabold tabular-nums text-muted-foreground">{earlyScore}<span className="text-[13px]">/15</span></p></div>
                    <TrendingUp size={20} className={recentScore >= earlyScore ? 'text-secondary' : 'text-muted-foreground'} aria-hidden="true" />
                    <div><p className="text-[11.5px] text-primary font-semibold">최근</p><p className="text-xl font-extrabold tabular-nums text-primary">{recentScore}<span className="text-[13px]">/15</span></p></div>
                    {recentScore > earlyScore && <span className="text-[14px] font-bold text-secondary">+{recentScore - earlyScore} ↑</span>}
                </div>
            )}

            {/* 차원별 성장 (처음 → 최근) — 코치 점수 있을 때 */}
            {earlyScore != null && recentScore != null && (
                <div className="space-y-1.5 mb-3">
                    <p className="text-[11.5px] font-bold text-muted-foreground uppercase tracking-wider">차원별 성장 · 처음 → 최근</p>
                    {dimRows.map(({ label, early, recent }) => {
                        const delta = (early != null && recent != null) ? Math.round((recent - early) * 10) / 10 : null;
                        const pct = recent != null ? (recent / 5) * 100 : 0;
                        return (
                            <div key={label} className="flex items-center gap-2 text-[13px]">
                                <span className="w-12 shrink-0 font-semibold text-muted-foreground">{label}</span>
                                <div className="flex-1 h-2 rounded-full bg-accent/50 overflow-hidden">
                                    <div className="h-full rounded-full bg-secondary" style={{ width: `${pct}%` }} />
                                </div>
                                <span className="tabular-nums text-muted-foreground w-14 text-right">
                                    {early ?? '—'} → <span className="text-foreground font-bold">{recent ?? '—'}</span>
                                </span>
                                <span className={`tabular-nums w-8 text-right font-bold ${delta > 0 ? 'text-secondary' : 'text-muted-foreground'}`}>
                                    {delta != null && delta !== 0 ? (delta > 0 ? `+${delta}` : delta) : ''}
                                </span>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* 처음 vs 최근 요약 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3">
                <div className="bg-background border border-border rounded-md p-3">
                    <p className="text-[11.5px] text-muted-foreground font-bold mb-1">🕐 처음 요약</p>
                    <p className="text-[14px] text-muted-foreground leading-relaxed line-clamp-4">{firstSummary || '—'}</p>
                </div>
                <div className="bg-background border border-secondary/30 rounded-md p-3">
                    <p className="text-[11.5px] text-secondary font-bold mb-1">✨ 최근 요약</p>
                    <p className="text-[14px] text-foreground leading-relaxed line-clamp-4">{lastSummary || '—'}</p>
                </div>
            </div>

            {/* AI 성장 코멘트 */}
            {state === 'done' && result ? (
                <div className="bg-accent/40 border border-border rounded-lg p-3">
                    <p className="text-[14px] font-bold text-foreground">🌱 코치 형의 한마디</p>
                    <p className="text-[15px] text-foreground mt-1 leading-relaxed">{result.comment}</p>
                    {result.focus && <p className="text-[14px] text-secondary font-semibold mt-2">가장 큰 성장: {result.focus}</p>}
                </div>
            ) : state === 'unavailable' ? (
                <p className="text-[14px] text-muted-foreground text-center">성장 코멘트는 잠시 후에 다시 볼 수 있어. 🌱</p>
            ) : (
                <button type="button" onClick={seeGrowth} disabled={state === 'loading'}
                    className="w-full py-2.5 rounded-lg font-bold text-[15px] bg-secondary/15 text-secondary border border-secondary/30 hover:bg-secondary/25 cursor-pointer press min-h-[44px] disabled:opacity-60 disabled:cursor-wait">
                    {state === 'loading' ? '코치가 네 글을 훑어보는 중… 🌱' : '🌱 내 성장 보기'}
                </button>
            )}
        </div>
    );
}

/* 학습 기록 — 코치 점수 칩 */
function ScoreChips({ scores }) {
    if (!scores) return null;
    return (
        <div className="flex flex-wrap gap-1.5 mt-1.5">
            {[['명료성', scores.clarity], ['근거', scores.evidence], ['어휘', scores.vocab]].map(([l, v]) => (
                <span key={l} className="text-[12px] px-1.5 py-0.5 rounded bg-accent/50 text-muted-foreground font-semibold">
                    {l} <span className="tabular-nums text-foreground">{v ?? '—'}</span>/5
                </span>
            ))}
        </div>
    );
}

/* 학습 기록 — 한 버전(작성 + 코치 + followup + 스파링) */
function VersionCard({ v, total }) {
    const label = total > 1
        ? (v.version === 1 ? '1차 작성' : `${v.version}차 · 고쳐 쓴 글`)
        : '작성한 글';
    return (
        <div className="relative pl-4 border-l-2 border-border">
            <span className="absolute -left-[7px] top-1 w-3 h-3 rounded-full bg-primary" aria-hidden="true" />
            <p className="text-[13px] font-bold text-primary mb-1.5">{label}</p>
            <div className="space-y-1 text-[14px]">
                <p><span className="text-muted-foreground">📝 요약 </span><span className="text-foreground">{v.summary}</span></p>
                <p><span className="text-muted-foreground">💬 의견 </span><span className="font-semibold text-primary">{v.choiceLabel}</span> <span className="text-muted-foreground">— {v.reason}</span></p>
                <p><span className="text-muted-foreground">🔑 단어 </span><span className="text-foreground font-semibold">{v.word}</span></p>
                {v.recall && <p><span className="text-muted-foreground">떠올리기 </span><span className="text-foreground font-semibold tabular-nums">{v.recall.total}문제 중 {v.recall.correct}개</span></p>}
            </div>
            {v.feedback && (
                <div className="mt-2 bg-accent/30 border border-border rounded-md p-2.5">
                    <p className="text-[13px] font-bold text-foreground">🤖 코치</p>
                    <p className="text-[14px] text-foreground mt-0.5 leading-relaxed">{v.feedback}</p>
                    <ScoreChips scores={v.scores} />
                    {v.followup && <p className="text-[13.5px] text-primary mt-1.5 leading-relaxed">💬 {v.followup}</p>}
                    {v.followupReply && (
                        <div className="mt-1.5 pl-2 border-l-2 border-primary/30 space-y-0.5">
                            <p className="text-[13.5px] text-foreground"><span className="text-muted-foreground">내 답: </span>{v.followupReply}</p>
                            {v.followupReaction && <p className="text-[13.5px] text-foreground">🤖 {v.followupReaction}</p>}
                        </div>
                    )}
                </div>
            )}
            {v.spar && (
                <div className="mt-2 bg-card border border-border rounded-md p-2.5 space-y-1">
                    <p className="text-[13px] font-bold text-foreground">🥊 스파링</p>
                    {v.spar.aiChallenge && <p className="text-[13.5px] text-muted-foreground">코치 반박: {v.spar.aiChallenge}</p>}
                    {v.spar.kidSummary && <p className="text-[13.5px] text-foreground">내가 정리한 코치 말: {v.spar.kidSummary}</p>}
                    {v.spar.kidRebuttal && <p className="text-[13.5px] text-foreground">{v.spar.verdict?.moves ? '듣고 난 내 생각' : '내 재반박'}: {v.spar.kidRebuttal}</p>}
                    {v.spar.verdict?.moves ? (
                        <div className="space-y-1.5 pt-1">
                            <MoveTags moves={v.spar.verdict.moves} />
                            <p className="text-[13.5px] text-muted-foreground">{v.spar.verdict.reply}</p>
                        </div>
                    ) : v.spar.verdict && (
                        <p className="text-[13.5px] font-semibold">
                            {v.spar.verdict.won ? '🏆 판정: 승리' : '💪 판정: 무승부'}
                            {v.spar.verdict.reply ? <span className="font-normal text-muted-foreground"> — {v.spar.verdict.reply}</span> : null}
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}

/* 학습 기록 타임라인 — history 있으면 버전별, 없으면(옛 항목) 플랫 폴백 */
function HistoryTimeline({ entry }) {
    const history = Array.isArray(entry.history) ? entry.history : null;
    if (!history || history.length === 0) {
        const opText = (entry.opinionOptions || OPINION_FALLBACK)[entry.choice] ?? '—';
        return (
            <div className="space-y-1 text-[14px]">
                <p><span className="text-muted-foreground">📝 요약 </span>{entry.summary}</p>
                <p><span className="text-muted-foreground">💬 의견 </span><span className="font-semibold text-primary">{opText}</span> <span className="text-muted-foreground">— {entry.reason}</span></p>
                <p><span className="text-muted-foreground">🔑 단어 </span><span className="font-semibold text-foreground">{entry.word}</span></p>
                {entry.feedback && <p className="mt-1 text-muted-foreground">🤖 {entry.feedback}</p>}
                {entry.rebuttal && <p className="text-muted-foreground">🥊 재반박: {entry.rebuttal}</p>}
            </div>
        );
    }
    return (
        <div className="space-y-4">
            {history.map((v, i) => <VersionCard key={i} v={v} total={history.length} />)}
            {history.length > 1 && (
                <p className="text-[13px] text-secondary font-semibold pl-4">↑ 피드백을 받아 {history.length}번에 걸쳐 고쳐 썼어요</p>
            )}
        </div>
    );
}

/* ── 한자 퀴즈 ── */
function shuffleArr(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}
/** 모든 entry.source에서 한자어를 모아 단어 기준 중복 제거 */
function collectHanja(entries) {
    const map = new Map();
    entries.forEach((e) => {
        const terms = e.source && e.source.hanjaTerms;
        if (Array.isArray(terms)) terms.forEach((t) => {
            if (t && t.word && t.hanja && !map.has(t.word)) map.set(t.word, t);
        });
    });
    return [...map.values()];
}

/* ── 어휘 복습(간격반복) — 취약·미학습 한자어 우선 재출제 (localStorage) ── */
const REVIEW_KEY = 'ji_vocab_review_v1';
function loadReview() { try { return JSON.parse(localStorage.getItem(REVIEW_KEY) || '{}') || {}; } catch { return {}; } }
function saveReview(m) { try { localStorage.setItem(REVIEW_KEY, JSON.stringify(m)); } catch { /* 무시 */ } }
/** 복습 대기(미학습 또는 마지막에 틀림) 한자어 수 */
function dueCountOf(terms, review) {
    return terms.filter((t) => { const r = review[t.word]; return !r || r.last === 'wrong'; }).length;
}
/** 복습 우선순위: 미학습 → 최근 오답 → 저숙련 → 오래된 것 */
function byReviewPriority(review) {
    const rank = (r) => (!r ? 0 : r.last === 'wrong' ? 1 : 2);        // 0=미학습 우선
    const mastery = (r) => (r ? (r.correct || 0) - (r.wrong || 0) : 0);
    return (a, b) => {
        const ra = review[a.word], rb = review[b.word];
        if (rank(ra) !== rank(rb)) return rank(ra) - rank(rb);
        if (mastery(ra) !== mastery(rb)) return mastery(ra) - mastery(rb);  // 저숙련 우선
        return (ra?.lastSeen || 0) - (rb?.lastSeen || 0);                    // 오래된 것 우선
    };
}

/** 모은 한자어로 4지선다 퀴즈(한자→낱말). 취약·미학습 우선 출제. 전체화면 오버레이. */
function HanjaQuiz({ terms, onClose }) {
    const questions = useMemo(() => {
        const review = loadReview();
        // 복습 우선순위로 정렬 후 상위 10개 출제(취약한 것부터)
        const pool = terms.slice().sort(byReviewPriority(review)).slice(0, Math.min(terms.length, 10));
        return pool.map((t) => ({
            term: t,
            options: shuffleArr([t, ...shuffleArr(terms.filter((x) => x.word !== t.word)).slice(0, 3)]),
        }));
    }, [terms]);
    const [qi, setQi] = useState(0);
    const [picked, setPicked] = useState(null);
    const [score, setScore] = useState(0);
    const [done, setDone] = useState(false);
    const q = questions[qi];
    const answered = picked !== null;
    const choose = (word) => {
        if (answered) return;
        setPicked(word);
        const correct = word === q.term.word;
        if (correct) setScore((s) => s + 1);
        // 복습 기록 갱신(간격반복용)
        const review = loadReview();
        const r = review[q.term.word] || { correct: 0, wrong: 0 };
        if (correct) r.correct = (r.correct || 0) + 1; else r.wrong = (r.wrong || 0) + 1;
        r.last = correct ? 'correct' : 'wrong';
        r.lastSeen = Date.now();
        review[q.term.word] = r;
        saveReview(review);
    };
    const next = () => {
        if (qi + 1 >= questions.length) setDone(true);
        else { setQi(qi + 1); setPicked(null); }
    };
    const restart = () => { setQi(0); setPicked(null); setScore(0); setDone(false); };

    return createPortal((
        <div className="fixed inset-0 z-50 bg-background/95 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true">
            <div className="w-full max-w-md bg-card border border-border rounded-2xl p-5 shadow-xl animate-scale-in">
                <div className="flex items-center justify-between mb-4">
                    <h3 className="font-extrabold text-[18px] tracking-tight">🀄 한자 퀴즈</h3>
                    <button onClick={onClose} className="text-muted-foreground hover:text-foreground cursor-pointer text-[14px] font-semibold">닫기 ✕</button>
                </div>

                {done ? (
                    <div className="text-center py-4">
                        <p className="text-[14px] text-muted-foreground">결과</p>
                        <p className="text-[42px] font-extrabold tabular-nums my-1 text-foreground">{score}<span className="text-[20px] text-muted-foreground">/{questions.length}</span></p>
                        <p className="text-[15px] text-foreground mb-5">{score === questions.length ? '완벽해! 🏆' : score >= questions.length / 2 ? '잘했어! 💪' : '다시 도전해볼까? 🌱'}</p>
                        <div className="flex gap-2">
                            <button onClick={restart} className="flex-1 py-2.5 rounded-lg font-bold bg-primary text-primary-foreground cursor-pointer press min-h-[44px]">다시 풀기</button>
                            <button onClick={onClose} className="flex-1 py-2.5 rounded-lg font-bold border border-border bg-card text-muted-foreground cursor-pointer press min-h-[44px]">닫기</button>
                        </div>
                    </div>
                ) : q ? (
                    <>
                        <div className="flex items-center justify-between text-[13px] text-muted-foreground mb-3">
                            <span className="tabular-nums">{qi + 1} / {questions.length}</span>
                            <span className="tabular-nums">점수 {score}</span>
                        </div>
                        <div className="bg-accent/30 border border-border rounded-xl p-5 text-center mb-4">
                            <p className="text-[34px] font-extrabold tracking-[0.1em] text-foreground">{q.term.hanja}</p>
                            <p className="text-[13.5px] text-muted-foreground mt-2 leading-relaxed">{q.term.gloss}</p>
                        </div>
                        <p className="text-[14px] font-semibold text-center text-muted-foreground mb-3">이 한자어는 무슨 낱말일까?</p>
                        <div className="grid grid-cols-2 gap-2">
                            {q.options.map((o) => {
                                const isCorrect = o.word === q.term.word;
                                const state = !answered ? 'idle' : isCorrect ? 'correct' : (o.word === picked ? 'wrong' : 'dim');
                                return (
                                    <button key={o.word} onClick={() => choose(o.word)} disabled={answered}
                                        className={`py-3 rounded-lg font-bold text-[16px] border press transition-colors min-h-[48px] ${answered ? 'cursor-default' : 'cursor-pointer'}
                                            ${state === 'idle' ? 'bg-card border-border text-foreground hover:border-primary/40'
                                              : state === 'correct' ? 'bg-secondary/20 border-secondary text-secondary'
                                              : state === 'wrong' ? 'bg-destructive/15 border-destructive text-destructive'
                                              : 'bg-card border-border text-muted-foreground opacity-50'}`}>
                                        {o.word}
                                    </button>
                                );
                            })}
                        </div>
                        {answered && (
                            <button onClick={next} className="w-full mt-4 py-2.5 rounded-lg font-bold bg-primary text-primary-foreground cursor-pointer press min-h-[44px]">
                                {qi + 1 >= questions.length ? '결과 보기 →' : '다음 →'}
                            </button>
                        )}
                    </>
                ) : null}
            </div>
        </div>
    ), document.body);
}

/** 한 학습을 인쇄 — 타이틀 + 지문·한자어 + 작성 글/코치/스파링 전체(그 항목만). */
function EntryPortfolio({ entry, onClose }) {
    const e = entry;
    return createPortal((
        <div className="fixed inset-0 z-50 bg-background overflow-auto">
            {/* 상단 바 — 인쇄 시 숨김 */}
            <div className="no-print sticky top-0 z-10 bg-card/95 backdrop-blur border-b border-border px-4 py-3 flex items-center justify-between">
                <button onClick={onClose} className="text-[14px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer">✕ 닫기</button>
                <p className="text-[14px] font-bold text-foreground">학습 인쇄</p>
                <button onClick={() => window.print()} className="px-3.5 py-1.5 rounded-lg font-bold text-[14px] bg-primary text-primary-foreground cursor-pointer press">🖨️ 인쇄 / PDF</button>
            </div>

            <div className="print-area max-w-3xl mx-auto px-5 py-6">
                <header className="border-b-2 border-foreground/70 pb-3 mb-5">
                    <p className="text-[12.5px] text-muted-foreground mb-1">{e.date} · {(e.source && e.source.subject) || e.newsCategory}</p>
                    <h1 className="text-[22px] font-extrabold tracking-tight text-foreground leading-snug">{e.newsTitle}</h1>
                </header>

                {e.source && e.source.summaryKor ? (
                    <section className="mb-4">
                        <p className="text-[12px] font-bold text-primary mb-1 uppercase tracking-wider">지문</p>
                        <div className="text-[14.5px] text-foreground leading-[1.85] space-y-2">
                            {e.source.summaryKor.split('\n').filter((p) => p.trim()).map((para, i) => <p key={i}>{para.trim()}</p>)}
                        </div>
                    </section>
                ) : (
                    <p className="text-[13px] text-muted-foreground italic mb-4">지문은 이 학습을 저장한 시점에 함께 보관되지 않아 표시할 수 없습니다.</p>
                )}
                {e.source && Array.isArray(e.source.hanjaTerms) && e.source.hanjaTerms.length > 0 && (
                    <section className="mb-4">
                        <p className="text-[12px] font-bold text-primary mb-1 uppercase tracking-wider">한자어</p>
                        <ul className="text-[13.5px] text-foreground space-y-0.5">
                            {e.source.hanjaTerms.map((t, i) => (
                                <li key={i}><span className="font-bold">{t.word}</span> <span className="text-muted-foreground">{t.hanja} — {t.gloss}</span></li>
                            ))}
                        </ul>
                    </section>
                )}
                <section>
                    <p className="text-[12px] font-bold text-primary mb-1.5 uppercase tracking-wider">내가 쓴 것 · 코치 · 스파링</p>
                    <HistoryTimeline entry={e} />
                </section>
            </div>
        </div>
    ), document.body);
}

function Dashboard({ stats, entries, lvlTitle }) {
    const [expandedId, setExpandedId] = useState(null);
    const [tool, setTool] = useState(null);          // 'quiz' | null
    const [printEntry, setPrintEntry] = useState(null);  // 인쇄할 학습 항목
    const [reviewTick, setReviewTick] = useState(0);     // 복습 후 대기 수 갱신용
    const hanjaTerms = useMemo(() => collectHanja(entries), [entries]);
    const dueCount = useMemo(() => dueCountOf(hanjaTerms, loadReview()), [hanjaTerms, reviewTick]);

    // 영역별 점수 — 코치 점수(0~5) 평균 기반 (글자 수 아님, 성장 추세와 일관)
    const scoredEntries = entries.filter((e) => e.scoreClarity != null);
    const avgOf = (key) => (scoredEntries.length
        ? scoredEntries.reduce((a, e) => a + (e[key] || 0), 0) / scoredEntries.length
        : 0);
    const avgClarity = avgOf('scoreClarity');
    const avgEvidence = avgOf('scoreEvidence');
    const avgVocab = avgOf('scoreVocab');
    const pct = (v) => Math.round((v / 5) * 100);
    const fmt = (v) => (Math.round(v * 10) / 10).toFixed(1);

    return (
        <div className="animate-scale-in space-y-5">
            {/* Stats */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <Stat icon={Flame} label="Streak" value={stats.streak} unit="일 연속" color="bg-destructive" />
                <Stat icon={BookMarked} label="완료 기사" value={entries.length} unit="건" color="bg-primary" />
                <Stat icon={Star} label="레벨" value={`LV.${stats.level}`} unit={lvlTitle} color="bg-grad-mid" />
                <Stat icon={Zap} label="Total XP" value={stats.xp} unit="XP" color="bg-secondary" />
            </div>

            {/* 레벨 진행바 — 다음 레벨까지 (아이가 항상 가까운 목표를 보게) */}
            {(() => {
                const lv = levelInfo(stats.xp);
                return (
                    <div className="bg-card p-4 sm:p-5 rounded-lg border border-border">
                        <div className="flex items-center justify-between mb-2">
                            <span className="font-bold text-[15px] text-card-foreground flex items-center gap-2">
                                <Star size={16} className="text-grad-mid" aria-hidden="true" />
                                LV.{lv.level} · {lv.title}
                            </span>
                            <span className="text-[12px] text-muted-foreground tabular-nums">
                                {lv.level >= 25 ? '명예의 전당' : `다음 레벨까지 ${lv.toNext} XP`}
                            </span>
                        </div>
                        <div className="w-full h-3 rounded-full bg-accent/40 overflow-hidden">
                            <div className="h-full rounded-full bg-grad-mid transition-[width] duration-500" style={{ width: `${lv.pct}%` }} />
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-1.5 tabular-nums">{lv.into} / {lv.need} XP · {lv.pct}%</p>
                    </div>
                );
            })()}

            {/* Skills — 영역별 역량 레이더 (코치 점수 평균) */}
            <div className="bg-card p-4 sm:p-5 rounded-lg border border-border">
                <h3 className="font-bold text-[16px] tracking-tight mb-1 flex items-center gap-2 text-card-foreground">
                    <Award size={16} className="text-grad-mid" aria-hidden="true" /> 영역별 역량
                </h3>
                <p className="text-[13px] text-muted-foreground mb-2">
                    {scoredEntries.length ? `코치가 매긴 점수의 평균 (완료 ${scoredEntries.length}개 기준)` : '미션을 완료하면 코치 점수가 쌓여요.'}
                </p>
                {scoredEntries.length ? (
                    <GrowthBars clarity={avgClarity} evidence={avgEvidence} vocab={avgVocab} />
                ) : (
                    <div className="text-center py-6 text-muted-foreground text-[14px]">미션을 완료하면 역량 그래프가 그려져요 🎯</div>
                )}
            </div>

            {/* 성장 추세 (코치 점수 시계열 + 어휘 누적) */}
            <GrowthTrend entries={entries} />

            {/* 성장 미러 */}
            <GrowthMirror entries={entries} />

            {/* 학습 도구 — 한자 퀴즈 (포트폴리오 인쇄는 아래 활동 기록에서 항목별로) */}
            <button
                onClick={() => hanjaTerms.length >= 4 && setTool('quiz')}
                disabled={hanjaTerms.length < 4}
                className="block w-full text-left bg-card p-4 rounded-lg border border-border hover:border-primary/40 transition-colors cursor-pointer press disabled:opacity-60 disabled:cursor-not-allowed"
            >
                <p className="font-bold text-[15px] text-card-foreground flex items-center gap-2">
                    🀄 한자 퀴즈
                    {hanjaTerms.length >= 4 && dueCount > 0 && (
                        <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-full bg-chart-2/15 text-chart-2">복습 {dueCount}</span>
                    )}
                </p>
                <p className="text-[13px] text-muted-foreground mt-1">
                    {hanjaTerms.length >= 4
                        ? (dueCount > 0 ? `복습할 한자어 ${dueCount}개 · 모은 ${hanjaTerms.length}개 (취약한 것부터 출제)` : `모은 한자어 ${hanjaTerms.length}개 · 복습 완료 👍`)
                        : `한자어 ${4 - hanjaTerms.length}개 더 모으면 시작`}
                </p>
            </button>

            {/* 오버레이 */}
            {tool === 'quiz' && <HanjaQuiz terms={hanjaTerms} onClose={() => { setTool(null); setReviewTick((t) => t + 1); }} />}
            {printEntry && <EntryPortfolio entry={printEntry} onClose={() => setPrintEntry(null)} />}

            {/* History */}
            <section className="bg-card p-4 sm:p-5 rounded-lg border border-border">
                <h3 className="font-bold text-[16px] tracking-tight mb-4 flex items-center gap-2 text-card-foreground">
                    <Trophy size={16} className="text-chart-1" aria-hidden="true" /> 활동 기록
                </h3>
                {entries.length === 0 ? (
                    <div className="text-center py-10 text-muted-foreground bg-background rounded-lg border border-dashed border-border">
                        <BookOpen size={28} className="mx-auto mb-2 text-border" aria-hidden="true" />
                        <p className="font-medium text-[15px]">아직 활동 기록이 없습니다</p>
                        <p className="text-[14px] mt-0.5">뉴스를 읽고 미션을 완료해보세요</p>
                    </div>
                ) : entries.map((e) => {
                    const isOpen = expandedId === e.id;
                    return (
                        <div key={e.id} className="mb-3 last:mb-0 rounded-lg border border-border overflow-hidden">
                            {/* 헤더 — 클릭으로 펼치기 */}
                            <button
                                className="w-full flex items-center justify-between p-4 bg-background hover:bg-accent/10 transition-colors duration-200 cursor-pointer text-left"
                                onClick={() => setExpandedId(isOpen ? null : e.id)}
                                aria-expanded={isOpen}
                            >
                                <div className="flex-1 min-w-0 pr-3">
                                    <div className="flex items-center gap-1.5 text-[13px] text-muted-foreground mb-0.5">
                                        <time>{e.date}</time>
                                        <span className="w-0.5 h-0.5 bg-border rounded-full" aria-hidden="true" />
                                        <span>{e.newsCategory}</span>
                                    </div>
                                    <p className="font-bold text-card-foreground text-[15px] tracking-tight truncate">{e.newsTitle}</p>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[13px] font-semibold bg-secondary/15 text-secondary border border-secondary/30">
                                        <CheckCircle size={10} aria-hidden="true" /> 완료
                                    </span>
                                    {isOpen
                                        ? <ChevronUp size={15} className="text-muted-foreground" />
                                        : <ChevronDown size={15} className="text-muted-foreground" />}
                                </div>
                            </button>

                            {/* 상세 내용 — 펼쳐질 때: 버전별 학습 기록 타임라인 + 개별 인쇄 */}
                            {isOpen && (
                                <div className="px-4 pb-4 pt-3 bg-background border-t border-border">
                                    <HistoryTimeline entry={e} />
                                    <button
                                        type="button"
                                        onClick={() => setPrintEntry(e)}
                                        className="mt-4 w-full py-2.5 rounded-lg font-bold text-[14px] border border-primary/40 text-primary bg-primary/5 hover:bg-primary/10 cursor-pointer press min-h-[44px] flex items-center justify-center gap-2"
                                    >
                                        🖨️ 이 학습 인쇄 / PDF
                                    </button>
                                </div>
                            )}
                        </div>
                    );
                })}
            </section>
        </div>
    );
}
