// The host API the web editor calls (window.SketchDocHost.call(method, payload)).
// Everything platform-independent lives here; each app only supplies a `platform` object:
//   info(): {platform, version}          pickImportFile(): {name, bytes}|null      saveFile({fileName, mimeType, bytes}): {saved, path?}
//   pickImage(): string(data URI)|null   openUrl(url)                              loadFonts(): {regular, bold}
import { exportDocument, importDocument, importDocumentBase64 } from './convert.js';
import { DEFAULT_TITLE } from './text.js';

export function createHost({ store, platform }) {
  let fonts = null;
  const methods = {
    'app.info': async () => platform.info(),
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
      const f = await platform.pickImportFile();
      return f ? importDocument(f.name, f.bytes) : null;
    },
    'file.importBytes': async ({ name, base64 }) => importDocumentBase64(name, base64),
    'file.export': async ({ format, title, html }) => {
      if (format === 'pdf' && !fonts) fonts = await platform.loadFonts();
      const out = await exportDocument(format, { title: title || DEFAULT_TITLE, html }, { fonts });
      const res = await platform.saveFile(out);
      return { ...res, fileName: out.fileName, size: out.bytes.length };
    },
    'file.reveal': async ({ path }) => { if (platform.revealFile && path) await platform.revealFile(path); return true; },
    'image.pick': () => platform.pickImage(),
    'link.open': async ({ url }) => { if (/^(https?:|mailto:|tel:)/i.test(url || '')) await platform.openUrl(url); return true; },
  };
  return {
    /** @returns {Promise<any>} resolves with the result, rejects with a user-readable Error */
    async call(method, payload) {
      const fn = methods[method];
      if (!fn) throw new Error(`알 수 없는 요청이에요: ${method}`);
      return fn(payload || {});
    },
    methods: Object.keys(methods),
  };
}
