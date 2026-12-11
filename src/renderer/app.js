'use strict';
/* global api */

const FORMATS = ['AU', 'VST3', 'VST2', 'CLAP', 'AAX'];
const state = {
  platform: '',
  groups: [],
  query: '',
  formats: new Set(),
  sort: { key: 'name', dir: 1 },
  expanded: new Set(),
  busy: false,
};

const $ = (id) => document.getElementById(id);

/** Crea elementos sin innerHTML (los nombres vienen del disco: nunca se interpretan como HTML). */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

function fmtSize(bytes) {
  if (!bytes) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0, n = bytes;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n < 10 && i > 0 ? n.toFixed(1) : Math.round(n)} ${u[i]}`;
}

const trashName = () => (state.platform === 'win32' ? 'Papelera de reciclaje' : 'Papelera');
const revealName = () => (state.platform === 'win32' ? 'Mostrar en el Explorador' : 'Mostrar en Finder');

function toast(msg, kind = 'info', ms = 4500) {
  const t = $('toast');
  t.textContent = msg;
  t.className = `toast ${kind}`;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), ms);
}

/* ---------- Escaneo ---------- */

async function doScan() {
  if (state.busy) return;
  state.busy = true;
  $('summary').textContent = 'Escaneando carpetas de plugins…';
  $('rescan').disabled = true;
  $('rescan').classList.add('spinning');
  try {
    const r = await api.scan();
    state.platform = r.platform;
    document.body.classList.add('platform-' + r.platform);
    state.groups = r.groups;
    if (r.platform !== 'darwin' && r.platform !== 'win32') {
      toast('Esta app está pensada para macOS y Windows.', 'warn');
    }
    renderFilters();
    render();
  } catch (err) {
    $('summary').textContent = 'Error al escanear: ' + (err && err.message ? err.message : err);
  } finally {
    state.busy = false;
    $('rescan').disabled = false;
    $('rescan').classList.remove('spinning');
  }
}

/* ---------- Tabla ---------- */

function renderFilters() {
  const box = $('formatFilters');
  box.replaceChildren();
  const present = FORMATS.filter((f) => state.groups.some((g) => g.formats.includes(f)));
  box.classList.toggle('hidden', !present.length);
  for (const f of present) {
    const count = state.groups.filter((g) => g.formats.includes(f)).length;
    box.append(h('button', {
      class: 'chip' + (state.formats.has(f) ? ' on' : ''),
      'data-format': f,
      'aria-pressed': state.formats.has(f) ? 'true' : 'false',
      title: `${count} plugins en ${f}`,
      onclick: () => { state.formats.has(f) ? state.formats.delete(f) : state.formats.add(f); renderFilters(); render(); },
    }, f, h('span', { class: 'chip-count' }, String(count))));
  }
}

function visibleGroups() {
  const q = state.query.trim().toLowerCase();
  let list = state.groups.filter((g) => {
    if (state.formats.size && !g.formats.some((f) => state.formats.has(f))) return false;
    if (!q) return true;
    return g.name.toLowerCase().includes(q) || (g.vendor || '').toLowerCase().includes(q);
  });
  const { key, dir } = state.sort;
  list = list.slice().sort((a, b) => {
    if (key === 'size') return (a.size - b.size) * dir;
    const av = String(a[key] || ''), bv = String(b[key] || '');
    if (!av && bv) return 1;
    if (av && !bv) return -1;
    return av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' }) * dir;
  });
  return list;
}

function render() {
  const list = visibleGroups();
  const total = state.groups.reduce((s, g) => s + g.size, 0);
  const files = state.groups.reduce((s, g) => s + g.items.length, 0);
  const n = (x) => x.toLocaleString('es-AR');
  $('summary').textContent = list.length === state.groups.length
    ? `${n(state.groups.length)} plugins · ${n(files)} archivos · ${fmtSize(total)}`
    : `${n(list.length)} de ${n(state.groups.length)} plugins`;

  document.querySelectorAll('.th.sortable').forEach((th) => {
    th.classList.toggle('asc', th.dataset.sort === state.sort.key && state.sort.dir === 1);
    th.classList.toggle('desc', th.dataset.sort === state.sort.key && state.sort.dir === -1);
  });

  const rows = $('rows');
  rows.replaceChildren();
  for (const g of list) {
    const open = state.expanded.has(g.id);
    const group = h('div', { class: 'row-group' + (open ? ' open' : '') });
    group.append(h('div', {
      class: 'row', role: 'row', tabindex: '0', 'aria-expanded': open ? 'true' : 'false',
      onclick: () => toggle(g.id),
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(g.id); } },
    },
      h('div', { class: 'cell name', role: 'cell' },
        h('span', { class: 'caret', 'aria-hidden': 'true' }, open ? '▾' : '▸'),
        h('span', { class: 'plugin-name', title: g.name }, g.name),
        g.scopes.includes('user') ? h('span', { class: 'tag', title: 'Instalado sólo para tu usuario' }, 'usuario') : null),
      h('div', { class: 'cell muted ellipsis', role: 'cell', title: g.vendor || '' }, g.vendor || '—'),
      h('div', { class: 'cell', role: 'cell' }, h('div', { class: 'badges' }, g.formats.map((f) => h('span', { class: `badge f-${f}` }, f)))),
      h('div', { class: 'cell muted mono ellipsis', role: 'cell' }, g.version || '—'),
      h('div', { class: 'cell num mono', role: 'cell' }, fmtSize(g.size)),
      h('div', { class: 'cell actions-col', role: 'cell' },
        h('button', {
          class: 'uninstall',
          title: `Desinstalar ${g.name}`,
          'aria-label': `Desinstalar ${g.name}`,
          onclick: (e) => { e.stopPropagation(); openUninstall(g); },
          onkeydown: (e) => e.stopPropagation(),
        }, '✕'))));
    if (open) {
      group.append(h('div', { class: 'detail' },
        h('ul', { class: 'paths' }, g.items.map((i) => h('li', null,
          h('span', { class: `badge small f-${i.format}` }, i.format),
          h('span', { class: 'path mono', title: i.path }, i.path),
          h('span', { class: 'muted mono' }, fmtSize(i.size)),
          h('button', { class: 'link', onclick: (e) => { e.stopPropagation(); api.reveal(i.path); } }, revealName()))))));
    }
    rows.append(group);
  }

  const empty = $('empty');
  if (!state.groups.length && !state.busy) {
    empty.textContent = 'No se encontraron plugins en las carpetas estándar.';
    empty.classList.remove('hidden');
  } else if (!list.length) {
    empty.textContent = 'Ningún plugin coincide con la búsqueda.';
    empty.classList.remove('hidden');
  } else {
    empty.classList.add('hidden');
  }
}

function toggle(id) {
  state.expanded.has(id) ? state.expanded.delete(id) : state.expanded.add(id);
  render();
}

/* ---------- Modal de desinstalación ---------- */

const modal = { group: null, entries: [], pkgs: [], uninstallers: [], loading: false };

function openUninstall(group) {
  modal.group = group;
  modal.entries = group.items.map((i) => ({
    path: i.path, size: i.size, checked: true, section: 'plugin',
    reason: `${i.format}${i.scope === 'user' ? ' · usuario' : ''}${i.version ? ' · v' + i.version : ''}`,
  }));
  modal.pkgs = [];
  modal.uninstallers = [];
  modal.loading = true;
  $('modalTitle').textContent = `Desinstalar ${group.name}`;
  $('modal').classList.remove('hidden');
  renderModal();

  api.related(group.id).then((rel) => {
    if (modal.group !== group) return;
    for (const it of rel.items) {
      modal.entries.push({
        path: it.path, size: it.size, checked: !!it.checked, warn: !!it.warn, reason: it.reason,
        section: it.category === 'receipt' ? 'receipt' : it.category === 'prefs' ? 'prefs' : 'guess',
      });
    }
    modal.pkgs = rel.pkgs.map((p) => ({ ...p }));
    modal.uninstallers = rel.uninstallers;
    modal.error = rel.error;
    modal.loading = false;
    renderModal();
  }).catch((err) => {
    modal.loading = false;
    modal.error = String(err);
    renderModal();
  });
}

function closeModal() {
  if (state.busy) return;
  modal.group = null;
  $('modal').classList.add('hidden');
}

const SECTIONS = [
  ['plugin', 'Archivos del plugin', 'Todos los formatos instalados de este plugin.'],
  ['receipt', 'Instalado junto con el plugin', 'Según el registro del instalador.'],
  ['prefs', 'Preferencias y caché', null],
  ['guess', 'Posibles restos (por nombre)', 'Coinciden por nombre: revisalos antes de marcarlos.'],
];

function renderModal() {
  const body = $('modalBody');
  body.replaceChildren();

  body.append(h('div', { class: 'notice' }, 'Cerrá tu DAW antes de desinstalar. Todo va a la ', trashName(), ': si te arrepentís, lo recuperás de ahí.'));

  if (modal.uninstallers.length) {
    body.append(h('section', { class: 'group official' },
      h('h3', null, 'Desinstalador oficial'),
      h('p', { class: 'muted' }, 'Si existe, conviene usarlo primero: borra también registros y licencias. Después volvé a escanear.'),
      modal.uninstallers.map((u) => h('div', { class: 'official-row' },
        h('div', null, h('strong', null, u.displayName), h('span', { class: 'muted' }, ` ${u.publisher || ''} ${u.version || ''}`)),
        h('button', {
          class: 'btn ghost',
          onclick: async () => {
            const r = await api.runUninstaller(u.id);
            toast(r.ok ? 'Se abrió el desinstalador. Cuando termine, tocá Re-escanear.' : 'No se pudo abrir: ' + (r.error || ''), r.ok ? 'info' : 'error');
          },
        }, 'Ejecutar')))));
  }

  for (const [key, title, help] of SECTIONS) {
    const list = modal.entries.filter((e) => e.section === key);
    if (!list.length) continue;
    const allOn = list.every((e) => e.checked);
    body.append(h('section', { class: 'group' },
      h('div', { class: 'group-head' },
        h('h3', null, title, h('span', { class: 'muted count' }, ` ${list.length}`)),
        h('button', { class: 'link', onclick: () => { list.forEach((e) => (e.checked = !allOn)); renderModal(); } }, allOn ? 'Desmarcar todo' : 'Marcar todo')),
      help ? h('p', { class: 'muted help' }, help) : null,
      h('ul', { class: 'checklist' }, list.map((e) => h('li', { class: e.warn ? 'warn' : '' },
        h('label', null,
          h('input', { type: 'checkbox', checked: e.checked, onchange: (ev) => { e.checked = ev.target.checked; updateFooter(); } }),
          h('div', { class: 'item-text' },
            h('span', { class: 'path mono', title: e.path }, e.path),
            h('span', { class: 'reason' }, e.warn ? '⚠ ' : '', e.reason || ''))),
        h('span', { class: 'muted mono size' }, fmtSize(e.size)),
        h('button', { class: 'link', onclick: () => api.reveal(e.path) }, 'Ver'))))));
  }

  if (modal.pkgs.length) {
    body.append(h('section', { class: 'group' },
      h('h3', null, 'Recibos del instalador'),
      h('ul', { class: 'checklist' }, modal.pkgs.map((p) => h('li', { class: p.checked ? '' : 'warn' },
        h('label', null,
          h('input', { type: 'checkbox', checked: p.checked, onchange: (ev) => { p.checked = ev.target.checked; updateFooter(); } }),
          h('div', { class: 'item-text' }, h('span', { class: 'mono' }, p.id), h('span', { class: 'reason' }, p.note))))))));
  }

  if (modal.loading) body.append(h('p', { class: 'muted loading' }, h('span', { class: 'spinner' }), ' Buscando rastros…'));
  if (modal.error) body.append(h('p', { class: 'error-text' }, 'No se pudieron buscar todos los rastros: ' + modal.error));

  updateFooter();
}

function selected() {
  return {
    paths: modal.entries.filter((e) => e.checked).map((e) => e.path),
    pkgIds: modal.pkgs.filter((p) => p.checked).map((p) => p.id),
    size: modal.entries.filter((e) => e.checked).reduce((s, e) => s + (e.size || 0), 0),
  };
}

function updateFooter() {
  const s = selected();
  const btn = $('modalConfirm');
  btn.disabled = state.busy || modal.loading || (!s.paths.length && !s.pkgIds.length);
  btn.textContent = state.busy ? 'Desinstalando…' : `Mover a la ${trashName()}`;
  $('modalFooterInfo').textContent = s.paths.length
    ? `${s.paths.length} elemento${s.paths.length === 1 ? '' : 's'} · ${fmtSize(s.size)}`
    : 'Nada seleccionado';
}

async function confirmUninstall() {
  const s = selected();
  if (!s.paths.length && !s.pkgIds.length) return;
  const risky = modal.entries.filter((e) => e.checked && (e.section === 'guess' || e.warn));
  if (risky.length) {
    const ok = await api.confirm(
      `Marcaste ${risky.length} elemento${risky.length === 1 ? '' : 's'} que podrían no ser de este plugin. ¿Seguro?`,
      risky.map((e) => e.path).join('\n'));
    if (!ok) return;
  }
  state.busy = true;
  updateFooter();
  try {
    const r = await api.remove(s.paths, s.pkgIds);
    const failed = r.results.filter((x) => !x.ok);
    if (r.cancelled) toast('Cancelaste el permiso: los archivos del sistema quedaron en su lugar.', 'warn', 6000);
    else if (failed.length) toast(`${r.results.length - failed.length} movidos, ${failed.length} con error: ${failed[0].error}`, 'error', 8000);
    else toast(`${modal.group.name} desinstalado. Está todo en la ${trashName()}.`, 'ok');
  } catch (err) {
    toast('Error: ' + err, 'error', 8000);
  } finally {
    state.busy = false;
  }
  modal.group = null;
  $('modal').classList.add('hidden');
  await doScan();
}

/* ---------- Contraseña (la pide el proceso principal, una vez por sesión) ---------- */

let pwRequest = null;
api.onPasswordRequest((req) => {
  pwRequest = req;
  $('pwHint').textContent = req.hint || '';
  $('pwInput').value = '';
  $('pwForm').classList.toggle('shake', !!req.hint);
  $('pwNote').textContent = req.touchId
    ? 'Solo esta vez: desde ahora alcanza con Touch ID, una vez cada vez que abras la app.'
    : 'Se recuerda hasta que cierres la app.';
  $('pwModal').classList.remove('hidden');
  setTimeout(() => $('pwInput').focus(), 0);
});
function answerPassword(password) {
  if (!pwRequest) return;
  api.respondPassword(pwRequest.id, password);
  pwRequest = null;
  $('pwInput').value = '';
  $('pwModal').classList.add('hidden');
}
$('pwForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('pwInput').value;
  if (!v) { $('pwHint').textContent = 'Escribí tu contraseña.'; return; }
  answerPassword(v);
});
$('pwCancel').addEventListener('click', () => answerPassword(null));

/* ---------- Tema ---------- */

const THEME_NAMES = { glass: 'Liquid Glass', classic: 'Clásico' };
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('pu-theme', theme); } catch {}
  applyThemeUI();
  syncToolbarHeight();
}
function applyThemeUI() {
  const t = document.documentElement.dataset.theme;
  const next = t === 'glass' ? 'classic' : 'glass';
  $('themeToggle').title = `Tema: ${THEME_NAMES[t]} · cambiar a ${THEME_NAMES[next]}`;
  if (window.env && env.themeChanged) env.themeChanged(t);
}
$('themeToggle').addEventListener('click', () => setTheme(document.documentElement.dataset.theme === 'glass' ? 'classic' : 'glass'));
applyThemeUI();

/* ---------- Color de acento del sistema ---------- */

function applyAccent(hex) {
  const root = document.documentElement.style;
  if (!/^[0-9a-f]{6}$/i.test(hex || '')) { root.removeProperty('--accent'); root.removeProperty('--on-accent'); return; }
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  root.setProperty('--accent', '#' + hex);
  root.setProperty('--on-accent', lum > 0.45 ? '#1d1d1f' : '#ffffff'); // texto legible sobre acentos claros (amarillo, etc.)
}
if (window.env) {
  applyAccent(env.accent);
  if (env.onAccent) env.onAccent(applyAccent);
  if (env.onMenu) env.onMenu(({ action, value }) => {
    if (action === 'rescan') doScan();
    else if (action === 'search') $('search').focus();
    else if (action === 'theme') setTheme(value);
  });
}

/* La barra flotante de Liquid Glass tapa el contenido: el contenido arranca debajo y se desliza por detrás. */
function syncToolbarHeight() {
  document.documentElement.style.setProperty('--toolbar-h', $('topbar').offsetHeight + 'px');
  document.documentElement.style.setProperty('--head-h', $('colHead').offsetHeight + 'px');
}
new ResizeObserver(syncToolbarHeight).observe($('topbar'));
new ResizeObserver(syncToolbarHeight).observe($('colHead'));
syncToolbarHeight();

/* Desenfocar el fondo mientras haya un panel abierto */
const syncModalState = () => document.body.classList.toggle('has-modal',
  !$('modal').classList.contains('hidden') || !$('pwModal').classList.contains('hidden'));
['modal', 'pwModal'].forEach((id) => new MutationObserver(syncModalState).observe($(id), { attributes: true, attributeFilter: ['class'] }));

/* ---------- Eventos ---------- */

$('search').addEventListener('input', (e) => { state.query = e.target.value; render(); });
$('rescan').addEventListener('click', doScan);
$('modalClose').addEventListener('click', closeModal);
$('modalCancel').addEventListener('click', closeModal);
$('modalConfirm').addEventListener('click', confirmUninstall);
$('modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && pwRequest) { answerPassword(null); return; }
  if (e.key === 'Escape' && !$('modal').classList.contains('hidden')) closeModal();
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); $('search').focus(); }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'r') { e.preventDefault(); doScan(); }
});
document.querySelectorAll('.th.sortable').forEach((th) => th.addEventListener('click', () => {
  const k = th.dataset.sort;
  state.sort = { key: k, dir: state.sort.key === k ? -state.sort.dir : (k === 'size' ? -1 : 1) };
  render();
}));

doScan();
