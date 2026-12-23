// High-level import/export used by both apps (desktop main process and the iOS JS side).
import { base64ToBytes } from './base64.js';
import { docToDocx, docxToDoc } from './docx.js';
import { hwpToDoc } from './hwp.js';
import { hwpxToDoc } from './hwpx.js';
import { docToMarkdown, docToText, markdownToDoc, textToDoc } from './markdown.js';
import { docToHtml, htmlToDoc } from './model.js';
import { docToStandaloneHtml } from './htmlexport.js';
import { docToPdf } from './pdf.js';
import { EXPORT_FORMATS } from './formats.js';
import { DEFAULT_TITLE, safeFileName } from './text.js';

export { EXPORT_FORMATS };
export const IMPORT_EXTENSIONS = ['docx', 'hwp', 'hwpx', 'txt', 'md', 'markdown', 'html', 'htm'];

/**
 * @param {'docx'|'pdf'|'md'|'html'|'txt'} format
 * @param {{ title: string, html: string }} source editor HTML + title
 * @param {{ fonts?: { regular: Uint8Array, bold: Uint8Array }, now?: Date }} [ctx] fonts are required for 'pdf'
 * @returns {Promise<{ fileName: string, mimeType: string, bytes: Uint8Array }>}
 */
export async function exportDocument(format, { title, html }, { fonts, now } = {}) {
  const fmt = EXPORT_FORMATS.find((f) => f.id === format);
  if (!fmt) throw new Error(`지원하지 않는 내보내기 형식이에요: ${format}`);
  const doc = htmlToDoc(html);
  const name = safeFileName(title, DEFAULT_TITLE);
  const enc = new TextEncoder();
  let bytes;
  if (format === 'docx') bytes = docToDocx(doc, { title: name, now });
  else if (format === 'pdf') bytes = await docToPdf(doc, { title: name, fonts, now });
  else if (format === 'md') bytes = enc.encode(docToMarkdown(doc));
  else if (format === 'html') bytes = enc.encode(docToStandaloneHtml(doc, title || name));
  else bytes = enc.encode(`\uFEFF${docToText(doc)}`.replace(/\n/g, '\r\n'));
  return { fileName: `${name}.${fmt.ext}`, mimeType: fmt.mime, bytes };
}

/** UTF-8 (strict) → UTF-16 → EUC-KR/CP949 fallback, so old Korean .txt files open correctly. */
export function decodeText(bytes) {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''); } catch { /* not UTF-8 */ }
  try { return new TextDecoder('euc-kr').decode(bytes); } catch { return new TextDecoder('utf-8').decode(bytes); }
}

const extOf = (name) => (/\.([^.\\/]+)$/.exec(name || '') || [])[1]?.toLowerCase() || '';
const baseName = (name) => String(name || '').replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '').trim();

/**
 * @param {string} fileName
 * @param {Uint8Array} bytes
 * @returns {{ title: string, html: string, warnings: string[] }}
 */
export function importDocument(fileName, bytes) {
  const ext = extOf(fileName);
  let doc; let warnings = [];
  if (ext === 'docx') ({ doc, warnings } = docxToDoc(bytes));
  // the two Hangul formats are told apart by content: files are often renamed from one to the other
  else if (ext === 'hwp' || ext === 'hwpx') ({ doc, warnings } = bytes[0] === 0x50 && bytes[1] === 0x4b ? hwpxToDoc(bytes) : hwpToDoc(bytes));
  else if (ext === 'doc' || ext === 'pdf' || ext === 'pages') {
    throw new Error(`.${ext} 파일은 아직 열 수 없어요. Word(.docx)로 저장하거나 글을 복사해서 붙여 넣어 주세요.`);
  } else if (ext === 'md' || ext === 'markdown') doc = markdownToDoc(decodeText(bytes));
  else if (ext === 'html' || ext === 'htm') doc = htmlToDoc(decodeText(bytes));
  else if (ext === 'txt' || ext === 'text' || ext === '') doc = textToDoc(decodeText(bytes));
  else throw new Error(`.${ext} 파일은 열 수 없어요. DOCX, HWP, HWPX, TXT, Markdown 파일을 선택해 주세요.`);
  if (!doc.blocks.length) doc = { blocks: [{ type: 'p', runs: [] }] };
  return { title: baseName(fileName) || DEFAULT_TITLE, html: docToHtml(doc), warnings };
}

export function importDocumentBase64(fileName, base64) {
  return importDocument(fileName, base64ToBytes(base64));
}
