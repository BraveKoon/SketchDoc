// Pure text helpers: counting, find/replace matching, file names. Used by the editor and by the converters.

/** 글자 수(공백 포함/제외), 단어 수(공백으로 나뉜 덩어리), 문단 수. */
export function countText(text) {
  const s = String(text || '').replace(/\u200b/g, '');
  const chars = [...s.replace(/\n/g, '')].length;
  const charsNoSpace = [...s.replace(/\s/g, '')].length;
  const words = (s.match(/\S+/g) || []).length;
  const paragraphs = s.split('\n').filter((l) => l.trim() !== '').length;
  return { chars, charsNoSpace, words, paragraphs };
}

const WORD_CHAR = /[\p{L}\p{N}_]/u;

/**
 * Finds every non-overlapping match of `query` in `text`.
 * @returns {{index:number, length:number}[]} indices are UTF-16 offsets into `text`
 */
export function findAll(text, query, { matchCase = false, wholeWord = false } = {}) {
  if (!query) return [];
  const hay = matchCase ? text : text.toLowerCase();
  const needle = matchCase ? query : query.toLowerCase();
  const out = [];
  let from = 0;
  while (from <= hay.length - needle.length) {
    const idx = hay.indexOf(needle, from);
    if (idx < 0) break;
    const end = idx + needle.length;
    const okWord = !wholeWord || (!(idx > 0 && WORD_CHAR.test(text[idx - 1])) && !(end < text.length && WORD_CHAR.test(text[end])));
    if (okWord) { out.push({ index: idx, length: needle.length }); from = end; } else from = idx + 1;
  }
  return out;
}

/** Replaces every match; returns the new string and how many were replaced. */
export function replaceAll(text, query, replacement, opts) {
  const matches = findAll(text, query, opts);
  let out = '';
  let last = 0;
  for (const m of matches) { out += text.slice(last, m.index) + replacement; last = m.index + m.length; }
  return { text: out + text.slice(last), count: matches.length };
}

/** File-system safe name, keeps Hangul and spaces, never empty. */
export function safeFileName(name, fallback = '문서') {
  let s = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^\.+/, '').replace(/[. ]+$/, '');
  if (s.length > 80) s = s.slice(0, 80).trim();
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s)) s = `${s}_`;
  return s || fallback;
}

export const DEFAULT_TITLE = '제목 없는 문서';

/** First non-empty line of text, shortened — used to name a document the user has not named yet. */
export function titleFromText(text, max = 40) {
  const line = String(text || '').split('\n').map((l) => l.trim()).find((l) => l);
  if (!line) return DEFAULT_TITLE;
  return line.length > max ? `${line.slice(0, max).trim()}…` : line;
}

export function formatKoreanDate(d = new Date()) {
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
}

export function formatSize(n) {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** GitHub-style heading slug that keeps Hangul. */
export function slugify(text, used = new Map()) {
  let base = String(text).toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-') || 'section';
  const n = used.get(base) || 0;
  used.set(base, n + 1);
  return n ? `${base}-${n}` : base;
}
