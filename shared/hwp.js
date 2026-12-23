// .hwp reader (Hangul 5.0 binary format, written from Hancom's published format description).
// Container: compound file (cfb.js) → FileHeader, DocInfo (styles), BodyText/SectionN (text), BinData (pictures).
// Streams are raw-deflated lists of records: 32-bit header = tag (10 bits) | level (10) | size (12, 0xFFF → next uint32).
import { inflateSync } from 'fflate';
import { isCfb, readCfb } from './cfb.js';
import { hangulResult, headingLevelOf, imageItem, linkTarget, newStats, pushText } from './hangul.js';
import { imageInfo } from './image.js';

const T = {
  BIN_DATA: 0x12, CHAR_SHAPE: 0x15, PARA_SHAPE: 0x19, STYLE: 0x1a,
  PARA_HEADER: 0x42, PARA_TEXT: 0x43, PARA_CHAR_SHAPE: 0x44, CTRL_HEADER: 0x47, LIST_HEADER: 0x48,
  PAGE_DEF: 0x49, TABLE: 0x4d, PICTURE: 0x55,
};
// Characters 0-31 are controls. These take one position; every other one takes eight.
const ONE_WIDE = new Set([0, 10, 13, 24, 25, 26, 27, 28, 29, 30, 31]);
// Eight-wide controls that own a CTRL_HEADER record (the rest are inline).
const HAS_RECORD = new Set([1, 2, 3, 11, 12, 14, 15, 16, 17, 18, 21, 22, 23]);

const view = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength);
const u16 = (d, o) => (o + 2 <= d.length ? view(d).getUint16(o, true) : 0);
const u32 = (d, o) => (o + 4 <= d.length ? view(d).getUint32(o, true) : 0);
function wide(d, o, count) {
  let s = '';
  for (let i = 0; i < count && o + i * 2 + 2 <= d.length; i++) s += String.fromCharCode(u16(d, o + i * 2));
  return s;
}

/** Record list → tree: a record belongs to the closest earlier record with a lower level. */
function readRecords(d) {
  const root = { tag: 0, level: -1, data: new Uint8Array(0), children: [] };
  const stack = [root];
  let o = 0;
  while (o + 4 <= d.length) {
    const h = u32(d, o); o += 4;
    let size = h >>> 20;
    if (size === 0xfff) { size = u32(d, o); o += 4; }
    const rec = { tag: h & 0x3ff, level: (h >>> 10) & 0x3ff, data: d.subarray(o, o + size), children: [] };
    o += size;
    while (stack[stack.length - 1].level >= rec.level) stack.pop();
    stack[stack.length - 1].children.push(rec);
    stack.push(rec);
  }
  return root;
}

function ctrlId(rec) {
  const v = u32(rec.data, 0);
  return String.fromCharCode(v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
}

export function hwpToDoc(bytes) {
  if (!isCfb(bytes)) {
    const start = String.fromCharCode(...bytes.subarray(0, 30));
    if (start.startsWith('HWP Document File V')) throw new Error('아주 오래된 한글 문서(한글 97 이전)예요. 한글에서 .hwpx 로 저장한 뒤 불러와 주세요.');
    throw new Error('HWP 파일을 열 수 없어요. 파일이 손상되었거나 .hwp 형식이 아니에요.');
  }
  let files;
  try { files = readCfb(bytes); } catch { throw new Error('HWP 파일을 열 수 없어요. 파일이 손상된 것 같아요.'); }
  const header = files.get('FileHeader');
  if (!header || !String.fromCharCode(...header.subarray(0, 17)).startsWith('HWP Document File')) throw new Error('한글 문서 내용을 찾지 못했어요. .hwp 형식이 맞는지 확인해 주세요.');
  const props = u32(header, 36);
  if (props & 2) throw new Error('암호가 걸린 한글 문서예요. 한글에서 암호를 풀고 저장한 뒤 다시 불러와 주세요.');
  if (props & 4) throw new Error('배포용(복사·편집 제한) 한글 문서라 열 수 없어요. 원본 파일을 받아서 불러와 주세요.');
  if (props & 16) throw new Error('보안(DRM)이 걸린 한글 문서라 열 수 없어요.');
  const stream = (path) => {
    const raw = files.get(path);
    if (!raw || !(props & 1)) return raw;
    try { return inflateSync(raw); } catch { throw new Error('HWP 파일을 열 수 없어요. 파일이 손상된 것 같아요.'); }
  };

  // ---- DocInfo: pictures, character shapes, paragraph shapes, styles
  const bins = []; const chars = []; const paras = []; const styles = [];
  const collect = (rec) => {
    const d = rec.data;
    if (rec.tag === T.BIN_DATA) {
      const embedded = (u16(d, 0) & 15) === 1;
      bins.push(embedded ? `BinData/BIN${u16(d, 2).toString(16).toUpperCase().padStart(4, '0')}.${wide(d, 6, u16(d, 4))}` : '');
    } else if (rec.tag === T.CHAR_SHAPE) {
      const a = u32(d, 46);
      chars.push({ i: !!(a & 1), b: !!(a & 2), u: ((a >>> 2) & 3) === 1, s: ((a >>> 18) & 7) !== 0 });
    } else if (rec.tag === T.PARA_SHAPE) {
      const a = u32(d, 0);
      paras.push({ align: { 2: 'right', 3: 'center' }[(a >>> 2) & 7], type: (a >>> 23) & 3, level: (a >>> 25) & 7 });
    } else if (rec.tag === T.STYLE) {
      const n = u16(d, 0);
      styles.push({ name: wide(d, 2, n), eng: wide(d, 4 + n * 2, u16(d, 2 + n * 2)) });
    }
    rec.children.forEach(collect);
  };
  const info = stream('DocInfo');
  if (info) collect(readRecords(info));
  const lowerPaths = new Map([...files.keys()].map((k) => [k.toLowerCase(), k]));

  const stats = newStats();
  let textWidth = 42520; // A4 with 30 mm margins, in HWPUNIT (1/7200 inch)

  const picture = (rec, width) => {
    const path = lowerPaths.get((bins[u16(rec.data, 71) - 1] || '').toLowerCase());
    let data = path && files.get(path);
    if (data && !imageInfo(data)) { try { data = inflateSync(data); } catch { data = null; } }
    return imageItem(data, { width, textWidth }, stats);
  };

  /** Paragraphs of a list: they follow their LIST_HEADER as siblings, not as children. */
  const paragraphsIn = (recs) => recs.filter((r) => r.tag === T.PARA_HEADER).map(paragraph);

  const table = (ctrl) => {
    const cells = [];
    let cell = null; let started = false;
    for (const r of ctrl.children) {
      if (r.tag === T.TABLE) { started = true; continue; }
      if (!started) continue; // a caption's list comes before the TABLE record
      if (r.tag === T.LIST_HEADER) {
        cell = { col: u16(r.data, 8), row: u16(r.data, 10), colSpan: u16(r.data, 12), header: !!(u32(r.data, 4) & (1 << 18)), items: [] };
        cells.push(cell);
      } else if (r.tag === T.PARA_HEADER && cell) cell.items.push(paragraph(r));
    }
    return { kind: 'table', cells };
  };

  /** Drawing objects: pictures, and the text inside text boxes (groups nest them deeper). */
  const drawing = (rec, width, out) => {
    for (const r of rec.children) {
      if (r.tag === T.PICTURE) { const im = picture(r, width); if (im) out.push(im); }
      else if (r.tag === T.PARA_HEADER) out.push(paragraph(r));
      else drawing(r, width, out);
    }
  };

  const findTag = (rec, tag) => { for (const c of rec.children) { if (c.tag === tag) return c; const f = findTag(c, tag); if (f) return f; } return null; };

  function control(ctrl, para) {
    const id = ctrlId(ctrl);
    if (id === 'tbl ') para.after.push(table(ctrl));
    else if (id === 'gso ') drawing(ctrl, u32(ctrl.data, 16), para.after);
    else if (id === 'eqed') stats.equations++;
    else if (id === 'fn  ' || id === 'en  ') stats.notes++;
    else if (id === 'secd') {
      const page = findTag(ctrl, T.PAGE_DEF);
      const w = page ? (u32(page.data, 36) & 1 ? u32(page.data, 4) : u32(page.data, 0)) - u32(page.data, 8) - u32(page.data, 12) : 0;
      if (w > 5000) textWidth = w;
    }
  }

  function paragraph(rec) {
    const pp = paras[u16(rec.data, 8)] || {};
    const st = styles[rec.data[10]] || {};
    const para = { kind: 'p', runs: [], after: [] };
    if (pp.align) para.align = pp.align;
    para.level = headingLevelOf(st.name, st.eng) || (pp.type === 1 && pp.level < 3 ? pp.level + 1 : undefined);
    if (pp.type === 2 || pp.type === 3) para.list = { type: pp.type === 3 ? 'ul' : 'ol', level: pp.level };

    const textRec = rec.children.find((r) => r.tag === T.PARA_TEXT);
    const shapeRec = rec.children.find((r) => r.tag === T.PARA_CHAR_SHAPE);
    const ctrls = rec.children.filter((r) => r.tag === T.CTRL_HEADER);
    if (!textRec) { ctrls.forEach((c) => control(c, para)); return para; }
    const d = textRec.data; const n = d.length >> 1;
    const shapes = shapeRec ? shapeRec.data : new Uint8Array(0);
    const shapeCount = shapes.length >> 3;
    let si = -1; let fmt = {}; let nextCtrl = 0; let text = '';
    const fields = [];
    const link = () => fields.reduce((h, f) => f || h, undefined);
    const flush = () => { if (text) { const href = link(); pushText(para.runs, text, href ? { ...fmt, href } : fmt); text = ''; } };
    for (let i = 0; i < n;) {
      while (si + 1 < shapeCount && u32(shapes, (si + 1) * 8) <= i) { flush(); si++; fmt = chars[u32(shapes, si * 8 + 4)] || {}; }
      const c = u16(d, i * 2);
      if (c > 31) { text += String.fromCharCode(c); i++; continue; }
      if (c === 10) { flush(); para.runs.push({ br: true }); }
      else if (c === 9) text += '    ';
      else if (c === 24) text += '-';
      else if (c === 30 || c === 31) text += ' ';
      else if (c === 4) { flush(); fields.pop(); }
      else if (HAS_RECORD.has(c)) {
        flush();
        const ctrl = ctrls[nextCtrl++];
        if (c === 3) fields.push(ctrl && ctrlId(ctrl) === '%hlk' ? linkTarget(wide(ctrl.data, 11, u16(ctrl.data, 9))) : undefined);
        else if (ctrl) control(ctrl, para);
      }
      i += ONE_WIDE.has(c) ? 1 : 8;
    }
    flush();
    return para;
  }

  const num = (p) => Number(p.slice('BodyText/Section'.length));
  const sections = [...files.keys()].filter((p) => /^BodyText\/Section\d+$/.test(p)).sort((a, b) => num(a) - num(b));
  if (!sections.length) throw new Error('한글 문서 내용을 찾지 못했어요.');
  const items = [];
  for (const p of sections) items.push(...paragraphsIn(readRecords(stream(p)).children));
  return hangulResult(items, stats);
}
