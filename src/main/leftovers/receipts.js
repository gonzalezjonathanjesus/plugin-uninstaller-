'use strict';
/**
 * Recibos de instalación de macOS (pkgutil).
 *
 * Un .pkg deja un "recibo" con la lista de todo lo que instaló. Si el plugin
 * vino de un .pkg, de ahí salen los rastros reales (presets, librerías,
 * carpetas de soporte), sin adivinar por nombre.
 */
const fsp = require('fs/promises');
const path = require('path').posix;
const { run } = require('../util/exec');

const BUNDLE_RE = /\.(component|vst|vst3|clap|aaxplugin|app|bundle|framework|plugin|kext|mdimporter|prefPane|qlgenerator|xpc)$/i;
const MAX_OWNERSHIP_ENTRIES = 50000;
const MAX_DEPTH_BELOW_ROOT = 3;
const IGNORED_FILES = new Set(['.DS_Store', 'Icon\r']);

/** Ruta → "unidad" (la raíz del bundle si está dentro de uno). */
function unitOf(p) {
  const segs = p.split('/');
  for (let i = 1; i < segs.length; i++) {
    if (BUNDLE_RE.test(segs[i])) return segs.slice(0, i + 1).join('/');
  }
  return p;
}

function parseFileInfo(text) {
  const ids = [];
  for (const line of String(text).split('\n')) {
    const m = line.match(/^pkgid:\s*(.+)$/);
    if (m) ids.push(m[1].trim());
  }
  return [...new Set(ids)];
}

function parsePkgInfo(text) {
  const info = {};
  for (const line of String(text).split('\n')) {
    const m = line.match(/^([\w-]+):\s?(.*)$/);
    if (m) info[m[1]] = m[2].trim();
  }
  return { volume: info.volume || '/', location: info.location || '' };
}

async function pkgIdsFor(filePath) {
  const r = await run('/usr/sbin/pkgutil', ['--file-info', filePath]);
  return r.ok ? parseFileInfo(r.stdout) : [];
}

async function pkgFiles(pkgId) {
  const info = await run('/usr/sbin/pkgutil', ['--pkg-info', pkgId]);
  if (!info.ok) return [];
  const { volume, location } = parsePkgInfo(info.stdout);
  const files = await run('/usr/sbin/pkgutil', ['--files', pkgId]);
  if (!files.ok) return [];
  const base = path.join(volume || '/', location || '');
  return files.stdout.split('\n').filter(Boolean).map((rel) => path.join(base, rel));
}

async function lstatSafe(p) { try { return await fsp.lstat(p); } catch { return null; } }

/**
 * ¿Todo lo que hay en `dir` en disco pertenece a este paquete?
 * (Si hay un solo archivo ajeno, la carpeta NO se borra entera.)
 */
async function fullyOwned(dir, pkgUnits, protectedUnits) {
  let count = 0;
  let anyFile = false;
  async function visit(d) {
    let entries;
    try { entries = await fsp.readdir(d, { withFileTypes: true }); } catch { return false; }
    for (const e of entries) {
      if (++count > MAX_OWNERSHIP_ENTRIES) return false;
      if (IGNORED_FILES.has(e.name)) continue;
      const full = path.join(d, e.name);
      if (protectedUnits.has(full)) return false;
      if (e.isDirectory() && !BUNDLE_RE.test(e.name)) {
        if (!(await visit(full))) return false;
        continue;
      }
      if (!pkgUnits.has(full)) return false;
      anyFile = true;
    }
    return true;
  }
  const ok = await visit(dir);
  return ok && anyFile;
}

/**
 * Reduce la lista de archivos de un recibo a pocos elementos borrables.
 *
 * @param files            rutas absolutas del recibo (archivos y carpetas)
 * @param groupPaths       plugins del grupo a desinstalar (ya listados aparte)
 * @param otherPluginPaths plugins de OTROS grupos (nunca se tocan)
 * @param roots            carpetas estructurales que jamás se borran (/Library/Application Support, …)
 * @returns { items: [{path, owned}], sharedWith: [rutas de otros plugins en el mismo paquete] }
 */
async function collapseReceipt({ files, groupPaths, otherPluginPaths, roots }) {
  const units = new Set(files.map(unitOf));
  const groupSet = new Set(groupPaths);
  const otherSet = new Set(otherPluginPaths);
  const sharedWith = [...units].filter((u) => otherSet.has(u));

  const candidates = [];
  for (const u of units) {
    if (groupSet.has(u) || otherSet.has(u)) continue;
    const st = await lstatSafe(u);
    if (!st) continue; // ya no existe
    if (st.isDirectory() && !BUNDLE_RE.test(path.basename(u))) continue; // carpeta estructural
    candidates.push(u);
  }
  if (!candidates.length) return { items: [], sharedWith };

  const sortedRoots = [...roots].sort((a, b) => b.length - a.length);
  const rootOf = (p) => sortedRoots.find((r) => p.startsWith(r + '/'));
  const candSet = new Set(candidates);
  const emitted = [];

  async function resolve(dir, depth) {
    const under = candidates.filter((c) => c.startsWith(dir + '/'));
    if (!under.length) return;
    if (!roots.includes(dir) && units.has(dir) && (await fullyOwned(dir, units, otherSet))) {
      emitted.push({ path: dir, owned: true });
      return;
    }
    if (depth >= MAX_DEPTH_BELOW_ROOT) {
      for (const c of under) emitted.push({ path: c, owned: true });
      return;
    }
    const children = new Set(under.map((c) => path.join(dir, c.slice(dir.length + 1).split('/')[0])));
    for (const child of children) {
      if (candSet.has(child) && !roots.includes(child)) emitted.push({ path: child, owned: true });
      else await resolve(child, depth + 1);
    }
  }

  const byRoot = new Map();
  for (const c of candidates) {
    const r = rootOf(c);
    if (!r) { emitted.push({ path: c, owned: true }); continue; }
    if (!byRoot.has(r)) byRoot.set(r, []);
    byRoot.get(r).push(c);
  }
  for (const [r, list] of byRoot) {
    const tops = new Set(list.map((c) => path.join(r, c.slice(r.length + 1).split('/')[0])));
    for (const t of tops) {
      if (roots.includes(t)) { await resolve(t, 1); continue; } // raíz anidada: nunca se emite
      if (candSet.has(t)) emitted.push({ path: t, owned: true });
      else await resolve(t, 1);
    }
  }

  // Sin duplicados ni elementos contenidos en otro ya emitido; nunca una raíz.
  emitted.sort((a, b) => a.path.length - b.path.length);
  const final = [];
  for (const e of emitted) {
    if (roots.includes(e.path)) continue;
    if (final.some((f) => e.path === f.path || e.path.startsWith(f.path + '/'))) continue;
    final.push(e);
  }
  return { items: final, sharedWith };
}

module.exports = { unitOf, parseFileInfo, parsePkgInfo, pkgIdsFor, pkgFiles, collapseReceipt, fullyOwned, BUNDLE_RE };
