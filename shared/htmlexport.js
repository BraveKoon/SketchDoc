// Standalone HTML export (one self-contained file).
import { blocksToHtml, headingsOf } from './model.js';
import { escapeHtml } from './xml.js';

const STANDALONE_CSS = `body{margin:0;background:#fff;color:#25211e;font:16px/1.75 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",system-ui,sans-serif}
article{max-width:760px;margin:0 auto;padding:48px 24px 96px}h1,h2,h3{line-height:1.35;margin:1.6em 0 .5em}h1{font-size:2em;border-bottom:1px solid #e0d8c7;padding-bottom:.25em}h2{font-size:1.5em}h3{font-size:1.2em}
p{margin:.6em 0}a{color:#1f5faa}blockquote{margin:1em 0;padding:.2em 1em;border-left:4px solid #d97757;color:#6b6259}pre{background:#f1eee6;padding:12px 14px;border-radius:8px;overflow:auto;font:14px/1.5 ui-monospace,Menlo,Consolas,monospace}
code{background:#f1eee6;padding:.1em .35em;border-radius:4px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.92em}pre code{background:none;padding:0}
table{border-collapse:collapse;width:100%;margin:1em 0}th,td{border:1px solid #bdb4a2;padding:6px 10px;vertical-align:top;text-align:left}th{background:#efeae0}img{max-width:100%;height:auto;display:block;margin:1em auto}
hr{border:0;border-top:1px solid #c9c0ae;margin:2em 0}nav.toc{background:#f4f1ea;border-radius:10px;padding:12px 18px;margin:1.2em 0}nav.toc .toc-title{font-weight:700;margin-bottom:6px}nav.toc a{display:block;text-decoration:none;color:inherit;padding:2px 0}nav.toc .toc-2{padding-left:1.2em}nav.toc .toc-3{padding-left:2.4em}
@media print{article{padding:0}}`;

export function docToStandaloneHtml(doc, title) {
  const body = blocksToHtml(doc.blocks, { entries: headingsOf(doc) }).replace(/ contenteditable="false"/g, '').replace(/ data-toc="1"/g, '').replace(/ data-w="\d+"/g, '');
  return `<!doctype html>\n<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title || '문서')}</title><style>${STANDALONE_CSS}</style></head><body><article>${body}</article></body></html>\n`;
}

