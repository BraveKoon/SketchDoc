// iOS side of the host API (shared/host.js): files, pickers, sharing, fonts.
import Constants from 'expo-constants';
import { Asset } from 'expo-asset';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';
import { Linking } from 'react-native';
import { IMPORT_EXTENSIONS } from './shared/convert.js';

const MAX_IMPORT_BYTES = 40 * 1024 * 1024;
const ROOT = 'SketchDoc';

/** Storage adapter for DocStore: JSON files under <Documents>/SketchDoc. */
export function expoFsAdapter() {
  const root = new Directory(Paths.document, ROOT);
  const parts = (p: string) => p.split('/').filter(Boolean);
  const fileOf = (p: string) => new File(root, ...parts(p));
  const ensureDir = (p: string) => {
    const segs = parts(p).slice(0, -1);
    let dir = root;
    if (!dir.exists) dir.create({ intermediates: true });
    for (const s of segs) { dir = new Directory(dir, s); if (!dir.exists) dir.create({ intermediates: true }); }
  };
  return {
    async read(p: string): Promise<string | null> {
      const f = fileOf(p);
      return f.exists ? f.text() : null;
    },
    async write(p: string, text: string): Promise<void> {
      ensureDir(p);
      const dest = fileOf(p);
      const tmp = new File(root, ...parts(`${p}.tmp`));
      if (tmp.exists) tmp.delete();
      tmp.create();
      await tmp.write(text);
      if (dest.exists) dest.delete();
      await tmp.move(dest);
    },
    async remove(p: string): Promise<void> {
      const f = fileOf(p);
      if (f.exists) f.delete();
    },
    async list(dir: string): Promise<string[]> {
      const d = new Directory(root, ...parts(dir));
      if (!d.exists) return [];
      return d.list().filter((e): e is File => e instanceof File).map((e) => e.name).filter((n) => !n.endsWith('.tmp'));
    },
  };
}

async function loadFont(mod: number): Promise<Uint8Array> {
  const asset = Asset.fromModule(mod);
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error('글꼴 파일을 찾지 못했어요');
  return new File(asset.localUri).bytes();
}

export const platform = {
  info: () => ({ platform: 'ios', version: Constants.expoConfig?.version ?? '', canReveal: false }),

  async pickImportFile() {
    const res = await DocumentPicker.getDocumentAsync({
      type: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/x-hwp', 'application/haansofthwp', 'application/vnd.hancom.hwp', 'application/hwp+zip', 'application/vnd.hancom.hwpx', 'text/plain', 'text/markdown', 'text/x-markdown', 'text/html', 'public.plain-text', 'net.daringfireball.markdown', 'application/octet-stream', '*/*'],
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (res.canceled || !res.assets[0]) return null;
    const a = res.assets[0];
    const ext = (a.name.split('.').pop() || '').toLowerCase();
    if (!IMPORT_EXTENSIONS.includes(ext) && !['doc', 'pdf', 'pages'].includes(ext)) throw new Error('한글(HWP·HWPX), DOCX, TXT, Markdown 파일을 선택해 주세요.');
    if ((a.size ?? 0) > MAX_IMPORT_BYTES) throw new Error('파일이 너무 커요 (40MB까지 열 수 있어요).');
    const file = new File(a.uri);
    const bytes = await file.bytes();
    try { file.delete(); } catch { /* cache copy, ignore */ }
    return { name: a.name, bytes: new Uint8Array(bytes) };
  },

  /** iOS has no "save as" dialog: write to cache and hand the file to the share sheet (Save to Files, AirDrop, Mail…). */
  async saveFile({ fileName, mimeType, bytes }: { fileName: string; mimeType: string; bytes: Uint8Array }) {
    if (!(await Sharing.isAvailableAsync())) throw new Error('이 기기에서는 공유 창을 열 수 없어요.');
    const dir = new Directory(Paths.cache, 'exports');
    if (!dir.exists) dir.create({ intermediates: true });
    const file = new File(dir, fileName);
    if (file.exists) file.delete();
    file.create();
    await file.write(bytes);
    await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: `${fileName} 저장·공유`, UTI: UTIS[mimeType] });
    return { saved: true };
  },

  async pickImage() {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: false, quality: 1 });
    if (res.canceled || !res.assets[0]) return null;
    const a = res.assets[0];
    // shrink on the native side so a 12-megapixel photo never travels to the editor at full size
    const ctx = ImageManipulator.ImageManipulator.manipulate(a.uri);
    const longest = Math.max(a.width, a.height);
    if (longest > 1600) ctx.resize(a.width >= a.height ? { width: 1600 } : { height: 1600 });
    const ref = await ctx.renderAsync();
    const out = await ref.saveAsync({ format: ImageManipulator.SaveFormat.JPEG, compress: 0.85, base64: true });
    return `data:image/jpeg;base64,${out.base64 ?? ''}`;
  },

  async openUrl(url: string) { await Linking.openURL(url); },

  async loadFonts() {
    const [regular, bold] = await Promise.all([
      loadFont(require('./shared/fonts/Pretendard-Regular.ttf')),
      loadFont(require('./shared/fonts/Pretendard-Bold.ttf')),
    ]);
    return { regular, bold };
  },
};

const UTIS: Record<string, string> = {
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'org.openxmlformats.wordprocessingml.document',
  'application/pdf': 'com.adobe.pdf',
  'text/markdown': 'net.daringfireball.markdown',
  'text/html': 'public.html',
  'text/plain': 'public.plain-text',
};
