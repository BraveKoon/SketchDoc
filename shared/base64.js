// Dependency-free base64 so the converters work the same in Node, Electron and Hermes (no Buffer/atob needed).
const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LOOKUP = new Int16Array(256).fill(-1);
for (let i = 0; i < CHARS.length; i++) LOOKUP[CHARS.charCodeAt(i)] = i;
LOOKUP['-'.charCodeAt(0)] = 62; LOOKUP['_'.charCodeAt(0)] = 63;

export function bytesToBase64(bytes) {
  const parts = [];
  const CHUNK = 3 * 4096;
  for (let off = 0; off < bytes.length; off += CHUNK) {
    const end = Math.min(off + CHUNK, bytes.length);
    let out = '';
    let i = off;
    for (; i + 2 < end; i += 3) {
      const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      out += CHARS[n >> 18] + CHARS[(n >> 12) & 63] + CHARS[(n >> 6) & 63] + CHARS[n & 63];
    }
    if (i < end) {
      const rem = end - i;
      const n = (bytes[i] << 16) | ((rem > 1 ? bytes[i + 1] : 0) << 8);
      out += CHARS[n >> 18] + CHARS[(n >> 12) & 63] + (rem > 1 ? CHARS[(n >> 6) & 63] : '=') + '=';
    }
    parts.push(out);
  }
  return parts.join('');
}

export function base64ToBytes(b64) {
  let len = b64.length;
  while (len > 0 && (b64[len - 1] === '=' || b64[len - 1] === '\n' || b64[len - 1] === '\r')) len--;
  const out = new Uint8Array(Math.floor((len * 3) / 4));
  let buf = 0, bits = 0, o = 0;
  for (let i = 0; i < len; i++) {
    const v = LOOKUP[b64.charCodeAt(i)];
    if (v < 0) continue; // skip whitespace / stray characters
    buf = (buf << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; out[o++] = (buf >> bits) & 255; }
  }
  return out.subarray(0, o);
}
