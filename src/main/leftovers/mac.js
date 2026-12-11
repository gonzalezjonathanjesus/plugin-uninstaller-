'use strict';
const path = require('path').posix;
const os = require('os');
const { macLocations } = require('../scanner/locations');
const { findByName } = require('./heuristics');
const receipts = require('./receipts');
const { normalize, stripFormatSuffix } = require('../util/names');
const { readdirSafe, sizeOf, isInside } = require('../util/fsx');

/** Carpetas estructurales de macOS: nunca se borran, sólo cosas adentro. */
function macRoots(home = os.homedir()) {
  const H = (p) => path.join(home, p);
  const base = [
    '/Applications', '/Library', '/Users/Shared', '/usr/local', '/usr/local/lib', '/usr/local/bin',
    '/Library/Application Support', '/Library/Audio', '/Library/Audio/Plug-Ins', '/Library/Audio/Presets',
    '/Library/Audio/Sounds', '/Library/Audio/Apple Loops', '/Library/Preferences', '/Library/Documentation',
    '/Library/Frameworks', '/Library/LaunchAgents', '/Library/LaunchDaemons', '/Library/PrivilegedHelperTools',
    '/Library/Caches', '/Library/Application Support/Avid', '/Library/Application Support/Avid/Audio',
    home, H('Applications'), H('Documents'), H('Music'), H('Desktop'), H('Downloads'),
    H('Library'), H('Library/Application Support'), H('Library/Audio'), H('Library/Audio/Plug-Ins'),
    H('Library/Audio/Presets'), H('Library/Preferences'), H('Library/Caches'), H('Library/LaunchAgents'),
  ];
  return [...new Set([...base, ...macLocations(home).map((l) => l.dir)])];
}

function heuristicRoots(home = os.homedir()) {
  return [
    '/Library/Application Support',
    path.join(home, 'Library/Application Support'),
    '/Library/Audio/Presets',
    path.join(home, 'Library/Audio/Presets'),
  ];
}

/** Preferencias y cachés cuyo nombre empieza con el bundle id del plugin. */
async function prefsAndCaches(group, home = os.homedir()) {
  const ids = [...new Set(group.items.map((i) => stripFormatSuffix(i.bundleId)).filter((id) => id.split('.').length >= 3))];
  const nameKey = normalize(group.name);
  const out = [];
  const dirs = [
    [path.join(home, 'Library/Preferences'), 'Preferencias'],
    ['/Library/Preferences', 'Preferencias'],
    [path.join(home, 'Library/Caches'), 'Caché'],
  ];
  for (const [dir, label] of dirs) {
    for (const e of await readdirSafe(dir)) {
      const lower = e.name.toLowerCase();
      const full = path.join(dir, e.name);
      const byId = ids.find((id) => lower === id.toLowerCase() || lower.startsWith(id.toLowerCase() + '.'));
      if (byId) {
        out.push({ path: full, reason: `${label} (${byId})`, checked: true, category: 'prefs' });
      } else if (label === 'Preferencias' && nameKey.length >= 5 && normalize(e.name.replace(/\.plist$/i, '')).includes(nameKey)) {
        out.push({ path: full, reason: `${label} — el nombre coincide`, checked: false, category: 'prefs' });
      }
    }
  }
  return out;
}

/**
 * Rastros de un grupo en macOS.
 * @returns { items: [...], pkgs: [{ id, checked, note }] }
 */
async function findRelatedMac(group, allGroups, home = os.homedir()) {
  const groupPaths = group.items.map((i) => i.path);
  const otherPluginPaths = allGroups.filter((g) => g.id !== group.id).flatMap((g) => g.items.map((i) => i.path));
  const roots = macRoots(home);
  const items = [];
  const pkgs = [];

  // 1) Recibos del instalador
  const pkgIds = new Set();
  for (const p of groupPaths) for (const id of await receipts.pkgIdsFor(p)) pkgIds.add(id);
  for (const id of pkgIds) {
    const files = await receipts.pkgFiles(id);
    const { items: found, sharedWith } = await receipts.collapseReceipt({ files, groupPaths, otherPluginPaths, roots });
    const shared = sharedWith.length > 0;
    const sharedNames = sharedWith.map((p) => path.basename(p)).slice(0, 4).join(', ');
    for (const f of found) {
      items.push({
        path: f.path,
        reason: shared ? `Instalado por ${id} (que también instaló ${sharedNames}${sharedWith.length > 4 ? '…' : ''})` : `Instalado por el mismo paquete (${id})`,
        checked: !shared,
        warn: shared,
        category: 'receipt',
      });
    }
    pkgs.push({
      id,
      checked: !shared,
      note: shared ? `Este recibo también corresponde a: ${sharedNames}` : 'Borra el registro del instalador (pkgutil --forget)',
    });
  }

  // 2) Preferencias y cachés
  items.push(...(await prefsAndCaches(group, home)));

  // 3) Coincidencias por nombre / fabricante
  const otherVendorCount = group.vendorKey
    ? allGroups.filter((g) => g.id !== group.id && g.vendorKey === group.vendorKey).length
    : 0;
  items.push(...(await findByName({ group, roots: heuristicRoots(home), otherPluginPaths, otherVendorCount, pathMod: path })));

  return { items: await finalize(items, groupPaths, roots), pkgs, uninstallers: [] };
}

/** Quita duplicados, lo que ya está cubierto por otro elemento y cualquier raíz; agrega tamaño. */
async function finalize(items, groupPaths, roots) {
  const out = [];
  const rank = { receipt: 0, prefs: 1, name: 2, vendor: 3 };
  items.sort((a, b) => (rank[a.category] ?? 9) - (rank[b.category] ?? 9) || a.path.length - b.path.length);
  for (const it of items) {
    if (roots.some((r) => isInside(r, it.path, false))) continue; // es una raíz o la contiene
    if (groupPaths.some((g) => isInside(it.path, g, false))) continue; // ya está como archivo del plugin
    if (out.some((o) => o.path === it.path)) continue;
    out.push(it);
  }
  for (const it of out) it.size = await sizeOf(it.path);
  return out;
}

module.exports = { findRelatedMac, macRoots, heuristicRoots, prefsAndCaches, finalize };
