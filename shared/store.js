// Document storage on top of a tiny file-system adapter, so desktop (Node fs) and iOS (expo-file-system) share the logic.
//   adapter: { read(path): Promise<string|null>, write(path, text): Promise<void>, remove(path): Promise<void>, list(dir): Promise<string[]> }
import { countableText, htmlToDoc } from './model.js';
import { countText, DEFAULT_TITLE } from './text.js';

const INDEX = 'index.json';
const POSITIONS = 'positions.json'; // where the user left off, kept apart so that reading a document never reorders the recent list
const docPath = (id) => `docs/${id}.json`;
const versionsPath = (id) => `docs/${id}.versions.json`;
const validId = (id) => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{3,60}$/i.test(id);

export class DocStore {
  constructor(adapter, { now = () => Date.now(), makeId } = {}) {
    this.fs = adapter;
    this.now = now;
    this.makeId = makeId || (() => `${now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
    this.index = null;
    this.positions = null;
    this.queue = Promise.resolve();
  }

  /** Runs tasks one after another so the index file is never written concurrently. */
  _serial(fn) {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => {});
    return run;
  }

  async _load() {
    if (this.index) return this.index;
    let parsed = null;
    try { const raw = await this.fs.read(INDEX); if (raw) parsed = JSON.parse(raw); } catch { parsed = null; }
    if (parsed && parsed.docs && typeof parsed.docs === 'object') { this.index = parsed; return parsed; }
    // missing or damaged index: rebuild it from the documents themselves
    const docs = {};
    let names = [];
    try { names = await this.fs.list('docs'); } catch { names = []; }
    for (const n of names) {
      const m = /^(.+)\.json$/.exec(n);
      if (!m || m[1].endsWith('.versions')) continue;
      try { const d = JSON.parse(await this.fs.read(docPath(m[1]))); if (d && validId(d.id)) docs[d.id] = this._meta(d); } catch { /* skip unreadable file */ }
    }
    this.index = { v: 1, docs };
    if (names.length) await this._saveIndex();
    return this.index;
  }

  _saveIndex() { return this.fs.write(INDEX, JSON.stringify(this.index)); }

  _meta(d) {
    const text = countableText(htmlToDoc(d.html || ''));
    const c = countText(text);
    return { id: d.id, title: d.title || DEFAULT_TITLE, createdAt: d.createdAt, updatedAt: d.updatedAt, chars: c.chars, words: c.words, preview: text.replace(/\s+/g, ' ').trim().slice(0, 90) };
  }

  async list() {
    return this._serial(async () => {
      const idx = await this._load();
      return Object.values(idx.docs).sort((a, b) => b.updatedAt - a.updatedAt);
    });
  }

  async get(id) {
    if (!validId(id)) return null;
    try { const raw = await this.fs.read(docPath(id)); return raw ? JSON.parse(raw) : null; } catch { return null; }
  }

  async create({ title = DEFAULT_TITLE, html = '<p><br></p>' } = {}) {
    const t = this.now();
    return this.put({ id: this.makeId(), title, html, createdAt: t });
  }

  /** Creates or updates a document. Returns the saved document. */
  async put({ id, title, html, createdAt }) {
    if (!validId(id)) throw new Error('문서 번호가 올바르지 않아요.');
    return this._serial(async () => {
      const idx = await this._load();
      const t = this.now();
      const prev = idx.docs[id];
      const doc = { id, title: (title || DEFAULT_TITLE).slice(0, 200), html: String(html || ''), createdAt: prev ? prev.createdAt : createdAt || t, updatedAt: t };
      await this.fs.write(docPath(id), JSON.stringify(doc));
      idx.docs[id] = this._meta(doc);
      await this._saveIndex();
      return doc;
    });
  }

  async remove(id) {
    if (!validId(id)) return false;
    return this._serial(async () => {
      const idx = await this._load();
      await this.fs.remove(docPath(id));
      await this.fs.remove(versionsPath(id));
      delete idx.docs[id];
      await this._saveIndex();
      const pos = await this._loadPositions();
      if (pos[id]) { delete pos[id]; await this.fs.write(POSITIONS, JSON.stringify(pos)); }
      return true;
    });
  }

  async _loadPositions() {
    if (this.positions) return this.positions;
    let p = null;
    try { const raw = await this.fs.read(POSITIONS); p = raw ? JSON.parse(raw) : null; } catch { p = null; }
    this.positions = p && typeof p === 'object' && !Array.isArray(p) ? p : {};
    return this.positions;
  }

  /** @returns {Promise<{block: number, offset: number, caret: number}|null>} */
  async getPosition(id) {
    if (!validId(id)) return null;
    return this._serial(async () => (await this._loadPositions())[id] || null);
  }

  /** Remembers the reading/typing position. Does not touch updatedAt or the order of the list. */
  async putPosition(id, { block, offset, caret }) {
    if (!validId(id)) return false;
    return this._serial(async () => {
      if (!(await this._load()).docs[id]) return false;
      const n = (v, min) => (Number.isFinite(v) ? Math.max(Math.round(v), min) : min);
      const pos = await this._loadPositions();
      pos[id] = { block: n(block, 0), offset: n(offset, 0), caret: n(caret, -1) };
      await this.fs.write(POSITIONS, JSON.stringify(pos));
      return true;
    });
  }

  async getVersions(id) {
    if (!validId(id)) return [];
    try { const raw = await this.fs.read(versionsPath(id)); const v = raw ? JSON.parse(raw) : []; return Array.isArray(v) ? v : []; } catch { return []; }
  }

  async putVersions(id, versions) {
    if (!validId(id)) throw new Error('문서 번호가 올바르지 않아요.');
    await this.fs.write(versionsPath(id), JSON.stringify(versions));
    return true;
  }
}

/** In-memory adapter used by tests and by the browser fallback. */
export function memoryAdapter(initial = {}) {
  const files = new Map(Object.entries(initial));
  return {
    files,
    read: async (p) => (files.has(p) ? files.get(p) : null),
    write: async (p, t) => { files.set(p, t); },
    remove: async (p) => { files.delete(p); },
    list: async (dir) => [...files.keys()].filter((k) => k.startsWith(`${dir}/`)).map((k) => k.slice(dir.length + 1)),
  };
}
