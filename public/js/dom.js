// DOM building helper. Text is always inserted as text nodes, never as HTML, so values that came
// from users or the server cannot inject markup (XSS control on the client side).

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'style') el.style.cssText = value; // CSSOM, allowed by our CSP (style attributes are not)
    else if (key === 'value') el.value = value;
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

export function replace(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

// Static, trusted icon paths (Lucide-style, 24px grid).
const ICONS = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm9 16-4.35-4.35',
  close: 'M18 6 6 18M6 6l12 12',
  arrowLeft: 'M19 12H5m7 7-7-7 7-7',
  arrowRight: 'M5 12h14m-7-7 7 7-7 7',
  clock: 'M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  wrench: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4 2.5-2.5Z',
  plus: 'M12 5v14M5 12h14',
  check: 'M20 6 9 17l-5-5',
  calendar: 'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z',
};

// Local workshop photo. width/height reserve space (no layout shift); decorative unless alt given.
export function photo(src, { alt = '', cls, width = 900, height = 600, eager = false } = {}) {
  return h('img', { src, alt, class: cls, width, height, loading: eager ? 'eager' : 'lazy', decoding: 'async' });
}

export function icon(name, label) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  if (label) { svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label); }
  else svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

export function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

// Field + label + hint + error, wired with aria-describedby / aria-invalid.
export function field({ id, label, control, hint, error }) {
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  if (describedBy) control.setAttribute('aria-describedby', describedBy);
  control.id = id;
  if (error) control.setAttribute('aria-invalid', 'true');
  else control.removeAttribute('aria-invalid');
  return h('div', { class: 'field', dataset: { field: id } },
    h('label', { for: id }, label),
    hint ? h('p', { class: 'hint', id: `${id}-hint` }, hint) : null,
    control,
    error ? h('p', { class: 'field-error', id: `${id}-error` }, error) : null,
  );
}

export function errorSummary(fields, idPrefix = '') {
  const entries = Object.entries(fields || {});
  if (!entries.length) return null;
  const box = h('div', { class: 'error-summary', role: 'alert', tabindex: '-1' },
    h('h2', {}, entries.length === 1 ? 'There is a problem' : `There are ${entries.length} problems`),
    h('ul', {}, entries.map(([k, msg]) => h('li', {}, h('a', { href: `#${idPrefix}${k}`, onclick: (e) => {
      e.preventDefault();
      document.getElementById(`${idPrefix}${k}`)?.focus();
    } }, msg)))),
  );
  return box;
}

export function setBusy(button, busy, busyLabel) {
  if (!button) return;
  if (busy) {
    button.dataset.label = button.textContent;
    button.setAttribute('aria-busy', 'true');
    button.disabled = true;
    replace(button, h('span', { class: 'spinner', 'aria-hidden': 'true' }), busyLabel || 'Working…');
  } else {
    button.removeAttribute('aria-busy');
    button.disabled = false;
    if (button.dataset.label) button.textContent = button.dataset.label;
  }
}

export function toast(message, kind = 'info') {
  const region = document.querySelector('[data-toasts]');
  const el = h('div', { class: `toast${kind === 'error' ? ' toast--error' : ''}` }, message);
  region.append(el);
  setTimeout(() => el.remove(), 5000);
}

// Minimal accessible confirm built on <dialog> (focus trap and Esc come from the platform).
export function confirmDialog({ title, body, confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { 'aria-labelledby': 'confirm-title' },
      h('div', { class: 'dialog__head' }, h('h2', { id: 'confirm-title' }, title)),
      h('div', { class: 'dialog__body' }, h('p', {}, body)),
      h('div', { class: 'dialog__foot' },
        h('button', { class: 'btn btn--ghost', type: 'button', onclick: () => dlg.close('cancel') }, 'Keep it'),
        h('button', { class: `btn ${danger ? 'btn--danger' : ''}`, type: 'button', onclick: () => dlg.close('ok') }, confirmLabel),
      ),
    );
    dlg.addEventListener('close', () => { resolve(dlg.returnValue === 'ok'); dlg.remove(); });
    document.body.append(dlg);
    dlg.showModal();
  });
}
