import { app, BrowserWindow, dialog, ipcMain, session, shell } from 'electron';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IMPORT_EXTENSIONS } from './shared/convert.js';
import { createHost } from './shared/host.js';
import { DocStore } from './shared/store.js';
import { nodeFsAdapter } from './nodefs.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const MAX_IMPORT_BYTES = 60 * 1024 * 1024;
let win = null;

const platformName = process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'win' : 'linux';

const platform = {
  info: () => ({ platform: platformName, version: app.getVersion(), canReveal: true }),
  async pickImportFile() {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: '불러올 문서 고르기',
      properties: ['openFile'],
      filters: [{ name: '문서 (한글 HWP · HWPX, DOCX, TXT, Markdown)', extensions: IMPORT_EXTENSIONS }, { name: '모든 파일', extensions: ['*'] }],
    });
    if (canceled || !filePaths[0]) return null;
    const file = filePaths[0];
    if ((await stat(file)).size > MAX_IMPORT_BYTES) throw new Error('파일이 너무 커요 (60MB까지 열 수 있어요).');
    return { name: path.basename(file), bytes: new Uint8Array(await readFile(file)) };
  },
  async saveFile({ fileName, bytes }) {
    const ext = path.extname(fileName).slice(1) || '*';
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: '내보내기',
      defaultPath: path.join(app.getPath('documents'), fileName),
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    if (canceled || !filePath) return { saved: false };
    await writeFile(filePath, bytes);
    return { saved: true, path: filePath };
  },
  async pickImage() {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: '넣을 사진 고르기',
      properties: ['openFile'],
      filters: [{ name: '사진', extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp'] }],
    });
    if (canceled || !filePaths[0]) return null;
    const file = filePaths[0];
    if ((await stat(file)).size > 40 * 1024 * 1024) throw new Error('사진이 너무 커요 (40MB까지).');
    const ext = path.extname(file).slice(1).toLowerCase();
    const mime = ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    return `data:${mime};base64,${(await readFile(file)).toString('base64')}`;
  },
  async openUrl(url) { await shell.openExternal(url); },
  async revealFile(p) { shell.showItemInFolder(p); },
  async loadFonts() {
    const dir = path.join(here, 'shared', 'fonts');
    const [regular, bold] = await Promise.all(['Pretendard-Regular.ttf', 'Pretendard-Bold.ttf'].map((n) => readFile(path.join(dir, n))));
    return { regular: new Uint8Array(regular), bold: new Uint8Array(bold) };
  },
};

function setup() {
  const store = new DocStore(nodeFsAdapter(path.join(app.getPath('userData'), 'documents')));
  const host = createHost({ store, platform });
  ipcMain.handle('host:call', async (event, method, payload) => {
    // only our own editor page may use the host
    if (!event.senderFrame || !event.senderFrame.url.startsWith('file://')) return { ok: false, error: '허용되지 않은 요청이에요' };
    try { return { ok: true, value: await host.call(method, payload) }; } catch (e) { return { ok: false, error: e && e.message ? e.message : String(e) }; }
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1180, height: 820, minWidth: 420, minHeight: 560,
    backgroundColor: '#F4F1EA', title: 'SketchDoc', autoHideMenuBar: true,
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('closed', () => { win = null; });
  win.loadFile(path.join(here, 'editor', 'index.html'));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    // nothing in the editor needs camera, microphone, location, etc.
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    setup();
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
