// Model -> PDF with pdf-lib. A small layout engine (A4, wrapped Korean/Latin text, lists, tables, images, links,
// table of contents with page numbers, page numbers in the footer). Fonts are supplied by the host (bundled Pretendard).
import fontkit from '@pdf-lib/fontkit';
import { openTtf } from './ttf.js';
import { PDFArray, PDFDocument, PDFName, PDFString, degrees, rgb } from 'pdf-lib';
import { loadEmbeddable } from './image.js';
import { headingsOf } from './model.js';

const PAGE_W = 595.28, PAGE_H = 841.89;
const M_LEFT = 62, M_RIGHT = 62, M_TOP = 64, M_BOTTOM = 72;
const CONTENT_W = PAGE_W - M_LEFT - M_RIGHT;
const BASE = 11;
const LH = 1.62;
const HEAD = { 1: { size: 22, before: 18, after: 8 }, 2: { size: 17, before: 14, after: 6 }, 3: { size: 14, before: 12, after: 5 } };

const hex = (h) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const C = { text: hex('#25211E'), muted: hex('#6B6259'), accent: hex('#D97757'), link: hex('#1F5FAA'), border: hex('#BDB4A2'), head: hex('#EFEAE0'), code: hex('#F1EEE6'), rule: hex('#C9C0AE'), page: hex('#8A8178') };

const SAFE_LINK = /^(https?:|mailto:|tel:)/i;
const isCjk = (ch) => /[぀-ヿ㐀-䶿一-鿿＀-￯]/.test(ch);

/** Every string the PDF may draw (used to decide which glyphs to embed). */
function* docStrings(doc) {
  const runs = function* (rs) { for (const r of rs) if (r.text) yield r.text; };
  const list = function* (b) { for (const it of b.items) { yield* runs(it.runs); for (const c of it.children) yield* list(c); } };
  for (const b of doc.blocks) {
    if (b.runs) yield* runs(b.runs);
    else if (b.type === 'code') yield b.text;
    else if (b.type === 'ul' || b.type === 'ol') yield* list(b);
    else if (b.type === 'table') for (const row of b.rows) for (const c of row) yield* runs(c.runs);
    else if (b.type === 'img') yield `[사진: ${b.alt || '지원하지 않는 형식'}]`;
    else if (b.type === 'toc') { yield '목차 제목 스타일을 쓴 글이 아직 없어요. (제목 없음)'; for (const e of headingsOf(doc)) yield e.text; }
  }
}

/**
 * @param {import('./model.js').Doc} doc
 * @param {{ title?: string, fonts: { regular: Uint8Array, bold: Uint8Array }, now?: Date }} opts
 * @returns {Promise<Uint8Array>}
 */
export async function docToPdf(doc, { title = '', fonts, now = new Date() } = {}) {
  if (!fonts || !fonts.regular || !fonts.bold) throw new Error('PDF 글꼴을 불러오지 못했어요.');
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(title || '문서');
  pdf.setProducer('SketchDoc');
  pdf.setCreator('SketchDoc');
  pdf.setLanguage('ko-KR');
  pdf.setCreationDate(now);
  pdf.setModificationDate(now);

  // Only glyphs that exist in both weights are drawn; anything else becomes a box instead of a blank.
  const regularFont = openTtf(fonts.regular);
  const boldFont = openTtf(fonts.bold);
  const clean = (t) => {
    let out = '';
    for (const ch of t.replace(/\u00a0/g, ' ').replace(/\t/g, '    ').replace(/[\u200b-\u200d\ufeff\u2028\u2029]/g, '')) {
      const cp = ch.codePointAt(0);
      if (cp < 0x20 && ch !== '\n') continue;
      out += ch === '\n' || ch === ' ' || (regularFont.has(cp) && boldFont.has(cp)) ? ch : '\u25a1';
    }
    return out;
  };
  const used = new Set([...' 0123456789./·•◦▪□-()']);
  for (const s of docStrings(doc)) for (const ch of clean(s)) used.add(ch);
  const cps = [...used].map((c) => c.codePointAt(0));
  const regular = await pdf.embedFont(regularFont.subset(cps), { subset: false });
  const bold = await pdf.embedFont(boldFont.subset(cps), { subset: false });

  const widthCache = new Map();
  const measure = (text, isBold, size) => {
    const key = `${isBold ? 'b' : 'r'}${size}|${text}`;
    let w = widthCache.get(key);
    if (w === undefined) { w = (isBold ? bold : regular).widthOfTextAtSize(text, size); if (widthCache.size > 60000) widthCache.clear(); widthCache.set(key, w); }
    return w;
  };

  const pages = [];
  let page = null;
  let y = 0;
  const newPage = () => { page = pdf.addPage([PAGE_W, PAGE_H]); pages.push(page); y = PAGE_H - M_TOP; return page; };
  newPage();
  const ensure = (h) => { if (y - h < M_BOTTOM) newPage(); };

  const headingPos = [];       // heading index -> { page, y }
  const tocSlots = [];          // { page, x, baseline, size, index, rect }
  const imageCache = new Map();
  const annotations = [];       // deferred internal links

  // ------------------------------------------------------------------ inline layout
  /** Turns runs into atoms ({word|space|br}) carrying their style. */
  const atomsOf = (runs, base) => {
    const atoms = [];
    for (const r of runs) {
      if (r.br) { atoms.push({ kind: 'br' }); continue; }
      const st = { size: base.size, b: base.b || !!r.b, i: !!r.i, u: !!r.u, s: !!r.s, c: !!r.c, color: base.color, href: r.href && SAFE_LINK.test(r.href) ? r.href : undefined };
      if (st.href) { st.u = true; st.color = C.link; }
      const text = clean(r.text);
      const re = /(\s+)|(\S+)/g;
      let m;
      while ((m = re.exec(text))) {
        if (m[1]) atoms.push({ kind: 'space', text: ' ', w: measure(' ', st.b, st.size), st });
        else {
          // split long CJK-ideograph runs so they can wrap; Hangul words stay whole (eojeol)
          const word = m[2];
          const pieces = /[぀-ヿ㐀-䶿一-鿿]/.test(word) ? [...word].reduce((acc, ch) => { if (isCjk(ch) || !acc.length || isCjk(acc[acc.length - 1].slice(-1))) acc.push(ch); else acc[acc.length - 1] += ch; return acc; }, []) : [word];
          for (const p of pieces) atoms.push({ kind: 'word', text: p, w: measure(p, st.b, st.size), st });
        }
      }
    }
    return atoms;
  };

  /** Greedy line breaking. First line may be narrower/wider through `firstWidth`. */
  const breakLines = (atoms, width, firstWidth = width) => {
    const lines = [];
    let cur = { items: [], w: 0, size: 0 };
    const limit = () => (lines.length === 0 ? firstWidth : width);
    const push = (hard = false) => {
      while (cur.items.length && cur.items[cur.items.length - 1].kind === 'space') { cur.w -= cur.items.pop().w; }
      cur.hard = hard;
      lines.push(cur);
      cur = { items: [], w: 0, size: 0 };
    };
    for (const a of atoms) {
      if (a.kind === 'br') { push(true); continue; }
      if (a.kind === 'space') { if (cur.items.length) { cur.items.push(a); cur.w += a.w; cur.size = Math.max(cur.size, a.st.size); } continue; }
      if (cur.w + a.w <= limit() + 0.01) { cur.items.push(a); cur.w += a.w; cur.size = Math.max(cur.size, a.st.size); continue; }
      if (cur.items.length) push();
      if (a.w <= limit()) { cur.items.push(a); cur.w = a.w; cur.size = a.st.size; continue; }
      // a single word wider than the line: split by character
      let rest = [...a.text];
      while (rest.length) {
        let take = 0; let w = 0;
        while (take < rest.length) {
          const cw = measure(rest[take], a.st.b, a.st.size);
          if (w + cw > limit() && take > 0) break;
          w += cw; take++;
        }
        const chunk = rest.slice(0, take).join('');
        cur.items.push({ ...a, text: chunk, w }); cur.w = w; cur.size = Math.max(cur.size, a.st.size);
        rest = rest.slice(take);
        if (rest.length) push();
      }
    }
    if (cur.items.length || !lines.length || atoms.length === 0) { cur.hard = true; while (cur.items.length && cur.items[cur.items.length - 1].kind === 'space') cur.w -= cur.items.pop().w; lines.push(cur); }
    else if (lines.length) lines[lines.length - 1].hard = true;
    for (const l of lines) if (!l.size) l.size = BASE;
    return lines;
  };

  const addLink = (p, x1, y1, x2, y2, href) => {
    const ctx = pdf.context;
    const annot = ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [x1, y1, x2, y2], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of(encodeURI(href)) } });
    p.node.addAnnot(ctx.register(annot));
  };

  /** Draws one broken line whose top edge is at `top`. Returns nothing; caller advances y. */
  const drawLine = (line, x, top, maxW, align, justify) => {
    const lh = line.size * LH;
    const baseline = top - (lh - line.size) / 2 - line.size * 0.82;
    let offset = 0;
    let extra = 0;
    if (align === 'center') offset = (maxW - line.w) / 2;
    else if (align === 'right') offset = maxW - line.w;
    else if (justify && !line.hard) {
      const spaces = line.items.filter((a) => a.kind === 'space').length;
      if (spaces) extra = (maxW - line.w) / spaces;
    }
    let cx = x + Math.max(0, offset);
    // group consecutive items sharing a link so the annotation is one rectangle
    let linkStart = null;
    const flushLink = (endX, st) => { if (linkStart) { addLink(page, linkStart.x, baseline - st.size * 0.25, endX, baseline + st.size * 0.9, linkStart.href); linkStart = null; } };
    let lastSt = null;
    for (const a of line.items) {
      const st = a.st; const w = a.w + (a.kind === 'space' ? extra : 0);
      if (st.c) page.drawRectangle({ x: cx, y: baseline - st.size * 0.28, width: w, height: st.size * 1.3, color: C.code });
      if (a.kind === 'word' || a.kind === 'space') {
        // spaces are drawn too, so copying/searching text in the PDF keeps word breaks
        page.drawText(a.text, { x: cx, y: baseline, size: st.size, font: st.b ? bold : regular, color: st.color, ...(st.i ? { xSkew: degrees(11) } : {}) });
      }
      if (st.u) page.drawLine({ start: { x: cx, y: baseline - st.size * 0.14 }, end: { x: cx + w, y: baseline - st.size * 0.14 }, thickness: Math.max(0.5, st.size / 22), color: st.color });
      if (st.s) page.drawLine({ start: { x: cx, y: baseline + st.size * 0.3 }, end: { x: cx + w, y: baseline + st.size * 0.3 }, thickness: Math.max(0.5, st.size / 22), color: st.color });
      if (st.href) {
        if (linkStart && linkStart.href !== st.href) flushLink(cx, lastSt);
        if (!linkStart) linkStart = { x: cx, href: st.href };
      } else if (linkStart) flushLink(cx, lastSt);
      cx += w; lastSt = st;
    }
    if (linkStart) flushLink(cx, lastSt);
    return baseline;
  };

  /** Lays out and draws a text flow across pages. Returns the baseline of the first line (for list markers). */
  const flow = (atoms, { x = M_LEFT, width = CONTENT_W, align, justify = false, firstWidth, onFirst } = {}) => {
    const lines = breakLines(atoms, width, firstWidth ?? width);
    let first = true;
    for (const line of lines) {
      const lh = line.size * LH;
      ensure(lh);
      const lx = first && firstWidth !== undefined ? x + (width - firstWidth) : x;
      const base = drawLine(line, lx, y, first && firstWidth !== undefined ? firstWidth : width, align, justify);
      if (first && onFirst) onFirst(base, y);
      y -= lh; first = false;
    }
  };

  const bodyAtoms = (runs, extra = {}) => atomsOf(runs, { size: BASE, b: false, color: C.text, ...extra });

  // ------------------------------------------------------------------ blocks
  const paragraph = (b) => {
    if (!b.runs.length) { ensure(BASE * LH); y -= BASE * LH * 0.8; return; }
    flow(bodyAtoms(b.runs), { align: b.align, justify: b.align === 'justify' });
    y -= 7;
  };

  let headingIndex = 0;
  const heading = (b) => {
    const h = HEAD[b.level];
    y -= headingIndex === 0 && y > PAGE_H - M_TOP - 1 ? 0 : h.before;
    ensure(h.size * LH + BASE * LH * 2.2);
    headingPos[headingIndex++] = { page: pages.length - 1, y: y + 4 };
    flow(atomsOf(b.runs, { size: h.size, b: true, color: C.text }), { align: b.align });
    y -= h.after;
    if (b.level === 1) {
      ensure(8);
      page.drawLine({ start: { x: M_LEFT, y: y + 3 }, end: { x: PAGE_W - M_RIGHT, y: y + 3 }, thickness: 0.8, color: C.rule });
      y -= 8;
    }
  };

  const quote = (b) => {
    const indent = 16;
    const startPage = pages.length - 1; const startY = y;
    flow(bodyAtoms(b.runs, { color: C.muted }), { x: M_LEFT + indent, width: CONTENT_W - indent });
    // draw the accent bar on every page the quote touched
    const endY = y;
    if (pages.length - 1 === startPage) pages[startPage].drawRectangle({ x: M_LEFT + 2, y: endY + 2, width: 3, height: startY - endY - 2, color: C.accent });
    else { pages[startPage].drawRectangle({ x: M_LEFT + 2, y: M_BOTTOM, width: 3, height: startY - M_BOTTOM, color: C.accent }); page.drawRectangle({ x: M_LEFT + 2, y: endY + 2, width: 3, height: PAGE_H - M_TOP - endY - 2, color: C.accent }); }
    y -= 8;
  };

  const code = (b) => {
    const size = 9.5; const pad = 8; const lh = size * 1.5;
    const maxW = CONTENT_W - pad * 2;
    const rows = [];
    for (const raw of clean(b.text).split('\n')) {
      let cur = ''; let w = 0;
      for (const ch of raw) {
        const cw = measure(ch, false, size);
        if (w + cw > maxW && cur) { rows.push(cur); cur = ''; w = 0; }
        cur += ch; w += cw;
      }
      rows.push(cur);
    }
    y -= 2;
    for (let k = 0; k < rows.length; k++) {
      ensure(lh + 2);
      page.drawRectangle({ x: M_LEFT, y: y - lh, width: CONTENT_W, height: lh, color: C.code });
      if (rows[k]) page.drawText(rows[k], { x: M_LEFT + pad, y: y - lh + (lh - size) / 2 + size * 0.2, size, font: regular, color: C.text });
      y -= lh;
    }
    y -= 9;
  };

  const markerFor = (b, idx, level) => (b.type === 'ul' ? ['•', '◦', '▪'][level % 3] : `${idx + 1}.`);
  const list = (b, level) => {
    const gutter = 20;
    const x0 = M_LEFT + level * 22;
    b.items.forEach((it, idx) => {
      const marker = clean(markerFor(b, idx, level));
      const atoms = bodyAtoms(it.runs);
      const mw = measure(marker, false, BASE);
      flow(atoms, {
        x: x0 + gutter, width: CONTENT_W - level * 22 - gutter,
        onFirst: (base) => page.drawText(marker, { x: x0 + gutter - 5 - mw, y: base, size: BASE, font: regular, color: C.text }),
      });
      y -= 3;
      for (const c of it.children) list(c, level + 1);
    });
    if (level === 0) y -= 5;
  };

  const image = (b) => {
    const img = loadEmbeddable(b.src);
    if (!img) { paragraph({ runs: [{ text: `[사진: ${b.alt || '지원하지 않는 형식'}]`, i: true }] }); return; }
    let embedded = imageCache.get(b.src);
    if (!embedded) { embedded = null; }
    return { img, get: async () => { if (!imageCache.get(b.src)) imageCache.set(b.src, img.type === 'png' ? await pdf.embedPng(img.bytes) : await pdf.embedJpg(img.bytes)); return imageCache.get(b.src); } };
  };

  const table = (b) => {
    const cols = b.rows[0].length;
    const padX = 6; const padY = 4;
    // column widths from content: at least the widest word, then share the rest by preferred width
    const minW = Array(cols).fill(24); const prefW = Array(cols).fill(24);
    const cellAtoms = b.rows.map((row) => row.map((c) => bodyAtoms(c.runs, { b: c.header })));
    cellAtoms.forEach((row) => row.forEach((atoms, ci) => {
      let total = 0; let widest = 0;
      for (const a of atoms) { if (a.kind === 'br') { prefW[ci] = Math.max(prefW[ci], total); total = 0; continue; } total += a.w; if (a.kind === 'word') widest = Math.max(widest, a.w); }
      prefW[ci] = Math.max(prefW[ci], total + padX * 2);
      minW[ci] = Math.max(minW[ci], Math.min(widest + padX * 2, CONTENT_W / 2));
    }));
    let widths = minW.slice();
    const sumMin = widths.reduce((a, c) => a + c, 0);
    if (sumMin >= CONTENT_W) widths = widths.map((w) => (w * CONTENT_W) / sumMin);
    else {
      const room = CONTENT_W - sumMin;
      const want = prefW.map((p, i) => Math.max(0, p - minW[i]));
      const wantSum = want.reduce((a, c) => a + c, 0);
      if (wantSum <= room) { const spare = (room - wantSum) / cols; widths = widths.map((w, i) => w + want[i] + spare); }
      else widths = widths.map((w, i) => w + (want[i] * room) / wantSum);
    }
    const rowsLaid = cellAtoms.map((row) => row.map((atoms, ci) => breakLines(atoms, widths[ci] - padX * 2)));
    const rowHeight = (laid) => Math.max(...laid.map((lines) => lines.reduce((h, l) => h + l.size * LH, 0))) + padY * 2;
    const headerIdx = b.rows[0].every((c) => c.header) ? 0 : -1;
    const maxRowH = PAGE_H - M_TOP - M_BOTTOM;

    const drawRow = (ri, laid) => {
      const h = Math.min(rowHeight(laid), maxRowH);
      let x = M_LEFT;
      laid.forEach((lines, ci) => {
        const isHead = b.rows[ri][ci].header;
        page.drawRectangle({ x, y: y - h, width: widths[ci], height: h, color: isHead ? C.head : undefined, borderColor: C.border, borderWidth: 0.6 });
        let ty = y - padY;
        for (const line of lines) {
          const lh = line.size * LH;
          if (ty - lh < y - h + 0.01 && ty !== y - padY) break;
          drawLine(line, x + padX, ty, widths[ci] - padX * 2, undefined, false);
          ty -= lh;
        }
        x += widths[ci];
      });
      y -= h;
    };

    y -= 2;
    rowsLaid.forEach((laid, ri) => {
      const h = Math.min(rowHeight(laid), maxRowH);
      if (y - h < M_BOTTOM) {
        newPage();
        if (headerIdx === 0 && ri > 0) drawRow(0, rowsLaid[0]);
      }
      drawRow(ri, laid);
    });
    y -= 10;
  };

  const toc = () => {
    const entries = headingsOf(doc);
    flow(atomsOf([{ text: '목차' }], { size: 15, b: true, color: C.text }));
    y -= 4;
    if (!entries.length) { flow(bodyAtoms([{ text: '제목 스타일을 쓴 글이 아직 없어요.' }], { color: C.muted })); y -= 8; return; }
    for (const e of entries) {
      const indent = (e.level - 1) * 16;
      const size = e.level === 1 ? BASE + 0.5 : BASE;
      const atoms = atomsOf([{ text: e.text || '(제목 없음)' }], { size, b: e.level === 1, color: C.text });
      const lines = breakLines(atoms, CONTENT_W - indent - 34);
      lines.forEach((line, li) => {
        const lh = line.size * LH;
        ensure(lh);
        const base = drawLine(line, M_LEFT + indent, y, CONTENT_W - indent - 34, undefined, false);
        if (li === lines.length - 1) {
          const endX = M_LEFT + indent + line.w;
          if (endX + 10 < PAGE_W - M_RIGHT - 30) page.drawLine({ start: { x: endX + 6, y: base + 1 }, end: { x: PAGE_W - M_RIGHT - 30, y: base + 1 }, thickness: 0.8, color: C.rule, dashArray: [0.8, 3] });
          tocSlots.push({ page: pages.length - 1, base, size, index: e.index, rect: [M_LEFT + indent, base - size * 0.25, PAGE_W - M_RIGHT, base + size * 0.9] });
        }
        y -= lh;
      });
      y -= 2;
    }
    y -= 10;
  };

  // ------------------------------------------------------------------ run
  for (const b of doc.blocks) {
    switch (b.type) {
      case 'p': paragraph(b); break;
      case 'h': heading(b); break;
      case 'quote': quote(b); break;
      case 'code': code(b); break;
      case 'hr': ensure(16); page.drawLine({ start: { x: M_LEFT, y: y - 6 }, end: { x: PAGE_W - M_RIGHT, y: y - 6 }, thickness: 0.8, color: C.rule }); y -= 16; break;
      case 'ul': case 'ol': list(b, 0); break;
      case 'table': if (b.rows.length) table(b); break;
      case 'toc': toc(); break;
      case 'img': {
        const prepared = image(b);
        if (!prepared) break;
        const emb = await prepared.get();
        const { img } = prepared;
        let w = b.width ? (CONTENT_W * b.width) / 100 : Math.min(img.width * 0.75, CONTENT_W);
        let h = (w * img.height) / img.width;
        const maxH = PAGE_H - M_TOP - M_BOTTOM - 10;
        if (h > maxH) { w = (w * maxH) / h; h = maxH; }
        ensure(h + 6);
        page.drawImage(emb, { x: M_LEFT + (CONTENT_W - w) / 2, y: y - h, width: w, height: h });
        y -= h + 12;
        break;
      }
      default: break;
    }
  }

  // table of contents: page numbers + internal links, now that every heading has a page
  for (const slot of tocSlots) {
    const pos = headingPos[slot.index];
    if (!pos) continue;
    const label = String(pos.page + 1);
    const p = pages[slot.page];
    const lw = measure(label, false, slot.size);
    p.drawText(label, { x: PAGE_W - M_RIGHT - lw, y: slot.base, size: slot.size, font: regular, color: C.text });
    const ctx = pdf.context;
    const dest = PDFArray.withContext(ctx);
    dest.push(pages[pos.page].ref); dest.push(PDFName.of('XYZ')); dest.push(ctx.obj(M_LEFT - 10)); dest.push(ctx.obj(pos.y)); dest.push(ctx.obj(null));
    const annot = ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: slot.rect, Border: [0, 0, 0], Dest: dest });
    p.node.addAnnot(ctx.register(annot));
  }
  void annotations;

  // footer page numbers
  pages.forEach((p, i) => {
    const label = `${i + 1} / ${pages.length}`;
    const w = measure(label, false, 9);
    p.drawText(label, { x: (PAGE_W - w) / 2, y: 34, size: 9, font: regular, color: C.page });
  });

  return pdf.save();
}
