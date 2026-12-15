import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { PDFDocument } from 'pdf-lib';
import { parseMarkup } from '../src/shared/xml.js';
import { base64ToBytes, bytesToBase64 } from '../src/shared/base64.js';
import { imageInfo, loadEmbeddable } from '../src/shared/image.js';
import { htmlToDoc, docToHtml, normalizeHtml, headingsOf, plainText, countableText } from '../src/shared/model.js';
import { countText, findAll, replaceAll, safeFileName, titleFromText, slugify, DEFAULT_TITLE } from '../src/shared/text.js';
import { docToMarkdown, markdownToDoc, textToDoc, docToText } from '../src/shared/markdown.js';
import { docToDocx, docxToDoc } from '../src/shared/docx.js';
import { docToPdf } from '../src/shared/pdf.js';
import { openTtf } from '../src/shared/ttf.js';
import { exportDocument, importDocument, decodeText, EXPORT_FORMATS } from '../src/shared/convert.js';
import { TEMPLATES, templateHtml } from '../src/shared/templates.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const font = (n) => new Uint8Array(readFileSync(path.join(here, '../src/shared/fonts', n)));
const FONTS = { regular: font('Pretendard-Regular.ttf'), bold: font('Pretendard-Bold.ttf') };

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const IMG = `data:image/png;base64,${PNG_B64}`;
const SAMPLE = `<h1>월간 보고서</h1><p style="text-align:center">안녕 <b>굵게 <i>기울임</i></b> <u>밑줄</u> <s>취소</s> <code>코드</code> <a href="https://example.com/a?x=1&amp;y=2">링크</a><br>다음 줄</p>
<ul><li>하나<ul><li>중첩</li></ul></li><li>둘</li></ul><ol><li>첫째</li><li>둘째<ol><li>둘-하나</li></ol></li></ol>
<table><tbody><tr><th>구분</th><th>내용</th></tr><tr><td>매출</td><td>1,200원 | 파이프</td></tr></tbody></table>
<p><img src="${IMG}" alt="사진" data-w="50"></p><blockquote>인용문</blockquote><pre>function a() {\n  return 1;\n}</pre><hr><nav data-toc="1"></nav><h2>소제목</h2><p>끝.</p>`;

// ---------------------------------------------------------------------------------------------------------------- basics
test('markup parser is forgiving and decodes entities', () => {
  const r = parseMarkup('<p>a &amp; b &#54620; <br>x</p><p>y', { html: true });
  assert.equal(r.children.length, 2);
  assert.equal(r.children[0].children[0], 'a & b 한 ');
  assert.equal(r.children[0].children[1].tag, 'br');
});

test('base64 round-trips arbitrary bytes', () => {
  for (const n of [0, 1, 2, 3, 4, 255, 10000]) {
    const b = Uint8Array.from({ length: n }, (_, i) => (i * 37) & 255);
    assert.deepEqual(base64ToBytes(bytesToBase64(b)), b);
  }
  assert.equal(bytesToBase64(new TextEncoder().encode('SketchDoc')), Buffer.from('SketchDoc').toString('base64'));
});

test('image info reads PNG size and rejects junk', () => {
  assert.deepEqual(imageInfo(base64ToBytes(PNG_B64)), { type: 'png', mime: 'image/png', width: 1, height: 1 });
  assert.equal(imageInfo(new Uint8Array(20)), null);
  assert.equal(loadEmbeddable('data:image/png;base64,AAAA'), null);
});

// ---------------------------------------------------------------------------------------------------------------- model
test('html -> model -> html keeps structure and normalises messy input', () => {
  const doc = htmlToDoc(SAMPLE);
  const types = doc.blocks.map((b) => b.type);
  assert.deepEqual(types, ['h', 'p', 'ul', 'ol', 'table', 'img', 'quote', 'code', 'hr', 'toc', 'h', 'p']);
  assert.equal(doc.blocks[5].width, 50);
  assert.equal(doc.blocks[7].text, 'function a() {\n  return 1;\n}');
  const html = docToHtml(doc);
  assert.deepEqual(htmlToDoc(html), doc, 'second pass is stable');
  // browser quirks: <div> lines, list directly inside list, bold via style, nbsp
  const messy = normalizeHtml('<div>줄 하나</div><div>줄&nbsp;둘<br></div><ul><li>a</li><ul><li>b</li></ul></ul><span style="font-weight:700">굵음</span>');
  const d = htmlToDoc(messy);
  assert.equal(d.blocks[0].runs[0].text, '줄 하나');
  assert.equal(d.blocks[2].items[0].children[0].items[0].runs[0].text, 'b');
  assert.equal(d.blocks[3].runs[0].b, true);
});

test('empty paragraphs survive; empty input gives one empty paragraph', () => {
  assert.equal(docToHtml({ blocks: [] }), '<p><br></p>');
  assert.equal(htmlToDoc('<p>a</p><p><br></p><p>b</p>').blocks.length, 3);
});

test('headings outline and generated TOC html', () => {
  const doc = htmlToDoc(SAMPLE);
  assert.deepEqual(headingsOf(doc).map((h) => [h.level, h.text]), [[1, '월간 보고서'], [2, '소제목']]);
  const html = docToHtml(doc);
  assert.match(html, /<nav class="toc" data-toc="1" contenteditable="false"><div class="toc-title">목차<\/div><a class="toc-1" href="#sd-h-0">월간 보고서<\/a><a class="toc-2" href="#sd-h-1">소제목<\/a>/);
  assert.match(html, /<h2 id="sd-h-1">소제목<\/h2>/);
});

test('pasted web / Word html is reduced to the clean subset', () => {
  const pasted = '<meta charset="utf-8"><style>p{color:red}</style><!--StartFragment--><p class="MsoNormal" style="margin:0"><span style="font-size:12pt;font-weight:bold">제목</span> 본문 <o:p></o:p></p><script>alert(1)</script><!--EndFragment-->';
  assert.equal(normalizeHtml(pasted), '<p><b>제목</b> 본문</p>');
});

// ---------------------------------------------------------------------------------------------------------------- text
test('counting: characters with/without spaces, words, paragraphs', () => {
  assert.deepEqual(countText('안녕 하세요\n\n두 번째 줄 hello'), { chars: 18, charsNoSpace: 14, words: 6, paragraphs: 2 });
  assert.deepEqual(countText(''), { chars: 0, charsNoSpace: 0, words: 0, paragraphs: 0 });
  assert.equal(countText('😀😀').chars, 2);
  assert.equal(countText(countableText(htmlToDoc('<h1>제목</h1><p>가나 다라</p><table><tr><td>표 셀</td></tr></table>'))).words, 5);
});

test('find and replace: case, whole word, Korean', () => {
  assert.deepEqual(findAll('Apple apple APPLE', 'apple').map((m) => m.index), [0, 6, 12]);
  assert.deepEqual(findAll('Apple apple APPLE', 'apple', { matchCase: true }).map((m) => m.index), [6]);
  assert.equal(findAll('pineapple apple', 'apple', { wholeWord: true }).length, 1);
  assert.equal(findAll('사과를 먹는 사과', '사과', { wholeWord: true }).length, 1, '조사가 붙은 한글은 단어 경계로 보지 않음');
  assert.deepEqual(findAll('aaaa', 'aa').map((m) => m.index), [0, 2]);
  assert.deepEqual(replaceAll('고양이 고양이', '고양이', '강아지'), { text: '강아지 강아지', count: 2 });
  assert.deepEqual(findAll('abc', ''), []);
});

test('file names and titles', () => {
  assert.equal(safeFileName('보고서: 2024/12 <최종>'), '보고서 2024 12 최종');
  assert.equal(safeFileName('   '), '문서');
  assert.equal(safeFileName('CON'), 'CON_');
  assert.equal(safeFileName('a'.repeat(200)).length, 80);
  assert.equal(titleFromText('\n\n  첫 줄 제목\n다음'), '첫 줄 제목');
  assert.equal(titleFromText(''), DEFAULT_TITLE);
  assert.equal(slugify('1. 개요 & 목적!'), '1-개요--목적');
});

// ---------------------------------------------------------------------------------------------------------------- markdown
test('markdown export covers every block type', () => {
  const md = docToMarkdown(htmlToDoc(SAMPLE));
  assert.match(md, /^# 월간 보고서/);
  assert.match(md, /안녕 \*\*굵게\*\* \*\*\*기울임\*\*\* <u>밑줄<\/u> ~~취소~~ `코드` \[링크\]\(https:\/\/example\.com\/a\?x=1&y=2\)  \n다음 줄/);
  assert.match(md, /- 하나\n {3}- 중첩\n- 둘/);
  assert.match(md, /1\. 첫째\n2\. 둘째\n {3}1\. 둘-하나/);
  assert.match(md, /\| 구분 \| 내용 \|\n\| --- \| --- \|\n\| 매출 \| 1,200원 \\\| 파이프 \|/);
  assert.match(md, /!\[사진\]\[image-1\]/);
  assert.match(md, /\[image-1\]: data:image\/png;base64,/);
  assert.match(md, /> 인용문/);
  assert.match(md, /```\nfunction a\(\) \{\n {2}return 1;\n\}\n```/);
  assert.match(md, /\*\*목차\*\*\n\n- \[월간 보고서\]\(#월간-보고서\)\n {3}- \[소제목\]\(#소제목\)/);
});

test('markdown import handles real-world syntax', () => {
  const doc = markdownToDoc(`---
title: x
---
# 제목

문단 **굵게**와 *기울임*, \`code\`, [링크](http://a.b "t") ~~취소~~
이어지는 줄

1. 하나
2. 둘
   - 중첩 a
   - 중첩 b
3. 셋

* 별표 목록
+ 더하기 목록

- [ ] 할 일
- [x] 끝낸 일

> 인용 **강조**

\`\`\`js
const a = 1;
\`\`\`

| 이름 | 값 |
|:--|--:|
| a | 1 \\| 2 |

![alt](http://x/y.png)

설명 ![ref][r1]

[r1]: data:image/png;base64,${PNG_B64}

---
Setext
======
`);
  const t = doc.blocks.map((b) => b.type);
  assert.deepEqual(t, ['h', 'p', 'ol', 'ul', 'quote', 'code', 'table', 'img', 'p', 'img', 'hr', 'h']);
  assert.deepEqual(doc.blocks[1].runs.map((r) => r.text), ['문단 ', '굵게', '와 ', '기울임', ', ', 'code', ', ', '링크', ' ', '취소', ' 이어지는 줄']);
  assert.equal(doc.blocks[2].items[1].children[0].items.length, 2);
  assert.deepEqual(doc.blocks[3].items.map((i) => i.runs[0].text), ['별표 목록', '더하기 목록', '☐ 할 일', '☑ 끝낸 일']);
  assert.equal(doc.blocks[5].text, 'const a = 1;');
  assert.equal(doc.blocks[6].rows[1][1].runs[0].text, '1 | 2');
  assert.equal(doc.blocks[9].src, IMG);
});

test('markdown round trip keeps content', () => {
  const doc = htmlToDoc(SAMPLE);
  const again = markdownToDoc(docToMarkdown(doc));
  assert.equal(plainText({ blocks: again.blocks.filter((b) => b.type !== 'toc') }).includes('중첩'), true);
  const kinds = again.blocks.map((b) => b.type);
  for (const k of ['h', 'ul', 'ol', 'table', 'img', 'quote', 'code', 'hr']) assert.ok(kinds.includes(k), k);
  assert.equal(again.blocks.find((b) => b.type === 'img').src, IMG);
});

test('markdown escapes characters that would change meaning', () => {
  const md = docToMarkdown({ blocks: [{ type: 'p', runs: [{ text: '*별* _밑_ [대괄호] `틱`' }] }] });
  const back = markdownToDoc(md);
  assert.equal(back.blocks[0].runs.map((r) => r.text).join(''), '*별* _밑_ [대괄호] `틱`');
  assert.ok(back.blocks[0].runs.every((r) => !r.i && !r.c));
});

test('plain text import/export', () => {
  const doc = textToDoc('첫 줄\r\n둘째 줄\r\n\r\n\r\n셋째 문단\n');
  assert.deepEqual(doc.blocks.map((b) => b.runs.length), [1, 1, 0, 1]);
  assert.equal(docToText(doc), '첫 줄\n\n둘째 줄\n\n셋째 문단\n');
});

// ---------------------------------------------------------------------------------------------------------------- docx
test('docx export is a valid package with well-formed XML', () => {
  const bytes = docToDocx(htmlToDoc(SAMPLE), { title: '월간 보고서' });
  const files = unzipSync(bytes);
  for (const f of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml', 'word/numbering.xml', 'word/_rels/document.xml.rels', 'word/media/image1.png']) assert.ok(files[f], f);
  for (const [name, data] of Object.entries(files)) {
    if (!/\.(xml|rels)$/.test(name)) continue;
    const root = parseMarkup(strFromU8(data));
    assert.equal(root.children.filter((c) => typeof c !== 'string').length, 1, `${name} has exactly one root`);
  }
  const xml = strFromU8(files['word/document.xml']);
  assert.match(xml, /<w:pStyle w:val="Heading1"\/>/);
  assert.match(xml, /<w:hyperlink r:id="rId\d+"/);
  assert.match(xml, /<w:tbl>/);
  assert.match(xml, /<w:bookmarkStart w:id="0" w:name="_Toc0"\/>/);
  assert.match(xml, /<w:hyperlink w:anchor="_Toc1"/);
  assert.match(strFromU8(files['word/_rels/document.xml.rels']), /Target="https:\/\/example\.com\/a\?x=1&amp;y=2" TargetMode="External"/);
});

test('docx export sanitises characters XML cannot hold', () => {
  const bytes = docToDocx({ blocks: [{ type: 'p', runs: [{ text: 'a\u0000b\u0008c\ud800d & <e>' }] }] });
  const xml = strFromU8(unzipSync(bytes)['word/document.xml']);
  assert.match(xml, />abcd &amp; &lt;e&gt;</);
});

test('docx round trip (our own export)', () => {
  const doc = htmlToDoc(SAMPLE);
  const { doc: back, warnings } = docxToDoc(docToDocx(doc));
  assert.deepEqual(warnings, []);
  const strip = (d) => JSON.parse(JSON.stringify(d));
  assert.deepEqual(strip(back), strip(doc));
});

/* Builds a .docx the way Word writes one (style ids, numbering definitions, merged cells, tracked changes ...). */
test('docx import understands Word-style files', async () => {
  const { zipSync, strToU8 } = await import('fflate');
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
  const doc = `<?xml version="1.0"?><w:document ${W}><w:body>
<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>문서 제목</w:t></w:r></w:p>
<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>장 제목</w:t></w:r></w:p>
<w:p><w:pPr><w:pStyle w:val="Heading4"/></w:pPr><w:r><w:t>깊은 제목</w:t></w:r></w:p>
<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">굵게 </w:t></w:r><w:r><w:rPr><w:i/><w:u w:val="single"/></w:rPr><w:t>기울임밑줄</w:t></w:r><w:r><w:br/><w:t>줄바꿈</w:t></w:r><w:r><w:tab/><w:t>탭</w:t></w:r></w:p>
<w:p><w:hyperlink r:id="rId5"><w:r><w:rPr><w:rStyle w:val="Hyperlink"/></w:rPr><w:t>웹 링크</w:t></w:r></w:hyperlink></w:p>
<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="3"/></w:numPr></w:pPr><w:r><w:t>글머리 1</w:t></w:r></w:p>
<w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="3"/></w:numPr></w:pPr><w:r><w:t>글머리 1-1</w:t></w:r></w:p>
<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="3"/></w:numPr></w:pPr><w:r><w:t>글머리 2</w:t></w:r></w:p>
<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="4"/></w:numPr></w:pPr><w:r><w:t>번호 1</w:t></w:r></w:p>
<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="4"/></w:numPr></w:pPr><w:r><w:t>번호 2</w:t></w:r></w:p>
<w:p/><w:p/><w:p><w:r><w:t>표 앞</w:t></w:r></w:p>
<w:tbl><w:tblPr/><w:tblGrid/><w:tr><w:trPr><w:tblHeader/></w:trPr><w:tc><w:p><w:r><w:t>머리1</w:t></w:r></w:p></w:tc><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:r><w:t>머리2</w:t></w:r></w:p></w:tc></w:tr>
<w:tr><w:tc><w:p><w:r><w:t>a</w:t></w:r></w:p><w:p><w:r><w:t>a2</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>b</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>c</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
<w:p><w:pPr><w:pStyle w:val="Quote"/></w:pPr><w:r><w:t>인용</w:t></w:r></w:p>
<w:p><w:r><w:t>삭제 안 됨</w:t></w:r><w:del><w:r><w:delText>삭제됨</w:delText></w:r></w:del><w:ins><w:r><w:t> 추가됨</w:t></w:r></w:ins></w:p>
<w:p><w:r><w:drawing><wp:inline><wp:extent cx="2865120" cy="1000000"/><wp:docPr id="1" name="x" descr="설명"/><a:graphic><a:graphicData><a:blip r:embed="rId6"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>
<w:p><w:r><w:drawing><a:blip r:embed="rId7"/></w:drawing></w:r></w:p>
<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>
</w:body></w:document>`;
  const styles = `<w:styles ${W}><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/></w:style><w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/></w:style></w:styles>`;
  const numbering = `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="3"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="4"><w:abstractNumId w:val="1"/></w:num></w:numbering>`;
  const rels = `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.org/" TargetMode="External"/><Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/p.png"/><Relationship Id="rId7" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/g.gif"/></Relationships>`;
  const gif = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0, 0, 0]);
  const bytes = zipSync({ 'word/document.xml': strToU8(doc), 'word/styles.xml': strToU8(styles), 'word/numbering.xml': strToU8(numbering), 'word/_rels/document.xml.rels': strToU8(rels), 'word/media/p.png': base64ToBytes(PNG_B64), 'word/media/g.gif': gif });
  const { doc: out, warnings } = docxToDoc(bytes);
  const b = out.blocks;
  assert.deepEqual(b.map((x) => x.type), ['h', 'h', 'h', 'p', 'p', 'ul', 'ol', 'p', 'p', 'table', 'quote', 'p', 'img']);
  assert.deepEqual([b[0].level, b[1].level, b[2].level], [1, 1, 3], 'Title→1, Heading1→1, Heading4→3');
  assert.equal(b[3].align, 'center');
  assert.deepEqual(b[3].runs.map((r) => (r.br ? '↵' : r.text + (r.b ? '[b]' : '') + (r.i ? '[i]' : '') + (r.u ? '[u]' : ''))), ['굵게 [b]', '기울임밑줄[i][u]', '↵', '줄바꿈    탭']);
  assert.equal(b[4].runs[0].href, 'https://example.org/');
  assert.equal(b[5].items.length, 2);
  assert.equal(b[5].items[0].children[0].items[0].runs[0].text, '글머리 1-1');
  assert.equal(b[6].items.length, 2);
  assert.deepEqual([b[7].runs.length, b[8].runs[0].text], [0, '표 앞'], 'two blank paragraphs collapse into one');
  assert.deepEqual(b[9].rows.map((r) => r.length), [3, 3], 'gridSpan keeps the column count');
  assert.equal(b[9].rows[0][0].header, true);
  assert.deepEqual(b[9].rows[1][0].runs.map((r) => r.br ? '↵' : r.text), ['a', '↵', 'a2']);
  assert.equal(b[11].runs.map((r) => r.text).join(''), '삭제 안 됨 추가됨', 'tracked deletions are dropped');
  assert.equal(b[12].alt, '설명');
  assert.equal(b[12].width, 50, '2865120 EMU is half the text width');
  assert.match(warnings.join(' '), /그림 1개/, 'unsupported GIF is reported');
});

test('docx import: Word TOC and rule paragraphs; friendly errors', async () => {
  const { zipSync, strToU8 } = await import('fflate');
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const toc = `<w:document ${W}><w:body><w:p><w:pPr><w:pStyle w:val="TOCHeading"/></w:pPr><w:r><w:t>목차</w:t></w:r></w:p><w:p><w:pPr><w:pStyle w:val="TOC1"/></w:pPr><w:hyperlink w:anchor="_Toc1"><w:r><w:t>제목 1</w:t></w:r></w:hyperlink></w:p><w:p><w:pPr><w:pStyle w:val="TOC2"/></w:pPr><w:hyperlink w:anchor="_Toc2"><w:r><w:t>제목 2</w:t></w:r></w:hyperlink></w:p><w:p><w:pPr><w:pBdr><w:bottom w:val="single"/></w:pBdr></w:pPr></w:p><w:p><w:r><w:t>본문</w:t></w:r></w:p></w:body></w:document>`;
  const styles = `<w:styles ${W}><w:style w:type="paragraph" w:styleId="TOCHeading"><w:name w:val="TOC Heading"/></w:style><w:style w:type="paragraph" w:styleId="TOC1"><w:name w:val="toc 1"/></w:style><w:style w:type="paragraph" w:styleId="TOC2"><w:name w:val="toc 2"/></w:style></w:styles>`;
  const { doc } = docxToDoc(zipSync({ 'word/document.xml': strToU8(toc), 'word/styles.xml': strToU8(styles) }));
  assert.deepEqual(doc.blocks.map((b) => b.type), ['toc', 'hr', 'p']);
  assert.throws(() => docxToDoc(new Uint8Array([1, 2, 3, 4])), /DOCX 파일을 열 수 없어요/);
  assert.throws(() => docxToDoc(zipSync({ 'a.txt': strToU8('x') })), /\.doc 같은 옛 형식/);
});

// ---------------------------------------------------------------------------------------------------------------- fonts / pdf
test('ttf subsetter keeps only requested glyphs and stays a valid font', () => {
  const full = openTtf(FONTS.regular);
  assert.equal(full.has('한'.codePointAt(0)), true);
  assert.equal(full.has('A'.codePointAt(0)), true);
  assert.equal(full.has(0x1f600), false, 'emoji is not in the font');
  const small = full.subset([...'한글 A'].map((c) => c.codePointAt(0)));
  assert.ok(small.length < 400 * 1024, `subset is small (${small.length})`);
  const re = openTtf(small);
  assert.equal(re.has('한'.codePointAt(0)), true);
  assert.equal(re.has('국'.codePointAt(0)), false, 'glyphs that were not requested are gone');
});

async function renderCheck(bytes) {
  const pdf = await PDFDocument.load(bytes);
  return pdf;
}

test('pdf: Korean text, headings, lists, tables, images, links, TOC, page numbers', async () => {
  const long = '대한민국의 헌법은 모든 국민이 인간으로서의 존엄과 가치를 지니며 행복을 추구할 권리를 가진다고 규정한다. '.repeat(8);
  const html = `${SAMPLE}${Array.from({ length: 8 }, (_, i) => `<h2>섹션 ${i}</h2><p>${long}</p><p>${long}</p>`).join('')}`;
  const bytes = await docToPdf(htmlToDoc(html), { title: '시험', fonts: FONTS });
  assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-');
  const pdf = await renderCheck(bytes);
  assert.ok(pdf.getPageCount() >= 4, `multi-page (${pdf.getPageCount()})`);
  assert.equal(pdf.getTitle(), '시험');
  assert.ok(bytes.length < 600 * 1024, `PDF stays small: ${bytes.length}`);
  const annots = pdf.getPages().flatMap((p) => (p.node.Annots() ? p.node.Annots().asArray() : []));
  assert.ok(annots.length >= 3, 'external link + TOC entries are clickable');
});

test('pdf: empty / odd documents do not throw', async () => {
  for (const html of ['', '<p><br></p>', `<p>😀 이모지 → 화살표 ✓ ${'가'.repeat(400)}</p>`, '<table><tbody><tr><td></td></tr></tbody></table>', `<p><img src="data:image/png;base64,AAAA"></p>`]) {
    const bytes = await docToPdf(htmlToDoc(html), { fonts: FONTS });
    assert.ok((await PDFDocument.load(bytes)).getPageCount() >= 1, html.slice(0, 20));
  }
  await assert.rejects(() => docToPdf(htmlToDoc('<p>x</p>'), {}), /글꼴/);
});

test('pdf: a table taller than a page and a very long unbroken word still lay out', async () => {
  const rows = Array.from({ length: 80 }, (_, i) => `<tr><td>행 ${i}</td><td>${'내용 '.repeat(20)}</td></tr>`).join('');
  const bytes = await docToPdf(htmlToDoc(`<p>${'x'.repeat(900)}</p><table><tbody><tr><th>번호</th><th>내용</th></tr>${rows}</tbody></table>`), { fonts: FONTS });
  assert.ok((await PDFDocument.load(bytes)).getPageCount() >= 3);
});

// ---------------------------------------------------------------------------------------------------------------- convert
test('every export format works from editor html', async () => {
  for (const f of EXPORT_FORMATS) {
    const out = await exportDocument(f.id, { title: '월간/보고서: 12월', html: SAMPLE }, { fonts: FONTS });
    assert.equal(out.fileName, `월간 보고서 12월.${f.ext}`);
    assert.equal(out.mimeType, f.mime);
    assert.ok(out.bytes.length > 100, f.id);
  }
  await assert.rejects(() => exportDocument('rtf', { title: 'x', html: '' }), /지원하지 않는/);
});

test('standalone html export has no editor leftovers', async () => {
  const out = await exportDocument('html', { title: '<제목>', html: SAMPLE });
  const html = new TextDecoder().decode(out.bytes);
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<title>&lt;제목&gt;<\/title>/);
  assert.doesNotMatch(html, /contenteditable|data-toc|<script/);
  assert.match(html, /<table>/);
});

test('import by file type, with friendly errors', () => {
  const enc = (s) => new TextEncoder().encode(s);
  const md = importDocument('C:\\문서\\회의 메모.md', enc('# 안건\n\n- 하나'));
  assert.equal(md.title, '회의 메모');
  assert.match(md.html, /<h1 id="sd-h-0">안건<\/h1><ul><li>하나<\/li><\/ul>/);
  assert.match(importDocument('a.txt', enc('줄1\n줄2')).html, /<p>줄1<\/p><p>줄2<\/p>/);
  assert.match(importDocument('a.html', enc('<h2>x</h2><script>1</script>')).html, /<h2 id="sd-h-0">x<\/h2>/);
  assert.equal(importDocument('빈.txt', enc('')).html, '<p><br></p>');
  const docx = importDocument('x.docx', docToDocx(htmlToDoc(SAMPLE)));
  assert.match(docx.html, /월간 보고서/);
  assert.throws(() => importDocument('a.hwp', new Uint8Array(4)), /\.hwp 파일은 아직 열 수 없어요/);
  assert.throws(() => importDocument('a.xyz', new Uint8Array(4)), /열 수 없어요/);
});

test('text decoding: UTF-8, BOM, UTF-16 and legacy EUC-KR', () => {
  assert.equal(decodeText(new TextEncoder().encode('한글 ok')), '한글 ok');
  assert.equal(decodeText(Uint8Array.from([0xef, 0xbb, 0xbf, 0x61])), 'a');
  assert.equal(decodeText(Uint8Array.from([0xff, 0xfe, 0x5c, 0xd5, 0x00, 0xae])), '한글');
  assert.equal(decodeText(Uint8Array.from([0xc7, 0xd1, 0xb1, 0xdb])), '한글', 'EUC-KR bytes for "한글"');
});

// ---------------------------------------------------------------------------------------------------------------- templates
test('templates: four free templates plus blank, each exports everywhere', async () => {
  assert.deepEqual(TEMPLATES.map((t) => t.id), ['blank', 'report', 'minutes', 'resume', 'letter']);
  for (const t of TEMPLATES) {
    const html = templateHtml(t.id, new Date(2026, 11, 14));
    assert.doesNotMatch(html, /\{\{/);
    const doc = htmlToDoc(html);
    assert.deepEqual(htmlToDoc(docToHtml(doc)), doc, `${t.id} is stable`);
    if (t.id !== 'blank') {
      if (t.id !== 'letter') assert.ok(headingsOf(doc).length >= 3, `${t.id} has headings`);
      assert.match(html, /\[[^\]]+\]/, `${t.id} has fill-in placeholders`);
    }
    for (const f of EXPORT_FORMATS) assert.ok((await exportDocument(f.id, { title: t.name, html }, { fonts: FONTS })).bytes.length > 0, `${t.id}.${f.id}`);
  }
  assert.match(templateHtml('letter', new Date(2026, 11, 14)), /2026년 12월 14일/);
  assert.ok(htmlToDoc(templateHtml('report')).blocks.some((b) => b.type === 'toc'), 'report template has a table of contents');
});
