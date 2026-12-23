import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { nodeFsAdapter } from '../src/nodefs.js';
import { createHost } from '../src/shared/host.js';
import { DocStore, memoryAdapter } from '../src/shared/store.js';
import { addVersion, AUTO_GAP_MS, changeLabel, kindLabel, makeVersion, MAX_VERSIONS, shouldAutoSnapshot } from '../src/shared/versions.js';

const HTML = (t) => `<h1>${t}</h1><p>본문 글입니다</p>`;

test('versions: newest first, identical content is not duplicated', () => {
  let list = [];
  list = addVersion(list, makeVersion({ html: HTML('a'), title: 't', kind: 'start', now: 1000 }));
  list = addVersion(list, makeVersion({ html: HTML('a'), title: 't', kind: 'auto', now: 2000 }));
  assert.equal(list.length, 1);
  list = addVersion(list, makeVersion({ html: HTML('a'), title: 't', kind: 'manual', now: 3000 }));
  assert.equal(list.length, 1);
  assert.equal(list[0].kind, 'manual');
  list = addVersion(list, makeVersion({ html: HTML('b'), title: 't', kind: 'auto', now: 4000 }));
  assert.equal(list.length, 2);
  assert.match(list[0].html, /b/);
});

test('versions: auto snapshots wait for the gap and need a change', () => {
  const list = [makeVersion({ html: HTML('a'), title: 't', now: 0 })];
  assert.equal(shouldAutoSnapshot(list, HTML('a'), AUTO_GAP_MS + 1), false);
  assert.equal(shouldAutoSnapshot(list, HTML('b'), AUTO_GAP_MS - 1), false);
  assert.equal(shouldAutoSnapshot(list, HTML('b'), AUTO_GAP_MS), true);
  assert.equal(shouldAutoSnapshot([], HTML('b'), 5), true);
});

test('versions: trims to the limit, dropping automatic ones before manual ones', () => {
  let list = [];
  list = addVersion(list, makeVersion({ html: HTML('keep'), title: 't', kind: 'manual', now: 1 }));
  for (let i = 0; i < MAX_VERSIONS + 20; i++) list = addVersion(list, makeVersion({ html: HTML(`v${i}`), title: 't', kind: 'auto', now: 10 + i }));
  assert.equal(list.length, MAX_VERSIONS);
  assert.ok(list.some((v) => v.kind === 'manual'), 'manual save survives');
  assert.match(list[0].html, new RegExp(`v${MAX_VERSIONS + 19}`));
});

test('versions: size cap and labels', () => {
  const big = 'x'.repeat(1000);
  let list = [];
  for (let i = 0; i < 10; i++) list = addVersion(list, makeVersion({ html: `<p>${big}${i}</p>`, title: 't', now: i }), { maxChars: 3500 });
  assert.ok(list.length <= 3 && list.length >= 1);
  assert.equal(kindLabel({ kind: 'auto' }), '자동 저장');
  assert.equal(kindLabel({ kind: 'auto', label: '내 이름' }), '내 이름');
  const l2 = [makeVersion({ html: '<p>abcdef</p>', title: 't', now: 2 }), makeVersion({ html: '<p>abc</p>', title: 't', now: 1 })];
  assert.equal(changeLabel(l2, 0), '+3자');
  assert.equal(changeLabel(l2, 1), '3자');
});

test('store: create, list, get, update, remove', async () => {
  let t = 1000;
  const store = new DocStore(memoryAdapter(), { now: () => (t += 10) });
  const a = await store.create({ title: '첫 문서', html: HTML('안녕') });
  const b = await store.create({ title: '둘째', html: '<p>둘째 글</p>' });
  let list = await store.list();
  assert.deepEqual(list.map((d) => d.title), ['둘째', '첫 문서'], 'most recently changed first');
  assert.ok(list[1].preview.includes('안녕'));
  assert.ok(list[1].chars > 0 && list[1].words > 0);
  await store.put({ id: a.id, title: '첫 문서(수정)', html: HTML('바뀐 글') });
  list = await store.list();
  assert.equal(list[0].id, a.id);
  assert.equal(list[0].createdAt, a.createdAt, 'creation time is kept');
  assert.equal((await store.get(a.id)).title, '첫 문서(수정)');
  await store.remove(b.id);
  assert.equal((await store.list()).length, 1);
  assert.equal(await store.get(b.id), null);
});

test('store: rejects unsafe ids and survives bad input', async () => {
  const store = new DocStore(memoryAdapter());
  assert.equal(await store.get('../../etc/passwd'), null);
  assert.equal(await store.remove('../x'), false);
  await assert.rejects(() => store.put({ id: '../evil', title: 'x', html: '' }));
  await assert.rejects(() => store.putVersions('a/b', []));
  assert.deepEqual(await store.getVersions('nope'), []);
});

test('store: concurrent saves keep the index consistent', async () => {
  const store = new DocStore(memoryAdapter());
  const docs = await Promise.all(Array.from({ length: 12 }, (_, i) => store.create({ title: `문서 ${i}`, html: `<p>${i}</p>` })));
  assert.equal(new Set(docs.map((d) => d.id)).size, 12);
  assert.equal((await store.list()).length, 12);
});

test('store: rebuilds a damaged or missing index from the documents', async () => {
  const fs = memoryAdapter();
  const s1 = new DocStore(fs);
  const a = await s1.create({ title: '살아남을 문서', html: '<p>내용</p>' });
  fs.files.set('index.json', '{ this is not json');
  const s2 = new DocStore(fs);
  const list = await s2.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].title, '살아남을 문서');
  fs.files.delete('index.json');
  fs.files.set(`docs/${a.id}.versions.json`, '[]');
  fs.files.set('docs/broken.json', 'nope');
  const s3 = new DocStore(fs);
  assert.equal((await s3.list()).length, 1);
});

test('store: versions round trip and are removed with the document', async () => {
  const fs = memoryAdapter();
  const store = new DocStore(fs);
  const d = await store.create({ title: 'v', html: '<p>x</p>' });
  const v = [makeVersion({ html: '<p>x</p>', title: 'v' })];
  await store.putVersions(d.id, v);
  assert.equal((await store.getVersions(d.id)).length, 1);
  await store.remove(d.id);
  assert.deepEqual(await store.getVersions(d.id), []);
});

test('nodeFsAdapter: atomic writes, missing files, listing, path escape', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'sketchdoc-'));
  try {
    const fs = nodeFsAdapter(root);
    assert.equal(await fs.read('nope.json'), null);
    assert.deepEqual(await fs.list('docs'), []);
    await fs.write('docs/a.json', '{"a":1}');
    await fs.write('docs/a.json', '{"a":2}');
    assert.equal(await fs.read('docs/a.json'), '{"a":2}');
    assert.deepEqual(await fs.list('docs'), ['a.json'], 'no temp files left behind');
    await fs.remove('docs/a.json');
    await fs.remove('docs/a.json');
    assert.equal(await fs.read('docs/a.json'), null);
    await assert.rejects(() => fs.write('../outside.txt', 'x'));
    await assert.rejects(() => fs.read('../../etc/passwd'));
    // a full DocStore on real files, then a fresh store reading them back
    const s1 = new DocStore(fs);
    const d = await s1.create({ title: '디스크 문서', html: '<p>디스크에 저장</p>' });
    const s2 = new DocStore(nodeFsAdapter(root));
    assert.equal((await s2.list())[0].title, '디스크 문서');
    assert.match((await s2.get(d.id)).html, /디스크에 저장/);
    assert.ok((await readdir(root)).includes('index.json'));
    await writeFile(path.join(root, 'index.json'), 'garbage');
    assert.equal((await new DocStore(nodeFsAdapter(root)).list()).length, 1);
    assert.equal(await readFile(path.join(root, 'docs', `${d.id}.json`), 'utf8').then((x) => JSON.parse(x).title), '디스크 문서');
  } finally { await rm(root, { recursive: true, force: true }); }
});

function fakePlatform(over = {}) {
  const calls = { saved: [], opened: [] };
  return {
    calls,
    info: () => ({ platform: 'test', version: '0.0.0' }),
    pickImportFile: async () => null,
    saveFile: async (f) => { calls.saved.push(f); return { saved: true, path: `/tmp/${f.fileName}` }; },
    pickImage: async () => null,
    openUrl: async (u) => { calls.opened.push(u); },
    loadFonts: async () => ({ regular: new Uint8Array(await_font('Regular')), bold: new Uint8Array(await_font('Bold')) }),
    ...over,
  };
}
import { readFileSync } from 'node:fs';
function await_font(w) { return readFileSync(new URL(`../src/shared/fonts/Pretendard-${w}.ttf`, import.meta.url)); }

test('host: store methods, export through the platform, import, link filter', async () => {
  const platform = fakePlatform();
  const host = createHost({ store: new DocStore(memoryAdapter()), platform });
  assert.equal((await host.call('app.info')).platform, 'test');
  const doc = await host.call('store.create', { title: '호스트 문서', html: '<h1>제목</h1><p>안녕하세요</p>' });
  assert.equal((await host.call('store.list')).length, 1);
  assert.equal((await host.call('store.get', { id: doc.id })).title, '호스트 문서');

  const res = await host.call('file.export', { format: 'docx', title: '호스트 문서', html: doc.html });
  assert.equal(res.saved, true);
  assert.equal(res.fileName, '호스트 문서.docx');
  assert.equal(platform.calls.saved[0].bytes[0], 0x50, 'zip header');
  const pdf = await host.call('file.export', { format: 'pdf', title: '호스트 문서', html: doc.html });
  assert.match(pdf.fileName, /\.pdf$/);
  assert.equal(String.fromCharCode(...platform.calls.saved[1].bytes.slice(0, 5)), '%PDF-');

  const md = await host.call('file.importBytes', { name: 'a.md', base64: Buffer.from('# 제목\n\n본문').toString('base64') });
  assert.equal(md.title, 'a');
  assert.match(md.html, /<h1[^>]*>제목<\/h1>/);
  await assert.rejects(() => host.call('file.importBytes', { name: 'a.doc', base64: 'AAAA' }), /doc/);
  await assert.rejects(() => host.call('file.importBytes', { name: 'a.hwp', base64: 'AAAA' }), /HWP 파일을 열 수 없어요/);
  await assert.rejects(() => host.call('nope'), /알 수 없는/);

  await host.call('link.open', { url: 'https://example.com' });
  await host.call('link.open', { url: 'javascript:alert(1)' });
  await host.call('link.open', { url: 'file:///etc/passwd' });
  assert.deepEqual(platform.calls.opened, ['https://example.com']);
  assert.equal(await host.call('file.reveal', { path: '/x' }), true);
});

test('host: a cancelled picker returns null and a cancelled save is reported', async () => {
  const platform = fakePlatform({ saveFile: async () => ({ saved: false }) });
  const host = createHost({ store: new DocStore(memoryAdapter()), platform });
  assert.equal(await host.call('file.import'), null);
  assert.equal(await host.call('image.pick'), null);
  const res = await host.call('file.export', { format: 'md', title: 'x', html: '<p>a</p>' });
  assert.equal(res.saved, false);
});

test('host: picked files are imported', async () => {
  const docx = (await import('../src/shared/convert.js')).exportDocument;
  const out = await docx('docx', { title: '왕복', html: '<h1>왕복 시험</h1><p>내용</p>' });
  const platform = fakePlatform({ pickImportFile: async () => ({ name: '왕복.docx', bytes: out.bytes }) });
  const host = createHost({ store: new DocStore(memoryAdapter()), platform });
  const r = await host.call('file.import');
  assert.match(r.html, /왕복 시험/);
});

for (const kind of ['memory', 'disk']) test(`host: the place where the user left off is kept without reordering the recent list (${kind})`, async (t) => {
  const dir = kind === 'disk' && await mkdtemp(path.join(tmpdir(), 'sketchdoc-'));
  if (dir) t.after(() => rm(dir, { recursive: true, force: true }));
  const fs = dir ? nodeFsAdapter(dir) : memoryAdapter();
  const host = createHost({ store: new DocStore(fs), platform: fakePlatform() });
  const a = await host.call('store.create', { title: 'a', html: HTML('a') });
  await new Promise((r) => setTimeout(r, 5));
  const b = await host.call('store.create', { title: 'b', html: HTML('b') });
  const before = await host.call('store.list');
  assert.equal(before[0].id, b.id);
  assert.equal(await host.call('position.get', { id: a.id }), null);
  assert.equal(await host.call('position.put', { id: a.id, position: { block: 4, offset: 12.4, caret: 30 } }), true);
  assert.deepEqual(await host.call('store.list'), before, 'order and times unchanged');
  // a new store (= app restarted) still knows it
  const again = createHost({ store: new DocStore(fs), platform: fakePlatform() });
  assert.deepEqual(await again.call('position.get', { id: a.id }), { block: 4, offset: 12, caret: 30 });
  await again.call('store.remove', { id: a.id });
  assert.equal(await again.call('position.get', { id: a.id }), null);
  assert.equal(await again.call('position.put', { id: a.id, position: { block: 1 } }), false, 'unknown document');
  assert.equal(await again.call('position.put', { id: '../x', position: {} }), false);
});
