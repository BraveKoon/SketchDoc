// .hwpx reader (Hangul's open XML format, OWPML / KS X 6101): a ZIP with Contents/header.xml (styles) and
// Contents/sectionN.xml (text). Namespace prefixes are ignored, only local names matter.
import { strFromU8, unzipSync } from 'fflate';
import { hangulResult, headingLevelOf, imageItem, linkTarget, newStats, pushText } from './hangul.js';
import { parseMarkup } from './xml.js';

const name = (n) => (typeof n === 'string' ? '' : n.tag.slice(n.tag.indexOf(':') + 1));
const els = (n) => (n ? n.children.filter((c) => typeof c !== 'string') : []);
const kid = (n, t) => els(n).find((c) => name(c) === t);
const kids = (n, t) => els(n).filter((c) => name(c) === t);
function find(n, t) { for (const c of els(n)) { if (name(c) === t) return c; const f = find(c, t); if (f) return f; } return undefined; }
function findAll(n, t, out = []) { for (const c of els(n)) { if (name(c) === t) out.push(c); findAll(c, t, out); } return out; }
const textOf = (n) => n.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');

const SHAPES = new Set(['rect', 'ellipse', 'polygon', 'curve', 'arc', 'line', 'connectLine', 'container', 'textart', 'ole', 'video', 'chart']);

export function hwpxToDoc(bytes) {
  let files;
  try { files = unzipSync(bytes); } catch { throw new Error('HWPX 파일을 열 수 없어요. 파일이 손상되었거나 .hwpx 형식이 아니에요.'); }
  const xml = (path) => (files[path] ? parseMarkup(strFromU8(files[path])) : null);
  const manifestXml = xml('META-INF/manifest.xml');
  if (manifestXml && find(manifestXml, 'encryption-data')) throw new Error('암호가 걸린 한글 문서예요. 한글에서 암호를 풀고 저장한 뒤 다시 불러와 주세요.');

  // package manifest: section order + picture files
  const hrefs = new Map();
  let sections = [];
  const pkg = xml('Contents/content.hpf');
  if (pkg) {
    for (const it of findAll(pkg, 'item')) hrefs.set(it.attrs.id, it.attrs.href || '');
    sections = findAll(pkg, 'itemref').map((r) => hrefs.get(r.attrs.idref) || '').filter((p) => /section\d+\.xml$/i.test(p));
  }
  const resolve = (href) => [href, `Contents/${href}`].find((p) => files[p]);
  sections = sections.map(resolve).filter(Boolean);
  if (!sections.length) {
    const num = (p) => Number(/(\d+)\.xml$/i.exec(p)[1]);
    sections = Object.keys(files).filter((p) => /(^|\/)section\d+\.xml$/i.test(p)).sort((a, b) => num(a) - num(b));
  }
  if (!sections.length) throw new Error('한글 문서 내용을 찾지 못했어요. .hwpx 형식이 맞는지 확인해 주세요.');

  // styles
  const chars = new Map(); const paras = new Map(); const styles = new Map();
  const head = xml('Contents/header.xml');
  if (head) {
    for (const c of findAll(head, 'charPr')) {
      const u = kid(c, 'underline'); const s = kid(c, 'strikeout');
      chars.set(c.attrs.id, {
        b: !!kid(c, 'bold'), i: !!kid(c, 'italic'), u: !!u && u.attrs.type === 'BOTTOM',
        s: !!s && !['NONE', '3D', undefined].includes(s.attrs.shape), // "3D" is what Hangul writes for "no strikeout"
      });
    }
    for (const p of findAll(head, 'paraPr')) {
      const hd = find(p, 'heading'); const al = find(p, 'align');
      paras.set(p.attrs.id, { align: { CENTER: 'center', RIGHT: 'right' }[al && al.attrs.horizontal], type: hd ? hd.attrs.type : 'NONE', level: hd ? Number(hd.attrs.level) || 0 : 0 });
    }
    for (const s of findAll(head, 'style')) styles.set(s.attrs.id, { name: s.attrs.name, eng: s.attrs.engName });
  }

  const stats = newStats();
  let textWidth = 42520; // A4 with 30 mm margins, in HWPUNIT (1/7200 inch)

  const pictureFor = (pic) => {
    const img = find(pic, 'img');
    const ref = img && img.attrs.binaryItemIDRef;
    let path = ref && resolve(hrefs.get(ref) || '');
    if (ref && !path) path = Object.keys(files).find((p) => p.startsWith(`BinData/${ref}.`));
    const sz = kid(pic, 'sz') || kid(pic, 'curSz');
    return imageItem(path && files[path], { width: sz ? Number(sz.attrs.width) : 0, textWidth }, stats);
  };

  const tableItem = (tbl) => {
    const cells = [];
    kids(tbl, 'tr').forEach((tr, ri) => kids(tr, 'tc').forEach((tc, ci) => {
      const addr = kid(tc, 'cellAddr'); const span = kid(tc, 'cellSpan');
      const num = (v, d) => (Number.isFinite(Number(v)) && v !== undefined ? Number(v) : d);
      cells.push({
        row: num(addr && addr.attrs.rowAddr, ri), col: num(addr && addr.attrs.colAddr, ci), colSpan: num(span && span.attrs.colSpan, 1),
        header: tc.attrs.header === '1' || tc.attrs.header === 'true', items: paragraphs(kid(tc, 'subList') || tc),
      });
    }));
    return { kind: 'table', cells };
  };

  function paragraphs(container) { return kids(container, 'p').map(paragraph); }

  // links can span several runs (and the closing mark sits in a later one), so the field stack belongs to the paragraph
  function walk(node, fmt, para) {
    for (const c of els(node)) {
      const t = name(c);
      const link = para.fields.reduce((h, f) => f || h, undefined);
      const f = link ? { ...fmt, href: link } : fmt;
      if (t === 't') textRun(c, f, para);
      else if (t === 'tbl') para.after.push(tableItem(c));
      else if (t === 'pic') { const im = pictureFor(c); if (im) para.after.push(im); }
      else if (t === 'equation') stats.equations++;
      else if (t === 'footNote' || t === 'endNote') stats.notes++;
      else if (t === 'ctrl') walk(c, fmt, para);
      else if (t === 'fieldBegin') {
        const cmd = c.attrs.type === 'HYPERLINK' && findAll(c, 'stringParam').find((p) => /^(command|path)$/i.test(p.attrs.name || ''));
        para.fields.push(cmd ? linkTarget(textOf(cmd)) : undefined);
      } else if (t === 'fieldEnd') para.fields.pop();
      else if (t === 'drawText') para.after.push(...paragraphs(kid(c, 'subList') || c));
      else if (SHAPES.has(t)) walk(c, fmt, para);
      else if (t === 'switch') { const pick = kid(c, 'default') || kid(c, 'case'); if (pick) walk(pick, fmt, para); }
      else if (t === 'secPr') {
        const page = find(c, 'pagePr'); const m = page && kid(page, 'margin');
        const w = page && m ? Number(page.attrs[page.attrs.landscape === 'NARROWLY' ? 'height' : 'width']) - Number(m.attrs.left) - Number(m.attrs.right) : 0;
        if (w > 5000) textWidth = w;
      }
    }
  }

  function textRun(t, fmt, para) {
    for (const c of t.children) {
      if (typeof c === 'string') { pushText(para.runs, c.replace(/[\r\n]+/g, ''), fmt); continue; }
      switch (name(c)) {
        case 'lineBreak': para.runs.push({ br: true }); break;
        case 'tab': pushText(para.runs, '    ', fmt); break;
        case 'nbSpace': case 'fwSpace': pushText(para.runs, ' ', fmt); break;
        case 'hyphen': pushText(para.runs, '-', fmt); break;
        case 'deleteBegin': case 'deleteEnd': case 'titleMark': break;
        default: textRun(c, fmt, para);
      }
    }
  }

  function paragraph(p) {
    const para = { kind: 'p', runs: [], after: [], fields: [] };
    const pp = paras.get(p.attrs.paraPrIDRef) || {};
    const st = styles.get(p.attrs.styleIDRef) || {};
    if (pp.align) para.align = pp.align;
    para.level = headingLevelOf(st.name, st.eng) || (pp.type === 'OUTLINE' && pp.level < 3 ? pp.level + 1 : undefined);
    if (pp.type === 'BULLET' || pp.type === 'NUMBER') para.list = { type: pp.type === 'BULLET' ? 'ul' : 'ol', level: Math.min(pp.level, 8) };
    for (const run of kids(p, 'run')) walk(run, chars.get(run.attrs.charPrIDRef) || {}, para);
    return para;
  }

  const items = [];
  for (const path of sections) { const root = xml(path); const sec = root && find(root, 'sec'); if (sec) items.push(...paragraphs(sec)); }
  return hangulResult(items, stats);
}
