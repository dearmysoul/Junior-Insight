// 지난 지문 보관함: public/archive/<날짜>.json + index.json(목록)
// news.json은 매일 덮어쓰이므로, 놓친 지문을 앱에서 다시 읽을 수 있게 날짜별로 남긴다.
import { writeFileSync, mkdirSync, readFileSync, readdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'archive');
const MIN_CHARS = 200;   // 본문이 깨져 거의 비어 있는 지문은 보관하지 않는다

/** news.json 내용에서 교과 지문만 보관한다(뉴스로 대체된 날은 건너뜀). 같은 날짜는 덮어쓴다. */
export function archivePayload(payload) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(payload?.date || '')) return false;
    const lessons = (payload.articles || []).filter((a) => a.type === 'lesson' && (a.summary_kor || '').length >= MIN_CHARS);
    if (!lessons.length) return false;
    mkdirSync(DIR, { recursive: true });
    writeFileSync(join(DIR, `${payload.date}.json`), JSON.stringify({ date: payload.date, articles: lessons, ...(payload.generation ? { generation: payload.generation } : {}) }, null, 2), 'utf-8');
    return true;
}

/** 보관된 그 날짜 지문({date, articles, generation?}). 없으면 null. */
export function readArchived(date) {
    try { return JSON.parse(readFileSync(join(DIR, `${date}.json`), 'utf-8')); } catch { return null; }
}

/** 날짜별 파일을 훑어 목록을 다시 만든다(최신순). */
export function rebuildIndex() {
    mkdirSync(DIR, { recursive: true });
    const items = readdirSync(DIR)
        .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
        .sort().reverse()
        .flatMap((f) => {
            const { date, articles } = JSON.parse(readFileSync(join(DIR, f), 'utf-8'));
            return articles.map((a) => ({ date, id: a.id, subject: a.subject || null, title: a.title_kor || a.title }));
        });
    writeFileSync(join(DIR, 'index.json'), JSON.stringify({ items }, null, 1), 'utf-8');
    return items.length;
}
