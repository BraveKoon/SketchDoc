// Minimal TrueType (glyf) font reader + subsetter, pure JS.
// Why: fontkit's built-in subsetter drops glyphs for the bundled Hangul font, and embedding the whole 2.7 MB font in
// every PDF is wasteful. This keeps only the glyphs a document uses (glyph ids are preserved, so nothing else changes).

const u16 = (dv, o) => dv.getUint16(o);
const i16 = (dv, o) => dv.getInt16(o);
const u32 = (dv, o) => dv.getUint32(o);
const tagAt = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

function readTables(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const sfnt = u32(dv, 0);
  if (sfnt !== 0x00010000 && sfnt !== 0x74727565) throw new Error('지원하지 않는 글꼴 형식이에요 (TrueType 만 가능).');
  const n = u16(dv, 4);
  const tables = {};
  for (let i = 0; i < n; i++) {
    const o = 12 + i * 16;
    tables[tagAt(b, o)] = { offset: u32(dv, o + 8), length: u32(dv, o + 12) };
  }
  return { dv, tables };
}

/** Reads the cmap into a lookup function codePoint -> glyph id (0 when missing). */
function readCmap(b, dv, t) {
  const base = t.offset;
  const n = u16(dv, base + 2);
  let best = null;
  for (let i = 0; i < n; i++) {
    const rec = base + 4 + i * 8;
    const platform = u16(dv, rec); const enc = u16(dv, rec + 2); const off = base + u32(dv, rec + 4);
    const format = u16(dv, off);
    const score = format === 12 && ((platform === 3 && enc === 10) || platform === 0) ? 3 : format === 4 && ((platform === 3 && enc === 1) || platform === 0) ? 2 : 0;
    if (score && (!best || score > best.score)) best = { score, off, format };
  }
  if (!best) throw new Error('글꼴에서 문자표(cmap)를 찾지 못했어요.');
  const { off, format } = best;
  if (format === 12) {
    const groups = u32(dv, off + 12);
    return (cp) => {
      let lo = 0; let hi = groups - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1; const g = off + 16 + mid * 12;
        const s = u32(dv, g); const e = u32(dv, g + 4);
        if (cp < s) hi = mid - 1; else if (cp > e) lo = mid + 1; else return u32(dv, g + 8) + (cp - s);
      }
      return 0;
    };
  }
  const segX2 = u16(dv, off + 6);
  const endO = off + 14; const startO = endO + segX2 + 2; const deltaO = startO + segX2; const rangeO = deltaO + segX2;
  return (cp) => {
    if (cp > 0xffff) return 0;
    for (let s = 0; s < segX2; s += 2) {
      if (cp > u16(dv, endO + s)) continue;
      const start = u16(dv, startO + s);
      if (cp < start) return 0;
      const ro = u16(dv, rangeO + s);
      const delta = u16(dv, deltaO + s);
      if (ro === 0) return (cp + delta) & 0xffff;
      const gi = u16(dv, rangeO + s + ro + (cp - start) * 2);
      return gi === 0 ? 0 : (gi + delta) & 0xffff;
    }
    return 0;
  };
}

/** @param {Uint8Array} bytes */
export function openTtf(bytes) {
  const { dv, tables } = readTables(bytes);
  if (!tables.glyf || !tables.loca || !tables.cmap) throw new Error('이 글꼴에는 글리프 윤곽(glyf)이 없어요 (TrueType 만 가능).');
  const lookup = readCmap(bytes, dv, tables.cmap);
  return {
    /** true when the font has a glyph for the code point */
    has: (cp) => lookup(cp) !== 0,
    /** Returns a new TTF containing only the glyphs for `codePoints` (plus .notdef). */
    subset: (codePoints) => subset(bytes, dv, tables, lookup, codePoints),
  };
}

function subset(b, dv, tables, lookup, codePoints) {
  const numGlyphs = u16(dv, tables.maxp.offset + 4);
  const longLoca = i16(dv, tables.head.offset + 50) === 1;
  const locaAt = (g) => (longLoca ? u32(dv, tables.loca.offset + g * 4) : u16(dv, tables.loca.offset + g * 2) * 2);
  const glyphRange = (g) => [tables.glyf.offset + locaAt(g), tables.glyf.offset + locaAt(g + 1)];

  const keep = new Set([0]);
  const mapping = [];
  for (const cp of [...new Set(codePoints)].sort((a, c) => a - c)) {
    const g = lookup(cp);
    if (g > 0 && g < numGlyphs) { keep.add(g); mapping.push([cp, g]); }
  }
  // composite glyphs pull in their components
  const queue = [...keep];
  while (queue.length) {
    const g = queue.pop();
    const [s, e] = glyphRange(g);
    if (e - s < 10 || i16(dv, s) >= 0) continue;
    let p = s + 10;
    for (;;) {
      const flags = u16(dv, p); const comp = u16(dv, p + 2);
      if (comp < numGlyphs && !keep.has(comp)) { keep.add(comp); queue.push(comp); }
      p += 4 + (flags & 1 ? 4 : 2);
      if (flags & 0x8) p += 2; else if (flags & 0x40) p += 4; else if (flags & 0x80) p += 8;
      if (!(flags & 0x20)) break;
    }
  }

  // glyf + loca (long format), ids preserved
  const parts = []; const loca = new Uint8Array((numGlyphs + 1) * 4);
  const ldv = new DataView(loca.buffer);
  let off = 0;
  for (let g = 0; g < numGlyphs; g++) {
    ldv.setUint32(g * 4, off);
    if (keep.has(g)) {
      const [s, e] = glyphRange(g);
      if (e > s) { const len = e - s; const padded = (len + 3) & ~3; const chunk = new Uint8Array(padded); chunk.set(b.subarray(s, e)); parts.push(chunk); off += padded; }
    }
  }
  ldv.setUint32(numGlyphs * 4, off);
  const glyf = new Uint8Array(off);
  let o = 0; for (const p of parts) { glyf.set(p, o); o += p.length; }

  // cmap: one format-12 subtable with just the used characters
  const groups = [];
  for (const [cp, g] of mapping) {
    const last = groups[groups.length - 1];
    if (last && last[1] + 1 === cp && last[2] + (last[1] - last[0]) + 1 === g) last[1] = cp; else groups.push([cp, cp, g]);
  }
  const cmap = new Uint8Array(12 + 16 + groups.length * 12);
  const cdv = new DataView(cmap.buffer);
  cdv.setUint16(0, 0); cdv.setUint16(2, 1); cdv.setUint16(4, 3); cdv.setUint16(6, 10); cdv.setUint32(8, 12);
  cdv.setUint16(12, 12); cdv.setUint16(14, 0); cdv.setUint32(16, cmap.length - 12); cdv.setUint32(20, 0); cdv.setUint32(24, groups.length);
  groups.forEach((gr, i) => { cdv.setUint32(28 + i * 12, gr[0]); cdv.setUint32(32 + i * 12, gr[1]); cdv.setUint32(36 + i * 12, gr[2]); });

  const slice = (tag) => (tables[tag] ? b.slice(tables[tag].offset, tables[tag].offset + tables[tag].length) : null);
  const head = slice('head'); head[8] = head[9] = head[10] = head[11] = 0; head[50] = 0; head[51] = 1; // loca is now long
  let post = slice('post');
  if (post) { post = post.slice(0, Math.min(32, post.length)); post[0] = 0; post[1] = 3; post[2] = 0; post[3] = 0; } // format 3: no glyph names
  const out = { head, hhea: slice('hhea'), maxp: slice('maxp'), hmtx: slice('hmtx'), cmap, glyf, loca, name: slice('name'), 'OS/2': slice('OS/2'), post, 'cvt ': slice('cvt '), fpgm: slice('fpgm'), prep: slice('prep') };
  const tags = Object.keys(out).filter((k) => out[k]).sort();

  const headerLen = 12 + tags.length * 16;
  let total = headerLen;
  const offsets = {};
  for (const t of tags) { offsets[t] = total; total += (out[t].length + 3) & ~3; }
  const file = new Uint8Array(total);
  const fdv = new DataView(file.buffer);
  fdv.setUint32(0, 0x00010000); fdv.setUint16(4, tags.length);
  const pow = 2 ** Math.floor(Math.log2(tags.length));
  fdv.setUint16(6, pow * 16); fdv.setUint16(8, Math.log2(pow)); fdv.setUint16(10, tags.length * 16 - pow * 16);
  const checksum = (arr) => { let s = 0; const padded = new Uint8Array((arr.length + 3) & ~3); padded.set(arr); const d = new DataView(padded.buffer); for (let i = 0; i < padded.length; i += 4) s = (s + d.getUint32(i)) >>> 0; return s; };
  tags.forEach((t, i) => {
    const r = 12 + i * 16;
    for (let k = 0; k < 4; k++) file[r + k] = t.charCodeAt(k);
    fdv.setUint32(r + 4, checksum(out[t])); fdv.setUint32(r + 8, offsets[t]); fdv.setUint32(r + 12, out[t].length);
    file.set(out[t], offsets[t]);
  });
  const adj = (0xb1b0afba - checksum(file)) >>> 0;
  fdv.setUint32(offsets.head + 8, adj);
  return file;
}
