// Builds the web editor (shared/editor/*) for both apps. Source of truth: shared/editor + shared/*.js.
//   desktop/src/editor/{index.html,editor.js,editor.css}   (loaded by Electron)
//   mobile/src/shared/editorHtml.js                         (one HTML string for react-native-webview)
// Usage: node scripts/build-editor.mjs [--check]
//   --check never needs esbuild: it only verifies the stamp (a hash of every input) written into the outputs.
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const editorDir = path.join(root, 'shared', 'editor');

const inputs = [
  ...readdirSync(editorDir).filter((f) => !f.startsWith('.')).sort().map((f) => path.join(editorDir, f)),
  ...readdirSync(path.join(root, 'shared')).filter((f) => f.endsWith('.js')).sort().map((f) => path.join(root, 'shared', f)),
  fileURLToPath(import.meta.url),
];
const hash = createHash('sha256');
for (const f of inputs) { hash.update(path.relative(root, f)); hash.update('\0'); hash.update(readFileSync(f)); hash.update('\0'); }
const stamp = hash.digest('hex').slice(0, 16);

const outDesktop = path.join(root, 'desktop', 'src', 'editor');
const outMobile = path.join(root, 'mobile', 'src', 'shared', 'editorHtml.js');
const stampLine = (cmt) => `${cmt[0]} built from shared/editor — input hash ${stamp} (run scripts/sync-shared.sh) ${cmt[1]}`;

if (check) {
  const files = [path.join(outDesktop, 'editor.js'), path.join(outDesktop, 'index.html'), path.join(outDesktop, 'editor.css'), outMobile];
  let bad = false;
  for (const f of files) {
    if (!existsSync(f) || !readFileSync(f, 'utf8').includes(`input hash ${stamp}`)) {
      console.error(`::error::${path.relative(root, f)} is out of date — run scripts/sync-shared.sh`);
      bad = true;
    }
  }
  process.exit(bad ? 1 : 0);
}

const require = createRequire(path.join(root, 'desktop', 'package.json'));
let esbuild;
try { esbuild = require('esbuild'); } catch {
  console.error('esbuild is missing — run `npm install` in desktop/ first.');
  process.exit(1);
}

const bundle = esbuild.buildSync({
  entryPoints: [path.join(editorDir, 'editor.js')],
  bundle: true, write: false, format: 'iife', target: ['chrome110', 'safari15'], minify: false, legalComments: 'none',
  charset: 'utf8',
});
const js = bundle.outputFiles[0].text;
const css = readFileSync(path.join(editorDir, 'editor.css'), 'utf8');
const htmlSrc = readFileSync(path.join(editorDir, 'index.html'), 'utf8');

// desktop: separate files next to an index.html that links them
mkdirSync(outDesktop, { recursive: true });
writeFileSync(path.join(outDesktop, 'editor.js'), `${stampLine(['//', ''])}\n${js}`);
writeFileSync(path.join(outDesktop, 'editor.css'), `${stampLine(['/*', '*/'])}\n${css}`);
writeFileSync(path.join(outDesktop, 'index.html'), htmlSrc.replace('<!doctype html>', `<!doctype html>\n<!-- ${stampLine(['', '']).trim()} -->`));

// mobile: everything inline (a WebView has no file URLs to load siblings from)
const inline = htmlSrc
  .replace(/<link rel="stylesheet" href="editor\.css">/, () => `<style>\n${css}\n</style>`)
  .replace(/<script src="editor\.js"><\/script>/, () => `<script>\n${js.replace(/<\/script/gi, '<\\/script')}\n</script>`);
if (inline === htmlSrc) throw new Error('index.html must contain <link rel="stylesheet" href="editor.css"> and <script src="editor.js"></script>');
mkdirSync(path.dirname(outMobile), { recursive: true });
writeFileSync(outMobile, `${stampLine(['//', ''])}\n// Generated — do not edit. Source: shared/editor/*\nexport default ${JSON.stringify(inline)};\n`);
console.log(`editor built (${stamp}): desktop ${(js.length / 1024).toFixed(0)} KB js, mobile ${(inline.length / 1024).toFixed(0)} KB html`);
