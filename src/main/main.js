'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, systemPreferences, nativeTheme, Menu } = require('electron');
const path = require('path');
const { getLocations } = require('./scanner/locations');
const { scan } = require('./scanner/scan');
const { removePaths, refreshAudioUnitCache, launchUninstaller, forgetPassword } = require('./remover');

let mainWindow = null;

const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';

/**
 * Seguridad: el renderer sólo puede pedir borrar rutas que el propio proceso
 * principal descubrió (escaneo o búsqueda de rastros) en esta sesión.
 */
const state = {
  groups: [],
  allowedPaths: new Set(),
  allowedPkgs: new Set(),
  uninstallers: new Map(),
};

const keyOf = (p) => (isMac || isWin ? p.toLowerCase() : p);

function roots() {
  if (isMac) return require('./leftovers/mac').macRoots();
  if (isWin) return require('./leftovers/win').winRoots();
  return ['/'];
}

/** Windows 11 22H2+ soporta el material acrílico (vidrio esmerilado del sistema). */
function winSupportsAcrylic() {
  if (!isWin) return false;
  const build = Number(String(require('os').release()).split('.')[2] || 0);
  return build >= 22621;
}

/** Color de acento elegido en Ajustes del Sistema (Mac) o Personalización (Windows), como RRGGBB. */
function systemAccent() {
  try {
    if (!isMac && !isWin) return '';
    const c = systemPreferences.getAccentColor(); // 'rrggbbaa'
    return /^[0-9a-f]{6}/i.test(c) ? c.slice(0, 6) : '';
  } catch { return ''; }
}

function sendAccent() {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('accent', systemAccent());
}

function createWindow() {
  // El fondo de la ventana es el material translúcido del sistema (vibrancy en Mac, acrílico en Windows 11).
  // El material sigue solo el modo claro/oscuro del sistema (nativeTheme.themeSource = 'system').
  // El tema Clásico pinta encima un fondo opaco; Liquid Glass lo deja ver con un velo mínimo.
  const material = isMac || winSupportsAcrylic();
  const win = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 760,
    minHeight: 480,
    backgroundColor: material ? '#00000000' : '#0f1115',
    transparent: false,
    ...(isMac ? {
      vibrancy: 'under-window',
      visualEffectState: 'active',
      // Centro vertical de los semáforos = centro de la barra (52 px de alto → 26 px)
      trafficLightPosition: { x: 20, y: 20 },
    } : {}),
    ...(material && isWin ? { backgroundMaterial: 'acrylic' } : {}),
    title: 'Plugin Uninstaller',
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      additionalArguments: [`--pu-material=${material ? 1 : 0}`, `--pu-accent=${systemAccent()}`],
    },
  });
  mainWindow = win;
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // Ningún link abre ventanas nuevas dentro de la app
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

function sendMenu(action, value) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('menu', { action, value });
}

/** Menú nativo: Edición (copiar/pegar en la búsqueda), Ver (tema, re-escanear), Ventana. */
function buildMenu(theme = 'glass') {
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { role: 'editMenu' },
    {
      label: 'Ver',
      submenu: [
        { label: 'Re-escanear', accelerator: 'CmdOrCtrl+R', click: () => sendMenu('rescan') },
        { label: 'Buscar', accelerator: 'CmdOrCtrl+F', click: () => sendMenu('search') },
        { type: 'separator' },
        { label: 'Tema Liquid Glass', type: 'radio', checked: theme === 'glass', click: () => sendMenu('theme', 'glass') },
        { label: 'Tema Clásico', type: 'radio', checked: theme === 'classic', click: () => sendMenu('theme', 'classic') },
        ...(isMac ? [
          { type: 'separator' },
          { label: 'Olvidar contraseña guardada', click: async () => { await require('./touchid').clear(); forgetPassword(); } },
        ] : []),
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
ipcMain.on('theme-changed', (_e, theme) => buildMenu(theme === 'classic' ? 'classic' : 'glass'));

ipcMain.handle('scan', async () => {
  const locations = await getLocations();
  const result = await scan(locations);
  state.groups = result.groups;
  state.allowedPaths = new Set();
  state.allowedPkgs = new Set();
  for (const g of result.groups) for (const i of g.items) state.allowedPaths.add(keyOf(i.path));
  return { platform: process.platform, ...result };
});

ipcMain.handle('related', async (_e, groupId) => {
  const group = state.groups.find((g) => g.id === groupId);
  if (!group) return { items: [], pkgs: [], uninstallers: [] };
  let rel = { items: [], pkgs: [], uninstallers: [] };
  try {
    if (isMac) rel = await require('./leftovers/mac').findRelatedMac(group, state.groups);
    else if (isWin) rel = await require('./leftovers/win').findRelatedWin(group, state.groups);
  } catch (err) {
    rel.error = String(err && err.message || err);
  }
  for (const it of rel.items) state.allowedPaths.add(keyOf(it.path));
  for (const p of rel.pkgs) state.allowedPkgs.add(p.id);
  for (const u of rel.uninstallers) state.uninstallers.set(u.id, u);
  return rel;
});

/* Pedido de contraseña: el proceso principal le pide a la ventana que muestre el diálogo y espera la respuesta. */
const pendingPasswords = new Map();
let passwordSeq = 0;
function askRenderer(webContents, hint) {
  return new Promise((resolve) => {
    if (webContents.isDestroyed()) { resolve(null); return; }
    const id = ++passwordSeq;
    pendingPasswords.set(id, resolve);
    const touch = isMac ? require('./touchid') : null;
    webContents.send('password:request', { id, hint: hint || '', touchId: !!(touch && touch.available()) });
  });
}

/**
 * Consigue la contraseña de administrador:
 *  1) Touch ID, si hay una contraseña guardada (una vez por sesión: después queda en memoria).
 *  2) Si no, el diálogo de la app. Si es correcta y la Mac tiene Touch ID, se guarda cifrada
 *     para que la próxima sesión alcance con la huella.
 */
function askPasswordFrom(webContents) {
  const touch = isMac ? require('./touchid') : null;
  let last = null; // { password, fromTouch }
  let triedTouch = false;
  const ask = async (hint) => {
    if (touch && !hint && !triedTouch && touch.available() && (await touch.hasStored())) {
      triedTouch = true;
      const pw = await touch.unlock();
      if (pw) { last = { password: pw, fromTouch: true }; return pw; }
    }
    const pw = await askRenderer(webContents, hint);
    last = pw ? { password: pw, fromTouch: false } : null;
    return pw;
  };
  ask.onResult = async (pw, ok) => {
    if (!touch || !last || last.password !== pw) return;
    if (last.fromTouch) { if (!ok) await touch.clear(); return; } // la guardada ya no sirve
    if (ok && touch.available()) await touch.store(pw);
  };
  return ask;
}

ipcMain.on('password:response', (_e, msg) => {
  const resolve = pendingPasswords.get(msg && msg.id);
  if (!resolve) return;
  pendingPasswords.delete(msg.id);
  resolve(typeof msg.password === 'string' && msg.password.length ? msg.password : null);
});

ipcMain.handle('remove', async (e, payload) => {
  const paths = Array.isArray(payload?.paths) ? payload.paths.filter((p) => typeof p === 'string') : [];
  const pkgIds = Array.isArray(payload?.pkgIds) ? payload.pkgIds.filter((p) => typeof p === 'string') : [];
  const rejected = paths.filter((p) => !state.allowedPaths.has(keyOf(p)));
  const allowed = paths.filter((p) => state.allowedPaths.has(keyOf(p)));
  const pkgs = pkgIds.filter((id) => state.allowedPkgs.has(id));

  const out = await removePaths({ paths: allowed, pkgIds: pkgs }, {
    trashItem: (p) => shell.trashItem(p),
    roots: roots(),
    askPassword: askPasswordFrom(e.sender),
  });
  for (const p of rejected) out.results.push({ path: p, ok: false, error: 'Ruta no autorizada.' });

  const removedAU = out.results.some((r) => r.ok && /\.component$/i.test(r.path));
  if (removedAU) await refreshAudioUnitCache();
  return out;
});

ipcMain.handle('reveal', (_e, p) => {
  if (typeof p === 'string' && state.allowedPaths.has(keyOf(p))) shell.showItemInFolder(p);
});

ipcMain.handle('runUninstaller', async (_e, id) => {
  if (!isWin) return { ok: false };
  const { listUninstallEntries, splitCommand } = require('./leftovers/win');
  if (!state.uninstallers.has(id)) return { ok: false, error: 'Desinstalador desconocido.' };
  const entry = (await listUninstallEntries()).find((e) => e.id === id);
  if (!entry) return { ok: false, error: 'Ya no figura en el registro.' };
  const { file, args } = splitCommand(entry.uninstallString);
  const r = await launchUninstaller(file, args);
  return { ok: r.ok, error: r.ok ? '' : r.stderr };
});

ipcMain.handle('confirm', async (e, { message, detail }) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Cancelar', 'Continuar'], defaultId: 1, cancelId: 0, message, detail });
  return r.response === 1;
});

/* --selftest=<archivo>: lo usa la compilación automática para verificar que la app
   armada arranca y escanea, sin abrir ventanas. Escribe el resultado en JSON. */
const selftestArg = process.argv.find((a) => a.startsWith('--selftest'));
if (selftestArg) {
  app.whenReady().then(async () => {
    const out = selftestArg.includes('=') ? selftestArg.split('=').slice(1).join('=') : '';
    let result;
    try {
      const locations = await getLocations();
      const r = await scan(locations);
      result = { ok: true, platform: process.platform, version: app.getVersion(), locations: locations.length, plugins: r.groups.length };
    } catch (err) {
      result = { ok: false, error: String(err && err.stack || err) };
    }
    const text = JSON.stringify(result);
    if (out) require('fs').writeFileSync(out, text); else console.log(text);
    app.exit(result.ok ? 0 : 1);
  });
} else app.whenReady().then(() => {
  nativeTheme.themeSource = 'system';
  if (isMac) require('./touchid').removeLegacy();
  buildMenu();
  createWindow();
  if (isMac) systemPreferences.subscribeNotification('AppleColorPreferencesChangedNotification', sendAccent);
  if (isWin) systemPreferences.on('accent-color-changed', sendAccent);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

// En Mac, cerrar la ventana cierra la app: así "una vez por sesión" es literal y la contraseña no queda en memoria.
app.on('window-all-closed', () => { forgetPassword(); app.quit(); });
app.on('before-quit', forgetPassword);
