// Model <-> DOCX (Office Open XML). Writer produces a Word-compatible file; reader copes with real-world Word files.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { bytesToBase64 } from './base64.js';
import { loadEmbeddable, imageInfo } from './image.js';
import { headingsOf, runsText } from './model.js';
import { parseMarkup, textOf, escapeAttr } from './xml.js';

const NS_W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const PAGE_W = 11906, PAGE_H = 16838, MARGIN = 1440; // A4, 2.54 cm margins (twips)
const TEXT_W_TWIPS = PAGE_W - 2 * MARGIN;
const EMU_PER_TWIP = 635;

// XML 1.0 forbids most control characters and lone surrogates.
const xmlText = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ---------------------------------------------------------------------------------------------------------------------
// Writer

const rPr = (r) => {
  let x = '';
  if (r.c) x += '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="D2Coding" w:cs="Consolas"/>';
  if (r.b) x += '<w:b/><w:bCs/>';
  if (r.i) x += '<w:i/><w:iCs/>';
  if (r.s) x += '<w:strike/>';
  if (r.c) x += '<w:shd w:val="clear" w:color="auto" w:fill="F1EEE6"/>';
  if (r.u) x += '<w:u w:val="single"/>';
  return x ? `<w:rPr>${x}</w:rPr>` : '';
};

class Writer {
  constructor(doc, { title = '' } = {}) {
    this.doc = doc; this.title = title;
    this.rels = []; // {id, type, target, external}
    this.media = new Map(); // name -> bytes
    this.mediaTypes = new Set();
    this.numInstances = 0; // ordered list instances
    this.nums = []; // extra w:num entries
    this.bookmarkId = 0;
    this.imageId = 0;
    this.headingCount = 0;
    this.entries = headingsOf(doc);
    this.skippedImages = 0;
  }

  addRel(type, target, external = false) {
    const id = `rId${this.rels.length + 10}`;
    this.rels.push({ id, type, target, external });
    return id;
  }

  runs(runs, extra = '') {
    let xml = '';
    let i = 0;
    while (i < runs.length) {
      const r = runs[i];
      if (r.href && r.text !== undefined) {
        const id = this.addRel(`${REL}/hyperlink`, r.href, true);
        let inner = '';
        while (i < runs.length && runs[i].href === r.href && runs[i].text !== undefined) { inner += this.run(runs[i], '<w:rStyle w:val="Hyperlink"/>'); i++; }
        xml += `<w:hyperlink r:id="${id}" w:history="1">${inner}</w:hyperlink>`;
      } else { xml += this.run(r, extra); i++; }
    }
    return xml;
  }

  run(r, extraRPr = '') {
    if (r.br) return '<w:r><w:br/></w:r>';
    const props = rPr(r);
    let inner = props;
    if (extraRPr) inner = props ? props.replace('<w:rPr>', `<w:rPr>${extraRPr}`) : `<w:rPr>${extraRPr}</w:rPr>`;
    const parts = xmlText(r.text.replace(/\u00a0/g, ' ')).split('\t');
    const body = parts.map((p) => `<w:t xml:space="preserve">${p}</w:t>`).join('<w:tab/>');
    return `<w:r>${inner}${body}</w:r>`;
  }

  para(styleId, runsXml, { align, num, extraPPr = '', keepNext = false } = {}) {
    let p = '';
    if (styleId) p += `<w:pStyle w:val="${styleId}"/>`;
    if (keepNext) p += '<w:keepNext/>';
    if (num) p += `<w:numPr><w:ilvl w:val="${num.level}"/><w:numId w:val="${num.id}"/></w:numPr>`;
    p += extraPPr;
    if (align) p += `<w:jc w:val="${align === 'justify' ? 'both' : align}"/>`;
    return `<w:p>${p ? `<w:pPr>${p}</w:pPr>` : ''}${runsXml}</w:p>`;
  }

  list(b, level, numId) {
    let xml = '';
    const id = numId ?? (b.type === 'ul' ? 1 : this.newOrderedNum());
    for (const it of b.items) {
      xml += this.para('ListParagraph', this.runs(it.runs), { num: { level: Math.min(level, 8), id } });
      for (const c of it.children) xml += this.list(c, level + 1);
    }
    return xml;
  }

  newOrderedNum() {
    this.numInstances++;
    const id = 10 + this.numInstances;
    this.nums.push(`<w:num w:numId="${id}"><w:abstractNumId w:val="2"/>${Array.from({ length: 9 }, (_, l) => `<w:lvlOverride w:ilvl="${l}"><w:startOverride w:val="1"/></w:lvlOverride>`).join('')}</w:num>`);
    return id;
  }

  image(b) {
    const img = loadEmbeddable(b.src);
    if (!img) { this.skippedImages++; return this.para('', this.run({ text: `[사진: ${b.alt || '지원하지 않는 형식'}]` })); }
    this.imageId++;
    const name = `image${this.imageId}.${img.type === 'png' ? 'png' : 'jpeg'}`;
    this.media.set(`word/media/${name}`, img.bytes);
    this.mediaTypes.add(img.type === 'png' ? 'png' : 'jpeg');
    const rid = this.addRel(`${REL}/image`, `media/${name}`);
    const maxW = TEXT_W_TWIPS * EMU_PER_TWIP;
    let cx = b.width ? Math.round((maxW * b.width) / 100) : Math.min(Math.round(img.width * 9525), maxW);
    cx = Math.max(cx, 9525 * 16);
    let cy = Math.round((cx * img.height) / img.width);
    const maxH = (PAGE_H - 2 * MARGIN) * EMU_PER_TWIP;
    if (cy > maxH) { cx = Math.round((cx * maxH) / cy); cy = maxH; }
    const n = this.imageId;
    const drawing = `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Picture ${n}" descr="${escapeAttr(b.alt || '')}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`;
    return this.para('', `<w:r>${drawing}</w:r>`, { align: 'center' });
  }

  table(b) {
    const cols = b.rows[0].length;
    const colW = Math.floor(TEXT_W_TWIPS / cols);
    const grid = Array.from({ length: cols }, () => `<w:gridCol w:w="${colW}"/>`).join('');
    const rows = b.rows.map((row, ri) => {
      const header = ri === 0 && row.every((c) => c.header);
      const cells = row.map((c) => {
        const shade = c.header ? '<w:shd w:val="clear" w:color="auto" w:fill="EFEAE0"/>' : '';
        const rs = c.header ? c.runs.map((r) => (r.text !== undefined ? { ...r, b: true } : r)) : c.runs;
        const content = this.para('', this.runs(rs), { extraPPr: '<w:spacing w:before="40" w:after="40"/>' });
        return `<w:tc><w:tcPr><w:tcW w:w="${colW}" w:type="dxa"/>${shade}</w:tcPr>${content}</w:tc>`;
      }).join('');
      return `<w:tr>${header ? '<w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>' : '<w:trPr><w:cantSplit/></w:trPr>'}${cells}</w:tr>`;
    }).join('');
    return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${TEXT_W_TWIPS}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rows}</w:tbl>${this.para('', '', { extraPPr: '<w:spacing w:after="0"/>' })}`;
  }

  block(b) {
    switch (b.type) {
      case 'p': return this.para('', this.runs(b.runs), { align: b.align });
      case 'h': {
        const n = this.headingCount++;
        const id = this.bookmarkId++;
        const inner = `<w:bookmarkStart w:id="${id}" w:name="_Toc${n}"/>${this.runs(b.runs)}<w:bookmarkEnd w:id="${id}"/>`;
        return this.para(`Heading${b.level}`, inner, { align: b.align });
      }
      case 'quote': return this.para('Quote', this.runs(b.runs));
      case 'code': return b.text.split('\n').map((l) => this.para('Code', l ? `<w:r><w:t xml:space="preserve">${xmlText(l)}</w:t></w:r>` : '')).join('');
      case 'hr': return this.para('', '', { extraPPr: '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="C9C0AE"/></w:pBdr>' });
      case 'ul': case 'ol': return this.list(b, 0);
      case 'table': return b.rows.length ? this.table(b) : '';
      case 'img': return this.image(b);
      case 'toc': {
        let x = this.para('', '<w:r><w:rPr><w:b/><w:sz w:val="28"/></w:rPr><w:t>목차</w:t></w:r>', { extraPPr: '<w:spacing w:after="120"/>' });
        for (const e of this.entries) {
          const ind = `<w:ind w:left="${(e.level - 1) * 360}"/>`;
          x += this.para('', `<w:hyperlink w:anchor="_Toc${e.index}" w:history="1">${this.run({ text: e.text || '(제목 없음)' })}</w:hyperlink>`, { extraPPr: `<w:spacing w:after="40"/>${ind}` });
        }
        return x;
      }
      default: return '';
    }
  }
}

const STYLES = () => {
  const head = (n, size, before, after) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="${before}" w:after="${after}"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${NS_W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Malgun Gothic" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US" w:eastAsia="ko-KR" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="320" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style>
<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
<w:style w:type="numbering" w:default="1" w:styleId="NoList"><w:name w:val="No List"/><w:uiPriority w:val="99"/><w:semiHidden/></w:style>
${head(1, 40, 360, 160)}${head(2, 32, 280, 120)}${head(3, 26, 220, 100)}
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:pBdr><w:left w:val="single" w:sz="24" w:space="10" w:color="D97757"/></w:pBdr><w:ind w:left="360"/></w:pPr><w:rPr><w:i/><w:iCs/><w:color w:val="5E554C"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F1EEE6"/><w:spacing w:after="0" w:line="260" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="D2Coding" w:cs="Consolas"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:uiPriority w:val="34"/><w:qFormat/><w:pPr><w:spacing w:after="60"/><w:ind w:left="720"/></w:pPr></w:style>
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:basedOn w:val="DefaultParagraphFont"/><w:uiPriority w:val="99"/><w:unhideWhenUsed/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>
<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:uiPriority w:val="39"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="BDB4A2"/><w:left w:val="single" w:sz="4" w:space="0" w:color="BDB4A2"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="BDB4A2"/><w:right w:val="single" w:sz="4" w:space="0" w:color="BDB4A2"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="BDB4A2"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="BDB4A2"/></w:tblBorders></w:tblPr></w:style>
</w:styles>`;
};

const NUMBERING = (extraNums) => {
  const lvls = (fn) => Array.from({ length: 9 }, (_, l) => fn(l)).join('');
  const bullets = ['•', '◦', '▪'];
  const bulletLvl = (l) => `<w:lvl w:ilvl="${l}"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="${bullets[l % 3]}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 + l * 360}" w:hanging="360"/></w:pPr><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial" w:hint="default"/></w:rPr></w:lvl>`;
  const fmts = ['decimal', 'lowerLetter', 'lowerRoman'];
  const numLvl = (l) => `<w:lvl w:ilvl="${l}"><w:start w:val="1"/><w:numFmt w:val="${fmts[l % 3]}"/><w:lvlText w:val="%${l + 1}."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 + l * 360}" w:hanging="360"/></w:pPr></w:lvl>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="${NS_W}"><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${lvls(bulletLvl)}</w:abstractNum><w:abstractNum w:abstractNumId="2"><w:multiLevelType w:val="hybridMultilevel"/>${lvls(numLvl)}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="2"/></w:num>${extraNums.join('')}</w:numbering>`;
};

/**
 * @param {import('./model.js').Doc} doc
 * @param {{title?: string, now?: Date}} [opts]
 * @returns {Uint8Array}
 */
export function docToDocx(doc, { title = '', now = new Date() } = {}) {
  const w = new Writer(doc, { title });
  let body = doc.blocks.map((b) => w.block(b)).join('');
  if (!body) body = w.para('', '');
  const sect = `<w:sectPr><w:pgSz w:w="${PAGE_W}" w:h="${PAGE_H}"/><w:pgMar w:top="${MARGIN}" w:right="${MARGIN}" w:bottom="${MARGIN}" w:left="${MARGIN}" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>`;
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${NS_W}" xmlns:r="${NS_R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}${sect}</w:body></w:document>`;

  const relItems = [
    `<Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/>`,
    `<Relationship Id="rId2" Type="${REL}/numbering" Target="numbering.xml"/>`,
    `<Relationship Id="rId3" Type="${REL}/settings" Target="settings.xml"/>`,
    ...w.rels.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${escapeAttr(r.target)}"${r.external ? ' TargetMode="External"' : ''}/>`),
  ];
  const defaults = ['<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>', '<Default Extension="xml" ContentType="application/xml"/>'];
  if (w.mediaTypes.has('png')) defaults.push('<Default Extension="png" ContentType="image/png"/>');
  if (w.mediaTypes.has('jpeg')) defaults.push('<Default Extension="jpeg" ContentType="image/jpeg"/>');
  const iso = now.toISOString().replace(/\.\d+Z$/, 'Z');
  const files = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${defaults.join('')}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${NS_REL}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="${REL}/extended-properties" Target="docProps/app.xml"/></Relationships>`),
    'word/document.xml': strToU8(documentXml),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${NS_REL}">${relItems.join('')}</Relationships>`),
    'word/styles.xml': strToU8(STYLES()),
    'word/numbering.xml': strToU8(NUMBERING(w.nums)),
    'word/settings.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="${NS_W}"><w:zoom w:percent="100"/><w:defaultTabStop w:val="720"/><w:characterSpacingControl w:val="doNotCompress"/><w:themeFontLang w:val="en-US" w:eastAsia="ko-KR"/></w:settings>`),
    'docProps/core.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlText(title)}</dc:title><dc:creator></dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified></cp:coreProperties>`),
    'docProps/app.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>SketchDoc</Application></Properties>`),
  };
  for (const [name, bytes] of w.media) files[name] = [bytes, { level: 0 }];
  return zipSync(files, { level: 6, mtime: new Date(1980, 0, 1) });
}

// ---------------------------------------------------------------------------------------------------------------------
// Reader

const kids = (el, name) => el.children.filter((c) => typeof c !== 'string' && c.tag === name);
const kid = (el, name) => el.children.find((c) => typeof c !== 'string' && c.tag === name);
const attr = (el, name) => (el ? el.attrs[name] : undefined);
const onOff = (el) => !!el && !['0', 'false', 'off', 'none'].includes((el.attrs['w:val'] || 'true').toLowerCase());

function parseStyles(xml) {
  const map = new Map(); // styleId -> { name, basedOn, outline }
  if (!xml) return map;
  const top = parseMarkup(xml).children.find((c) => typeof c !== 'string');
  if (!top) return map;
  for (const s of top.children) {
    if (typeof s === 'string' || s.tag !== 'w:style') continue;
    const id = s.attrs['w:styleId'];
    const name = (attr(kid(s, 'w:name'), 'w:val') || '').toLowerCase();
    const basedOn = attr(kid(s, 'w:basedOn'), 'w:val');
    const ppr = kid(s, 'w:pPr');
    const outline = ppr && kid(ppr, 'w:outlineLvl') ? Number(attr(kid(ppr, 'w:outlineLvl'), 'w:val')) : undefined;
    const numPr = ppr && kid(ppr, 'w:numPr');
    map.set(id, { name, basedOn, outline, numId: numPr && kid(numPr, 'w:numId') ? attr(kid(numPr, 'w:numId'), 'w:val') : undefined, ilvl: numPr && kid(numPr, 'w:ilvl') ? Number(attr(kid(numPr, 'w:ilvl'), 'w:val')) : undefined,
      bold: onOff(kid(kid(s, 'w:rPr') || { children: [] }, 'w:b')), italic: onOff(kid(kid(s, 'w:rPr') || { children: [] }, 'w:i')) });
  }
  return map;
}

function parseNumbering(xml) {
  // numId -> { levels: Map<ilvl, 'bullet'|'number'> }
  const result = new Map();
  if (!xml) return result;
  const root = parseMarkup(xml);
  const top = root.children.find((c) => typeof c !== 'string');
  const abstracts = new Map();
  for (const a of kids(top, 'w:abstractNum')) {
    const levels = new Map();
    for (const l of kids(a, 'w:lvl')) levels.set(Number(l.attrs['w:ilvl']), attr(kid(l, 'w:numFmt'), 'w:val') === 'bullet' ? 'bullet' : (attr(kid(l, 'w:numFmt'), 'w:val') === 'none' ? 'bullet' : 'number'));
    abstracts.set(a.attrs['w:abstractNumId'], levels);
  }
  for (const n of kids(top, 'w:num')) {
    const abs = attr(kid(n, 'w:abstractNumId'), 'w:val');
    result.set(n.attrs['w:numId'], abstracts.get(abs) || new Map());
  }
  return result;
}

function headingLevel(styles, styleId) {
  let id = styleId; let guard = 0;
  while (id && guard++ < 8) {
    const s = styles.get(id);
    const name = s ? s.name : id.toLowerCase();
    const m = /^heading\s*(\d)$/.exec(name) || /^heading(\d)$/i.exec(id) || /^제목\s*(\d)$/.exec(name);
    if (m) return Math.min(Number(m[1]), 3);
    if (name === 'title' || name === 'subtitle' || name === '제목') return name === 'subtitle' ? 2 : 1;
    if (s && s.outline !== undefined && s.outline < 9) return Math.min(s.outline + 1, 3);
    id = s && s.basedOn;
  }
  return 0;
}

const styleChainHas = (styles, styleId, re) => {
  let id = styleId; let guard = 0;
  while (id && guard++ < 8) { const s = styles.get(id); if (re.test(((s && s.name) || id).toLowerCase())) return true; id = s && s.basedOn; }
  return false;
};

const mimeOf = (name) => (/\.png$/i.test(name) ? 'image/png' : /\.jpe?g$/i.test(name) ? 'image/jpeg' : /\.gif$/i.test(name) ? 'image/gif' : '');

/**
 * @param {Uint8Array} bytes .docx file
 * @returns {{doc: import('./model.js').Doc, warnings: string[]}}
 */
export function docxToDoc(bytes) {
  let files;
  try { files = unzipSync(bytes); } catch { throw new Error('DOCX 파일을 열 수 없어요. 파일이 손상되었거나 .docx 형식이 아니에요.'); }
  const docXml = files['word/document.xml'];
  if (!docXml) throw new Error('Word 문서 내용을 찾지 못했어요. (.doc 같은 옛 형식은 .docx 로 저장해서 불러와 주세요.)');
  const text = (name) => (files[name] ? strFromU8(files[name]) : '');
  const styles = parseStyles(text('word/styles.xml'));
  const numbering = parseNumbering(text('word/numbering.xml'));
  const rels = new Map();
  const relRoot = text('word/_rels/document.xml.rels');
  if (relRoot) {
    const r = parseMarkup(relRoot);
    const top = r.children.find((c) => typeof c !== 'string');
    for (const rel of kids(top, 'Relationship')) rels.set(rel.attrs.Id, { type: rel.attrs.Type, target: rel.attrs.Target, external: rel.attrs.TargetMode === 'External' });
  }
  const warnings = [];
  const skipped = { images: 0 };

  const imageFor = (rid) => {
    const rel = rels.get(rid);
    if (!rel || rel.external) return null;
    const path = rel.target.startsWith('/') ? rel.target.slice(1) : `word/${rel.target}`.replace(/\/\.\//g, '/');
    const data = files[path];
    if (!data) return null;
    const info = imageInfo(data);
    const mime = (info && info.mime) || mimeOf(path);
    if (mime !== 'image/png' && mime !== 'image/jpeg') { skipped.images++; return null; }
    return `data:${mime};base64,${bytesToBase64(data)}`;
  };

  let textWidthTwips = TEXT_W_TWIPS;
  const walkRuns = (node, fmt, out, ctx) => {
    for (const c of node.children) {
      if (typeof c === 'string') continue;
      switch (c.tag) {
        case 'w:r': {
          const rp = kid(c, 'w:rPr');
          const f = { ...fmt };
          if (rp) {
            const st = attr(kid(rp, 'w:rStyle'), 'w:val');
            if (st && styleChainHas(styles, st, /strong|bold/)) f.b = true;
            if (st && styleChainHas(styles, st, /emphasis|italic/)) f.i = true;
            if (st && /code|source/i.test(st)) f.c = true;
            const b = kid(rp, 'w:b'); if (b) f.b = onOff(b);
            const i = kid(rp, 'w:i'); if (i) f.i = onOff(i);
            const u = kid(rp, 'w:u'); if (u) f.u = !['none', '0'].includes(attr(u, 'w:val') || 'single');
            const s = kid(rp, 'w:strike') || kid(rp, 'w:dstrike'); if (s) f.s = onOff(s);
            const fonts = kid(rp, 'w:rFonts');
            if (fonts && /consolas|courier|mono|d2coding/i.test(`${fonts.attrs['w:ascii'] || ''}${fonts.attrs['w:hAnsi'] || ''}`)) f.c = true;
            if (kid(rp, 'w:vanish')) continue;
          }
          for (const part of c.children) {
            if (typeof part === 'string') continue;
            if (part.tag === 'w:t') pushText(out, textOf(part), f);
            else if (part.tag === 'w:tab') pushText(out, '    ', f);
            else if (part.tag === 'w:br' || part.tag === 'w:cr') { if (attr(part, 'w:type') !== 'page') out.push({ br: true }); }
            else if (part.tag === 'w:noBreakHyphen') pushText(out, '-', f);
            else if (part.tag === 'w:drawing' || part.tag === 'mc:AlternateContent' || part.tag === 'w:pict') findImages(part, out, ctx);
          }
          break;
        }
        case 'w:hyperlink': {
          if (c.attrs['w:anchor'] && c.attrs['w:anchor'].startsWith('_Toc')) ctx.tocLink = true;
          const rid = c.attrs['r:id'];
          const rel = rid && rels.get(rid);
          walkRuns(c, rel && rel.external ? { ...fmt, href: rel.target } : fmt, out, ctx);
          break;
        }
        case 'w:fldSimple': case 'w:smartTag': case 'w:sdt': case 'w:sdtContent': case 'w:ins': case 'w:customXml':
          walkRuns(c, fmt, out, ctx); break;
        default: break;
      }
    }
  };

  const findImages = (node, out) => {
    let extent; let alt = '';
    const seek = (n) => {
      for (const c of n.children) {
        if (typeof c === 'string') continue;
        if (c.tag === 'wp:extent' && !extent) extent = Number(c.attrs.cx);
        else if (c.tag === 'wp:docPr' && !alt) alt = c.attrs.descr || '';
        else seek(c);
      }
    };
    seek(node);
    const walk = (n) => {
      for (const c of n.children) {
        if (typeof c === 'string') continue;
        if (c.tag === 'a:blip') {
          const src = imageFor(c.attrs['r:embed']);
          if (src) {
            const pct = extent ? Math.round((extent / (textWidthTwips * EMU_PER_TWIP)) * 100) : 0;
            out.push({ img: { type: 'img', src, alt, ...(pct > 0 && pct < 97 ? { width: Math.max(pct, 5) } : {}) } });
          }
        } else walk(c);
      }
    };
    walk(node);
  };

  const pushText = (out, t, f) => {
    if (!t) return;
    const run = { text: t };
    for (const k of ['b', 'i', 'u', 's', 'c']) if (f[k]) run[k] = true;
    if (f.href) run.href = f.href;
    out.push(run);
  };

  const finishRuns = (runs, { trim = true } = {}) => {
    const merged = [];
    for (const r of runs) {
      const p = merged[merged.length - 1];
      if (p && p.text !== undefined && r.text !== undefined && ['b', 'i', 'u', 's', 'c'].every((k) => !!p[k] === !!r[k]) && p.href === r.href) p.text += r.text;
      else merged.push({ ...r });
    }
    while (merged.length && merged[merged.length - 1].br) merged.pop();
    while (merged.length && merged[0].br) merged.shift();
    const last = merged[merged.length - 1];
    if (trim && last && last.text !== undefined) last.text = last.text.replace(/[ \u00a0]+$/, '');
    if (trim && merged[0] && merged[0].text !== undefined) merged[0].text = merged[0].text.replace(/^[ \u00a0]+/, '');
    return merged.filter((r) => r.br || r.img || r.text !== '');
  };

  const convertParagraph = (p) => {
    const ppr = kid(p, 'w:pPr');
    const styleId = ppr ? attr(kid(ppr, 'w:pStyle'), 'w:val') : undefined;
    const runs = [];
    const pctx = { tocLink: false };
    walkRuns(p, {}, runs, pctx);
    const jc = ppr ? attr(kid(ppr, 'w:jc'), 'w:val') : undefined;
    const align = jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : jc === 'both' || jc === 'distribute' ? 'justify' : undefined;
    let numId; let ilvl = 0;
    const numPr = ppr && kid(ppr, 'w:numPr');
    if (numPr) { numId = attr(kid(numPr, 'w:numId'), 'w:val'); ilvl = Number(attr(kid(numPr, 'w:ilvl'), 'w:val') || 0); }
    if (numId === undefined && styleId) {
      const s = styles.get(styleId);
      if (s && s.numId !== undefined) { numId = s.numId; ilvl = s.ilvl || 0; }
      else if (styleChainHas(styles, styleId, /list bullet|목록 글머리/)) { numId = '__bullet'; ilvl = 0; }
      else if (styleChainHas(styles, styleId, /list number/)) { numId = '__number'; ilvl = 0; }
    }
    const rule = !!ppr && !!kid(ppr, 'w:pBdr') && !!kid(kid(ppr, 'w:pBdr'), 'w:bottom') && !runs.length;
    const tocEntry = pctx.tocLink || (!!styleId && styleChainHas(styles, styleId, /^toc \d|^toc\d|^table of contents \d|^목차 ?\d/));
    const tocTitle = !!styleId && styleChainHas(styles, styleId, /^toc heading|^table of contents heading|^목차 제목/);
    return { styleId, runs, align, numId: numId === '0' ? undefined : numId, ilvl, tocEntry, tocTitle, rule };
  };

  const toBlocks = (parsedParas, tableConverter) => {
    // parsedParas: array of { kind:'p', ...} | { kind:'tbl', block }
    const blocks = [];
    const listStack = []; // { block, numId, level }
    const levelKind = (numId, ilvl) => {
      if (numId === '__bullet') return 'ul';
      if (numId === '__number') return 'ol';
      const lv = numbering.get(numId);
      const kind = lv && (lv.get(ilvl) || lv.get(0));
      return kind === 'bullet' ? 'ul' : 'ol';
    };
    for (let pi = 0; pi < parsedParas.length; pi++) {
      const it = parsedParas[pi];
      if (it.kind === 'tbl') { listStack.length = 0; blocks.push(it.block); continue; }
      const para = it;
      if (para.tocEntry || para.tocTitle) {
        listStack.length = 0;
        const prev = blocks[blocks.length - 1];
        if (!(prev && prev.type === 'toc')) {
          // a "목차" / "Contents" title paragraph right before the entries belongs to the TOC
          const before = blocks[blocks.length - 1];
          if (before && before.type === 'p' && before.runs.length === 1 && /^(목차|차례|contents|table of contents)$/i.test((before.runs[0].text || '').trim())) blocks.pop();
          blocks.push({ type: 'toc' });
        }
        continue;
      }
      const isCodeStyle = !!para.styleId && styleChainHas(styles, para.styleId, /^code$|source ?code|html preformatted|preformatted|macro text/);
      const runs = finishRuns(para.runs, { trim: !isCodeStyle });
      const imgs = runs.filter((r) => r.img);
      const textRuns = runs.filter((r) => !r.img);
      if (para.numId !== undefined && (textRuns.length || !imgs.length)) {
        const kind = levelKind(para.numId, para.ilvl);
        const level = Math.min(para.ilvl, 8);
        // find / create the list at this depth
        while (listStack.length && (listStack[listStack.length - 1].level > level)) listStack.pop();
        let top = listStack[listStack.length - 1];
        if (top && top.level === level && (top.numId !== para.numId || top.block.type !== kind)) { listStack.pop(); top = listStack[listStack.length - 1]; }
        if (!top || top.level < level) {
          const block = { type: kind, items: [] };
          if (!top) blocks.push(block);
          else {
            const parentItems = top.block.items;
            if (!parentItems.length) parentItems.push({ runs: [], children: [] });
            parentItems[parentItems.length - 1].children.push(block);
          }
          listStack.push({ block, numId: para.numId, level: top ? top.level + 1 : 0 });
          // allow skipping levels: treat as direct child level
          listStack[listStack.length - 1].level = level;
          top = listStack[listStack.length - 1];
        }
        top.block.items.push({ runs: textRuns, children: [] });
        for (const im of imgs) blocks.push(im.img);
        continue;
      }
      listStack.length = 0;
      const lvl = headingLevel(styles, para.styleId);
      const isQuote = para.styleId && styleChainHas(styles, para.styleId, /quote|인용/);
      const isCode = isCodeStyle;
      if (para.rule) { blocks.push({ type: 'hr' }); continue; }
      if (!textRuns.length && !imgs.length) { if (!(blocks.length && blocks[blocks.length - 1].type === 'table')) blocks.push({ type: 'p', runs: [] }); continue; }
      if (textRuns.length) {
        if (lvl && textRuns.some((r) => r.text && r.text.trim())) blocks.push({ type: 'h', level: lvl, runs: textRuns.map(({ b, ...rest }) => (void b, rest)), ...(para.align ? { align: para.align } : {}) });
        else if (isQuote) blocks.push({ type: 'quote', runs: textRuns });
        else if (isCode) {
          const t = textRuns.map((r) => (r.br ? '\n' : r.text)).join('');
          const prev = blocks[blocks.length - 1];
          if (prev && prev.type === 'code') prev.text += `\n${t}`; else blocks.push({ type: 'code', text: t });
        } else blocks.push({ type: 'p', runs: textRuns, ...(para.align ? { align: para.align } : {}) });
      }
      for (const im of imgs) blocks.push(im.img);
    }
    return blocks;
  };

  const convertTable = (tbl) => {
    const rows = [];
    const trs = kids(tbl, 'w:tr');
    trs.forEach((tr, ri) => {
      const cells = [];
      const isHeaderRow = !!(kid(tr, 'w:trPr') && kid(kid(tr, 'w:trPr'), 'w:tblHeader'));
      for (const tc of kids(tr, 'w:tc')) {
        const runs = [];
        let allBold = true; let any = false;
        for (const p of kids(tc, 'w:p')) {
          const para = convertParagraph(p);
          const rr = finishRuns(para.runs).filter((r) => !r.img);
          if (rr.length) {
            if (runs.length) runs.push({ br: true });
            runs.push(...rr);
            for (const r of rr) if (r.text && r.text.trim()) { any = true; if (!r.b) allBold = false; }
          }
        }
        // nested tables are flattened to their text
        for (const nested of kids(tc, 'w:tbl')) for (const nr of kids(nested, 'w:tr')) for (const nc of kids(nr, 'w:tc')) {
          const t = textOf(nc).trim(); if (t) { if (runs.length) runs.push({ br: true }); runs.push({ text: t }); }
        }
        const tcPr = kid(tc, 'w:tcPr');
        const span = tcPr && kid(tcPr, 'w:gridSpan') ? Math.min(Number(attr(kid(tcPr, 'w:gridSpan'), 'w:val')) || 1, 50) : 1;
        const header = isHeaderRow || (ri === 0 && any && allBold);
        cells.push({ runs: finishRuns(runs).map((r) => (header && r.b ? (({ b, ...rest }) => (void b, rest))(r) : r)), header });
        for (let k = 1; k < span; k++) cells.push({ runs: [], header });
      }
      if (cells.length) rows.push(cells);
    });
    const width = Math.max(0, ...rows.map((r) => r.length));
    for (const r of rows) while (r.length < width) r.push({ runs: [], header: false });
    if (rows.length && !rows[0].every((c) => c.header)) rows[0] = rows[0].map((c) => ({ ...c, header: false }));
    return { type: 'table', rows };
  };

  const bodyRoot = parseMarkup(strFromU8(docXml));
  const docEl = bodyRoot.children.find((c) => typeof c !== 'string' && c.tag === 'w:document');
  const body = docEl && kid(docEl, 'w:body');
  if (!body) throw new Error('Word 문서 내용을 찾지 못했어요.');

  const collect = (container, out) => {
    for (const c of container.children) {
      if (typeof c === 'string') continue;
      if (c.tag === 'w:p') { const para = convertParagraph(c); para.kind = 'p'; out.push(para); }
      else if (c.tag === 'w:tbl') { out.push({ kind: 'tbl', block: convertTable(c) }); }
      else if (c.tag === 'w:sdt') { const content = kid(c, 'w:sdtContent'); if (content) collect(content, out); }
      else if (c.tag === 'w:ins' || c.tag === 'w:customXml') collect(c, out);
    }
  };
  const sect = kids(body, 'w:sectPr').pop();
  if (sect) {
    const sz = kid(sect, 'w:pgSz'); const mar = kid(sect, 'w:pgMar');
    const w = sz && Number(sz.attrs['w:w']); const l = mar && Number(mar.attrs['w:left']); const r = mar && Number(mar.attrs['w:right']);
    if (w && Number.isFinite(l) && Number.isFinite(r) && w - l - r > 1000) textWidthTwips = w - l - r;
  }
  const parsed = [];
  collect(body, parsed);
  let blocks = toBlocks(parsed);

  // Word uses empty paragraphs for spacing: keep at most one in a row and drop them at the edges.
  const cleaned = [];
  for (const b of blocks) {
    const empty = b.type === 'p' && !b.runs.length;
    if (empty && (!cleaned.length || (cleaned[cleaned.length - 1].type === 'p' && !cleaned[cleaned.length - 1].runs.length))) continue;
    cleaned.push(b);
  }
  while (cleaned.length && cleaned[cleaned.length - 1].type === 'p' && !cleaned[cleaned.length - 1].runs.length) cleaned.pop();
  blocks = cleaned;

  if (skipped.images) warnings.push(`지원하지 않는 형식의 그림 ${skipped.images}개는 가져오지 못했어요 (PNG·JPEG 만 가능).`);
  for (const k of Object.keys(files)) {
    if (/^word\/(footnotes|comments)\.xml$/.test(k) && /<w:(footnote|comment) /.test(strFromU8(files[k]).replace(/w:type="(separator|continuationSeparator)"/g, ''))) {
      warnings.push('각주·메모는 가져오지 않아요.'); break;
    }
  }
  return { doc: { blocks }, warnings };
}

export const _internal = { runsText };
