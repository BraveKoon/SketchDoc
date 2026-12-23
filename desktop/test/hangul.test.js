import assert from 'node:assert/strict';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { base64ToBytes } from '../src/shared/base64.js';
import { readCfb } from '../src/shared/cfb.js';
import { IMPORT_EXTENSIONS, importDocument } from '../src/shared/convert.js';
import { linkTarget } from '../src/shared/hangul.js';
import { normalizeHtml } from '../src/shared/model.js';
import { buildCfb, buildHwp, buildHwpx, charShape, concat, ctl, id4, para, paraShape, pad, rec, str, style, u16, u32 } from './hangul-fixtures.js';

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const N = String.fromCharCode(160);
const PNG = base64ToBytes(PNG_B64);

// what both sample files contain, so .hwp and .hwpx must produce exactly the same document
const EXPECTED = '<h1 id="sd-h-0">사업 계획서</h1>'
  + '<p style="text-align:center">가운데 <strong>굵게</strong><em>기울임</em></p>'
  + `<p>탭${N}${N}${N} 뒤<br>다음 줄 <a href="https://example.com/?a=1;b">누리집</a> 끝</p>`
  + '<ul><li>하나<ul><li>안쪽</li></ul></li><li>둘</li></ul><ol><li>첫째</li></ol>'
  + '<table><tbody><tr><th>구분</th><th>금액</th></tr><tr><td>인건비<br>(월)</td><td>1,200원</td></tr></tbody></table>'
  + `<p><img src="data:image/png;base64,${PNG_B64}" alt="" data-w="50" style="width:50%"></p>`
  + '<p>표 다음 글</p><p><br></p><p>둘째 구역</p>';

function sampleHwp(opts = {}) {
  const docInfo = concat([
    rec(0x12, 1, concat([u16(1, 1, 3), str('png')])),
    charShape(0), charShape(2), charShape(1), // 0 plain, 1 bold, 2 italic
    paraShape(0), paraShape(3 << 2), paraShape(3 * 2 ** 23), paraShape(3 * 2 ** 23 + 2 ** 25), paraShape(2 * 2 ** 23), paraShape(2 ** 23), // justify, centre, bullet, bullet 2, number, outline 1
    style('바탕글', 'Normal'), style('개요 1', 'Outline 1'),
  ]);
  const page = rec(0x49, 2, pad(u32(59528, 84188, 8504, 8504, 5668, 4252, 4252, 4252, 0, 0), 40));
  const secd = concat([rec(0x47, 1, pad(id4('secd'), 40)), page]);
  const cold = rec(0x47, 1, pad(id4('cold'), 16));
  const link = 'https\\://example.com/?a=1\\;b;1;0;0;';
  const hlk = rec(0x47, 1, concat([id4('%hlk'), u32(0), new Uint8Array(1), u16(link.length), str(link), u32(1)]));
  const cell = (row, col, ...paras) => concat([rec(0x48, 2, pad(concat([u16(paras.length, 0), u32(0), u16(col, row, 1, 1)]), 47)), ...paras]);
  const tbl = concat([
    rec(0x47, 1, pad(id4('tbl '), 46)),
    rec(0x48, 2, pad(u16(1), 30)), para(2, str('표 제목은 건너뜀')), // caption
    rec(0x4d, 2, pad(concat([u32(0), u16(2, 2)]), 30)),
    cell(0, 0, para(2, str('구분'), { shapes: [[0, 1]] })), cell(0, 1, para(2, str('금액'), { shapes: [[0, 1]] })),
    cell(1, 0, para(2, str('인건비')), para(2, str('(월)'))), cell(1, 1, para(2, str('1,200원'))),
  ]);
  const gso = concat([
    rec(0x47, 1, pad(concat([id4('gso '), u32(0, 0, 0, 21260, 100)]), 46)),
    rec(0x4c, 2, pad(id4('$pic'), 196)),
    rec(0x55, 3, pad(concat([new Uint8Array(71), u16(1)]), 91)),
  ]);
  const s0 = concat([
    para(0, concat([ctl(2), ctl(2), str('사업 계획서')]), { shape: 5, styleId: 1, shapes: [[0, 0], [16, 1]] }, [secd, cold]),
    para(0, str('가운데 굵게기울임'), { shape: 1, shapes: [[0, 0], [4, 1], [6, 2]] }),
    para(0, concat([str('탭'), ctl(9), str('뒤'), u16(10), str('다음 줄 '), ctl(3), str('누리집'), ctl(4), str(' 끝')]), {}, [hlk]),
    para(0, str('하나'), { shape: 2 }), para(0, str('안쪽'), { shape: 3 }), para(0, str('둘'), { shape: 2 }), para(0, str('첫째'), { shape: 4 }),
    para(0, ctl(11), {}, [tbl]),
    para(0, ctl(11), {}, [gso]),
    para(0, str('표 다음 글')), para(0, new Uint8Array(0)),
  ]);
  return buildHwp({ docInfo, sections: [s0, para(0, str('둘째 구역'))], bins: { 'BIN0001.png': PNG }, ...opts });
}

const HEADER = `<hh:refList><hh:charProperties itemCnt="3">
<hh:charPr id="0" height="1000"><hh:underline type="NONE" shape="SOLID"/><hh:strikeout shape="NONE"/></hh:charPr>
<hh:charPr id="1"><hh:bold/><hh:underline type="NONE"/><hh:strikeout shape="3D"/></hh:charPr><hh:charPr id="2"><hh:italic/></hh:charPr></hh:charProperties>
<hh:paraProperties itemCnt="6"><hh:paraPr id="0"><hh:align horizontal="JUSTIFY"/><hh:heading type="NONE" idRef="0" level="0"/></hh:paraPr>
<hh:paraPr id="1"><hh:align horizontal="CENTER"/></hh:paraPr><hh:paraPr id="2"><hh:heading type="BULLET" level="0"/></hh:paraPr><hh:paraPr id="3"><hh:heading type="BULLET" level="1"/></hh:paraPr>
<hh:paraPr id="4"><hh:heading type="NUMBER" level="0"/></hh:paraPr><hh:paraPr id="5"><hh:heading type="OUTLINE" level="0"/></hh:paraPr></hh:paraProperties>
<hh:styles itemCnt="2"><hh:style id="0" type="PARA" name="바탕글" engName="Normal"/><hh:style id="1" type="PARA" name="개요 1" engName="Outline 1"/></hh:styles></hh:refList>`;
const run = (t, c = 0) => `<hp:run charPrIDRef="${c}"><hp:t>${t}</hp:t></hp:run>`;
const p = (inner, pr = 0, st = 0) => `<hp:p id="0" paraPrIDRef="${pr}" styleIDRef="${st}" pageBreak="0">${inner}<hp:linesegarray><hp:lineseg textpos="0"/></hp:linesegarray></hp:p>`;
const tc = (r, c, inner) => `<hp:tc name="" header="0"><hp:subList id="" textDirection="HORIZONTAL">${inner}</hp:subList><hp:cellAddr colAddr="${c}" rowAddr="${r}"/><hp:cellSpan colSpan="1" rowSpan="1"/></hp:tc>`;

function sampleHwpx(opts = {}) {
  const s0 = [
    p(`<hp:run charPrIDRef="0"><hp:secPr id=""><hp:pagePr landscape="WIDELY" width="59528" height="84188"><hp:margin left="8504" right="8504" top="5668"/></hp:pagePr></hp:secPr><hp:ctrl><hp:colPr id="" type="NEWSPAPER"/></hp:ctrl></hp:run>${run('사업 계획서', 1)}`, 5, 1),
    p(run('가운데 ') + run('굵게', 1) + run('기울임', 2), 1),
    p(`<hp:run charPrIDRef="0"><hp:t>탭<hp:tab width="4000"/>뒤<hp:lineBreak/>다음 줄 </hp:t></hp:run><hp:run charPrIDRef="0"><hp:ctrl><hp:fieldBegin id="1" type="HYPERLINK"><hp:parameters cnt="1"><hp:stringParam name="Command">https\\://example.com/?a=1\\;b;1;0;0;</hp:stringParam></hp:parameters></hp:fieldBegin></hp:ctrl><hp:t>누리집</hp:t></hp:run><hp:run charPrIDRef="0"><hp:ctrl><hp:fieldEnd beginIDRef="1"/></hp:ctrl><hp:t> 끝</hp:t></hp:run>`),
    p(run('하나'), 2), p(run('안쪽'), 3), p(run('둘'), 2), p(run('첫째'), 4),
    p(`<hp:run charPrIDRef="0"><hp:tbl rowCnt="2" colCnt="2"><hp:sz width="42520"/><hp:caption><hp:subList>${p(run('표 제목은 건너뜀'))}</hp:subList></hp:caption><hp:tr>${tc(0, 0, p(run('구분', 1)))}${tc(0, 1, p(run('금액', 1)))}</hp:tr><hp:tr>${tc(1, 0, p(run('인건비')) + p(run('(월)')))}${tc(1, 1, p(run('1,200원')))}</hp:tr></hp:tbl><hp:t/></hp:run>`),
    p('<hp:run charPrIDRef="0"><hp:pic id="1"><hp:curSz width="0" height="0"/><hc:img binaryItemIDRef="image1" effect="REAL_PIC"/><hp:sz width="21260" height="100"/></hp:pic><hp:t/></hp:run>'),
    p(run('표 다음 글')), p('<hp:run charPrIDRef="0"/>'),
  ].join('');
  return buildHwpx({ header: HEADER, sections: [s0, p(run('둘째 구역'))], items: '<opf:item id="image1" href="BinData/image1.png" media-type="image/png" isEmbeded="1"/>', files: { 'BinData/image1.png': PNG }, ...opts });
}

test('hwp: headings, formats, links, lists, tables, pictures and sections', () => {
  const r = importDocument('사업 계획서.hwp', sampleHwp());
  assert.equal(r.title, '사업 계획서');
  assert.equal(r.html, normalizeHtml(r.html), 'already in the editor format');
  assert.equal(r.html, normalizeHtml(EXPECTED));
  assert.deepEqual(r.warnings, []);
});

test('hwpx: gives the same document as the .hwp version', () => {
  const r = importDocument('a.hwpx', sampleHwpx());
  assert.equal(r.html, normalizeHtml(EXPECTED));
  assert.deepEqual(r.warnings, []);
});

test('hwp/hwpx: a wrong extension does not matter', () => {
  assert.equal(importDocument('a.hwp', sampleHwpx()).html, importDocument('a.hwpx', sampleHwp()).html);
  assert.ok(IMPORT_EXTENSIONS.includes('hwp') && IMPORT_EXTENSIONS.includes('hwpx'));
});

test('hwp: uncompressed files, 4096-byte sectors and long records', () => {
  assert.equal(importDocument('a.hwp', sampleHwp({ props: 0 })).html, normalizeHtml(EXPECTED));
  assert.equal(importDocument('a.hwp', sampleHwp({ sector: 4096 })).html, normalizeHtml(EXPECTED));
  const long = '가나다라마바사 '.repeat(2000).trim(); // record over 4095 bytes, stream over the mini-stream limit
  const r = importDocument('a.hwp', sampleHwp({ props: 0, sections: [para(0, str(long)), para(0, str('끝'))] }));
  assert.equal(r.html, `<p>${long}</p><p>끝</p>`);
});

test('hwp: a big file whose FAT spans several sectors', () => {
  const big = new Uint8Array(300000).map((_, i) => (i * 7) & 255);
  const files = readCfb(buildCfb({ 'A/B/big': big, small: Uint8Array.of(1, 2, 3) }));
  assert.deepEqual(files.get('A/B/big'), big);
  assert.deepEqual([...files.get('small')], [1, 2, 3]);
});

test('hwpx: section order follows the package spine', () => {
  const bytes = buildHwpx({ header: HEADER, sections: [p(run('나중')), p(run('먼저'))], spine: [1, 0] });
  assert.equal(importDocument('a.hwpx', bytes).html, '<p>먼저</p><p>나중</p>');
});

test('hwpx: text boxes and one-cell frames become text, unsupported content is reported', () => {
  const s = [
    p(`<hp:run charPrIDRef="0"><hp:rect><hp:drawText><hp:subList>${p(run('글상자'))}</hp:subList></hp:drawText></hp:rect></hp:run>`),
    p(`<hp:run charPrIDRef="0"><hp:tbl><hp:tr>${tc(0, 0, p(run('틀 안')) + p(run('둘째 줄'), 1))}</hp:tr></hp:tbl></hp:run>`),
    p(`<hp:run charPrIDRef="0"><hp:t>본문</hp:t><hp:ctrl><hp:footNote>${p(run('각주 글'))}</hp:footNote></hp:ctrl><hp:ctrl><hp:header>${p(run('머리말'))}</hp:header></hp:ctrl><hp:equation><hp:script>x over y</hp:script></hp:equation></hp:run>`),
    p('<hp:run charPrIDRef="0"><hp:pic><hc:img binaryItemIDRef="none"/></hp:pic></hp:run>'),
  ].join('');
  const r = importDocument('a.hwpx', buildHwpx({ header: HEADER, sections: [s] }));
  assert.equal(r.html, '<p>글상자</p><p>틀 안</p><p style="text-align:center">둘째 줄</p><p>본문</p>');
  assert.equal(r.warnings.length, 3);
});

test('hwpx: merged cells keep the table rectangular; long outline paragraphs stay body text', () => {
  const merged = `<hp:tc header="0"><hp:subList>${p(run('합침'))}</hp:subList><hp:cellAddr colAddr="0" rowAddr="0"/><hp:cellSpan colSpan="2" rowSpan="1"/></hp:tc>`;
  const long = '긴 글입니다 '.repeat(30).trim();
  const s = p(`<hp:run charPrIDRef="0"><hp:tbl><hp:tr>${merged}</hp:tr><hp:tr>${tc(1, 0, p(run('ㄱ')))}${tc(1, 1, p(run('ㄴ')))}</hp:tr></hp:tbl></hp:run>`) + p(run(long), 5, 1);
  const html = importDocument('a.hwpx', buildHwpx({ header: HEADER, sections: [s] })).html;
  assert.equal((html.match(/<td>/g) || []).length, 4);
  assert.ok(html.endsWith(`<p>${long}</p>`));
});

test('hangul: protected, old and broken files get a clear message', () => {
  assert.throws(() => importDocument('a.hwp', sampleHwp({ props: 3 })), /암호가 걸린/);
  assert.throws(() => importDocument('a.hwp', sampleHwp({ props: 5 })), /배포용/);
  assert.throws(() => importDocument('a.hwp', strToU8('HWP Document File V3.00 \u001a\u0001\u0002\u0003\u0004\u0005 xxxxxxxxxxxx')), /아주 오래된/);
  assert.throws(() => importDocument('a.hwp', new Uint8Array(4)), /열 수 없어요/);
  assert.throws(() => importDocument('a.hwp', buildCfb({ WordDocument: new Uint8Array(100) })), /찾지 못했어요/);
  assert.throws(() => importDocument('a.hwpx', zipSync({ 'a.txt': strToU8('x') })), /찾지 못했어요/);
  assert.throws(() => importDocument('a.hwpx', buildHwpx({ header: '', sections: [''], files: { 'META-INF/manifest.xml': strToU8('<m><file-entry><encryption-data/></file-entry></m>') } })), /암호가 걸린/);
  // a truncated or scrambled file must end in an error or a document, never hang
  const good = sampleHwp();
  for (let i = 0; i < 300; i++) {
    const bad = good.slice(0, i % 3 ? good.length : Math.floor((good.length * i) / 300));
    for (let k = 0; k < 8 && bad.length; k++) bad[(i * 7919 + k * 104729) % bad.length] ^= 1 << (i % 8);
    try { importDocument('a.hwp', bad); } catch (e) { assert.match(e.message, /[가-힣]/, `message for the user, got: ${e.message}`); }
  }
});

test('hangul: spaces used for indenting and aligning are kept', () => {
  const html = importDocument('a.hwp', buildHwp({ docInfo: charShape(0), sections: [para(0, str('  성  명 : 홍길동  '))] })).html;
  assert.equal(html, `<p>${N} 성${N} 명 : 홍길동</p>`);
});

test('hangul: blank lines between numbered items do not restart the numbers', () => {
  const want = '<ol><li>가</li><li>나</li><li>다</li></ol><p><br></p><p>본문</p>';
  const texts = [['가', 1], ['', 0], ['나', 1], ['', 0], ['', 1], ['다', 1], ['', 0], ['본문', 0]];
  const hwp = buildHwp({ docInfo: concat([charShape(0), paraShape(0), paraShape(2 * 2 ** 23)]), sections: [concat(texts.map(([t, s]) => para(0, str(t), { shape: s })))] });
  const hwpx = buildHwpx({ header: HEADER, sections: [texts.map(([t, s]) => p(t ? run(t) : '<hp:run charPrIDRef="0"/>', s ? 4 : 0)).join('')] });
  assert.equal(importDocument('a.hwp', hwp).html, want);
  assert.equal(importDocument('a.hwpx', hwpx).html, want);
});

test('hangul: link targets are unescaped and only web, mail and phone links are kept', () => {
  assert.equal(linkTarget('http\\://a.kr/x;1;0;0;'), 'http://a.kr/x');
  assert.equal(linkTarget('mailto\\:a@b.kr;1;0;0;'), 'mailto:a@b.kr');
  assert.equal(linkTarget('javascript\\:alert(1);1;0;0;'), undefined);
  assert.equal(linkTarget('?책갈피;0;0;0;'), undefined);
});
