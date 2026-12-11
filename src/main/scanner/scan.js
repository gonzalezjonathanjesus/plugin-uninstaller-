'use strict';
const fsp = require('fs/promises');
const path = require('path');
const { readPluginMeta } = require('./metadata');
const { displayName, groupKey, normalize, vendorFromBundleId } = require('../util/names');
const { sizeOf, pool, readdirSafe } = require('../util/fsx');

const MAX_DEPTH = 6;
const FORMAT_ORDER = ['AU', 'VST3', 'VST2', 'CLAP', 'AAX'];

/** Recorre una carpeta de plugins. Los bundles (.vst3, .component…) no se recorren por dentro. */
async function walk(dir, loc, depth, out, visitedDirs) {
  let real;
  try { real = await fsp.realpath(dir); } catch { return; }
  if (visitedDirs.has(real)) return; // evita loops de symlinks
  visitedDirs.add(real);

  for (const e of await readdirSafe(dir)) {
    if (e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    let isDir = e.isDirectory();
    let isFile = e.isFile();
    if (e.isSymbolicLink()) {
      try { const st = await fsp.stat(full); isDir = st.isDirectory(); isFile = st.isFile(); } catch { continue; }
    }
    const ext = path.extname(e.name).toLowerCase();
    if (loc.exts.includes(ext) && (isDir || isFile)) {
      out.push({ path: full, isBundle: isDir, format: loc.format, scope: loc.scope, root: loc.dir });
      continue;
    }
    if (isDir && depth < MAX_DEPTH) await walk(full, loc, depth + 1, out, visitedDirs);
  }
}

async function findPluginFiles(locations) {
  const found = [];
  for (const loc of locations) {
    const list = [];
    await walk(loc.dir, loc, 0, list, new Set());
    found.push(...list);
  }
  // Misma ruta real declarada dos veces (symlinks / carpetas repetidas) → una sola
  const seen = new Set();
  const unique = [];
  for (const f of found) {
    let real = f.path;
    try { real = await fsp.realpath(f.path); } catch {}
    const k = process.platform === 'win32' ? real.toLowerCase() : real;
    if (seen.has(k)) continue;
    seen.add(k);
    unique.push(f);
  }
  return unique;
}

/** Carpeta intermedia entre la raíz de formato y el plugin (p. ej. VST3/FabFilter/Pro-Q 3.vst3). */
function subfolderVendor(item) {
  const rel = path.relative(item.root, path.dirname(item.path));
  if (!rel || rel.startsWith('..')) return '';
  return rel.split(path.sep)[0];
}

async function enrich(items) {
  return pool(items, 16, async (it) => {
    const meta = await readPluginMeta(it);
    const size = await sizeOf(it.path);
    return {
      ...it,
      id: it.path,
      name: displayName(it.path),
      bundleId: meta.bundleId || '',
      version: meta.version || '',
      vendorMeta: meta.vendor || '',
      vendorFolder: subfolderVendor(it),
      size,
    };
  });
}

function pickVendor(items) {
  // Prioridad: metadatos (AU/VST3) > subcarpeta del fabricante > bundle id
  for (const it of items) if (it.vendorMeta) return it.vendorMeta;
  for (const it of items) if (it.vendorFolder) return it.vendorFolder;
  for (const it of items) { const v = vendorFromBundleId(it.bundleId); if (v) return v; }
  return '';
}

/** "1.7.1.5024" antes que "67329" (número de compilación, típico en el Info.plist de los AU). */
function pickVersion(list) {
  const withDots = list.find((i) => /\d+\.\d+/.test(i.version || ''));
  return (withDots || list.find((i) => i.version) || {}).version || '';
}

function groupItems(items) {
  const map = new Map();
  for (const it of items) {
    const key = groupKey(it.name) || normalize(it.path);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(it);
  }
  const groups = [];
  for (const [key, list] of map) {
    list.sort((a, b) => FORMAT_ORDER.indexOf(a.format) - FORMAT_ORDER.indexOf(b.format) || a.path.localeCompare(b.path));
    const formats = [...new Set(list.map((i) => i.format))].sort((a, b) => FORMAT_ORDER.indexOf(a) - FORMAT_ORDER.indexOf(b));
    const vendor = pickVendor(list);
    groups.push({
      id: 'g:' + key,
      key,
      name: list[0].name,
      vendor,
      vendorKey: normalize(vendor),
      version: pickVersion(list),
      formats,
      scopes: [...new Set(list.map((i) => i.scope))],
      size: list.reduce((s, i) => s + i.size, 0),
      items: list.map(({ vendorMeta, vendorFolder, root, ...rest }) => rest),
    });
  }
  groups.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  return groups;
}

async function scan(locations) {
  const t0 = Date.now();
  const files = await findPluginFiles(locations);
  const items = await enrich(files);
  const groups = groupItems(items);
  return {
    groups,
    scannedDirs: locations.map((l) => ({ dir: l.dir, format: l.format })),
    durationMs: Date.now() - t0,
  };
}

module.exports = { scan, findPluginFiles, groupItems, FORMAT_ORDER };
