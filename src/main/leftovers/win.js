'use strict';
const path = require('path').win32;
const { winEnv, winLocations, parseRegQuery } = require('../scanner/locations');
const { findByName } = require('./heuristics');
const { normalize } = require('../util/names');
const { run } = require('../util/exec');
const { sizeOf, isInside } = require('../util/fsx');

const UNINSTALL_KEYS = [
  'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
];

let uninstallCache = null;

/** Programas registrados en "Agregar o quitar programas". */
async function listUninstallEntries(force = false) {
  if (uninstallCache && !force) return uninstallCache;
  const entries = [];
  for (const key of UNINSTALL_KEYS) {
    const r = await run('reg', ['query', key, '/s']);
    if (!r.ok) continue;
    for (const e of parseRegQuery(r.stdout)) {
      const v = e.values;
      if (!v.DisplayName || !v.UninstallString) continue;
      if (v.SystemComponent === '0x1') continue;
      entries.push({
        id: e.key,
        displayName: v.DisplayName,
        publisher: v.Publisher || '',
        version: v.DisplayVersion || '',
        uninstallString: v.UninstallString,
        installLocation: v.InstallLocation || '',
      });
    }
  }
  uninstallCache = entries;
  return entries;
}

function matchUninstallers(group, entries) {
  const nameKey = normalize(group.name);
  if (nameKey.length < 3) return [];
  return entries.filter((e) => {
    const dn = normalize(e.displayName);
    return dn === nameKey || (nameKey.length >= 4 && dn.includes(nameKey));
  });
}

/** "C:\x\unins000.exe" /SILENT  →  { file, args }. MsiExec /I{…} → /X{…} (desinstalar). */
function splitCommand(cmd) {
  const s = String(cmd).trim();
  let file, args;
  if (s.startsWith('"')) {
    const end = s.indexOf('"', 1);
    file = s.slice(1, end === -1 ? undefined : end);
    args = end === -1 ? '' : s.slice(end + 1).trim();
  } else {
    const m = s.match(/^(.*?\.exe)(\s+.*)?$/i);
    file = m ? m[1] : s;
    args = m && m[2] ? m[2].trim() : '';
  }
  if (/msiexec(\.exe)?$/i.test(file)) args = args.replace(/\/I\s*\{/i, '/X{');
  return { file, args };
}

function winRoots(env = process.env) {
  const w = winEnv(env);
  const base = [
    w.pf, w.pf86, w.cpf, w.cpf86, w.local, w.roaming, w.programData, w.documents,
    path.join(w.local, 'Programs'), path.join(w.local, 'Programs', 'Common'),
    path.join(w.cpf, 'Avid'), path.join(w.cpf, 'Avid', 'Audio'), path.join(w.cpf86, 'Avid'), path.join(w.cpf86, 'Avid', 'Audio'),
    path.join(w.pf, 'Steinberg'), path.join(w.cpf, 'Steinberg'), path.join(w.pf86, 'Steinberg'), path.join(w.cpf86, 'Steinberg'),
    'C:\\', 'C:\\Windows', env.USERPROFILE || 'C:\\Users',
  ];
  return [...new Set([...base, ...winLocations(env).map((l) => l.dir)])];
}

function winHeuristicRoots(env = process.env) {
  const w = winEnv(env);
  return [w.pf, w.pf86, w.cpf, w.cpf86, w.programData, w.roaming, w.local, w.documents];
}

async function findRelatedWin(group, allGroups, env = process.env) {
  const groupPaths = group.items.map((i) => i.path);
  const otherPluginPaths = allGroups.filter((g) => g.id !== group.id).flatMap((g) => g.items.map((i) => i.path));
  const roots = winRoots(env);
  const otherVendorCount = group.vendorKey
    ? allGroups.filter((g) => g.id !== group.id && g.vendorKey === group.vendorKey).length
    : 0;

  const uninstallers = matchUninstallers(group, await listUninstallEntries());
  const items = await findByName({ group, roots: winHeuristicRoots(env), otherPluginPaths, otherVendorCount, pathMod: path });

  // Carpeta de instalación declarada por el desinstalador oficial
  for (const u of uninstallers) {
    if (u.installLocation && !otherPluginPaths.some((o) => isInside(o, u.installLocation, true))) {
      items.push({ path: u.installLocation.replace(/[\\/]+$/, ''), reason: `Carpeta de instalación de “${u.displayName}”`, checked: false, category: 'receipt' });
    }
  }

  const out = [];
  for (const it of items) {
    if (roots.some((r) => isInside(r, it.path, true))) continue;
    if (groupPaths.some((g) => isInside(it.path, g, true))) continue;
    if (out.some((o) => o.path.toLowerCase() === it.path.toLowerCase())) continue;
    out.push(it);
  }
  for (const it of out) it.size = await sizeOf(it.path);

  return {
    items: out,
    pkgs: [],
    uninstallers: uninstallers.map((u) => ({ id: u.id, displayName: u.displayName, publisher: u.publisher, version: u.version })),
  };
}

module.exports = { findRelatedWin, listUninstallEntries, matchUninstallers, splitCommand, winRoots };
