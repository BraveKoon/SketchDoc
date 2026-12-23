// Builds small .hwp / .hwpx files for the tests, following the published format descriptions.
// They check our reading of the formats; they are not files written by Hangul itself.
import { deflateSync, strToU8, zipSync } from 'fflate';

const concat = (parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const le = (v, n) => Uint8Array.from({ length: n }, (_, i) => Math.floor(v / 2 ** (8 * i)) & 255);
export const u16 = (...v) => concat(v.map((x) => le(x, 2)));
export const u32 = (...v) => concat(v.map((x) => le(x, 4)));
export const str = (s) => u16(...[...Array(s.length).keys()].map((i) => s.charCodeAt(i)));
export const pad = (d, n) => concat([d, new Uint8Array(Math.max(0, n - d.length))]);
export { concat };

// ---- compound file (version 3: 512-byte sectors, version 4: 4096)
export function buildCfb(streams, { sector = 512 } = {}) {
  const FREE = 0xffffffff; const END = 0xfffffffe;
  const entries = [{ name: 'Root Entry', type: 5, kids: [] }];
  const dirOf = new Map([['', 0]]);
  for (const [path, data] of Object.entries(streams)) {
    const parts = path.split('/');
    let parent = '';
    for (const p of parts.slice(0, -1)) {
      const full = parent ? `${parent}/${p}` : p;
      if (!dirOf.has(full)) { entries.push({ name: p, type: 1, kids: [] }); dirOf.set(full, entries.length - 1); entries[dirOf.get(parent)].kids.push(entries.length - 1); }
      parent = full;
    }
    entries.push({ name: parts.at(-1), type: 2, data, kids: [] });
    entries[dirOf.get(parent)].kids.push(entries.length - 1);
  }
  const fat = []; const sectors = [];
  const put = (data) => {
    if (!data.length) return END;
    const count = Math.ceil(data.length / sector); const start = sectors.length;
    for (let i = 0; i < count; i++) { sectors.push(pad(data.slice(i * sector, (i + 1) * sector), sector)); fat.push(i === count - 1 ? END : start + i + 1); }
    return start;
  };
  const mini = []; const miniFat = [];
  for (const e of entries) {
    if (e.type !== 2) continue;
    if (e.data.length >= 4096) { e.start = put(e.data); continue; }
    const count = Math.ceil(e.data.length / 64); e.start = count ? mini.length : END;
    const first = mini.length;
    for (let i = 0; i < count; i++) { mini.push(pad(e.data.slice(i * 64, (i + 1) * 64), 64)); miniFat.push(i === count - 1 ? END : first + i + 1); }
  }
  const root = entries[0];
  root.data = concat(mini); root.start = put(root.data);
  const miniFatStart = put(u32(...miniFat));
  const dir = concat(entries.map((e, i) => {
    const parent = entries.find((p) => p.kids.includes(i));
    const next = parent ? parent.kids[parent.kids.indexOf(i) + 1] ?? FREE : FREE; // siblings as a simple right-leaning chain
    return concat([pad(str(e.name), 64), u16((e.name.length + 1) * 2), Uint8Array.of(e.type, 1), u32(FREE, next, e.kids[0] ?? FREE), new Uint8Array(36), u32(e.start ?? 0, e.data ? e.data.length : 0, 0)]);
  }));
  const dirStart = put(dir);
  let fatCount = 1;
  while (fatCount * (sector / 4) < sectors.length + fatCount) fatCount++;
  const fatStart = sectors.length;
  for (let i = 0; i < fatCount; i++) fat.push(0xfffffffd);
  while (fat.length < fatCount * (sector / 4)) fat.push(FREE);
  const difat = Array.from({ length: 109 }, (_, i) => (i < fatCount ? fatStart + i : FREE));
  const v4 = sector === 4096;
  const header = concat([Uint8Array.of(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1), new Uint8Array(16), u16(0x3e, v4 ? 4 : 3, 0xfffe, v4 ? 12 : 9, 6), new Uint8Array(6), u32(v4 ? 1 : 0, fatCount, dirStart, 0, 4096, miniFatStart, 1, END, 0), u32(...difat)]);
  return concat([pad(header, sector), ...sectors, u32(...fat)]);
}

// ---- HWP records
export const rec = (tag, level, data = new Uint8Array(0)) => concat([
  u32(tag + level * 1024 + Math.min(data.length, 0xfff) * 2 ** 20), ...(data.length >= 0xfff ? [u32(data.length)] : []), data]);
export const id4 = (s) => u32(s.charCodeAt(0) * 2 ** 24 + s.charCodeAt(1) * 65536 + s.charCodeAt(2) * 256 + s.charCodeAt(3));
/** An eight-position control character; its six payload positions hold ordinary-looking letters to catch width mistakes. */
export const ctl = (code) => u16(code, 65, 66, 67, 68, 69, 70, code);
export const charShape = (attr) => rec(0x15, 1, pad(concat([new Uint8Array(46), u32(attr)]), 72));
export const paraShape = (attr) => rec(0x19, 1, pad(u32(attr), 54));
export const style = (name, eng) => rec(0x1a, 1, concat([u16(name.length), str(name), u16(eng.length), str(eng), new Uint8Array(10)]));
/** @param text Uint8Array of UTF-16 units; shapes: [[position, charShape], …]; ctrls: extra records */
export const para = (level, text, { shape = 0, styleId = 0, shapes = [[0, 0]] } = {}, ctrls = []) => {
  const full = concat([text, u16(13)]);
  return concat([
    rec(0x42, level, concat([u32(full.length / 2, 0), u16(shape), Uint8Array.of(styleId, 0), new Uint8Array(10)])),
    ...(text.length ? [rec(0x43, level + 1, full)] : []),
    rec(0x44, level + 1, u32(...shapes.flat())),
    ...ctrls]);
};
export const fileHeader = (props) => pad(concat([pad(strToU8('HWP Document File'), 32), u32(0x05010100, props)]), 256);

export function buildHwp({ docInfo, sections, bins = {}, props = 1, sector }) {
  const z = (d) => (props & 1 ? deflateSync(d) : d);
  const files = { FileHeader: fileHeader(props), DocInfo: z(docInfo) };
  for (const [name, data] of Object.entries(bins)) files[`BinData/${name}`] = z(data);
  sections.forEach((s, i) => { files[`BodyText/Section${i}`] = z(s); });
  return buildCfb(files, { sector });
}

// ---- HWPX
const NS = 'xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:opf="http://www.idpf.org/2007/opf/"';
export function buildHwpx({ header, sections, items = '', files = {}, spine }) {
  const order = spine || sections.map((_, i) => i);
  return zipSync({
    mimetype: strToU8('application/hwp+zip'),
    'Contents/content.hpf': strToU8(`<?xml version="1.0" encoding="UTF-8"?><opf:package ${NS}><opf:manifest><opf:item id="header" href="Contents/header.xml" media-type="application/xml"/>${sections.map((_, i) => `<opf:item id="section${i}" href="Contents/section${i}.xml" media-type="application/xml"/>`).join('')}${items}</opf:manifest><opf:spine><opf:itemref idref="header" linear="yes"/>${order.map((i) => `<opf:itemref idref="section${i}" linear="yes"/>`).join('')}</opf:spine></opf:package>`),
    'Contents/header.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><hh:head ${NS}>${header}</hh:head>`),
    ...Object.fromEntries(sections.map((s, i) => [`Contents/section${i}.xml`, strToU8(`<?xml version="1.0" encoding="UTF-8"?><hs:sec ${NS}>${s}</hs:sec>`)])),
    ...files,
  });
}
