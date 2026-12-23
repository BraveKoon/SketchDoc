// Shared by the .hwpx and .hwp readers: turns the paragraphs/tables/pictures they find into document-model blocks.
//   Item = { kind:'p', runs, align?, level?, list?: { type:'ul'|'ol', level }, after: Item[] }   (after = objects anchored in it)
//        | { kind:'table', cells: { row, col, colSpan, header, items: Item[] }[] }
//        | { kind:'img', block }
import { imageInfo, toDataUri } from './image.js';

const FLAGS = ['b', 'i', 'u', 's'];
const NBSP = String.fromCharCode(160);
const MAX_COLS = 60;
const MAX_ROWS = 3000;
const MAX_HEADING_CHARS = 100; // official documents use outline styles for whole body paragraphs too

export const newStats = () => ({ images: 0, notes: 0, equations: 0 });

export function pushText(runs, text, fmt) {
  if (!text) return;
  const last = runs[runs.length - 1];
  if (last && last.text !== undefined && last.href === fmt.href && FLAGS.every((k) => !!last[k] === !!fmt[k])) { last.text += text; return; }
  const run = { text };
  for (const k of FLAGS) if (fmt[k]) run[k] = true;
  if (fmt.href) run.href = fmt.href;
  runs.push(run);
}

/** Style name ("개요 1", "Outline 1", "제목") → heading level 1-3, or undefined. */
export function headingLevelOf(...names) {
  for (const n of names) {
    const s = (n || '').trim();
    const m = /^(?:개요|outline|제목|heading)\s*([1-9]\d?)$/i.exec(s);
    if (m) return Number(m[1]) <= 3 ? Number(m[1]) : undefined;
    if (/^(제목|문서 ?제목|title)$/i.test(s)) return 1;
  }
  return undefined;
}

/** Hangul stores link targets as `https\://example.com;1;0;0;` — returns a safe URL or undefined. */
export function linkTarget(command) {
  let out = '';
  for (let i = 0; i < (command || '').length; i++) {
    if (command[i] === '\\' && i + 1 < command.length) { out += command[++i]; continue; }
    if (command[i] === ';') break;
    out += command[i];
  }
  out = out.trim();
  return /^(https?:\/\/|mailto:|tel:)/i.test(out) ? out : undefined;
}

export function imageItem(bytes, { width, textWidth }, stats) {
  const info = bytes && imageInfo(bytes);
  if (!info || (info.mime !== 'image/png' && info.mime !== 'image/jpeg')) { stats.images++; return null; }
  const block = { type: 'img', src: toDataUri(bytes, info.mime), alt: '' };
  const pct = width > 0 && textWidth > 0 ? Math.round((width / textWidth) * 100) : 0;
  if (pct > 0 && pct < 97) block.width = Math.max(pct, 5);
  return { kind: 'img', block };
}

function trimRuns(runs) {
  const out = runs.map((r) => ({ ...r }));
  while (out.length && (out[out.length - 1].br || !out[out.length - 1].text.trim())) out.pop();
  while (out.length && out[0].br) out.shift();
  if (out.length) out[out.length - 1].text = out[out.length - 1].text.replace(/\s+$/, '');
  // HTML collapses repeated and leading spaces, but Hangul documents line text up with them
  out.forEach((r, i) => {
    if (r.br) return;
    r.text = r.text.replace(/ (?= )/g, NBSP);
    if (i === 0 || out[i - 1].br) r.text = r.text.replace(/^ /, NBSP);
  });
  return out;
}

const withoutBold = (runs) => runs.map(({ b, ...rest }) => (void b, rest));

/** Table cells hold inline text only: paragraphs are joined with line breaks, pictures are handed back separately. */
function flatten(items, runs, images) {
  for (const it of items) {
    if (it.kind === 'img') images.push(it.block);
    else if (it.kind === 'table') for (const c of it.cells) flatten(c.items, runs, images);
    else {
      const own = trimRuns(it.runs);
      if (own.length) { if (runs.length) runs.push({ br: true }); runs.push(...own); }
      flatten(it.after, runs, images);
    }
  }
}

function tableBlocks(t) {
  if (t.cells.length === 1) return toBlocks(t.cells[0].items); // a one-cell table is just a frame around text
  const grid = new Map();
  let rows = 0; let cols = 0;
  const images = [];
  for (const c of t.cells) {
    if (!(c.row >= 0 && c.row < MAX_ROWS && c.col >= 0 && c.col < MAX_COLS)) continue;
    const runs = [];
    flatten(c.items, runs, images);
    grid.set(`${c.row},${c.col}`, { runs, header: !!c.header });
    rows = Math.max(rows, c.row + 1);
    cols = Math.max(cols, Math.min(c.col + Math.max(c.colSpan || 1, 1), MAX_COLS));
  }
  const out = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) row.push(grid.get(`${r},${c}`) || { runs: [], header: false });
    out.push(row);
  }
  if (!out.length) return images;
  const filled = out[0].filter((c) => c.runs.length);
  const isHeader = filled.length > 0 && (filled.every((c) => c.header) || (rows > 1 && filled.length === cols && filled.every((c) => c.runs.every((x) => x.br || x.b))));
  out[0] = out[0].map((c) => ({ runs: isHeader ? withoutBold(c.runs) : c.runs, header: isHeader }));
  for (let r = 1; r < rows; r++) for (const c of out[r]) c.header = false;
  return [{ type: 'table', rows: out }, ...images];
}

function toBlocks(items) {
  const blocks = [];
  let stack = []; // open lists: { level, block }
  const isBlank = (it) => it.kind === 'p' && !it.after.length && !trimRuns(it.runs).length;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.kind === 'img') { stack = []; blocks.push(it.block); continue; }
    if (it.kind === 'table') { stack = []; blocks.push(...tableBlocks(it)); continue; }
    if (stack.length && isBlank(it)) {
      // blank lines between list items are spacing: dropping them keeps one list, so numbers do not restart at 1
      let next = i + 1;
      while (next < items.length && isBlank(items[next])) next++;
      if (items[next] && items[next].kind === 'p' && items[next].list) { i = next - 1; continue; }
    }
    const runs = trimRuns(it.runs);
    if (it.list && runs.length) {
      const { type, level } = it.list;
      while (stack.length && stack[stack.length - 1].level > level) stack.pop();
      if (stack.length && stack[stack.length - 1].level === level && stack[stack.length - 1].block.type !== type) stack.pop();
      if (!stack.length || stack[stack.length - 1].level < level) {
        const block = { type, items: [] };
        if (stack.length) { const parent = stack[stack.length - 1].block.items; parent[parent.length - 1].children.push(block); } else blocks.push(block);
        stack.push({ level, block });
      }
      stack[stack.length - 1].block.items.push({ runs, children: [] });
    } else {
      stack = [];
      if (runs.length) {
        const align = it.align ? { align: it.align } : {};
        const chars = runs.reduce((s, r) => s + (r.text || '').length, 0);
        blocks.push(it.level && chars <= MAX_HEADING_CHARS ? { type: 'h', level: it.level, runs: withoutBold(runs), ...align } : { type: 'p', runs, ...align });
      } else if (!it.after.length) blocks.push({ type: 'p', runs: [] });
    }
    if (it.after.length) { stack = []; blocks.push(...toBlocks(it.after)); }
  }
  return blocks;
}

/** @returns {{ doc: { blocks: object[] }, warnings: string[] }} */
export function hangulResult(items, stats) {
  const isBlank = (b) => !!b && b.type === 'p' && !b.runs.length;
  const blocks = [];
  // Hangul documents use empty paragraphs for spacing: keep at most one in a row, none at the edges or after a table
  for (const b of toBlocks(items)) {
    const prev = blocks[blocks.length - 1];
    if (isBlank(b) && (!prev || isBlank(prev) || prev.type === 'table')) continue;
    blocks.push(b);
  }
  while (isBlank(blocks[blocks.length - 1])) blocks.pop();
  const warnings = [];
  if (stats.images) warnings.push(`지원하지 않는 형식의 그림 ${stats.images}개는 가져오지 못했어요 (PNG·JPEG 만 가능).`);
  if (stats.notes) warnings.push('각주·미주는 가져오지 않아요.');
  if (stats.equations) warnings.push(`수식 ${stats.equations}개는 가져오지 못했어요.`);
  return { doc: { blocks }, warnings };
}
