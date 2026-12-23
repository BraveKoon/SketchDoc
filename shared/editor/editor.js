// SketchDoc web editor — one UI for iOS (WebView) and desktop (Electron). All state lives on the device:
// documents are saved through window.SketchDocHost (see shared/host.js).
import { EXPORT_FORMATS } from '../formats.js';
import { docToHtml, headingsOf, htmlToDoc, normalizeHtml, tocHtml } from '../model.js';
import { TEMPLATES, templateHtml } from '../templates.js';
import { countText, DEFAULT_TITLE, findAll, formatSize, titleFromText } from '../text.js';
import { addVersion, changeLabel, kindLabel, makeVersion, shouldAutoSnapshot } from '../versions.js';
import { getHost, messageOf } from './bridge.js';
import { collectText, highlightsSupported, PLACEHOLDER_RE, rangeFor, setHighlight } from './find.js';
import { confirmSheet, messageSheet, openMenu, openSheet, toast } from './ui.js';
import { debounce, formatWhen, h, icon } from './util.js';

const host = getHost();
const S = {
  info: { platform: 'web' },
  doc: null,          // { id, title, createdAt }
  versions: [],
  titleTouched: true,
  saveState: 'saved', // 'saved' | 'dirty' | 'saving' | 'error'
  lastSaved: 0,
  lastHtml: '',
  outlineOpen: false,
  findOpen: false,
  busy: false,
  tipDismissed: false,
};

const $app = document.getElementById('app');
let ed;               // the contenteditable page
let els = {};         // cached elements of the editor screen
let savedRange = null;
let selectedImg = null;
let lastTocSig = '';

const call = (m, p) => host.call(m, p);
const isWide = () => window.innerWidth >= 960;

// --------------------------------------------------------------------------------------------------------- viewport
function fitViewport() {
  const vv = window.visualViewport;
  document.documentElement.style.setProperty('--vvh', `${Math.round(vv ? vv.height : window.innerHeight)}px`);
  if (vv && vv.offsetTop) window.scrollTo(0, 0);
}
if (window.visualViewport) { window.visualViewport.addEventListener('resize', fitViewport); window.visualViewport.addEventListener('scroll', fitViewport); }
window.addEventListener('resize', fitViewport);
fitViewport();

// --------------------------------------------------------------------------------------------------------- home
async function renderHome() {
  S.view = 'home';
  document.body.className = 'view-home';
  let docs = [];
  try { docs = await call('store.list'); } catch (e) { toast(messageOf(e)); }
  const dropHint = S.info.platform === 'win' || S.info.platform === 'mac' ? '파일을 이 창에 끌어다 놓아도 열려요.' : '';
  const row = (d) => h('li', null,
    h('button', { class: 'doc-row', onclick: () => openDocument(d.id) },
      h('span', { class: 'doc-main' },
        h('span', { class: 'doc-title' }, d.title || DEFAULT_TITLE),
        h('span', { class: 'doc-preview' }, d.preview || '(내용 없음)')),
      h('span', { class: 'doc-meta' }, formatWhen(d.updatedAt), h('br'), `${(d.chars || 0).toLocaleString('ko-KR')}자`)),
    h('button', { class: 'icon-btn doc-del', 'aria-label': `${d.title} 삭제`, title: '삭제', onclick: () => deleteDocument(d) }, icon('trash')));
  const last = docs[0];
  const resume = last && h('section', { class: 'home-section' },
    h('button', { class: 'resume-card', onclick: () => openDocument(last.id) },
      h('span', { class: 'resume-main' },
        h('span', { class: 'resume-label' }, '이어서 쓰기'),
        h('span', { class: 'resume-title' }, last.title || DEFAULT_TITLE),
        h('span', { class: 'resume-sub' }, `${formatWhen(last.updatedAt)}에 고침 · ${(last.chars || 0).toLocaleString('ko-KR')}자`)),
      h('span', { class: 'resume-go', 'aria-hidden': 'true' }, icon('next'))));
  const list = h('ul', { class: 'doc-list' }, docs.map(row));
  const search = docs.length >= 8 && h('input', { class: 'field doc-search', type: 'search', placeholder: '제목이나 내용으로 찾기', 'aria-label': '최근 문서에서 찾기',
    oninput: (e) => {
      const q = e.target.value.trim().toLowerCase();
      const hit = docs.filter((d) => `${d.title} ${d.preview}`.toLowerCase().includes(q));
      list.replaceChildren(...(hit.length ? hit.map(row) : [h('li', { class: 'empty' }, '찾는 문서가 없어요')]));
    } });
  const recent = docs.length > 0 && h('section', { class: 'home-section' }, h('h2', null, `최근 문서 ${docs.length}개`), search, list);
  const create = h('section', { class: 'home-section' },
    h('h2', null, '새 문서 시작하기'),
    h('div', { class: 'tpl-grid' }, TEMPLATES.map((t) => h('button', { class: 'tpl-card', onclick: () => newFromTemplate(t) },
      h('span', { class: 'tpl-icon' }, t.icon), h('span', { class: 'tpl-name' }, t.name), h('span', { class: 'tpl-desc' }, t.desc)))));
  const open = h('section', { class: 'home-section' },
    docs.length > 0 && h('button', { class: 'btn secondary wide-btn', onclick: () => create.scrollIntoView({ behavior: 'smooth' }) }, icon('plus'), h('span', null, '새 문서 시작하기')),
    h('button', { class: 'btn secondary wide-btn', onclick: importFile }, icon('open'), h('span', null, '파일 불러오기'), h('small', null, '한글(HWP) · Word · TXT · Markdown')),
    dropHint && h('p', { class: 'hint' }, dropHint));
  $app.replaceChildren(h('main', { class: 'home' },
    h('header', { class: 'home-head' },
      h('div', { class: 'logo', 'aria-hidden': 'true' }, '✎'),
      h('div', null, h('h1', null, 'SketchDoc'), h('p', null, '무료 문서 편집기 · 광고·워터마크·로그인 없이, 내 기기 안에서만'))),
    // people with documents come back to continue; first-time users see the templates first
    ...(docs.length ? [resume, open, recent, create] : [create, open]),
    h('footer', { class: 'home-foot' }, '모든 문서는 이 기기에만 저장돼요. 서버로 전송되지 않아요.')));
}

async function deleteDocument(d) {
  const ok = await confirmSheet({ title: '문서를 삭제할까요?', message: `"${d.title || DEFAULT_TITLE}" 문서와 버전 기록이 모두 지워지고, 되돌릴 수 없어요.`, confirmLabel: '삭제', danger: true });
  if (!ok) return;
  try { await call('store.remove', { id: d.id }); toast('삭제했어요'); } catch (e) { toast(messageOf(e)); }
  renderHome();
}

async function newFromTemplate(t) {
  if (S.busy) return;
  const html = normalizeHtml(templateHtml(t.id));
  const title = t.id === 'blank' ? DEFAULT_TITLE : t.name;
  const doc = await call('store.create', { title, html });
  const v = makeVersion({ html, title, kind: 'start', label: t.id === 'blank' ? '새 문서' : `${t.name} 템플릿으로 시작` });
  await call('versions.put', { id: doc.id, versions: [v] });
  await openDocument(doc.id, { fresh: t.id });
}

async function importFile() {
  if (S.busy) return;
  try {
    S.busy = true;
    const res = await call('file.import');
    if (!res) return;
    await createFromImport(res);
  } catch (e) { await messageSheet({ title: '불러오지 못했어요', message: messageOf(e) }); } finally { S.busy = false; }
}

async function createFromImport(res) {
  const doc = await call('store.create', { title: res.title || DEFAULT_TITLE, html: res.html });
  const v = makeVersion({ html: res.html, title: doc.title, kind: 'import', label: '불러온 직후' });
  await call('versions.put', { id: doc.id, versions: [v] });
  await openDocument(doc.id);
  if (res.warnings && res.warnings.length) await messageSheet({ title: '일부는 가져오지 못했어요', message: res.warnings.join('\n') });
  else toast('불러왔어요');
}

// --------------------------------------------------------------------------------------------------------- editor screen
function tbtn(name, label, onClick, { id, toggle = false } = {}) {
  const b = h('button', { class: 'tbtn', id, type: 'button', 'aria-label': label, title: label, 'aria-pressed': toggle ? 'false' : undefined,
    onmousedown: (e) => e.preventDefault(), onclick: onClick }, icon(name), h('span', { class: 'tlabel' }, label));
  return b;
}
const sep = () => h('span', { class: 'tsep', 'aria-hidden': 'true' });

function buildEditor() {
  const styleBtn = h('button', { class: 'tbtn style-btn', type: 'button', 'aria-label': '글 스타일', title: '글 스타일 (제목·본문·인용)', onmousedown: (e) => e.preventDefault(), onclick: () => openStyleMenu(styleBtn) },
    h('span', { class: 'style-name' }, '본문'), icon('caret'), h('span', { class: 'tlabel' }, '스타일'));
  els.styleName = styleBtn.querySelector('.style-name');
  els.title = h('input', { class: 'title-input', type: 'text', value: '', placeholder: '문서 제목', 'aria-label': '문서 제목', maxlength: '120',
    oninput: () => { S.titleTouched = true; markDirty(); },
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); ed.focus(); } } });
  els.status = h('span', { class: 'save-status', role: 'status' });
  els.toolbar = h('div', { class: 'toolbar', role: 'toolbar', 'aria-label': '서식 도구' },
    tbtn('undo', '실행 취소', () => exec('undo')), tbtn('redo', '다시 실행', () => exec('redo')), sep(),
    styleBtn, sep(),
    tbtn('bold', '굵게', () => exec('bold'), { id: 'b-bold', toggle: true }), tbtn('italic', '기울임', () => exec('italic'), { id: 'b-italic', toggle: true }), tbtn('underline', '밑줄', () => exec('underline'), { id: 'b-underline', toggle: true }), sep(),
    tbtn('ul', '글머리표', () => exec('insertUnorderedList'), { id: 'b-ul', toggle: true }), tbtn('ol', '번호', () => exec('insertOrderedList'), { id: 'b-ol', toggle: true }), sep(),
    tbtn('left', '왼쪽', () => exec('justifyLeft'), { id: 'b-left', toggle: true }), tbtn('center', '가운데', () => exec('justifyCenter'), { id: 'b-center', toggle: true }), tbtn('right', '오른쪽', () => exec('justifyRight'), { id: 'b-right', toggle: true }), sep(),
    tbtn('table', '표', openTableSheet), tbtn('image', '사진', insertPhoto), tbtn('link', '링크', openLinkSheet), sep(),
    tbtn('find', '찾기', () => toggleFind(true), { id: 'b-find' }), tbtn('toc', '목차', () => toggleOutline(), { id: 'b-toc', toggle: true }), tbtn('history', '버전 기록', openHistory));
  els.ctx = h('div', { class: 'ctxbar', hidden: true });
  els.find = buildFindBar();
  els.tip = h('div', { class: 'tip', hidden: true },
    h('div', null, h('strong', null, '처음이세요?'), ' 글을 쓰고, 위쪽 도구로 꾸민 다음, 다 쓰면 오른쪽 위 ', h('b', null, '내보내기'), '를 눌러 저장하세요. 내용은 ', h('b', null, '자동으로 저장'), '돼요.'),
    h('div', { class: 'tip-sub' }, '템플릿의 [대괄호] 부분은 ', h('kbd', null, 'Tab'), ' 키로 차례로 이동하며 바로 덮어쓸 수 있어요.'),
    h('button', { class: 'btn ghost small', onclick: () => { S.tipDismissed = true; els.tip.hidden = true; } }, '알겠어요'));
  ed = h('div', { id: 'doc', class: 'page', contenteditable: 'true', spellcheck: 'false', role: 'textbox', 'aria-multiline': 'true', 'aria-label': '문서 본문', autocapitalize: 'off', autocorrect: 'off' });
  els.scroller = h('div', { class: 'scroller' }, els.tip, ed);
  els.outline = h('aside', { class: 'outline', 'aria-label': '목차' });
  els.counts = h('span', { class: 'counts' });
  els.exportBtn = h('button', { class: 'btn primary export-btn', type: 'button', onclick: openExport }, icon('export'), h('span', { class: 'lbl' }, '내보내기'));
  const back = h('button', { class: 'icon-btn back', 'aria-label': '문서 목록으로', title: '문서 목록', onclick: goHome }, icon('back'), h('span', { class: 'back-label' }, '목록'));
  $app.replaceChildren(h('div', { class: 'editor' },
    h('header', { class: 'topbar' }, back, els.title, els.status, els.exportBtn),
    els.toolbar, els.ctx, els.find,
    h('div', { class: 'workspace' }, els.scroller, els.outline),
    h('footer', { class: 'statusbar' }, els.counts, h('span', { class: 'privacy' }, '이 기기에만 저장돼요'))));
  bindEditor();
}

function bindEditor() {
  document.execCommand('defaultParagraphSeparator', false, 'p');
  document.execCommand('styleWithCSS', false, false);
  ed.addEventListener('input', onInput);
  ed.addEventListener('keydown', onKeyDown);
  ed.addEventListener('paste', onPaste);
  ed.addEventListener('click', onEditorClick);
  ed.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
  ed.addEventListener('drop', onDrop);
  ed.addEventListener('blur', () => { if (S.saveState === 'dirty') debouncedSave.flush(); });
}

async function openDocument(id, { fresh } = {}) {
  let doc;
  try { doc = await call('store.get', { id }); } catch (e) { toast(messageOf(e)); return; }
  if (!doc) { toast('문서를 찾지 못했어요'); renderHome(); return; }
  S.view = 'editor';
  document.body.className = 'view-editor';
  savedRange = null; S.position = null;
  buildEditor();
  S.doc = { id: doc.id, title: doc.title, createdAt: doc.createdAt };
  try { S.versions = await call('versions.get', { id }); } catch { S.versions = []; }
  S.titleTouched = !(fresh === 'blank' || doc.title === DEFAULT_TITLE);
  els.title.value = doc.title || DEFAULT_TITLE;
  setContent(doc.html);
  S.lastHtml = normalizeHtml(ed.innerHTML);
  setSaveState('saved', doc.updatedAt);
  S.findOpen = false; S.outlineOpen = isWide();
  applyPanels();
  updateCounts(); updateToolbarState(); refreshPlaceholders();
  els.tip.hidden = S.tipDismissed || !(fresh || countText(ed.textContent).chars < 10);
  els.scroller.scrollTop = 0;
  if (fresh === 'blank') ed.focus();
  else if (!fresh) await restorePosition(id);
  els.scroller.addEventListener('scroll', rememberPosition, { passive: true });
}

// ---- where the user left off: first visible block + caret, restored when the document is opened again
function currentPosition() {
  const top = els.scroller.getBoundingClientRect().top;
  const blocks = [...ed.children];
  const i = blocks.findIndex((b) => b.getBoundingClientRect().bottom > top);
  const block = els.scroller.scrollTop < 4 ? 0 : Math.max(i, 0);
  const offset = els.scroller.scrollTop < 4 || i < 0 ? 0 : top - blocks[i].getBoundingClientRect().top;
  const sel = window.getSelection();
  let caret = -1;
  if (sel && sel.rangeCount && ed.contains(sel.focusNode)) {
    const r = document.createRange();
    r.selectNodeContents(ed); r.setEnd(sel.focusNode, sel.focusOffset);
    caret = r.toString().length;
  } else if (S.position) caret = S.position.caret;
  return { block, offset, caret };
}

function savePosition() {
  rememberPosition.cancel();
  if (!S.doc || S.view !== 'editor') return Promise.resolve();
  const p = currentPosition();
  if (S.position && ['block', 'offset', 'caret'].every((k) => Math.round(S.position[k]) === Math.round(p[k]))) return Promise.resolve();
  S.position = p;
  return call('position.put', { id: S.doc.id, position: p }).catch(() => {}); // only a convenience: never bother the user
}
const rememberPosition = debounce(() => { savePosition(); }, 700);
document.addEventListener('selectionchange', () => { if (S.doc && S.view === 'editor') rememberPosition(); });

async function restorePosition(id) {
  let p = null;
  try { p = await call('position.get', { id }); } catch { /* start at the top */ }
  if (!p || !S.doc || S.doc.id !== id) return;
  S.position = p;
  if (p.caret >= 0) {
    const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
    let left = p.caret; let n = walker.nextNode();
    while (n && left > n.length) { left -= n.length; n = walker.nextNode(); }
    if (n && !n.parentElement.closest('nav.toc')) {
      savedRange = document.createRange(); savedRange.setStart(n, left); savedRange.collapse(true);
      // on iPhone focusing would pop up the keyboard over the text: the next tap or tool uses the saved caret instead
      if (S.info.platform !== 'ios') { ed.focus({ preventScroll: true }); restoreSelection(); }
    }
  }
  const el = ed.children[Math.min(p.block, ed.children.length - 1)];
  if (!el || (!p.block && !p.offset)) return;
  const jump = () => { els.scroller.scrollTop += el.getBoundingClientRect().top - els.scroller.getBoundingClientRect().top + Math.min(p.offset, el.offsetHeight); };
  jump();
  // pictures above get their height only once decoded
  const pics = [...ed.querySelectorAll('img')].filter((im) => !im.complete);
  if (pics.length) { await Promise.all(pics.map((im) => im.decode().catch(() => {}))); if (S.doc && S.doc.id === id) jump(); }
}

function setContent(html) {
  ed.innerHTML = html && html.trim() ? html : '<p><br></p>';
  lastTocSig = '';
  refreshToc(true);
}

async function goHome() {
  if (S.busy) return;
  await savePosition();
  try { await saveNow({ snapshot: true }); } catch { /* a failed save was already reported */ }
  S.doc = null; S.versions = [];
  setHighlight('sd-find', []); setHighlight('sd-find-current', []); setHighlight('sd-ph', []);
  renderHome();
}

// --------------------------------------------------------------------------------------------------------- saving
function setSaveState(state, when) {
  S.saveState = state;
  if (when) S.lastSaved = when;
  if (!els.status) return;
  const text = { saved: `저장됨 ${S.lastSaved ? new Date(S.lastSaved).toTimeString().slice(0, 5) : ''}`.trim(), dirty: '수정 중…', saving: '저장 중…', error: '저장 실패 · 다시 시도해요' }[state];
  els.status.textContent = state === 'saved' ? `✓ ${text}` : text;
  els.status.className = `save-status ${state}`;
}

function markDirty() { setSaveState('dirty'); debouncedSave(); }

const debouncedSave = debounce(() => { saveNow().catch(() => {}); }, 900);

function currentHtml() {
  refreshToc();
  return normalizeHtml(ed.innerHTML);
}

async function saveNow({ snapshot = false, label = '', kind = 'auto' } = {}) {
  if (!S.doc) return;
  debouncedSave.cancel();
  const html = currentHtml();
  const title = (els.title.value || '').trim() || DEFAULT_TITLE;
  const unchanged = html === S.lastHtml && title === S.doc.title;
  if (!unchanged || snapshot) {
    setSaveState('saving');
    try {
      if (!unchanged) { await call('store.put', { id: S.doc.id, title, html, createdAt: S.doc.createdAt }); S.lastHtml = html; S.doc.title = title; }
      const now = Date.now();
      if (snapshot || shouldAutoSnapshot(S.versions, html, now)) {
        const next = addVersion(S.versions, makeVersion({ html, title, kind, label, now }));
        if (next !== S.versions) { S.versions = next; await call('versions.put', { id: S.doc.id, versions: next }); }
      }
      setSaveState('saved', now);
    } catch (e) {
      setSaveState('error');
      toast(`저장하지 못했어요. ${messageOf(e, '저장 공간을 확인해 주세요.')}`, { kind: 'error', ms: 4000 });
      debounce(() => saveNow().catch(() => {}), 4000)();
      throw e;
    }
  } else setSaveState('saved', S.lastSaved || Date.now());
}

window.addEventListener('pagehide', () => { savePosition(); if (S.doc && S.saveState !== 'saved') saveNow().catch(() => {}); });
document.addEventListener('visibilitychange', () => { if (document.hidden) savePosition(); if (document.hidden && S.doc && S.saveState !== 'saved') saveNow().catch(() => {}); });

// --------------------------------------------------------------------------------------------------------- editing helpers
function rememberSelection() {
  const sel = window.getSelection();
  if (sel && sel.rangeCount && ed && ed.contains(sel.anchorNode)) savedRange = sel.getRangeAt(0).cloneRange();
}
function restoreSelection() {
  if (!savedRange) return;
  const sel = window.getSelection();
  sel.removeAllRanges(); sel.addRange(savedRange);
}
function focusEditor() { if (document.activeElement !== ed) { ed.focus({ preventScroll: true }); restoreSelection(); } }

function exec(cmd, value) {
  focusEditor();
  try { document.execCommand(cmd, false, value); } catch { /* unsupported command */ }
  updateToolbarState();
}

function insertHtml(html) { focusEditor(); document.execCommand('insertHTML', false, html); }

const BLOCK_NAMES = { P: '본문', DIV: '본문', H1: '제목 1', H2: '제목 2', H3: '제목 3', BLOCKQUOTE: '인용', PRE: '코드' };
function currentBlock() {
  const sel = window.getSelection();
  let n = sel && sel.anchorNode;
  if (n && n.nodeType === 3) n = n.parentElement;
  while (n && n !== ed) { if (/^(H1|H2|H3|BLOCKQUOTE|PRE|P|DIV|LI)$/.test(n.tagName)) return n; n = n.parentElement; }
  return null;
}
const inside = (sel) => { const s = window.getSelection(); let n = s && s.anchorNode; if (n && n.nodeType === 3) n = n.parentElement; return n && ed.contains(n) ? n.closest(sel) : null; };

function setStyle(kind) {
  focusEditor();
  const bq = inside('blockquote');
  if (kind === 'p') {
    let guard = 0;
    while (inside('blockquote') && guard++ < 4) document.execCommand('outdent');
    document.execCommand('formatBlock', false, 'p');
  } else if (kind === 'blockquote') document.execCommand('formatBlock', false, bq ? 'p' : 'blockquote');
  else {
    const cur = currentBlock();
    document.execCommand('formatBlock', false, cur && cur.tagName === kind.toUpperCase() ? 'p' : kind);
  }
  updateToolbarState();
}

function openStyleMenu(anchor) {
  const cur = currentBlock();
  const tag = cur ? (cur.tagName === 'LI' ? 'P' : cur.tagName) : 'P';
  openMenu(anchor, [
    { label: '본문', onClick: () => setStyle('p'), active: tag === 'P' || tag === 'DIV', className: 's-body' },
    { label: '제목 1', onClick: () => setStyle('h1'), active: tag === 'H1', className: 's-h1' },
    { label: '제목 2', onClick: () => setStyle('h2'), active: tag === 'H2', className: 's-h2' },
    { label: '제목 3', onClick: () => setStyle('h3'), active: tag === 'H3', className: 's-h3' },
    { label: '인용', onClick: () => setStyle('blockquote'), active: tag === 'BLOCKQUOTE', className: 's-quote' },
  ]);
}

function updateToolbarState() {
  if (!els.toolbar || S.view !== 'editor') return;
  const q = (c) => { try { return document.queryCommandState(c); } catch { return false; } };
  const set = (id, on) => { const b = document.getElementById(id); if (b) { b.classList.toggle('on', !!on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); } };
  const focused = ed.contains(window.getSelection().anchorNode);
  set('b-bold', focused && q('bold')); set('b-italic', focused && q('italic')); set('b-underline', focused && q('underline'));
  set('b-ul', focused && q('insertUnorderedList')); set('b-ol', focused && q('insertOrderedList'));
  const c = focused && q('justifyCenter'); const r = focused && q('justifyRight');
  set('b-center', c); set('b-right', r); set('b-left', focused && !c && !r);
  const cur = focused ? currentBlock() : null;
  els.styleName.textContent = cur ? (cur.tagName === 'LI' ? '목록' : BLOCK_NAMES[cur.tagName] || '본문') : '본문';
  updateContextBar();
}

// --------------------------------------------------------------------------------------------------------- context bar (table / link / image)
function cbtn(label, onClick, danger = false) {
  return h('button', { class: `btn small ${danger ? 'danger' : 'secondary'}`, type: 'button', onmousedown: (e) => e.preventDefault(), onclick: onClick }, label);
}
function updateContextBar() {
  if (!els.ctx) return;
  let kind = ''; let nodes = [];
  if (selectedImg && ed.contains(selectedImg)) {
    kind = 'image';
    nodes = [h('span', { class: 'ctx-label' }, '사진'), cbtn('작게', () => resizeImage(30)), cbtn('중간', () => resizeImage(60)), cbtn('크게', () => resizeImage(100)), cbtn('삭제', deleteImage, true)];
  } else if (inside('td, th')) {
    kind = 'table';
    nodes = [h('span', { class: 'ctx-label' }, '표'), cbtn('위에 행', () => tableOp('rowAbove')), cbtn('아래에 행', () => tableOp('rowBelow')), cbtn('왼쪽 열', () => tableOp('colLeft')), cbtn('오른쪽 열', () => tableOp('colRight')),
      cbtn('행 삭제', () => tableOp('delRow'), true), cbtn('열 삭제', () => tableOp('delCol'), true), cbtn('표 삭제', () => tableOp('delTable'), true)];
  } else if (inside('a')) {
    const a = inside('a');
    kind = 'link';
    nodes = [h('span', { class: 'ctx-label' }, '링크'), h('span', { class: 'ctx-url' }, a.getAttribute('href') || ''), cbtn('열기', () => openLink(a)), cbtn('고치기', openLinkSheet), cbtn('링크 해제', () => { exec('unlink'); }, true)];
  }
  if (els.ctx.dataset.kind === kind && kind !== 'link') return;
  els.ctx.dataset.kind = kind;
  els.ctx.hidden = !kind;
  els.ctx.replaceChildren(...nodes);
}

async function openLink(a) {
  const href = a.getAttribute('href') || '';
  if (/^(https?:|mailto:|tel:)/i.test(href)) { try { await call('link.open', { url: href }); } catch (e) { toast(messageOf(e)); } }
}

function onEditorClick(e) {
  const t = e.target;
  if (t.tagName === 'IMG') { selectImage(t); return; }
  if (selectedImg) { selectedImg.classList.remove('sd-selected'); selectedImg = null; updateContextBar(); }
  const toc = t.closest && t.closest('nav.toc a');
  if (toc) {
    e.preventDefault();
    const target = ed.querySelector(`[id="${toc.getAttribute('href').slice(1)}"]`);
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  const link = t.closest && t.closest('a');
  if (link && (e.metaKey || e.ctrlKey)) { e.preventDefault(); openLink(link); }
}

function selectImage(img) {
  if (selectedImg) selectedImg.classList.remove('sd-selected');
  selectedImg = img; img.classList.add('sd-selected');
  const r = document.createRange(); r.selectNode(img);
  const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
  els.ctx.dataset.kind = ''; updateContextBar();
}
function resizeImage(pct) {
  if (!selectedImg) return;
  if (pct >= 100) { selectedImg.removeAttribute('data-w'); selectedImg.style.width = ''; } else { selectedImg.setAttribute('data-w', String(pct)); selectedImg.style.width = `${pct}%`; }
  markDirty();
}
function deleteImage() {
  if (!selectedImg) return;
  const p = selectedImg.parentElement;
  selectedImg.remove(); selectedImg = null;
  if (p && p !== ed && !p.textContent.trim() && !p.querySelector('img')) p.innerHTML = '<br>';
  els.ctx.dataset.kind = ''; updateContextBar(); markDirty();
}

// --------------------------------------------------------------------------------------------------------- input / keys / paste
const onInput = () => {
  if (!ed.firstChild) ed.innerHTML = '<p><br></p>';
  markDirty();
  if (!els.tip.hidden && countText(ed.textContent).chars > 20) els.tip.hidden = true;
  if (!S.titleTouched) autoTitle();
  debouncedCounts(); debouncedToc(); debouncedPlaceholders();
  if (S.findOpen) debouncedFind();
};
const debouncedCounts = debounce(() => updateCounts(), 250);
const debouncedToc = debounce(() => refreshToc(), 700);
const debouncedPlaceholders = debounce(() => refreshPlaceholders(), 400);

function autoTitle() {
  const first = ed.querySelector('h1, h2, h3') || ed.querySelector('p, li');
  const t = titleFromText(first ? first.textContent : '');
  if (t && t !== DEFAULT_TITLE && !/\[/.test(t)) els.title.value = t;
}

function onKeyDown(e) {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && !e.shiftKey && !e.altKey) {
    const k = e.key.toLowerCase();
    if (k === 's') { e.preventDefault(); saveNow({ snapshot: true, kind: 'manual', label: '직접 저장' }).then(() => toast('저장했어요 · 자동으로도 계속 저장돼요')).catch(() => {}); return; }
    if (k === 'f' || k === 'h') { e.preventDefault(); toggleFind(true, k === 'h'); return; }
    if (k === 'k') { e.preventDefault(); openLinkSheet(); return; }
  }
  if (mod && e.altKey && /^[0-3]$/.test(e.key)) { e.preventDefault(); setStyle(e.key === '0' ? 'p' : `h${e.key}`); return; }
  if (e.key === 'Tab') {
    e.preventDefault();
    const cell = inside('td, th');
    if (cell) { moveInTable(cell, e.shiftKey ? -1 : 1); return; }
    if (inside('li')) { exec(e.shiftKey ? 'outdent' : 'indent'); return; }
    if (!e.shiftKey && jumpToPlaceholder()) return;
    if (!e.shiftKey) document.execCommand('insertText', false, '\u00a0\u00a0\u00a0\u00a0');
  }
}

function jumpToPlaceholder() {
  const { text, segs } = collectText(ed);
  const sel = window.getSelection();
  let from = 0;
  if (sel.rangeCount) {
    const r = sel.getRangeAt(0);
    const seg = segs.find((s) => s.node === r.endContainer);
    if (seg) from = seg.from + r.endOffset;
  }
  PLACEHOLDER_RE.lastIndex = 0;
  let m; let first = null; let found = null;
  while ((m = PLACEHOLDER_RE.exec(text))) {
    if (!first) first = m;
    if (m.index >= from && !(m.index < from && from < m.index + m[0].length)) { found = m; break; }
  }
  found = found || first;
  if (!found) return false;
  const range = rangeFor(segs, found.index, found.index + found[0].length);
  if (!range) return false;
  sel.removeAllRanges(); sel.addRange(range);
  const rect = range.getBoundingClientRect(); const box = els.scroller.getBoundingClientRect();
  if (rect.top < box.top + 40 || rect.bottom > box.bottom - 40) els.scroller.scrollTop += rect.top - box.top - box.height / 3;
  return true;
}

function onPaste(e) {
  const dt = e.clipboardData;
  if (!dt) return;
  const imgFile = [...dt.files].find((f) => f.type.startsWith('image/'));
  if (imgFile) { e.preventDefault(); fileToDataUri(imgFile).then(addImage).catch((err) => toast(messageOf(err))); return; }
  e.preventDefault();
  const html = dt.getData('text/html');
  if (html) {
    const clean = normalizeHtml(html).replace(/ id="sd-h-\d+"/g, '').replace(/<nav class="toc"[\s\S]*?<\/nav>/g, '');
    insertHtml(clean === '<p><br></p>' ? '' : clean.replace(/^<p>([\s\S]*)<\/p>$/, (m, inner) => (inner.includes('</p>') || inner.includes('<p') ? m : inner)));
    return;
  }
  const text = dt.getData('text/plain');
  if (text) {
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    if (lines.length === 1) document.execCommand('insertText', false, text);
    else insertHtml(lines.map((l) => `<p>${l ? l.replace(/&/g, '&amp;').replace(/</g, '&lt;') : '<br>'}</p>`).join(''));
  }
}

async function onDrop(e) {
  const files = e.dataTransfer && [...e.dataTransfer.files];
  if (!files || !files.length) return;
  e.preventDefault();
  const f = files[0];
  if (f.type.startsWith('image/')) { try { await addImage(await fileToDataUri(f)); } catch (err) { toast(messageOf(err)); } return; }
  await importDroppedFile(f);
}

async function importDroppedFile(f) {
  try {
    const buf = new Uint8Array(await f.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    const res = await call('file.importBytes', { name: f.name, base64: btoa(bin) });
    if (S.doc) await saveNow({ snapshot: true }).catch(() => {});
    await createFromImport(res);
  } catch (err) { await messageSheet({ title: '불러오지 못했어요', message: messageOf(err) }); }
}
// dropping a file anywhere on the window (also on the home screen) opens it
window.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
window.addEventListener('drop', (e) => {
  if (e.defaultPrevented || !e.dataTransfer || !e.dataTransfer.files.length) return;
  e.preventDefault();
  importDroppedFile(e.dataTransfer.files[0]);
});

// --------------------------------------------------------------------------------------------------------- images
function fileToDataUri(file) {
  return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(new Error('사진을 읽지 못했어요.')); r.readAsDataURL(file); });
}

/** Scales big photos down (max 1600 px) and flattens anything that is not PNG/JPEG to JPEG, so DOCX/PDF export always works. */
async function normalizeImage(dataUri) {
  const img = new Image();
  img.src = dataUri;
  try { await img.decode(); } catch { throw new Error('이 사진 형식은 사용할 수 없어요. JPEG나 PNG 사진을 골라 주세요.'); }
  const max = 1600;
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const mime = /^data:(image\/[a-z+.-]+)/i.exec(dataUri)?.[1]?.toLowerCase() || '';
  if (scale === 1 && (mime === 'image/jpeg' || mime === 'image/png') && dataUri.length < 900000) return { src: dataUri, w: img.naturalWidth, h: img.naturalHeight };
  const w = Math.max(1, Math.round(img.naturalWidth * scale)); const hh = Math.max(1, Math.round(img.naturalHeight * scale));
  const c = document.createElement('canvas'); c.width = w; c.height = hh;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, hh); ctx.drawImage(img, 0, 0, w, hh);
  let out = mime === 'image/png' ? c.toDataURL('image/png') : '';
  if (!out || out.length > 900000) out = c.toDataURL('image/jpeg', 0.86);
  return { src: out, w, h: hh };
}

async function addImage(dataUri) {
  const { src } = await normalizeImage(dataUri);
  insertHtml(`<p><img src="${src}" alt=""></p>`);
  const imgs = [...ed.querySelectorAll('img')]; const last = imgs.find((i) => i.src === src) || imgs[imgs.length - 1];
  if (last) { if (!last.parentElement.nextElementSibling) last.parentElement.insertAdjacentHTML('afterend', '<p><br></p>'); selectImage(last); }
  markDirty();
}

async function insertPhoto() {
  rememberSelection();
  try {
    const uri = await call('image.pick');
    if (uri) await addImage(typeof uri === 'string' ? uri : uri.dataUri);
  } catch (e) { toast(messageOf(e, '사진을 가져오지 못했어요.')); }
}

// --------------------------------------------------------------------------------------------------------- links
function normalizeUrl(raw) {
  let u = (raw || '').trim();
  if (!u) return '';
  if (/^(https?:|mailto:|tel:)/i.test(u)) return u;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u)) return `mailto:${u}`;
  if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return '';
  if (/^[^\s/]+\.[^\s/]{2,}/.test(u) || /^localhost/.test(u)) return `https://${u}`;
  return '';
}

function openLinkSheet() {
  rememberSelection();
  const existing = inside('a');
  const sel = window.getSelection();
  const hasSel = sel.rangeCount && !sel.getRangeAt(0).collapsed;
  const textIn = h('input', { type: 'text', class: 'field', placeholder: '예) 홈페이지', value: existing ? existing.textContent : '' });
  const urlIn = h('input', { type: 'url', class: 'field', placeholder: 'https://', value: existing ? existing.getAttribute('href') || '' : '', inputmode: 'url', autocapitalize: 'off', autocorrect: 'off' });
  const err = h('div', { class: 'field-error', role: 'alert' });
  const apply = (close) => {
    const url = normalizeUrl(urlIn.value);
    if (!url) { err.textContent = '주소를 확인해 주세요. 예) https://example.com'; urlIn.focus(); return; }
    close();
    setTimeout(() => {
      focusEditor();
      if (existing && ed.contains(existing)) { const r = document.createRange(); r.selectNodeContents(existing); const s = window.getSelection(); s.removeAllRanges(); s.addRange(r); document.execCommand('createLink', false, url); }
      else if (hasSel) document.execCommand('createLink', false, url);
      else { const label = (textIn.value || '').trim() || url; insertHtml(`<a href="${url.replace(/"/g, '&quot;')}">${label.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</a>&nbsp;`); }
      markDirty();
    }, 20);
  };
  const body = h('div', { class: 'form' },
    !hasSel && !existing && h('label', null, h('span', null, '표시할 글자'), textIn),
    h('label', null, h('span', null, '링크 주소'), urlIn), err);
  urlIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); sheet.el.querySelector('.btn.primary').click(); } });
  const sheet = openSheet({ title: existing ? '링크 고치기' : '링크 넣기', body, actions: [{ label: '취소', kind: 'secondary', onClick: (c) => c() }, { label: existing ? '바꾸기' : '넣기', kind: 'primary', onClick: apply }] });
}

// --------------------------------------------------------------------------------------------------------- tables
function openTableSheet() {
  rememberSelection();
  let rows = 3; let cols = 3; let header = true;
  const view = h('div', { class: 'table-pick' });
  const stepper = (label, get, set, min, max) => {
    const val = h('output', { class: 'step-val' }, String(get()));
    const upd = (d) => { set(Math.max(min, Math.min(max, get() + d))); val.textContent = String(get()); renderPreview(); };
    return h('div', { class: 'stepper' }, h('span', null, label), h('button', { class: 'icon-btn', type: 'button', 'aria-label': `${label} 줄이기`, onclick: () => upd(-1) }, '−'), val, h('button', { class: 'icon-btn', type: 'button', 'aria-label': `${label} 늘리기`, onclick: () => upd(1) }, '+'));
  };
  const renderPreview = () => {
    view.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    view.replaceChildren(...Array.from({ length: rows * cols }, (_, i) => h('span', { class: `cell${header && i < cols ? ' head' : ''}` })));
  };
  const hdr = h('input', { type: 'checkbox', checked: true, onchange: (e) => { header = e.target.checked; renderPreview(); } });
  renderPreview();
  openSheet({
    title: '표 넣기',
    body: h('div', { class: 'form' }, stepper('행', () => rows, (v) => { rows = v; }, 1, 30), stepper('열', () => cols, (v) => { cols = v; }, 1, 8), h('label', { class: 'check' }, hdr, h('span', null, '첫 줄을 제목 줄로')), view),
    actions: [{ label: '취소', kind: 'secondary', onClick: (c) => c() }, { label: '표 넣기', kind: 'primary', onClick: (c) => {
      c();
      setTimeout(() => {
        const td = (tag) => `<${tag}><br></${tag}>`;
        const html = `<table><tbody>${Array.from({ length: rows }, (_, r) => `<tr>${Array.from({ length: cols }, () => td(header && r === 0 ? 'th' : 'td')).join('')}</tr>`).join('')}</tbody></table>`;
        focusEditor(); insertHtml(html);
        const tables = [...ed.querySelectorAll('table')];
        const t = tables.find((x) => !x.dataset.seen && x.rows.length === rows && x.rows[0].cells.length === cols) || tables[tables.length - 1];
        if (t) { if (!t.nextElementSibling) t.insertAdjacentHTML('afterend', '<p><br></p>'); placeCaret(t.rows[0].cells[0]); }
        markDirty();
      }, 20);
    } }],
  });
}

function placeCaret(el, atEnd = false) {
  const r = document.createRange(); r.selectNodeContents(el); r.collapse(!atEnd);
  const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
}

function moveInTable(cell, dir) {
  const table = cell.closest('table'); const cells = [...table.querySelectorAll('th, td')];
  const i = cells.indexOf(cell) + dir;
  if (i >= 0 && i < cells.length) { placeCaret(cells[i]); return; }
  if (dir > 0) tableOp('rowBelow', 0);
}

/** Rebuilds the table's HTML and swaps it in with insertHTML so the browser's undo still works. */
function tableOp(op, forceCol) {
  const cell = inside('td, th'); if (!cell) return;
  const table = cell.closest('table');
  const tables = [...ed.querySelectorAll('table')]; const ti = tables.indexOf(table);
  const r = cell.parentElement.rowIndex; const c = cell.cellIndex;
  const clone = table.cloneNode(true);
  const rowsEl = [...clone.rows];
  const newCell = (tag) => { const x = document.createElement(tag); x.innerHTML = '<br>'; return x; };
  const makeRow = (tag) => { const tr = document.createElement('tr'); for (let i = 0; i < rowsEl[0].cells.length; i++) tr.append(newCell(tag)); return tr; };
  let target = [r, c];
  if (op === 'rowAbove') { const tr = makeRow('td'); rowsEl[r].before(tr); target = [r, c]; }
  else if (op === 'rowBelow') { const tr = makeRow('td'); rowsEl[r].after(tr); target = [r + 1, forceCol ?? c]; }
  else if (op === 'colLeft' || op === 'colRight') {
    const at = op === 'colLeft' ? c : c + 1;
    rowsEl.forEach((tr) => { const ref = tr.cells[at] || null; const tag = tr.cells[0] && tr.cells[0].tagName === 'TH' && tr === rowsEl[0] ? 'th' : 'td'; tr.insertBefore(newCell(tag), ref); });
    target = [r, at];
  } else if (op === 'delRow') {
    if (rowsEl.length <= 1) return tableOp('delTable');
    rowsEl[r].remove(); target = [Math.min(r, rowsEl.length - 2), c];
  } else if (op === 'delCol') {
    if (rowsEl[0].cells.length <= 1) return tableOp('delTable');
    rowsEl.forEach((tr) => tr.cells[c] && tr.cells[c].remove()); target = [r, Math.min(c, rowsEl[0].cells.length - 2)];
  } else if (op === 'delTable') {
    const range = document.createRange(); range.selectNode(table);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(range);
    document.execCommand('insertHTML', false, '<p><br></p>');
    els.ctx.dataset.kind = ''; updateContextBar(); markDirty();
    return;
  }
  const range = document.createRange(); range.selectNode(table);
  const s = window.getSelection(); s.removeAllRanges(); s.addRange(range);
  document.execCommand('insertHTML', false, clone.outerHTML);
  const t = [...ed.querySelectorAll('table')][ti];
  if (t && t.rows[target[0]] && t.rows[target[0]].cells[target[1]]) placeCaret(t.rows[target[0]].cells[target[1]]);
  els.ctx.dataset.kind = ''; updateContextBar(); markDirty();
}

// --------------------------------------------------------------------------------------------------------- outline / TOC
function refreshToc(force = false) {
  if (!ed) return;
  const heads = [...ed.querySelectorAll('h1, h2, h3')];
  heads.forEach((hd, i) => { hd.id = `sd-h-${i}`; });
  const entries = heads.map((hd, i) => ({ level: Number(hd.tagName[1]), text: hd.textContent.trim(), index: i }));
  const sig = JSON.stringify(entries);
  if (sig === lastTocSig && !force) return;
  lastTocSig = sig;
  const holder = document.createElement('div'); holder.innerHTML = tocHtml(entries);
  ed.querySelectorAll('nav.toc').forEach((n) => { n.innerHTML = holder.firstChild.innerHTML; });
  renderOutline(entries);
}

function renderOutline(entries) {
  if (!els.outline) return;
  const hasToc = !!ed.querySelector('nav.toc');
  els.outline.replaceChildren(
    h('div', { class: 'outline-head' }, h('h2', null, '목차'), h('button', { class: 'icon-btn', 'aria-label': '목차 닫기', onclick: () => toggleOutline(false) }, icon('close'))),
    entries.length ? h('ol', { class: 'outline-list' }, entries.map((e) => h('li', { class: `lv${e.level}` },
      h('button', { onclick: () => { const t = ed.querySelector(`[id="sd-h-${e.index}"]`); if (t) { t.scrollIntoView({ behavior: 'smooth', block: 'start' }); if (!isWide()) toggleOutline(false); } } }, e.text || '(제목 없음)'))))
      : h('p', { class: 'outline-empty' }, '“제목 1·2·3” 스타일을 쓴 글이 여기에 모여요. 글 제목을 정하면 목차가 자동으로 만들어져요.'),
    h('div', { class: 'outline-actions' },
      h('button', { class: 'btn secondary small', onclick: insertToc }, hasToc ? '문서 안 목차 새로고침' : '문서에 목차 넣기'),
      hasToc && h('button', { class: 'btn danger small', onclick: removeToc }, '문서 안 목차 지우기')));
}

function insertToc() {
  if (ed.querySelector('nav.toc')) { refreshToc(true); ed.querySelector('nav.toc').scrollIntoView({ behavior: 'smooth', block: 'center' }); toast('목차를 새로 만들었어요'); return; }
  const heads = [...ed.querySelectorAll('h1, h2, h3')];
  if (!heads.length) { toast('먼저 “제목 1·2·3” 스타일로 제목을 만들어 주세요', { ms: 3600 }); return; }
  const entries = heads.map((hd, i) => ({ level: Number(hd.tagName[1]), text: hd.textContent.trim(), index: i }));
  const nav = tocHtml(entries);
  const first = ed.firstElementChild;
  // after the opening title when the document starts with one, otherwise at the caret
  if (first && /^H[1-3]$/.test(first.tagName)) { first.insertAdjacentHTML('afterend', nav); markDirty(); }
  else { insertHtml(`${nav}<p><br></p>`); }
  lastTocSig = ''; refreshToc(true); markDirty();
  toast('목차를 넣었어요. 제목을 고치면 자동으로 바뀌어요');
}
function removeToc() { ed.querySelectorAll('nav.toc').forEach((n) => n.remove()); lastTocSig = ''; refreshToc(true); markDirty(); }

function toggleOutline(force) {
  S.outlineOpen = force === undefined ? !S.outlineOpen : force;
  applyPanels();
}
function applyPanels() {
  document.body.classList.toggle('outline-open', S.outlineOpen);
  document.body.classList.toggle('find-open', S.findOpen);
  const b = document.getElementById('b-toc'); if (b) { b.classList.toggle('on', S.outlineOpen); b.setAttribute('aria-pressed', String(S.outlineOpen)); }
  if (els.find) els.find.hidden = !S.findOpen;
}

// --------------------------------------------------------------------------------------------------------- counts
function updateCounts() {
  if (!els.counts || !ed) return;
  const { text } = collectText(ed);
  const c = countText(text);
  const sel = window.getSelection();
  const selText = sel && sel.rangeCount && !sel.isCollapsed && ed.contains(sel.anchorNode) ? sel.toString() : '';
  const sc = selText ? countText(selText) : null;
  els.counts.textContent = `글자 ${c.chars.toLocaleString('ko-KR')}자 (공백 제외 ${c.charsNoSpace.toLocaleString('ko-KR')}) · 단어 ${c.words.toLocaleString('ko-KR')}개${sc ? ` · 선택 ${sc.chars.toLocaleString('ko-KR')}자 / ${sc.words.toLocaleString('ko-KR')}단어` : ''}`;
}
document.addEventListener('selectionchange', () => { if (S.view === 'editor' && ed) { rememberSelection(); updateToolbarState(); debouncedCounts(); } });

function refreshPlaceholders() {
  if (!highlightsSupported() || !ed) return;
  const { text, segs } = collectText(ed);
  const ranges = [];
  PLACEHOLDER_RE.lastIndex = 0;
  let m;
  while ((m = PLACEHOLDER_RE.exec(text)) && ranges.length < 200) { const r = rangeFor(segs, m.index, m.index + m[0].length); if (r) ranges.push(r); }
  setHighlight('sd-ph', ranges);
}

// --------------------------------------------------------------------------------------------------------- find & replace
const F = { matches: [], index: -1, segs: [], ranges: [] };
function buildFindBar() {
  F.q = h('input', { type: 'search', class: 'field', placeholder: '찾을 말', 'aria-label': '찾을 말', autocapitalize: 'off', autocorrect: 'off',
    oninput: () => runFind(true), onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); stepFind(e.shiftKey ? -1 : 1); } else if (e.key === 'Escape') toggleFind(false); } });
  F.r = h('input', { type: 'text', class: 'field', placeholder: '바꿀 말', 'aria-label': '바꿀 말', autocapitalize: 'off', autocorrect: 'off', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); replaceCurrent(); } else if (e.key === 'Escape') toggleFind(false); } });
  F.count = h('span', { class: 'find-count', role: 'status' }, '');
  F.case = h('input', { type: 'checkbox', onchange: () => runFind(true) });
  F.word = h('input', { type: 'checkbox', onchange: () => runFind(true) });
  return h('div', { class: 'findbar', hidden: true },
    h('div', { class: 'find-row' }, F.q, F.count,
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': '이전 결과', title: '이전', onclick: () => stepFind(-1) }, icon('up')),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': '다음 결과', title: '다음', onclick: () => stepFind(1) }, icon('down')),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': '찾기 닫기', title: '닫기', onclick: () => toggleFind(false) }, icon('close'))),
    h('div', { class: 'find-row' }, F.r, h('button', { class: 'btn secondary small', type: 'button', onclick: replaceCurrent }, '바꾸기'), h('button', { class: 'btn secondary small', type: 'button', onclick: replaceEverything }, '모두 바꾸기')),
    h('div', { class: 'find-opts' }, h('label', { class: 'check' }, F.case, h('span', null, '대소문자 구분')), h('label', { class: 'check' }, F.word, h('span', null, '단어 단위로'))));
}

const debouncedFind = debounce(() => runFind(false), 300);

function toggleFind(open, focusReplace = false) {
  S.findOpen = open === undefined ? !S.findOpen : open;
  applyPanels();
  if (S.findOpen) {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && !sel.isCollapsed && ed.contains(sel.anchorNode) && sel.toString().length < 80 && !sel.toString().includes('\n')) F.q.value = sel.toString();
    (focusReplace ? F.r : F.q).focus(); F.q.select && !focusReplace && F.q.select();
    runFind(true);
  } else { setHighlight('sd-find', []); setHighlight('sd-find-current', []); F.matches = []; focusEditor(); }
}

function runFind(jump) {
  if (!ed) return;
  const { text, segs } = collectText(ed);
  F.segs = segs;
  F.matches = findAll(text, F.q.value, { matchCase: F.case.checked, wholeWord: F.word.checked });
  F.ranges = F.matches.map((m) => rangeFor(segs, m.index, m.index + m.length));
  if (jump || F.index >= F.matches.length) F.index = F.matches.length ? 0 : -1;
  paintFind(jump);
}

function paintFind(scroll) {
  setHighlight('sd-find', F.ranges.filter(Boolean));
  const cur = F.index >= 0 ? F.ranges[F.index] : null;
  setHighlight('sd-find-current', cur ? [cur] : []);
  F.count.textContent = !F.q.value ? '' : F.matches.length ? `${F.index + 1} / ${F.matches.length}` : '결과 없음';
  if (cur && scroll) {
    const rect = cur.getBoundingClientRect(); const box = els.scroller.getBoundingClientRect();
    if (rect.top < box.top + 20 || rect.bottom > box.bottom - 20) els.scroller.scrollTop += rect.top - box.top - box.height / 3;
  }
}
function stepFind(d) {
  if (!F.matches.length) { runFind(true); return; }
  F.index = (F.index + d + F.matches.length) % F.matches.length;
  paintFind(true);
}

function replaceRange(range, text) {
  ed.focus({ preventScroll: true });
  const s = window.getSelection(); s.removeAllRanges(); s.addRange(range);
  document.execCommand('insertText', false, text);
}
function replaceCurrent() {
  if (!F.matches.length) { runFind(true); return; }
  const r = F.ranges[F.index];
  if (!r) return;
  const keep = F.index;
  replaceRange(r, F.r.value);
  runFind(false);
  F.index = Math.min(keep, F.matches.length - 1);
  paintFind(true);
}
function replaceEverything() {
  if (!F.matches.length) { runFind(true); }
  const ranges = F.ranges.filter(Boolean);
  if (!ranges.length) { toast('바꿀 내용이 없어요'); return; }
  const n = ranges.length; const rep = F.r.value;
  for (let i = ranges.length - 1; i >= 0; i--) replaceRange(ranges[i], rep);
  runFind(true);
  toast(`${n}곳을 바꿨어요`);
}

// --------------------------------------------------------------------------------------------------------- export
function openExport() {
  rememberSelection();
  const ios = S.info.platform === 'ios';
  const cards = EXPORT_FORMATS.map((f) => h('button', { class: 'fmt-card', onclick: () => { sheet.close(); exportAs(f); } },
    h('span', { class: 'fmt-ext' }, `.${f.ext}`), h('span', { class: 'fmt-main' }, h('strong', null, f.label), h('small', null, f.hint))));
  const sheet = openSheet({
    title: '내보내기', wide: true,
    body: h('div', null,
      h('p', { class: 'sheet-text' }, '워터마크·광고·로그인 없이 그대로 저장돼요. 파일은 이 기기 안에서만 만들어져요.'),
      h('div', { class: 'fmt-list' }, cards),
      h('p', { class: 'hint' }, ios ? '만든 뒤 나오는 공유 창에서 “파일에 저장”이나 AirDrop·메일을 고르세요.' : '저장할 위치를 고르는 창이 열려요.')),
  });
}

async function exportAs(fmt) {
  if (S.busy) return;
  S.busy = true;
  const progress = openSheet({ title: `${fmt.label} 만드는 중…`, dismissable: false, body: h('div', { class: 'progress' }, h('div', { class: 'spinner' }), h('p', { class: 'sheet-text' }, fmt.id === 'pdf' ? '글꼴을 넣는 중이라 몇 초 걸릴 수 있어요.' : '잠시만 기다려 주세요.')) });
  try {
    await saveNow().catch(() => {});
    const html = currentHtml();
    const title = (els.title.value || '').trim() || DEFAULT_TITLE;
    await new Promise((r) => setTimeout(r, 30));
    const res = await call('file.export', { format: fmt.id, title, html });
    progress.close();
    if (res && res.saved === false) return;
    const actions = [{ label: '확인', kind: 'primary', onClick: (c) => c() }];
    if (res && res.path && S.info.canReveal) actions.unshift({ label: '폴더에서 보기', kind: 'secondary', onClick: async (c) => { c(); try { await call('file.reveal', { path: res.path }); } catch { /* ignore */ } } });
    if (S.info.platform === 'ios') toast(`${res.fileName} 파일을 만들었어요`);
    else openSheet({ title: '저장했어요', body: h('div', null, h('p', { class: 'sheet-text' }, h('strong', null, res.fileName), ` · ${formatSize(res.size || 0)}`), res.path && h('p', { class: 'hint path' }, res.path)), actions });
  } catch (e) {
    progress.close();
    await messageSheet({ title: `${fmt.label}로 저장하지 못했어요`, message: messageOf(e) });
  } finally { S.busy = false; }
}

// --------------------------------------------------------------------------------------------------------- version history
async function openHistory() {
  rememberSelection();
  try { await saveNow(); } catch { /* reported */ }
  let selected = 0;
  const list = h('ul', { class: 'ver-list' });
  const preview = h('div', { class: 'ver-preview page' });
  const info = h('div', { class: 'ver-info' });
  const restoreBtn = h('button', { class: 'btn primary', onclick: () => restoreVersion(S.versions[selected], sheet) }, '이 버전으로 되돌리기');
  const render = () => {
    list.replaceChildren(...S.versions.map((v, i) => h('li', null, h('button', { class: `ver-row${i === selected ? ' on' : ''}`, onclick: () => { selected = i; render(); } },
      h('span', { class: 'ver-time' }, formatWhen(v.t)), h('span', { class: 'ver-kind' }, kindLabel(v)), h('span', { class: 'ver-chg' }, changeLabel(S.versions, i))))));
    const v = S.versions[selected];
    preview.innerHTML = v ? v.html.replace(/<nav class="toc"[\s\S]*?<\/nav>/g, '') : '';
    info.textContent = v ? `${formatWhen(v.t)} · ${kindLabel(v)} · ${v.chars.toLocaleString('ko-KR')}자${selected === 0 ? ' (가장 최근)' : ''}` : '';
    restoreBtn.disabled = !v || (selected === 0 && v.html === S.lastHtml);
  };
  const saveBtn = h('button', { class: 'btn secondary', onclick: async () => {
    try {
      await saveNow({ snapshot: true, kind: 'manual', label: '직접 저장' });
      selected = 0; render(); toast('지금 상태를 기록해 뒀어요');
    } catch { /* reported */ }
  } }, '지금 상태 기록해 두기');
  const sheet = openSheet({
    title: '버전 기록', wide: true,
    body: h('div', { class: 'ver' },
      h('p', { class: 'sheet-text' }, '자동으로 쌓이는 기록이에요. 옛 버전을 눌러 미리 보고, 마음에 들면 되돌리세요. 되돌려도 지금 내용은 기록에 남아요.'),
      h('div', { class: 'ver-cols' }, list, h('div', { class: 'ver-right' }, info, preview)),
      h('div', { class: 'ver-actions' }, saveBtn, restoreBtn)),
  });
  render();
}

async function restoreVersion(v, sheet) {
  if (!v) return;
  const ok = await confirmSheet({ title: '이 버전으로 되돌릴까요?', message: `${formatWhen(v.t)} (${kindLabel(v)}) 상태로 바꿔요. 지금 내용은 “되돌리기 직전” 기록으로 남기 때문에 언제든 다시 돌아올 수 있어요.`, confirmLabel: '되돌리기' });
  if (!ok) return;
  try {
    await saveNow({ snapshot: true, kind: 'restore', label: '되돌리기 직전' });
    sheet.close();
    setContent(v.html);
    S.lastHtml = '';
    await saveNow();
    updateCounts(); refreshPlaceholders(); ed.focus();
    toast('되돌렸어요');
  } catch (e) { toast(messageOf(e)); }
}

// --------------------------------------------------------------------------------------------------------- boot
(async function boot() {
  try { S.info = (await call('app.info')) || S.info; } catch { /* keep defaults */ }
  document.documentElement.dataset.platform = S.info.platform;
  await renderHome();
  // test / automation hook (harmless in production)
  window.__sketchdoc = { state: S, openDocument, renderHome };
})();
