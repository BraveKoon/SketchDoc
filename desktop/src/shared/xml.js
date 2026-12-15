// Tiny, dependency-free HTML/XML tokenizer used by every converter (runs in Node, Electron and Hermes —
// no DOMParser needed). It is forgiving: stray closing tags are ignored and common implicit closes work.

const VOID = new Set(['br', 'img', 'hr', 'meta', 'link', 'input', 'col', 'area', 'base', 'wbr', 'source', 'param']);
const RAW_TEXT = new Set(['script', 'style']);
const BLOCKISH = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'table', 'blockquote', 'pre', 'hr', 'nav', 'section', 'article']);

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', hellip: '…', ndash: '–', mdash: '—',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', middot: '·', copy: '©', reg: '®', times: '×',
  laquo: '«', raquo: '»', trade: '™', deg: '°', para: '¶', sect: '§', larr: '←', rarr: '→', uarr: '↑', darr: '↓',
};

export function decodeEntities(s) {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '';
      return String.fromCodePoint(code);
    }
    const v = NAMED[e.toLowerCase()];
    return v === undefined ? m : v;
  });
}

export function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
export function escapeAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * @param {string} src
 * @param {{html?: boolean}} [opts] html: lower-case tag names, void elements, implicit closes, raw script/style.
 * @returns {{tag: string, attrs: Record<string,string>, children: Array<any>}} root with `children` (strings | elements)
 */
export function parseMarkup(src, { html = false } = {}) {
  const root = { tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  const n = src.length;
  let i = 0;
  const top = () => stack[stack.length - 1];
  const pushText = (t) => {
    if (!t) return;
    const cur = top().children;
    const last = cur.length - 1;
    const text = decodeEntities(t);
    if (last >= 0 && typeof cur[last] === 'string') cur[last] += text; else cur.push(text);
  };
  const closeTo = (names, stopAt) => {
    // pop until an element named in `names`; give up (and pop nothing) if a `stopAt` boundary comes first.
    for (let k = stack.length - 1; k > 0; k--) {
      const t = stack[k].tag;
      if (names.has(t)) { stack.length = k; return true; }
      if (stopAt && stopAt.has(t)) return false;
    }
    return false;
  };

  while (i < n) {
    const lt = src.indexOf('<', i);
    if (lt === -1) { pushText(src.slice(i)); break; }
    if (lt > i) pushText(src.slice(i, lt));
    if (src.startsWith('<!--', lt)) { const e = src.indexOf('-->', lt + 4); i = e < 0 ? n : e + 3; continue; }
    if (src.startsWith('<![CDATA[', lt)) {
      const e = src.indexOf(']]>', lt + 9);
      const end = e < 0 ? n : e;
      const cur = top().children; const raw = src.slice(lt + 9, end);
      if (typeof cur[cur.length - 1] === 'string') cur[cur.length - 1] += raw; else cur.push(raw);
      i = e < 0 ? n : e + 3; continue;
    }
    const c1 = src[lt + 1];
    if (c1 === '!' || c1 === '?') { const e = src.indexOf('>', lt); i = e < 0 ? n : e + 1; continue; }
    if (c1 === '/') {
      const e = src.indexOf('>', lt);
      const end = e < 0 ? n : e;
      let name = src.slice(lt + 2, end).trim();
      if (html) name = name.toLowerCase();
      for (let k = stack.length - 1; k > 0; k--) if (stack[k].tag === name) { stack.length = k; break; }
      i = end + 1; continue;
    }
    const m = /^[A-Za-z_][\w:.-]*/.exec(src.slice(lt + 1, lt + 80));
    if (!m) { pushText('<'); i = lt + 1; continue; }
    let name = m[0];
    if (html) name = name.toLowerCase();
    let j = lt + 1 + m[0].length;
    const attrs = {};
    let selfClose = false;
    while (j < n) {
      while (j < n && /\s/.test(src[j])) j++;
      if (src[j] === '>') { j++; break; }
      if (src[j] === '/' && src[j + 1] === '>') { selfClose = true; j += 2; break; }
      if (src[j] === '/') { j++; continue; }
      let k = j;
      while (k < n && !/[\s=/>]/.test(src[k])) k++;
      if (k === j) { j++; continue; }
      let an = src.slice(j, k);
      if (html) an = an.toLowerCase();
      j = k;
      while (j < n && /\s/.test(src[j])) j++;
      let val = '';
      if (src[j] === '=') {
        j++;
        while (j < n && /\s/.test(src[j])) j++;
        const q = src[j];
        if (q === '"' || q === "'") {
          const e = src.indexOf(q, j + 1);
          const end = e < 0 ? n : e;
          val = src.slice(j + 1, end);
          j = end + 1;
        } else {
          let e = j;
          while (e < n && !/[\s>]/.test(src[e])) e++;
          val = src.slice(j, e);
          j = e;
        }
      }
      attrs[an] = decodeEntities(val);
    }
    if (html) {
      if (name === 'li') closeTo(new Set(['li']), new Set(['ul', 'ol']));
      else if (name === 'td' || name === 'th') closeTo(new Set(['td', 'th']), new Set(['tr', 'table']));
      else if (name === 'tr') closeTo(new Set(['tr']), new Set(['table']));
      else if (BLOCKISH.has(name) && top().tag === 'p') stack.length -= 1;
    }
    const el = { tag: name, attrs, children: [] };
    top().children.push(el);
    if (html && RAW_TEXT.has(name) && !selfClose) {
      const re = new RegExp(`</${name}\\s*>`, 'i');
      const rest = src.slice(j);
      const mm = re.exec(rest);
      const body = mm ? rest.slice(0, mm.index) : rest;
      if (body) el.children.push(body);
      j += mm ? mm.index + mm[0].length : rest.length;
      i = j; continue;
    }
    if (!selfClose && !(html && VOID.has(name))) stack.push(el);
    i = j;
  }
  return root;
}

/** Concatenated text of an element tree (no whitespace collapsing). */
export function textOf(node) {
  if (typeof node === 'string') return node;
  let s = '';
  for (const c of node.children) s += textOf(c);
  return s;
}

/** Visits element nodes depth-first. */
export function* descendants(node) {
  for (const c of node.children) {
    if (typeof c === 'string') continue;
    yield c;
    yield* descendants(c);
  }
}
