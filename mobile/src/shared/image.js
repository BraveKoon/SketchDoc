import { base64ToBytes, bytesToBase64 } from './base64.js';

/** Reads width/height/type from PNG, JPEG, GIF or WebP bytes. Returns null when it is not a known image. */
export function imageInfo(b) {
  if (!b || b.length < 12) return null;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b.length >= 24) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    return { type: 'png', mime: 'image/png', width: dv.getUint32(16), height: dv.getUint32(20) };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const marker = b[i + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
      const len = (b[i + 2] << 8) | b[i + 3];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { type: 'jpeg', mime: 'image/jpeg', height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
      }
      i += 2 + len;
    }
    return null;
  }
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) {
    return { type: 'gif', mime: 'image/gif', width: b[6] | (b[7] << 8), height: b[8] | (b[9] << 8) };
  }
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) {
    return { type: 'webp', mime: 'image/webp', width: 0, height: 0 };
  }
  return null;
}

/** "data:image/png;base64,...." → { mime, bytes } or null. Only base64 data URIs are understood. */
export function parseDataUri(src) {
  const m = /^data:([^;,]+);base64,/i.exec(src || '');
  if (!m) return null;
  return { mime: m[1].toLowerCase(), bytes: base64ToBytes(src.slice(m[0].length)) };
}

export function toDataUri(bytes, mime) {
  return `data:${mime};base64,${bytesToBase64(bytes)}`;
}

/** Image usable by DOCX/PDF writers (PNG or JPEG only), with decoded bytes and size. */
export function loadEmbeddable(src) {
  const parsed = parseDataUri(src);
  if (!parsed) return null;
  const info = imageInfo(parsed.bytes);
  if (!info || (info.type !== 'png' && info.type !== 'jpeg') || !info.width || !info.height) return null;
  return { bytes: parsed.bytes, type: info.type, mime: info.mime, width: info.width, height: info.height };
}
