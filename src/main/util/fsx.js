'use strict';
const fsp = require('fs/promises');
const path = require('path');

async function exists(p) {
  try { await fsp.lstat(p); return true; } catch { return false; }
}

async function readdirSafe(dir) {
  try { return await fsp.readdir(dir, { withFileTypes: true }); } catch { return []; }
}

/** Tamaño en bytes de un archivo o carpeta (sin seguir symlinks). */
async function sizeOf(p) {
  let st;
  try { st = await fsp.lstat(p); } catch { return 0; }
  if (!st.isDirectory()) return st.size;
  let total = 0;
  for (const e of await readdirSafe(p)) total += await sizeOf(path.join(p, e.name));
  return total;
}

/** Ejecuta fn sobre items con concurrencia limitada. */
async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const idx = i++; out[idx] = await fn(items[idx], idx); }
  });
  await Promise.all(workers);
  return out;
}

/** true si `child` es igual a `parent` o está adentro. */
function isInside(child, parent, caseInsensitive = process.platform === 'win32') {
  let c = path.resolve(child), p = path.resolve(parent);
  if (caseInsensitive) { c = c.toLowerCase(); p = p.toLowerCase(); }
  if (c === p) return true;
  return c.startsWith(p.endsWith(path.sep) ? p : p + path.sep);
}

module.exports = { exists, readdirSafe, sizeOf, pool, isInside };
