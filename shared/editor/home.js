// Everything outside the editor itself: the four tabs (홈 / 파일 / 검색 / 도구), the full-screen tool page and the
// "이어서 작업" page of one document. Same layout as the other Sketch apps.
import { EXPORT_FORMATS } from '../formats.js';
import { TEMPLATES } from '../templates.js';
import { DEFAULT_TITLE } from '../text.js';
import { messageOf } from './bridge.js';
import { messageSheet, openSheet, toast } from './ui.js';
import { formatWhen, h, icon } from './util.js';

const TABS = [
  { id: 'home', name: '홈', icon: '🏠' }, { id: 'files', name: '파일', icon: '📁' },
  { id: 'search', name: '검색', icon: '🔍' }, { id: 'tools', name: '도구', icon: '🧰' },
];
const CATEGORIES = [['create', '새 문서'], ['convert', '불러오기·변환'], ['doc', '문서 도구']];
const CONVERT = {
  docx: ['📘', 'Word로 변환', '한글·텍스트 파일을 Word 문서(.docx)로 바꿔요'],
  pdf: ['📕', 'PDF로 변환', '한글·Word 파일을 어디서나 똑같이 보이는 PDF로 바꿔요'],
  md: ['📑', 'Markdown으로 변환', '개발·메모 앱에서 쓰는 텍스트로 바꿔요'],
  html: ['🌐', '웹 페이지로 변환', '브라우저에서 바로 열리는 파일 하나로 만들어요'],
  txt: ['🔤', '글자만 뽑기', '서식을 빼고 글자만 텍스트 파일로 저장해요'],
};
const TOOLS = [
  ...TEMPLATES.map((t) => ({ id: `new-${t.id}`, cat: 'create', icon: t.icon, name: t.name, desc: t.desc, template: t })),
  { id: 'import', cat: 'convert', icon: '📂', name: '파일 불러오기', desc: '한글(HWP·HWPX), Word, TXT, Markdown 파일을 열어 고쳐요' },
  ...EXPORT_FORMATS.map((f) => ({ id: `to-${f.id}`, cat: 'convert', icon: CONVERT[f.id][0], name: CONVERT[f.id][1], desc: CONVERT[f.id][2], format: f })),
  { id: 'find', cat: 'doc', icon: '🔎', name: '찾기·바꾸기', desc: '문서에서 낱말을 찾아 한꺼번에 바꿔요', panel: 'find' },
  { id: 'toc', cat: 'doc', icon: '🗂️', name: '목차', desc: '제목을 모아 목차를 보고 문서에 넣어요', panel: 'toc' },
  { id: 'history', cat: 'doc', icon: '🕘', name: '버전 기록', desc: '예전 상태를 미리 보고 되돌려요', panel: 'history' },
];
const tool = (id) => TOOLS.find((t) => t.id === id);
const QUICK = [['new-blank', '새 문서'], ['import', '파일 열기'], ['new-report', '보고서'], ['new-minutes', '회의록'], ['to-pdf', 'PDF 변환'], ['to-docx', 'Word 변환']];

const titleOf = (d) => d.title || DEFAULT_TITLE;
const charsOf = (d) => `${(d.chars || 0).toLocaleString('ko-KR')}자`;

/** app: { root, state, call, openDocument, newFromTemplate, importFile, createFromImport, deleteDocument, exportFile, openPanel } */
export function createHome(app) {
  let tab = 'home';
  let category = 'create';
  let query = '';
  let visit = 0; // a slow load must not draw over a screen opened after it

  const loadDocs = async () => { try { return await app.call('store.list'); } catch (e) { toast(messageOf(e)); return []; } };
  const setView = (cls, ...children) => {
    app.state.view = 'home';
    document.body.className = `view-home ${cls}`;
    app.root.replaceChildren(...children);
    app.root.scrollTop = 0;
  };

  // ---- shared pieces
  const docRow = (d) => h('li', { class: 'file-row' },
    h('button', { class: 'doc-row', onclick: () => app.openDocument(d.id) },
      h('span', { class: 'thumb', 'aria-hidden': 'true' }, 'DOC'),
      h('span', { class: 'doc-main' }, h('span', { class: 'doc-title' }, titleOf(d)), h('span', { class: 'doc-meta' }, `${formatWhen(d.updatedAt)} · ${charsOf(d)}`))),
    h('button', { class: 'icon-btn more', 'aria-label': `${titleOf(d)} 더 보기`, title: '더 보기', onclick: () => docMenu(d) }, '⋯'));
  const docList = (docs) => h('ul', { class: 'doc-list' }, docs.map(docRow));
  const emptyDocs = () => h('div', { class: 'empty' }, h('strong', null, '아직 문서가 없어요'), h('span', null, '새 문서를 쓰거나 파일을 불러오면 여기에 모두 모여요.'));
  const toolCard = (t, onclick = () => openTool(t)) => h('button', { class: 'tool-card', 'data-tool': t.id, onclick },
    h('span', { class: 'tool-icon', 'aria-hidden': 'true' }, t.icon), h('span', { class: 'tool-name' }, t.name), h('span', { class: 'tool-desc' }, t.desc));
  const toolGrid = (tools, pick) => h('div', { class: 'tool-grid' }, tools.map((t) => toolCard(t, pick && (() => pick(t)))));

  function docMenu(d) {
    const item = (label, run, cls = '') => h('button', { class: `action ${cls}`, onclick: () => { sheet.close(); run(); } }, label);
    const sheet = openSheet({ title: titleOf(d), body: h('div', { class: 'action-list' },
      item('이어서 쓰기', () => app.openDocument(d.id)),
      item('저장 / 공유', () => shareSheet(d)),
      item('다른 작업 하기', () => showDocument(d)),
      item('삭제', () => app.deleteDocument(d), 'danger')) });
  }

  function shareSheet(d) {
    const sheet = openSheet({ title: '저장 / 공유', wide: true, body: h('div', { class: 'fmt-list' }, EXPORT_FORMATS.map((f) => h('button', { class: 'fmt-card', onclick: () => { sheet.close(); exportSaved(f, d.id); } },
      h('span', { class: 'fmt-ext' }, `.${f.ext}`), h('span', { class: 'fmt-main' }, h('strong', null, f.label), h('small', null, f.hint))))) });
  }

  async function exportSaved(format, id) {
    let doc;
    try { doc = await app.call('store.get', { id }); } catch (e) { toast(messageOf(e)); return false; }
    if (!doc) { toast('문서를 찾지 못했어요'); return false; }
    return app.exportFile(format, async () => ({ title: titleOf(doc), html: doc.html }));
  }

  function openTool(t) {
    if (t.template) app.newFromTemplate(t.template);
    else if (t.id === 'import') app.importFile();
    else showTool(t);
  }

  // ---- tabs
  const heading = (text) => h('h1', { class: 'big-title' }, text);

  function homeTab(docs) {
    const last = docs[0];
    const info = (emoji, title, text, onclick, cls = '') => h('button', { class: `info-card ${cls}`, onclick },
      h('span', { class: 'info-pic', 'aria-hidden': 'true' }, emoji), h('span', { class: 'info-text' }, h('strong', null, title), h('span', null, text)));
    return [
      h('header', { class: 'brand' }, h('span', { class: 'logo', 'aria-hidden': 'true' }, '✎'), h('span', null, 'SketchDoc')),
      heading('환영합니다'),
      h('div', { class: 'hscroll info-cards' },
        last && info('✍️', '이어서 쓰기', `${titleOf(last)} · ${formatWhen(last.updatedAt)}`, () => app.openDocument(last.id), 'resume-card'),
        info('📂', '한글 파일도 열려요', 'HWP·HWPX·Word 파일을 불러와 바로 고칠 수 있어요.', app.importFile),
        info('📄', '템플릿으로 시작하기', '보고서·회의록·이력서·편지 틀이 준비돼 있어요.', () => { category = 'create'; show('tools'); }),
        info('🔒', '내 기기 안에서만', '광고·워터마크·로그인이 없고, 문서는 서버로 전송되지 않아요.', () => show('files'))),
      h('h2', { class: 'section-title' }, '무엇을 하시겠습니까?'),
      h('div', { class: 'hscroll quick' }, QUICK.map(([id, label]) => h('button', { class: 'quick-btn', 'data-tool': id, onclick: () => openTool(tool(id)) }, h('span', { class: 'quick-tile', 'aria-hidden': 'true' }, tool(id).icon), h('span', null, label)))),
      h('div', { class: 'underline-tabs' }, h('h2', { class: 'on' }, '최근 작업')),
      docs.length ? docList(docs) : emptyDocs(),
    ];
  }

  function filesTab(docs) {
    const place = (emoji, name, onclick) => h('button', { class: 'place', onclick }, h('span', { 'aria-hidden': 'true' }, emoji), h('span', { class: 'place-name' }, name), h('span', { class: 'chev', 'aria-hidden': 'true' }, icon('next')));
    const desktop = !['ios', 'web'].includes(app.state.info.platform);
    return [
      heading('파일 위치'),
      place(desktop ? '💻' : '📱', desktop ? '이 컴퓨터에서 불러오기' : '파일 앱에서 불러오기', app.importFile),
      h('p', { class: 'hint' }, `한글(HWP·HWPX) · Word · TXT · Markdown${desktop ? ' · 파일을 이 창에 끌어다 놓아도 열려요.' : ''}`),
      h('h2', { class: 'small-title' }, `이 앱에 저장된 파일 ${docs.length ? `${docs.length}개` : ''}`),
      docs.length ? docList(docs) : emptyDocs(),
    ];
  }

  function searchTab(docs) {
    const results = h('div', { class: 'results', 'aria-live': 'polite' });
    const update = () => {
      const q = query.trim().toLowerCase();
      if (!q) { results.replaceChildren(h('p', { class: 'center-note' }, '문서 제목이나 앞부분, 도구 이름을 입력해 보세요')); return; }
      const has = (...s) => s.join(' ').toLowerCase().includes(q);
      const tools = TOOLS.filter((t) => has(t.name, t.desc)); const files = docs.filter((d) => has(titleOf(d), d.preview || ''));
      results.replaceChildren(...[
        files.length > 0 && h('h2', { class: 'small-title' }, `파일 ${files.length}개`), files.length > 0 && docList(files),
        tools.length > 0 && h('h2', { class: 'small-title' }, '도구'), tools.length > 0 && toolGrid(tools),
        !files.length && !tools.length && h('p', { class: 'center-note' }, '찾는 결과가 없어요'),
      ].filter(Boolean));
    };
    update();
    return [
      h('h1', { class: 'sr-only' }, '검색'),
      h('input', { class: 'search-pill', type: 'search', value: query, placeholder: '문서와 도구 찾기', 'aria-label': '문서와 도구 찾기', oninput: (e) => { query = e.target.value; update(); } }),
      results,
    ];
  }

  function toolsTab() {
    const grid = h('div');
    const tabs = CATEGORIES.map(([id, name]) => h('button', { onclick: () => { category = id; paint(); } }, name));
    const paint = () => {
      tabs.forEach((b, i) => { const on = CATEGORIES[i][0] === category; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
      grid.replaceChildren(toolGrid(TOOLS.filter((t) => t.cat === category)));
    };
    paint();
    return [heading('도구'), h('div', { class: 'underline-tabs hscroll' }, tabs), grid];
  }

  async function show(next = tab) {
    tab = next;
    const mine = ++visit;
    const docs = tab === 'tools' ? [] : await loadDocs();
    if (mine !== visit) return;
    const body = { home: homeTab, files: filesTab, search: searchTab, tools: toolsTab }[tab](docs);
    setView(`tab-${tab}`,
      h('main', { class: 'home with-tabs' }, body),
      h('nav', { class: 'tabbar', 'aria-label': '메뉴' }, TABS.map((t) => h('button', { class: t.id === tab ? 'on' : '', 'aria-current': t.id === tab ? 'page' : undefined, onclick: () => show(t.id) },
        h('span', { class: 'tab-icon', 'aria-hidden': 'true' }, t.icon), h('span', null, t.name)))));
  }

  // ---- full-screen pages (no tab bar)
  const page = (...children) => { visit++; setView('page-view', h('main', { class: 'home task' }, h('button', { class: 'text-back', onclick: () => show() }, icon('back'), '뒤로'), children)); };

  /** Pick a file or a saved document, press 실행하기, get the result card. */
  function showTool(t, preset) {
    let picked = preset ? { id: preset.id, title: titleOf(preset) } : null;
    let running = false;
    const chosen = h('p', { class: 'picked', role: 'status' });
    const result = h('div');
    const run = h('button', { class: 'btn primary big run', onclick: execute }, '실행하기');
    const paint = () => { chosen.textContent = picked ? `선택한 문서: ${picked.title}` : ''; chosen.hidden = !picked; run.disabled = !picked; };
    const choose = (p) => { picked = p; result.replaceChildren(); paint(); };

    async function pickFile() {
      if (running) return;
      running = true;
      try { const res = await app.call('file.import'); if (res) choose({ title: res.title || DEFAULT_TITLE, imported: res }); }
      catch (e) { await messageSheet({ title: '불러오지 못했어요', message: messageOf(e) }); } finally { running = false; }
    }
    async function pickSaved() {
      const docs = await loadDocs();
      if (!docs.length) { toast('아직 저장된 문서가 없어요'); return; }
      const sheet = openSheet({ title: '문서 고르기', body: h('div', { class: 'action-list' }, docs.map((d) => h('button', { class: 'action pick', onclick: () => { sheet.close(); choose({ id: d.id, title: titleOf(d) }); } }, h('strong', null, titleOf(d)), h('small', null, `${formatWhen(d.updatedAt)} · ${charsOf(d)}`)))) });
    }
    async function execute() {
      if (running || !picked) return;
      running = true; run.disabled = true;
      try {
        if (t.panel) { await app.openPanel(picked.id, t.panel); return; }
        const source = picked;
        if (source.imported) { // keep the opened file as a document, so the work can be continued later
          const doc = await app.createFromImport(source.imported, { open: false });
          source.id = doc.id; source.warnings = source.imported.warnings || []; source.imported = null;
        }
        if (await exportSaved(t.format, source.id)) showResult(source);
      } catch (e) { await messageSheet({ title: '작업을 끝내지 못했어요', message: messageOf(e) }); } finally { running = false; run.disabled = !picked; }
    }
    function showResult(source) {
      result.replaceChildren(h('section', { class: 'result-card' },
        h('strong', null, `✅ ${t.format.label} 파일을 만들었어요`),
        source.warnings && source.warnings.length > 0 && h('p', { class: 'hint' }, source.warnings.join(' ')),
        h('div', { class: 'result-actions' },
          h('button', { class: 'btn secondary', onclick: () => app.openDocument(source.id) }, '문서 열기'),
          h('button', { class: 'btn secondary', onclick: () => exportSaved(t.format, source.id) }, '다시 저장·공유'),
          h('button', { class: 'btn primary', onclick: () => showDocument(source) }, '이어서 작업'))));
      result.scrollIntoView({ block: 'nearest' });
    }
    paint();
    page(h('h1', { class: 'task-title' }, t.name), h('p', { class: 'task-desc' }, t.desc),
      t.format && h('button', { class: 'btn secondary big', onclick: pickFile }, '📂 파일 선택하기'),
      h('button', { class: `btn secondary${t.format ? '' : ' big'}`, onclick: pickSaved }, '이 앱의 문서에서 고르기'),
      chosen, run, result);
  }

  /** One document: what it is, and everything that can be done with it. */
  async function showDocument({ id }) {
    const d = (await loadDocs()).find((x) => x.id === id);
    if (!d) { toast('문서를 찾지 못했어요'); show(); return; }
    page(h('h1', { class: 'file-title' }, titleOf(d)), h('p', { class: 'task-desc' }, `${formatWhen(d.updatedAt)} · ${charsOf(d)}`),
      h('div', { class: 'result-actions' }, h('button', { class: 'btn primary', onclick: () => app.openDocument(d.id) }, '이어서 쓰기'), h('button', { class: 'btn secondary', onclick: () => shareSheet(d) }, '저장 / 공유')),
      h('h2', { class: 'file-section' }, '이어서 작업하기'),
      toolGrid(TOOLS.filter((t) => t.panel || t.format), (t) => (t.panel ? app.openPanel(d.id, t.panel) : showTool(t, d))));
  }

  return { show };
}
