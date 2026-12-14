// File-system adapter for DocStore (see shared/store.js) on top of Node's fs, rooted at one folder.
// Writes go to a temp file first and are renamed into place, so a crash never leaves half a document behind.
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export function nodeFsAdapter(root) {
  const full = (p) => {
    const abs = path.resolve(root, p);
    if (abs !== path.resolve(root) && !abs.startsWith(path.resolve(root) + path.sep)) throw new Error('잘못된 저장 경로예요');
    return abs;
  };
  return {
    async read(p) {
      try { return await readFile(full(p), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    },
    async write(p, text) {
      const dest = full(p);
      await mkdir(path.dirname(dest), { recursive: true });
      const tmp = `${dest}.${process.pid}.tmp`;
      await writeFile(tmp, text, 'utf8');
      await rename(tmp, dest);
    },
    async remove(p) { await rm(full(p), { force: true }); },
    async list(dir) {
      try { return (await readdir(full(dir))).filter((n) => !n.endsWith('.tmp')); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
    },
  };
}
