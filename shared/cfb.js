// Minimal reader for Compound File Binary (OLE2) containers — the outer shell of .hwp files.
const FREE_LIMIT = 0xfffffffa; // values from here up are markers (free, end of chain, FAT, DIFAT), not sectors

export function isCfb(b) {
  const sig = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  return b.length >= 512 && sig.every((v, i) => b[i] === v);
}

/** @returns {Map<string, Uint8Array>} stream path ("BodyText/Section0") → bytes */
export function readCfb(b) {
  if (!isCfb(b)) throw new Error('not a compound file');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const size = 1 << dv.getUint16(30, true);
  const miniSize = 1 << dv.getUint16(32, true);
  const cutoff = dv.getUint32(56, true);
  if (size < 512 || size > 65536 || miniSize < 8 || miniSize > size) throw new Error('bad sector size');
  const maxSectors = Math.ceil(b.length / size);
  const at = (s) => (s + 1) * size;
  const u32 = (o) => (o + 4 <= b.length ? dv.getUint32(o, true) : 0xffffffff);

  const fatSectors = [];
  for (let i = 0; i < 109; i++) { const s = u32(76 + i * 4); if (s < FREE_LIMIT) fatSectors.push(s); }
  let dif = u32(68);
  for (let guard = 0; dif < FREE_LIMIT && guard < maxSectors; guard++) {
    for (let i = 0; i < size / 4 - 1; i++) { const s = u32(at(dif) + i * 4); if (s < FREE_LIMIT) fatSectors.push(s); }
    dif = u32(at(dif) + size - 4);
  }
  const per = size / 4;
  const fat = (s) => { const f = fatSectors[Math.floor(s / per)]; return f === undefined ? 0xffffffff : u32(at(f) + (s % per) * 4); };

  const chain = (start) => {
    const parts = [];
    for (let s = start, guard = 0; s < FREE_LIMIT && guard <= maxSectors; s = fat(s), guard++) {
      if (at(s) >= b.length) break;
      parts.push(b.subarray(at(s), Math.min(at(s) + size, b.length)));
    }
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  };

  const dir = chain(u32(48));
  const ddv = new DataView(dir.buffer);
  const entry = (i) => {
    const o = i * 128;
    if (o + 128 > dir.length) return null;
    const len = Math.min(ddv.getUint16(o + 64, true), 64);
    let name = '';
    for (let k = 0; k + 2 < len; k += 2) name += String.fromCharCode(ddv.getUint16(o + k, true));
    return { name, type: dir[o + 66], left: ddv.getUint32(o + 68, true), right: ddv.getUint32(o + 72, true), child: ddv.getUint32(o + 76, true), start: ddv.getUint32(o + 116, true), size: ddv.getUint32(o + 120, true) };
  };
  const root = entry(0);
  if (!root) throw new Error('no root entry');
  const mini = chain(root.start);
  const miniFatBytes = chain(u32(60));
  const mdv = new DataView(miniFatBytes.buffer);
  const miniChain = (start, length) => {
    const out = new Uint8Array(Math.min(length, mini.length));
    let o = 0;
    for (let s = start; s < FREE_LIMIT && o < out.length;) {
      const part = mini.subarray(s * miniSize, Math.min((s + 1) * miniSize, s * miniSize + out.length - o));
      if (!part.length) break;
      out.set(part, o); o += part.length;
      s = s * 4 + 4 <= miniFatBytes.length ? mdv.getUint32(s * 4, true) : 0xffffffff;
    }
    return out.subarray(0, o);
  };

  const streams = new Map();
  const seen = new Set();
  const pending = [[root.child, '']];
  while (pending.length) {
    const [i, prefix] = pending.pop();
    if (i >= FREE_LIMIT || seen.has(i)) continue;
    seen.add(i);
    const e = entry(i);
    if (!e) continue;
    pending.push([e.left, prefix], [e.right, prefix]);
    if (e.type === 1) pending.push([e.child, `${prefix}${e.name}/`]);
    else if (e.type === 2) streams.set(prefix + e.name, e.size < cutoff ? miniChain(e.start, e.size) : chain(e.start).subarray(0, e.size));
  }
  return streams;
}
