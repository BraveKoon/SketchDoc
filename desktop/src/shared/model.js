// Document model shared by every converter.
//   Doc    = { blocks: Block[] }
//   Block  = { type:'p'|'h'|'quote', runs, align?, level? }      (h: level 1-3)
//          | { type:'code', text }
//          | { type:'ul'|'ol', items: { runs, children: Block[] }[] }
//          | { type:'table', rows: { runs, header }[][] }
//          | { type:'img', src, alt, width? }                     (width = percent of the text column)
//          | { type:'hr' } | { type:'toc' }
//   Run    = { text, b?, i?, u?, s?, c?, href? } | { br: true }
// The editor stores HTML; htmlToDoc / docToHtml translate between that subset and this model.
import { escapeAttr, escapeHtml, parseMarkup } from './xml.js';

const INLINE_FLAGS = ['b', 'i', 'u', 's', 'c'];
const BLOCK_TAGS = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'address', 'figure', 'figcaption', 'details', 'summary', 'center']);
const SKIP_TAGS = new Set(['script', 'style', 'head', 'title', 'meta', 'link', 'noscript', 'template', 'svg', 'canvas', 'button', 'select', 'textarea', 'input']);

const styleOf = (el) => {
  const out = {};
  for (const part of (el.attrs.style || '').split(';')) {
    const k = part.indexOf(':');
    if (k > 0) out[part.slice(0, k).trim().toLowerCase()] = part.slice(k + 1).trim().toLowerCase();
  }
  return out;
};

function alignOf(el) {
  const a = styleOf(el)['text-align'] || (el.attrs.align || '').toLowerCase();
  if (a === 'center' || a === 'right' || a === 'justify') return a;
  return undefined;
}

function applyInlineTag(el, fmt) {
  const f = { ...fmt };
  const st = styleOf(el);
  switch (el.tag) {
    case 'b': case 'strong': if (!/^(normal|400)$/.test(st['font-weight'] || '')) f.b = true; break;
    case 'i': case 'em': case 'cite': case 'dfn': case 'var': f.i = true; break;
    case 'u': case 'ins': f.u = true; break;
    case 's': case 'strike': case 'del': f.s = true; break;
    case 'code': case 'kbd': case 'samp': case 'tt': f.c = true; break;
    case 'a': if (el.attrs.href && !el.attrs.href.startsWith('#')) f.href = el.attrs.href; break;
    default: break;
  }
  const fw = st['font-weight'];
  if (fw && (fw === 'bold' || fw === 'bolder' || Number(fw) >= 600)) f.b = true;
  if (st['font-style'] === 'italic' || st['font-style'] === 'oblique') f.i = true;
  const td = st['text-decoration'] || st['text-decoration-line'] || '';
  if (td.includes('underline')) f.u = true;
  if (td.includes('line-through')) f.s = true;
  if (/monospace|consolas|courier/.test(st['font-family'] || '') && el.tag !== 'a') f.c = true;
  return f;
}

function imgBlock(el) {
  const src = el.attrs.src || '';
  if (!src) return null;
  const st = styleOf(el);
  let width = Number(el.attrs['data-w']);
  if (!width) { const m = /^(\d+(?:\.\d+)?)%$/.exec(st.width || ''); if (m) width = Number(m[1]); }
  const block = { type: 'img', src, alt: el.attrs.alt || '' };
  if (width > 0 && width < 100) block.width = Math.round(width);
  return block;
}

function addText(runs, text, fmt, pre) {
  if (!text) return;
  if (!pre) text = text.replace(/[ \t\r\n\f]+/g, ' ');
  else text = text.replace(/\r\n?/g, '\n');
  if (!text) return;
  const run = { text };
  for (const k of INLINE_FLAGS) if (fmt[k]) run[k] = true;
  if (fmt.href) run.href = fmt.href;
  runs.push(run);
}

/** Collects inline content of `nodes` into `runs`. `{img}` pseudo-runs mark images that must become blocks. */
function inlineInto(nodes, runs, fmt, pre) {
  for (const node of nodes) {
    if (typeof node === 'string') { addText(runs, node, fmt, pre); continue; }
    if (SKIP_TAGS.has(node.tag)) continue;
    if (node.tag === 'br') { runs.push({ br: true }); continue; }
    if (node.tag === 'img') { const b = imgBlock(node); if (b) runs.push({ img: b }); continue; }
    if (node.attrs && node.attrs['data-toc'] !== undefined) continue;
    inlineInto(node.children, runs, applyInlineTag(node, fmt), pre);
  }
}

function tidyRuns(runs) {
  // merge equal neighbours, drop leading/trailing breaks and edge spaces
  const out = [];
  for (const r of runs) {
    if (r.text === '') continue;
    const prev = out[out.length - 1];
    if (prev && prev.text !== undefined && r.text !== undefined &&
        INLINE_FLAGS.every((k) => !!prev[k] === !!r[k]) && prev.href === r.href) prev.text += r.text;
    else out.push({ ...r });
  }
  while (out.length && out[0].br) out.shift();
  while (out.length && out[out.length - 1].br) out.pop();
  if (out.length && out[0].text !== undefined) { out[0].text = out[0].text.replace(/^ +/, ''); if (!out[0].text) out.shift(); }
  const last = out[out.length - 1];
  if (last && last.text !== undefined) { last.text = last.text.replace(/ +$/, ''); if (!last.text) out.pop(); }
  return out;
}

const hasContent = (runs) => runs.some((r) => r.img || r.br || (r.text !== undefined && r.text.trim() !== ''));

/** Turns a run list that may contain `{img}` markers into blocks (images become their own blocks). */
function runsToBlocks(runs, make) {
  const out = [];
  let cur = [];
  const flush = () => { const t = tidyRuns(cur); if (hasContent(t)) out.push(make(t)); cur = []; };
  for (const r of runs) {
    if (r.img) { flush(); out.push(r.img); } else cur.push(r);
  }
  flush();
  return out;
}

function flattenToRuns(blocks) {
  // for quote / table cells: block structure collapses into runs separated by line breaks
  const runs = [];
  const sep = () => { if (runs.length && !runs[runs.length - 1].br) runs.push({ br: true }); };
  const walk = (list, prefix) => {
    for (const b of list) {
      if (b.type === 'p' || b.type === 'h' || b.type === 'quote') { sep(); if (prefix) runs.push({ text: prefix }); runs.push(...b.runs); }
      else if (b.type === 'code') { sep(); runs.push({ text: b.text.replace(/\n/g, ' '), c: true }); }
      else if (b.type === 'ul' || b.type === 'ol') {
        b.items.forEach((it, idx) => {
          sep(); runs.push({ text: b.type === 'ul' ? '• ' : `${idx + 1}. ` }); runs.push(...it.runs);
          if (it.children.length) walk(it.children, '');
        });
      }
    }
  };
  walk(blocks, '');
  return tidyRuns(runs);
}

function parseList(el, ctx) {
  const ordered = el.tag === 'ol';
  const items = [];
  for (const child of el.children) {
    if (typeof child === 'string') continue;
    if (child.tag === 'li') {
      const item = { runs: [], children: [] };
      const loose = [];
      const flushLoose = () => {
        if (!loose.length) return;
        const r = tidyRuns(loose.splice(0));
        if (r.length) { if (item.runs.length) item.runs.push({ br: true }); item.runs.push(...r); }
      };
      for (const c of child.children) {
        if (typeof c !== 'string' && (c.tag === 'ul' || c.tag === 'ol')) { flushLoose(); item.children.push(parseList(c, ctx)); }
        else if (typeof c !== 'string' && BLOCK_TAGS.has(c.tag)) {
          flushLoose();
          const tmp = [];
          inlineInto(c.children, tmp, {}, false);
          const r = tidyRuns(tmp.filter((x) => !x.img));
          if (r.length) { if (item.runs.length) item.runs.push({ br: true }); item.runs.push(...r); }
        } else inlineInto([c], loose, {}, false);
      }
      flushLoose();
      item.runs = tidyRuns(item.runs);
      items.push(item);
    } else if (child.tag === 'ul' || child.tag === 'ol') {
      // browsers emit a list directly inside a list when indenting: it belongs to the previous item
      if (!items.length) items.push({ runs: [], children: [] });
      items[items.length - 1].children.push(parseList(child, ctx));
    }
  }
  return { type: ordered ? 'ol' : 'ul', items };
}

function parseTable(el, ctx) {
  const rows = [];
  const collect = (node) => {
    for (const c of node.children) {
      if (typeof c === 'string') continue;
      if (c.tag === 'tr') {
        const cells = [];
        for (const td of c.children) {
          if (typeof td === 'string' || (td.tag !== 'td' && td.tag !== 'th')) continue;
          const blocks = blocksFrom(td.children, { ...ctx, inCell: true });
          const runs = flattenToRuns(blocks.filter((b) => b.type !== 'img'));
          cells.push({ runs, header: td.tag === 'th' });
          const span = Math.min(Number(td.attrs.colspan) || 1, 50);
          for (let k = 1; k < span; k++) cells.push({ runs: [], header: td.tag === 'th' });
        }
        if (cells.length) rows.push(cells);
      } else if (c.tag === 'thead' || c.tag === 'tbody' || c.tag === 'tfoot') collect(c);
    }
  };
  collect(el);
  const width = Math.max(0, ...rows.map((r) => r.length));
  for (const r of rows) while (r.length < width) r.push({ runs: [], header: false });
  return { type: 'table', rows };
}

function blocksFrom(nodes, ctx) {
  const out = [];
  let runs = [];
  const flush = () => { out.push(...runsToBlocks(runs, (t) => ({ type: 'p', runs: t, ...(ctx.align ? { align: ctx.align } : {}) }))); runs = []; };
  for (const node of nodes) {
    if (typeof node === 'string') { addText(runs, node, {}, false); continue; }
    const tag = node.tag;
    if (SKIP_TAGS.has(tag)) continue;
    if (node.attrs['data-toc'] !== undefined) { flush(); out.push({ type: 'toc' }); continue; }
    if (/^h[1-6]$/.test(tag)) {
      flush();
      const tmp = []; inlineInto(node.children, tmp, {}, false);
      const level = Math.min(Number(tag[1]), 3);
      const align = alignOf(node);
      out.push(...runsToBlocks(tmp, (t) => ({ type: 'h', level, runs: t, ...(align ? { align } : {}) })));
    } else if (tag === 'ul' || tag === 'ol') { flush(); out.push(parseList(node, ctx)); }
    else if (tag === 'table') { flush(); const t = parseTable(node, ctx); if (t.rows.length) out.push(t); }
    else if (tag === 'hr') { flush(); out.push({ type: 'hr' }); }
    else if (tag === 'blockquote') {
      flush();
      const inner = blocksFrom(node.children, { ...ctx, align: undefined });
      for (const b of inner) if (b.type === 'img') out.push(b);
      const r = flattenToRuns(inner.filter((b) => b.type !== 'img'));
      if (r.length) out.push({ type: 'quote', runs: r });
    } else if (tag === 'pre') {
      flush();
      const tmp = [];
      inlineInto(node.children, tmp, {}, true);
      const text = tmp.map((r) => (r.br ? '\n' : r.text || '')).join('').replace(/\n+$/, '');
      out.push({ type: 'code', text });
    } else if (BLOCK_TAGS.has(tag)) {
      flush();
      const align = alignOf(node) || ctx.align;
      const inner = blocksFrom(node.children, { ...ctx, align });
      if (inner.length) out.push(...inner);
      else if (tag === 'p' && !ctx.inCell) out.push({ type: 'p', runs: [], ...(align ? { align } : {}) });
    } else if (tag === 'br') { runs.push({ br: true }); }
    else if (tag === 'img') { const b = imgBlock(node); if (b) runs.push({ img: b }); }
    else if (tag === 'li') { flush(); out.push(parseList({ tag: 'ul', attrs: {}, children: [node] }, ctx)); }
    else if (tag === 'tr' || tag === 'td' || tag === 'th' || tag === 'tbody' || tag === 'thead') {
      flush(); out.push(...blocksFrom(node.children, ctx));
    } else {
      inlineInto([node], runs, {}, false);
    }
  }
  flush();
  return out;
}

/** Parses editor/clipboard/imported HTML into the document model. */
export function htmlToDoc(html) {
  const root = parseMarkup(String(html || ''), { html: true });
  let nodes = root.children;
  // unwrap <html><body>
  const unwrap = (list) => {
    const els = list.filter((n) => typeof n !== 'string');
    if (els.length === 1 && (els[0].tag === 'html' || els[0].tag === 'body') && list.every((n) => typeof n !== 'string' || !n.trim())) return unwrap(els[0].children);
    return list;
  };
  nodes = unwrap(nodes);
  const blocks = blocksFrom(nodes, {});
  return { blocks };
}

// ---------------------------------------------------------------------------------------------------------------------
// Model → editor HTML

function runsToHtml(runs) {
  let html = '';
  let i = 0;
  while (i < runs.length) {
    const r = runs[i];
    if (r.href && r.text !== undefined) {
      let j = i;
      let inner = '';
      while (j < runs.length && runs[j].href === r.href && runs[j].text !== undefined) { inner += runRaw(runs[j]); j++; }
      html += `<a href="${escapeAttr(r.href)}">${inner}</a>`;
      i = j;
    } else { html += runRaw(r); i++; }
  }
  return html;
}

function runRaw(r) {
  if (r.br) return '<br>';
  let t = escapeHtml(r.text);
  if (r.c) t = `<code>${t}</code>`;
  if (r.s) t = `<s>${t}</s>`;
  if (r.u) t = `<u>${t}</u>`;
  if (r.i) t = `<i>${t}</i>`;
  if (r.b) t = `<b>${t}</b>`;
  return t;
}

const alignAttr = (b) => (b.align ? ` style="text-align:${b.align}"` : '');

/** Heading list used for the outline panel, the auto table of contents and heading anchors. */
export function headingsOf(doc) {
  const out = [];
  for (const b of doc.blocks) if (b.type === 'h') out.push({ level: b.level, text: runsText(b.runs).trim(), index: out.length });
  return out;
}

export function runsText(runs) {
  let s = '';
  for (const r of runs) s += r.br ? '\n' : r.text || '';
  return s;
}

export function tocHtml(entries) {
  const links = entries.map((e) => `<a class="toc-${e.level}" href="#sd-h-${e.index}">${escapeHtml(e.text || '(제목 없음)')}</a>`).join('');
  return `<nav class="toc" data-toc="1" contenteditable="false"><div class="toc-title">목차</div>${links || '<div class="toc-empty">제목 스타일을 쓴 글이 아직 없어요. 제목 1·2·3 을 쓰면 여기에 나타나요.</div>'}</nav>`;
}

export function blocksToHtml(blocks, ctx) {
  let h = 0;
  const heads = ctx.entries;
  const one = (b) => {
    switch (b.type) {
      case 'p': return b.runs.length ? `<p${alignAttr(b)}>${runsToHtml(b.runs)}</p>` : `<p${alignAttr(b)}><br></p>`;
      case 'h': { const id = `sd-h-${h++}`; return `<h${b.level} id="${id}"${alignAttr(b)}>${runsToHtml(b.runs)}</h${b.level}>`; }
      case 'quote': return `<blockquote>${runsToHtml(b.runs)}</blockquote>`;
      case 'code': return `<pre>${escapeHtml(b.text)}</pre>`;
      case 'hr': return '<hr>';
      case 'toc': return tocHtml(heads);
      case 'img': return `<p><img src="${escapeAttr(b.src)}" alt="${escapeAttr(b.alt || '')}"${b.width ? ` data-w="${b.width}" style="width:${b.width}%"` : ''}></p>`;
      case 'ul': case 'ol': return listToHtml(b);
      case 'table': {
        const rows = b.rows.map((r) => `<tr>${r.map((c) => `<${c.header ? 'th' : 'td'}>${c.runs.length ? runsToHtml(c.runs) : '<br>'}</${c.header ? 'th' : 'td'}>`).join('')}</tr>`).join('');
        return `<table><tbody>${rows}</tbody></table>`;
      }
      default: return '';
    }
  };
  return blocks.map(one).join('');
}

function listToHtml(b) {
  const items = b.items.map((it) => `<li>${runsToHtml(it.runs)}${it.children.map(listToHtml).join('')}</li>`).join('');
  return `<${b.type}>${items}</${b.type}>`;
}

/** Model → the clean HTML subset the editor edits and stores. */
export function docToHtml(doc) {
  const entries = headingsOf(doc);
  const html = blocksToHtml(doc.blocks, { entries });
  return html || '<p><br></p>';
}

/** Re-serialises arbitrary (pasted / imported / edited) HTML into the editor's clean subset. */
export function normalizeHtml(html) {
  return docToHtml(htmlToDoc(html));
}

export function plainText(doc) {
  const lines = [];
  const pushList = (b, depth) => {
    b.items.forEach((it, idx) => {
      lines.push(`${'  '.repeat(depth)}${b.type === 'ul' ? '•' : `${idx + 1}.`} ${runsText(it.runs).replace(/\n/g, ' ')}`);
      for (const c of it.children) pushList(c, depth + 1);
    });
  };
  for (const b of doc.blocks) {
    if (b.type === 'p' || b.type === 'h' || b.type === 'quote') lines.push(runsText(b.runs));
    else if (b.type === 'code') lines.push(b.text);
    else if (b.type === 'ul' || b.type === 'ol') pushList(b, 0);
    else if (b.type === 'table') for (const r of b.rows) lines.push(r.map((c) => runsText(c.runs).replace(/\n/g, ' ')).join('\t'));
    else if (b.type === 'hr') lines.push('---');
    else if (b.type === 'toc') {
      lines.push('목차');
      for (const e of headingsOf(doc)) lines.push(`${'  '.repeat(e.level - 1)}${e.text}`);
    }
  }
  return lines.join('\n');
}

/** All text a person would count as "written": headings, paragraphs, list items, table cells (images/TOC excluded). */
export function countableText(doc) {
  const parts = [];
  const walkList = (b) => b.items.forEach((it) => { parts.push(runsText(it.runs)); it.children.forEach(walkList); });
  for (const b of doc.blocks) {
    if (b.type === 'p' || b.type === 'h' || b.type === 'quote') parts.push(runsText(b.runs));
    else if (b.type === 'code') parts.push(b.text);
    else if (b.type === 'ul' || b.type === 'ol') walkList(b);
    else if (b.type === 'table') for (const r of b.rows) for (const c of r) parts.push(runsText(c.runs));
  }
  return parts.join('\n');
}

export function hasImages(doc) { return doc.blocks.some((b) => b.type === 'img'); }
