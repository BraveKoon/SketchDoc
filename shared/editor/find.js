// Text model of the editor used by find/replace, counting and placeholder jumping.
// Blocks are separated by "\n" so a match never spans two paragraphs.
const BLOCK = 'P,H1,H2,H3,LI,TD,TH,BLOCKQUOTE,PRE,DIV';

const blockOf = (node, root) => {
  let n = node.parentElement;
  while (n && n !== root) { if (n.matches && n.matches(BLOCK)) return n; n = n.parentElement; }
  return root;
};

export function collectText(root) {
  const segs = [];
  let text = '';
  let prevBlock = null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement && n.parentElement.closest('nav.toc, [contenteditable="false"]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const b = blockOf(n, root);
    if (prevBlock && b !== prevBlock) text += '\n';
    prevBlock = b;
    segs.push({ node: n, from: text.length, to: text.length + n.data.length });
    text += n.data;
  }
  return { text, segs };
}

/** Maps [start,end) offsets of the collected text back to a DOM Range. */
export function rangeFor(segs, start, end) {
  const range = document.createRange();
  let s = false;
  for (const seg of segs) {
    if (!s && start >= seg.from && start < seg.to) { range.setStart(seg.node, start - seg.from); s = true; }
    if (s && end > seg.from && end <= seg.to) { range.setEnd(seg.node, end - seg.from); return range; }
  }
  return null;
}

export const highlightsSupported = () => typeof CSS !== 'undefined' && !!CSS.highlights && typeof Highlight !== 'undefined';
export function setHighlight(name, ranges) {
  if (!highlightsSupported()) return;
  if (!ranges || !ranges.length) CSS.highlights.delete(name); else CSS.highlights.set(name, new Highlight(...ranges));
}

export const PLACEHOLDER_RE = /\[[^[\]\n]{1,60}\]/g;
