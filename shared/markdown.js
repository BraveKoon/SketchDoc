// Model <-> Markdown (GitHub-flavoured subset: headings, emphasis, lists, tables, quotes, code, links, images).
import { headingsOf, runsText } from './model.js';
import { slugify } from './text.js';

// ---------------------------------------------------------------------------------------------------------------------
// Export

function escMd(text) {
  return text.replace(/\u00a0/g, ' ').replace(/([\\`*_[\]<>|~])/g, '\\$1');
}

function runsToMd(runs, { inTable = false } = {}) {
  let out = '';
  let i = 0;
  const one = (r) => {
    if (r.br) return inTable ? '<br>' : '  \n';
    let t = r.c ? r.text.replace(/\u00a0/g, ' ') : escMd(r.text);
    if (inTable) t = t.replace(/\n/g, ' ');
    if (r.c) { const fence = t.includes('`') ? '``' : '`'; t = `${fence}${t}${fence}`; }
    else {
      if (!t.trim()) return t;
      const lead = /^\s*/.exec(t)[0]; const trail = /\s*$/.exec(t)[0];
      let core = t.slice(lead.length, t.length - trail.length);
      if (core) {
        if (r.s) core = `~~${core}~~`;
        if (r.b && r.i) core = `***${core}***`; else if (r.b) core = `**${core}**`; else if (r.i) core = `*${core}*`;
        if (r.u) core = `<u>${core}</u>`;
      }
      t = lead + core + trail;
    }
    return t;
  };
  while (i < runs.length) {
    const r = runs[i];
    if (r.href && r.text !== undefined) {
      let j = i; let inner = '';
      while (j < runs.length && runs[j].href === r.href && runs[j].text !== undefined) { inner += one({ ...runs[j], href: undefined }); j++; }
      out += `[${inner}](${r.href.replace(/\)/g, '%29').replace(/ /g, '%20')})`;
      i = j;
    } else { out += one(r); i++; }
  }
  return out;
}

function listToMd(b, depth, lines) {
  b.items.forEach((it, idx) => {
    const marker = b.type === 'ul' ? '-' : `${idx + 1}.`;
    const pad = ' '.repeat(depth * 3);
    const body = runsToMd(it.runs).split('\n');
    lines.push(`${pad}${marker} ${body[0]}`);
    for (const extra of body.slice(1)) lines.push(`${pad}${' '.repeat(marker.length + 1)}${extra}`);
    for (const c of it.children) listToMd(c, depth + 1, lines);
  });
}

/**
 * @param {import('./model.js').Doc} doc
 * @returns {string}
 */
export function docToMarkdown(doc) {
  const out = [];
  const refs = [];
  const entries = headingsOf(doc);
  for (const b of doc.blocks) {
    switch (b.type) {
      case 'p': out.push(b.runs.length ? runsToMd(b.runs) : ''); break;
      case 'h': { out.push(`${'#'.repeat(b.level)} ${runsToMd(b.runs).replace(/\n/g, ' ')}`); break; }
      case 'quote': out.push(runsToMd(b.runs).split('\n').map((l) => `> ${l}`).join('\n')); break;
      case 'code': out.push(`\`\`\`\n${b.text}\n\`\`\``); break;
      case 'hr': out.push('---'); break;
      case 'ul': case 'ol': { const lines = []; listToMd(b, 0, lines); out.push(lines.join('\n')); break; }
      case 'table': {
        const cols = b.rows[0].length;
        const row = (r) => `| ${r.map((c) => runsToMd(c.runs, { inTable: true })).join(' | ')} |`;
        const lines = [row(b.rows[0]), `| ${Array(cols).fill('---').join(' | ')} |`, ...b.rows.slice(1).map(row)];
        out.push(lines.join('\n'));
        break;
      }
      case 'img': {
        if (/^data:/i.test(b.src)) {
          refs.push(`[image-${refs.length + 1}]: ${b.src}`);
          out.push(`![${escMd(b.alt || `사진 ${refs.length}`)}][image-${refs.length}]`);
        } else out.push(`![${escMd(b.alt || '')}](${b.src})`);
        break;
      }
      case 'toc': {
        const used = new Map();
        const lines = ['**목차**', ''];
        for (const e of entries) lines.push(`${'   '.repeat(e.level - 1)}- [${escMd(e.text)}](#${slugify(e.text, used)})`);
        out.push(lines.join('\n'));
        break;
      }
      default: break;
    }
  }
  // collapse the many blank paragraphs that editors produce into at most one empty line between blocks
  let text = out.join('\n\n').replace(/\n{3,}/g, '\n\n');
  if (refs.length) text += `\n\n${refs.join('\n')}`;
  return `${text.trimEnd()}\n`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Import

const URL_RE = /^(?:https?:\/\/|mailto:|tel:)/i;

/** Inline parser: **bold**, *italic*, ~~strike~~, `code`, [text](url), ![alt](src), <u>, <br>, backslash escapes. */
function parseInline(src, fmt, refs, out, imgSink) {
  let buf = '';
  const flush = () => { if (buf) { out.push({ text: buf, ...fmt }); buf = ''; } };
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\' && i + 1 < src.length && /[\\`*_{}[\]()#+\-.!|~<>]/.test(src[i + 1])) { buf += src[i + 1]; i += 2; continue; }
    if (ch === '`') {
      const m = /^(`+)([\s\S]*?[^`])\1(?!`)/.exec(src.slice(i));
      if (m) { flush(); out.push({ text: m[2].replace(/^ (.*) $/, '$1'), ...fmt, c: true }); i += m[0].length; continue; }
    }
    if (ch === '!' && src[i + 1] === '[') {
      const m = /^!\[([^\]]*)\](?:\(([^)\s]+)(?:\s+"[^"]*")?\)|\[([^\]]*)\])/.exec(src.slice(i));
      if (m) {
        const target = m[2] !== undefined ? m[2] : refs.get((m[3] || m[1]).toLowerCase());
        if (target) { flush(); imgSink.push({ type: 'img', src: target, alt: m[1] }); out.push({ imgMarker: imgSink.length - 1 }); i += m[0].length; continue; }
      }
    }
    if (ch === '[') {
      const close = findClosingBracket(src, i);
      if (close > 0) {
        const after = src.slice(close + 1);
        let m = /^\(\s*<?([^)\s>]*)>?(?:\s+"[^"]*")?\s*\)/.exec(after);
        let href;
        let used = 0;
        if (m) { href = m[1]; used = m[0].length; }
        else if ((m = /^\[([^\]]*)\]/.exec(after))) { href = refs.get((m[1] || src.slice(i + 1, close)).toLowerCase()); used = m[0].length; }
        if (href !== undefined) {
          flush();
          const inner = [];
          parseInline(src.slice(i + 1, close), fmt, refs, inner, imgSink);
          for (const r of inner) out.push(r.text !== undefined && href ? { ...r, href: decodeURI(safeDecode(href)) } : r);
          i = close + 1 + used; continue;
        }
      }
    }
    if (ch === '<') {
      let m = /^<(https?:\/\/[^>\s]+)>/.exec(src.slice(i));
      if (m) { flush(); out.push({ text: m[1], ...fmt, href: m[1] }); i += m[0].length; continue; }
      m = /^<(u|ins)>([\s\S]*?)<\/\1>/i.exec(src.slice(i));
      if (m) { flush(); parseInline(m[2], { ...fmt, u: true }, refs, out, imgSink); i += m[0].length; continue; }
      m = /^<br\s*\/?>/i.exec(src.slice(i));
      if (m) { flush(); out.push({ br: true }); i += m[0].length; continue; }
      m = /^<\/?(?:b|strong|i|em|s|del|strike|span|font|mark|sub|sup|small|abbr|kbd|code|p|div|center)\b[^>]*>/i.exec(src.slice(i));
      if (m) {
        // keep the common emphasis tags, drop the rest silently
        const tag = /^<\/?(\w+)/.exec(m[0])[1].toLowerCase();
        if (m[0][1] !== '/' && /^(b|strong|i|em|s|del|strike)$/.test(tag)) {
          const end = src.toLowerCase().indexOf(`</${tag}>`, i + m[0].length);
          if (end > 0) {
            flush();
            const flag = tag === 'b' || tag === 'strong' ? { b: true } : tag === 'i' || tag === 'em' ? { i: true } : { s: true };
            parseInline(src.slice(i + m[0].length, end), { ...fmt, ...flag }, refs, out, imgSink);
            i = end + tag.length + 3; continue;
          }
        }
        i += m[0].length; continue;
      }
    }
    if (ch === '*' || ch === '_' || ch === '~') {
      const run = /^(\*{1,3}|_{1,3}|~~)/.exec(src.slice(i))[0];
      const len = run.length;
      const prev = src[i - 1];
      const canOpen = src[i + len] !== undefined && !/\s/.test(src[i + len]) && (ch !== '_' || !prev || !/[\p{L}\p{N}]/u.test(prev));
      if (canOpen && !(ch === '~' && len !== 2)) {
        let end = -1;
        let from = i + len;
        while (from < src.length) {
          const k = src.indexOf(run, from);
          if (k < 0) break;
          const before = src[k - 1];
          const after = src[k + len];
          if (before && !/\s/.test(before) && before !== '\\' && (ch !== '_' || !after || !/[\p{L}\p{N}]/u.test(after)) && src[k + len] !== ch) { end = k; break; }
          from = k + 1;
        }
        if (end > 0) {
          flush();
          const flag = ch === '~' ? { s: true } : len === 3 ? { b: true, i: true } : len === 2 ? { b: true } : { i: true };
          parseInline(src.slice(i + len, end), { ...fmt, ...flag }, refs, out, imgSink);
          i = end + len; continue;
        }
      }
    }
    if (ch === '\n') { flush(); out.push({ br: true }); i++; continue; }
    buf += ch; i++;
  }
  flush();
}

function safeDecode(s) { try { return decodeURI(s); } catch { return s; } }

function findClosingBracket(s, start) {
  let depth = 0;
  for (let i = start; i < s.length; i++) {
    if (s[i] === '\\') { i++; continue; }
    if (s[i] === '[') depth++;
    else if (s[i] === ']') { depth--; if (depth === 0) return i; }
  }
  return -1;
}

function inlineRuns(text, refs) {
  const out = []; const imgs = [];
  // soft line breaks inside a paragraph are spaces; two trailing spaces or a backslash make a hard break
  const norm = text.replace(/( {2,}|\\)\n/g, '\u0001').replace(/\n/g, ' ').replace(/\u0001/g, '\n');
  parseInline(norm.trim(), {}, refs, out, imgs);
  return { runs: mergeRuns(out), imgs };
}

function mergeRuns(runs) {
  const res = [];
  for (const r of runs) {
    if (r.imgMarker !== undefined) { res.push(r); continue; }
    const p = res[res.length - 1];
    if (p && p.text !== undefined && r.text !== undefined && ['b', 'i', 'u', 's', 'c'].every((k) => !!p[k] === !!r[k]) && p.href === r.href) p.text += r.text;
    else res.push({ ...r });
  }
  return res;
}

/** Splits parsed runs at image markers, emitting blocks via `make`. */
function emit(blocks, text, refs, make) {
  const { runs, imgs } = inlineRuns(text, refs);
  let cur = [];
  const flush = () => { while (cur.length && cur[cur.length - 1].br) cur.pop(); if (cur.length) blocks.push(make(cur)); cur = []; };
  for (const r of runs) {
    if (r.imgMarker !== undefined) { flush(); blocks.push(imgs[r.imgMarker]); } else cur.push(r);
  }
  flush();
}

const isTableSep = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l) && l.includes('-');
const splitRow = (l) => {
  let s = l.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells = []; let cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') { cur += '|'; i++; } else if (s[i] === '|') { cells.push(cur.trim()); cur = ''; } else cur += s[i];
  }
  cells.push(cur.trim());
  return cells;
};

const LIST_RE = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;

function parseBlocks(lines, refs) {
  const blocks = [];
  let i = 0;
  const para = [];
  const flushPara = () => {
    if (!para.length) return;
    emit(blocks, para.join('\n'), refs, (runs) => ({ type: 'p', runs }));
    para.length = 0;
  };
  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*$/.test(line)) { flushPara(); i++; continue; }
    const fence = /^(\s*)(```+|~~~+)\s*[\w-]*\s*$/.exec(line);
    if (fence) {
      flushPara();
      const code = []; i++;
      while (i < lines.length && !new RegExp(`^\\s*${fence[2][0]}{${fence[2].length},}\\s*$`).test(lines[i])) { code.push(lines[i].replace(new RegExp(`^ {0,${fence[1].length}}`), '')); i++; }
      i++;
      blocks.push({ type: 'code', text: code.join('\n') });
      continue;
    }
    const atx = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (atx) {
      flushPara();
      emit(blocks, atx[2], refs, (runs) => ({ type: 'h', level: Math.min(atx[1].length, 3), runs }));
      i++; continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line) && !para.length) { blocks.push({ type: 'hr' }); i++; continue; }
    if (para.length && /^\s{0,3}(=+|-+)\s*$/.test(line) && !LIST_RE.test(line)) {
      const level = line.trim()[0] === '=' ? 1 : 2;
      const t = para.join('\n'); para.length = 0;
      emit(blocks, t, refs, (runs) => ({ type: 'h', level, runs }));
      i++; continue;
    }
    if (/^\s{0,3}>/.test(line)) {
      flushPara();
      const q = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) { q.push(lines[i].replace(/^\s{0,3}>\s?/, '')); i++; }
      const inner = parseBlocks(q, refs);
      const runs = [];
      for (const b of inner) {
        if (b.type === 'img') { blocks.push(b); continue; }
        const r = b.runs || (b.type === 'code' ? [{ text: b.text, c: true }] : []);
        if (r.length) { if (runs.length) runs.push({ br: true }); runs.push(...r); }
      }
      if (runs.length) blocks.push({ type: 'quote', runs });
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1]) && splitRow(line).length === splitRow(lines[i + 1]).length) {
      flushPara();
      const head = splitRow(line);
      const rows = [head.map((c) => ({ runs: inlineRuns(c, refs).runs.filter((r) => r.imgMarker === undefined), header: true }))];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && !/^\s*$/.test(lines[i])) {
        const cells = splitRow(lines[i]);
        while (cells.length < head.length) cells.push('');
        rows.push(cells.slice(0, head.length).map((c) => ({ runs: inlineRuns(c, refs).runs.filter((r) => r.imgMarker === undefined), header: false })));
        i++;
      }
      blocks.push({ type: 'table', rows });
      continue;
    }
    const li = LIST_RE.exec(line);
    if (li && !(para.length && !/^\d/.test(li[2]) === false && false)) {
      flushPara();
      const [list, next] = parseList(lines, i, refs);
      blocks.push(list); i = next; continue;
    }
    if (/^\[[^\]]+\]:\s*\S+/.test(line)) { i++; continue; } // link reference definition (collected earlier)
    if (/^\s*<(?!\/?(?:b|strong|i|em|u|s|del|a|span|code|br)\b)[^>]+>\s*$/i.test(line)) { i++; continue; } // stray block-level HTML tag line
    para.push(line.replace(/^\s{0,3}/, ''));
    i++;
  }
  flushPara();
  return blocks;
}

function parseList(lines, start, refs) {
  const first = LIST_RE.exec(lines[start]);
  const baseIndent = first[1].replace(/\t/g, '    ').length;
  const ordered = /\d/.test(first[2]);
  const list = { type: ordered ? 'ol' : 'ul', items: [] };
  let i = start;
  while (i < lines.length) {
    const m = LIST_RE.exec(lines[i]);
    if (!m) break;
    const indent = m[1].replace(/\t/g, '    ').length;
    if (indent < baseIndent) break;
    if (indent >= baseIndent + 2 && list.items.length) {
      // nested list belongs to the previous item
      const [sub, next] = parseList(lines, i, refs);
      list.items[list.items.length - 1].children.push(sub);
      i = next; continue;
    }
    if ((/\d/.test(m[2])) !== ordered) break;
    let text = m[3].replace(/^\[( |x|X)\]\s+/, (mm, c) => (c === ' ' ? '☐ ' : '☑ '));
    i++;
    // continuation lines of this item (indented, non-list, non-blank)
    while (i < lines.length && lines[i].trim() !== '' && !LIST_RE.test(lines[i]) && /^\s+/.test(lines[i])) { text += `\n${lines[i].trim()}`; i++; }
    const { runs } = inlineRuns(text, refs);
    list.items.push({ runs: runs.filter((r) => r.imgMarker === undefined), children: [] });
    // blank lines between items are allowed ("loose" lists)
    let j = i;
    while (j < lines.length && lines[j].trim() === '') j++;
    if (j > i && j < lines.length && LIST_RE.test(lines[j]) && LIST_RE.exec(lines[j])[1].replace(/\t/g, '    ').length >= baseIndent) i = j;
  }
  return [list, i];
}

/**
 * @param {string} md
 * @returns {import('./model.js').Doc}
 */
export function markdownToDoc(md) {
  const text = String(md || '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const refs = new Map();
  const lines = [];
  let inFence = false;
  for (const l of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(l)) inFence = !inFence;
    const m = !inFence && /^\s{0,3}\[([^\]]+)\]:\s*(\S+)(?:\s+"[^"]*")?\s*$/.exec(l);
    if (m) refs.set(m[1].toLowerCase(), m[2].replace(/^<|>$/g, '')); else lines.push(l.replace(/\t/g, '    '));
  }
  // YAML front matter
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1);
    if (end > 0) lines.splice(0, end + 1);
  }
  const blocks = parseBlocks(lines, refs);
  return { blocks };
}

/** Plain text → one paragraph per non-empty line; runs of blank lines are kept as single empty paragraphs. */
export function textToDoc(text) {
  const lines = String(text || '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
  const blocks = [];
  let blank = 0;
  for (const l of lines) {
    if (l.trim() === '') { blank++; continue; }
    if (blank > 0 && blocks.length) blocks.push({ type: 'p', runs: [] });
    blank = 0;
    blocks.push({ type: 'p', runs: [{ text: l.replace(/\s+$/, '') }] });
  }
  return { blocks };
}

export function docToText(doc) {
  const lines = [];
  const list = (b, depth) => b.items.forEach((it, idx) => {
    lines.push(`${'    '.repeat(depth)}${b.type === 'ul' ? '-' : `${idx + 1}.`} ${runsText(it.runs).replace(/\n/g, ' ')}`);
    it.children.forEach((c) => list(c, depth + 1));
  });
  for (const b of doc.blocks) {
    if (b.type === 'p' || b.type === 'h' || b.type === 'quote') lines.push(runsText(b.runs).replace(/\u00a0/g, ' '));
    else if (b.type === 'code') lines.push(b.text);
    else if (b.type === 'ul' || b.type === 'ol') list(b, 0);
    else if (b.type === 'table') for (const r of b.rows) lines.push(r.map((c) => runsText(c.runs).replace(/\n/g, ' ')).join('\t'));
    else if (b.type === 'hr') lines.push('----------');
    else if (b.type === 'toc') { lines.push('목차'); for (const e of headingsOf(doc)) lines.push(`${'  '.repeat(e.level - 1)}${e.text}`); }
    // blank line between blocks keeps paragraphs readable
    if (b.type !== 'ul' && b.type !== 'ol') lines.push('');
  }
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}
