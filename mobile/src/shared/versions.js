// Version history policy. A version is a full snapshot { id, t, kind, label, title, html, chars }.
// The list is kept newest first. Pure functions so they can be tested without a device.
import { countableText, htmlToDoc } from './model.js';
import { countText } from './text.js';

export const MAX_VERSIONS = 60;
export const AUTO_GAP_MS = 5 * 60 * 1000;
export const MAX_TOTAL_CHARS = 40 * 1024 * 1024; // keeps the history file from growing without bound (image-heavy docs)

let counter = 0;
const newVersionId = (t) => `${t.toString(36)}-${(counter++).toString(36)}`;

export function charsOfHtml(html) {
  return countText(countableText(htmlToDoc(html))).chars;
}

/** kind: 'auto' (periodic) | 'manual' (user pressed save) | 'restore' (state right before a restore) | 'start' | 'import' */
export function makeVersion({ html, title, kind = 'auto', label = '', now = Date.now() }) {
  return { id: newVersionId(now), t: now, kind, label, title, html, chars: charsOfHtml(html) };
}

export function shouldAutoSnapshot(list, html, now = Date.now(), gapMs = AUTO_GAP_MS) {
  const last = list[0];
  if (!last) return true;
  return last.html !== html && now - last.t >= gapMs;
}

/** Adds a version (newest first) and trims the oldest automatic ones first. Never mutates `list`. */
export function addVersion(list, version, { max = MAX_VERSIONS, maxChars = MAX_TOTAL_CHARS } = {}) {
  const last = list[0];
  let out;
  if (last && last.html === version.html) {
    // identical content: only let a deliberate save upgrade the existing entry
    if (version.kind === 'auto') return list;
    out = [{ ...last, kind: version.kind, label: version.label || last.label, t: version.t }, ...list.slice(1)];
  } else out = [version, ...list];
  const size = (l) => l.reduce((s, v) => s + v.html.length, 0);
  const dropOldest = (preferAuto) => {
    for (let i = out.length - 1; i > 0; i--) if (!preferAuto || out[i].kind === 'auto') { out = [...out.slice(0, i), ...out.slice(i + 1)]; return true; }
    return false;
  };
  while (out.length > max) { if (!dropOldest(true) && !dropOldest(false)) break; }
  while (out.length > 1 && size(out) > maxChars) { if (!dropOldest(true) && !dropOldest(false)) break; }
  return out;
}

export function kindLabel(v) {
  if (v.label) return v.label;
  return { auto: '자동 저장', manual: '직접 저장', restore: '되돌리기 직전', start: '처음 상태', import: '불러온 직후' }[v.kind] || '저장';
}

/** "+120자" / "-30자" / "변경 없음" relative to the next older version. */
export function changeLabel(list, index) {
  const cur = list[index]; const prev = list[index + 1];
  if (!prev) return `${cur.chars.toLocaleString('ko-KR')}자`;
  const d = cur.chars - prev.chars;
  if (d === 0) return '서식·구조만 바뀜';
  return `${d > 0 ? '+' : '−'}${Math.abs(d).toLocaleString('ko-KR')}자`;
}
