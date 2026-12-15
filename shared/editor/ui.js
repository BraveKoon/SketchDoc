// Toasts, sheets (modal dialogs / bottom sheets), confirm and popover menus. No window.alert/confirm/prompt:
// those are not available in a React Native WebView.
import { h, icon } from './util.js';

let toastEl; let toastTimer;
export function toast(message, { ms = 2600, kind = '' } = {}) {
  if (!toastEl) { toastEl = h('div', { class: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.append(toastEl); }
  toastEl.textContent = message;
  toastEl.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.className = 'toast'; }, ms);
}

/**
 * Opens a modal sheet. Returns { close, el, body }.
 * actions: [{ label, kind: 'primary'|'secondary'|'danger'|'ghost', onClick(close) }]
 */
export function openSheet({ title, body, actions = [], wide = false, onClose, dismissable = true }) {
  const previouslyFocused = document.activeElement;
  const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey, true); if (onClose) onClose(); if (previouslyFocused && previouslyFocused.focus && previouslyFocused !== document.body && document.contains(previouslyFocused)) { try { previouslyFocused.focus({ preventScroll: true }); } catch { /* ignore */ } } };
  const bodyEl = h('div', { class: 'sheet-body' }, body);
  const sheet = h('div', { class: `sheet${wide ? ' wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title || '대화상자' },
    h('div', { class: 'sheet-head' },
      h('h2', null, title || ''),
      dismissable && h('button', { class: 'icon-btn', 'aria-label': '닫기', onclick: close }, icon('close'))),
    bodyEl,
    actions.length ? h('div', { class: 'sheet-actions' }, actions.map((a) => h('button', { class: `btn ${a.kind || 'secondary'}`, onclick: () => a.onClick && a.onClick(close) }, a.label))) : null);
  const overlay = h('div', { class: 'overlay', onmousedown: (e) => { if (e.target === overlay && dismissable) close(); } }, sheet);
  const onKey = (e) => { if (e.key === 'Escape' && dismissable) { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  document.body.append(overlay);
  const first = sheet.querySelector('input, textarea');
  if (first) setTimeout(() => first.focus(), 30);
  return { close, el: sheet, body: bodyEl };
}

export function confirmSheet({ title, message, confirmLabel = '확인', danger = false, cancelLabel = '취소' }) {
  return new Promise((resolve) => {
    let answered = false;
    const done = (v, close) => { answered = true; close(); resolve(v); };
    openSheet({
      title, body: h('p', { class: 'sheet-text' }, message),
      actions: [
        { label: cancelLabel, kind: 'secondary', onClick: (c) => done(false, c) },
        { label: confirmLabel, kind: danger ? 'danger-solid' : 'primary', onClick: (c) => done(true, c) },
      ],
      onClose: () => { if (!answered) resolve(false); },
    });
  });
}

export function messageSheet({ title, message, okLabel = '확인' }) {
  return new Promise((resolve) => {
    openSheet({ title, body: h('p', { class: 'sheet-text' }, message), actions: [{ label: okLabel, kind: 'primary', onClick: (c) => { c(); resolve(); } }], onClose: resolve });
  });
}

/** Small popover menu anchored under `anchor`. items: [{label, onClick, active, className}] */
export function openMenu(anchor, items) {
  document.querySelectorAll('.menu').forEach((m) => m.remove());
  const menu = h('div', { class: 'menu', role: 'menu' }, items.map((it) => h('button', {
    class: `menu-item${it.active ? ' active' : ''} ${it.className || ''}`, role: 'menuitem',
    onmousedown: (e) => e.preventDefault(),
    onclick: () => { close(); it.onClick(); },
  }, it.label)));
  const close = () => { menu.remove(); document.removeEventListener('mousedown', outside, true); document.removeEventListener('touchstart', outside, true); };
  const outside = (e) => { if (!menu.contains(e.target) && !anchor.contains(e.target)) close(); };
  document.body.append(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.top = `${Math.min(r.bottom + 6, window.innerHeight - menu.offsetHeight - 8)}px`;
  menu.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - menu.offsetWidth - 8))}px`;
  setTimeout(() => { document.addEventListener('mousedown', outside, true); document.addEventListener('touchstart', outside, true); }, 0);
  return close;
}
