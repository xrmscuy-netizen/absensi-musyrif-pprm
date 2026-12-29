/* ============================================================
   core/ui.js — Perakit DOM, komponen UI, dan utilitas tampilan
   ============================================================ */

/* ---------- Ikon (keluarga garis konsisten, 24x24) ---------- */
const ICONS = {
  home: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  'user-check': '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><polyline points="17 11 19 13 23 9"/>',
  'user-plus': '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/>',
  'map-pin': '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
  sun: '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>',
  moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
  'check-circle': '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  'x-circle': '<circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>',
  'alert-triangle': '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  'alert-circle': '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
  info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  edit: '<path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/>',
  'file-text': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  settings: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
  list: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
  clipboard: '<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/>',
  'map': '<polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  activity: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
  book: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
  refresh: '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  mail: '<path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  filter: '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
  'chevron-left': '<polyline points="15 18 9 12 15 6"/>',
  'chevron-right': '<polyline points="9 18 15 12 9 6"/>',
  'chevron-down': '<polyline points="6 9 12 15 18 9"/>',
  menu: '<line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/>',
  'bar-chart': '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
  'hard-drive': '<line x1="22" y1="12" x2="2" y2="12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><line x1="6" y1="16" x2="6.01" y2="16"/><line x1="10" y1="16" x2="10.01" y2="16"/>',
  key: '<path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/>',
  send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
  'wifi-off': '<line x1="1" y1="1" x2="23" y2="23"/><path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55"/><path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39"/><path d="M10.71 5.05A16 16 0 0 1 22.58 9"/><path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><line x1="12" y1="20" x2="12.01" y2="20"/>',
  more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
  swap: '<polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>'
};

export function icon(name, size = 20) {
  const body = ICONS[name] || ICONS['info'];
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

/* ---------- DOM builder ---------- */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  append(el, children);
  return el;
}
function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
}

/* ---------- Toast ---------- */
let toastWrap = null;
export function toast(msg, type = 'info', ms = 3400) {
  if (!toastWrap) { toastWrap = h('div', { class: 'toast-wrap' }); document.body.appendChild(toastWrap); }
  const ic = { success: 'check-circle', error: 'alert-circle', info: 'info' }[type] || 'info';
  const t = h('div', { class: `toast ${type}` }, h('span', { html: icon(ic, 18), style: { flex: 'none' } }), h('span', {}, msg));
  toastWrap.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(() => t.remove(), 320); }, ms);
}

/* ---------- Dialog ---------- */
export function openDialog({ title, content, footer, onClose }) {
  const scrim = h('div', { class: 'dialog-scrim' });
  const box = h('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true' });
  if (title) {
    box.appendChild(h('div', { class: 'dialog-head' },
      h('div', { class: 'dialog-title' }, title),
      h('button', { class: 'icon-btn', 'aria-label': 'Tutup', html: icon('x', 20), onclick: () => close() })
    ));
  }
  const body = h('div', {});
  if (content) body.appendChild(content);
  box.appendChild(body);
  if (footer) box.appendChild(footer);
  scrim.appendChild(box);
  scrim.addEventListener('click', e => { if (e.target === scrim) close(); });
  document.body.appendChild(scrim);
  function close() { scrim.remove(); if (onClose) onClose(); }
  return { close, el: box, body, setFooter(f) { if (footer) footer.remove(); if (f) box.appendChild(f); } };
}

export function confirmDialog({ title = 'Konfirmasi', message, okLabel = 'Ya, Lanjutkan', cancelLabel = 'Batal', danger = false } = {}) {
  return new Promise(resolve => {
    let done = false;
    const foot = h('div', { class: 'dialog-foot' },
      h('button', { class: 'btn btn-secondary', onclick: () => { done = true; d.close(); resolve(false); } }, cancelLabel),
      h('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, onclick: () => { done = true; d.close(); resolve(true); } }, okLabel)
    );
    const content = h('div', {}, h('p', { class: 'text-sm', style: { color: 'var(--text-2)' } }, message));
    const d = openDialog({ title, content, footer: foot, onClose: () => { if (!done) resolve(false); } });
  });
}

/* ---------- Empty state ---------- */
export function emptyState({ icon: ic = 'inbox-fallback', title, desc, actionLabel, onAction, iconHtml }) {
  return h('div', { class: 'empty-state' },
    h('div', { class: 'es-icon', html: iconHtml || icon(ic === 'inbox-fallback' ? 'list' : ic, 30) }),
    h('div', { class: 'es-title' }, title),
    desc ? h('div', { class: 'es-desc' }, desc) : null,
    actionLabel && onAction ? h('button', { class: 'btn btn-primary btn-sm', onclick: onAction }, actionLabel) : null
  );
}

/* ---------- Badge status ---------- */
const TONE_CLASS = { neutral: 'b-neutral', success: 'b-success', warning: 'b-warning', danger: 'b-danger', info: 'b-info', primary: 'b-primary' };
export function badge(text, tone = 'neutral', withDot = true) {
  return h('span', { class: `badge ${TONE_CLASS[tone] || 'b-neutral'}` }, withDot ? h('span', { class: 'badge-dot' }) : null, text);
}

/* ---------- Skeleton & loading ---------- */
export function skeletonLines(n = 3) {
  return h('div', {}, Array.from({ length: n }, () => h('div', { class: 'skeleton skel-line', style: { width: `${60 + Math.random() * 40}%` } })));
}
export function loadingBlock(text = 'Memuat data…') {
  return h('div', { class: 'loading-block' }, h('div', { class: 'spinner' }), h('span', {}, text));
}

/* ---------- Field builders ---------- */
export function textField({ label, value = '', type = 'text', placeholder = '', required = false, help = '', name, onInput, inputmode, maxlength, autocomplete, disabled, min, max }) {
  const input = h('input', {
    class: 'input', type, value, placeholder, name, inputmode, maxlength,
    autocomplete: autocomplete || (type === 'password' ? 'current-password' : 'off'),
    disabled, min, max
  });
  if (onInput) input.addEventListener('input', e => onInput(e.target.value, e.target));
  const wrap = h('div', { class: 'field' },
    label ? h('label', {}, label, required ? h('span', { class: 'req' }, ' *') : null) : null,
    input,
    help ? h('div', { class: 'help' }, help) : null,
    h('div', { class: 'error', hidden: true })
  );
  wrap.input = input;
  wrap.setError = msg => { const e = wrap.querySelector('.error'); if (msg) { e.textContent = msg; e.hidden = false; input.classList.add('invalid'); } else { e.hidden = true; input.classList.remove('invalid'); } };
  return wrap;
}

export function selectField({ label, options, value = '', required = false, help = '', onChange, placeholder = '— Pilih —', disabled }) {
  const sel = h('select', { class: 'input', disabled });
  sel.appendChild(h('option', { value: '' }, placeholder));
  for (const o of options) {
    const opt = h('option', { value: o.value }, o.label);
    if (o.disabled) opt.disabled = true;
    sel.appendChild(opt);
  }
  if (value) sel.value = value;
  if (onChange) sel.addEventListener('change', e => onChange(e.target.value, e.target));
  const wrap = h('div', { class: 'field' },
    label ? h('label', {}, label, required ? h('span', { class: 'req' }, ' *') : null) : null,
    sel, help ? h('div', { class: 'help' }, help) : null,
    h('div', { class: 'error', hidden: true })
  );
  wrap.input = sel;
  wrap.setError = msg => { const e = wrap.querySelector('.error'); if (msg) { e.textContent = msg; e.hidden = false; } else e.hidden = true; };
  return wrap;
}

export function textareaField({ label, value = '', placeholder = '', required = false, help = '', onInput, rows = 3, maxlength }) {
  const ta = h('textarea', { class: 'input', placeholder, rows, maxlength });
  ta.value = value;
  if (onInput) ta.addEventListener('input', e => onInput(e.target.value, e.target));
  const wrap = h('div', { class: 'field' },
    label ? h('label', {}, label, required ? h('span', { class: 'req' }, ' *') : null) : null,
    ta, help ? h('div', { class: 'help' }, help) : null,
    h('div', { class: 'error', hidden: true })
  );
  wrap.input = ta;
  wrap.setError = msg => { const e = wrap.querySelector('.error'); e.textContent = msg || ''; e.hidden = !msg; ta.classList.toggle('invalid', !!msg); };
  return wrap;
}

export function switchRow(label, checked, onChange, help) {
  const inp = h('input', { type: 'checkbox' });
  inp.checked = !!checked;
  inp.addEventListener('change', () => onChange(inp.checked));
  return h('div', { class: 'switch-row' },
    h('div', {}, h('div', { style: { fontWeight: '600', fontSize: '.88rem' } }, label), help ? h('div', { class: 'help' }, help) : null),
    h('label', { class: 'switch' }, inp, h('span', { class: 'track' }))
  );
}

/* ---------- Photo viewer ---------- */
export function photoViewer(src) {
  const scrim = h('div', { class: 'photo-viewer-scrim', onclick: () => scrim.remove() },
    h('img', { src, alt: 'Dokumentasi' })
  );
  document.body.appendChild(scrim);
}

/* ---------- Lazy loader untuk pustaka CDN (PDF / Excel / Chart) ---------- */
const scriptCache = new Map();
export function loadScriptOnce(src) {
  if (scriptCache.has(src)) return scriptCache.get(src);
  const p = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.async = true;
    s.onload = () => resolve(window);
    s.onerror = () => reject(new Error('Gagal memuat: ' + src));
    document.head.appendChild(s);
  });
  scriptCache.set(src, p);
  return p;
}

export function fmtBytes(bytes) {
  if (!bytes && bytes !== 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0, v = bytes;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v >= 100 || i === 0 ? 0 : 1)} ${units[i]}`;
}

export function debounce(fn, ms = 300) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
