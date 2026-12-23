// Talks to the app that hosts the editor. Electron (preload) and the iOS WebView inject window.SketchDocHost;
// opened in a plain browser the editor falls back to localStorage + downloads (handy for development).
import { docToStandaloneHtml } from '../htmlexport.js';
import { docToMarkdown, docToText, markdownToDoc, textToDoc } from '../markdown.js';
import { docToHtml, htmlToDoc } from '../model.js';
import { DocStore } from '../store.js';
import { DEFAULT_TITLE, safeFileName } from '../text.js';

function localStorageAdapter() {
  const K = 'sketchdoc:';
  return {
    read: async (p) => localStorage.getItem(K + p),
    write: async (p, t) => { localStorage.setItem(K + p, t); },
    remove: async (p) => { localStorage.removeItem(K + p); },
    list: async (dir) => Object.keys(localStorage).filter((k) => k.startsWith(`${K}${dir}/`)).map((k) => k.slice(K.length + dir.length + 1)),
  };
}

function download(name, mime, text) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function pickFile(accept) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = accept;
    input.onchange = () => resolve(input.files && input.files[0] ? input.files[0] : null);
    input.click();
  });
}

function webFallbackHost() {
  const store = new DocStore(localStorageAdapter());
  const methods = {
    'app.info': async () => ({ platform: 'web', version: 'web' }),
    'store.list': () => store.list(),
    'store.get': ({ id }) => store.get(id),
    'store.create': (p) => store.create(p || {}),
    'store.put': (p) => store.put(p),
    'store.remove': ({ id }) => store.remove(id),
    'position.get': ({ id }) => store.getPosition(id),
    'position.put': ({ id, position }) => store.putPosition(id, position || {}),
    'versions.get': ({ id }) => store.getVersions(id),
    'versions.put': ({ id, versions }) => store.putVersions(id, versions),
    'file.import': async () => {
      const f = await pickFile('.txt,.md,.markdown,.html,.htm');
      if (!f) return null;
      const text = await f.text();
      const ext = /\.([^.]+)$/.exec(f.name)?.[1]?.toLowerCase();
      const doc = ext === 'md' || ext === 'markdown' ? markdownToDoc(text) : ext === 'html' || ext === 'htm' ? htmlToDoc(text) : textToDoc(text);
      return { title: f.name.replace(/\.[^.]+$/, ''), html: docToHtml(doc), warnings: [] };
    },
    'file.export': async ({ format, title, html }) => {
      const doc = htmlToDoc(html); const name = safeFileName(title, DEFAULT_TITLE);
      if (format === 'md') download(`${name}.md`, 'text/markdown', docToMarkdown(doc));
      else if (format === 'html') download(`${name}.html`, 'text/html', docToStandaloneHtml(doc, title || name));
      else if (format === 'txt') download(`${name}.txt`, 'text/plain', docToText(doc));
      else throw new Error('웹 미리보기에서는 Word·PDF 저장을 지원하지 않아요. 설치한 앱에서 사용해 주세요.');
      return { saved: true, fileName: `${name}.${format}`, size: 0 };
    },
    'image.pick': async () => {
      const f = await pickFile('image/*');
      if (!f) return null;
      return new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
    },
    'link.open': async ({ url }) => { window.open(url, '_blank', 'noopener'); return true; },
  };
  return { call: (m, p) => (methods[m] ? methods[m](p || {}) : Promise.reject(new Error(`알 수 없는 요청: ${m}`))) };
}

export function getHost() {
  const injected = window.SketchDocHost;
  if (injected && typeof injected.call === 'function') return injected;
  return webFallbackHost();
}

/** Turns an error from the host into a sentence for the user. */
export function messageOf(e, fallback = '문제가 생겼어요. 잠시 뒤에 다시 시도해 주세요.') {
  const m = e && (e.message || (typeof e === 'string' ? e : ''));
  return m && !/^(Error|undefined)$/.test(m) ? String(m).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : fallback;
}
