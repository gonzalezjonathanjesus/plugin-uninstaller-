'use strict';
const path = require('path');
const { normalize } = require('../util/names');
const { readdirSafe, isInside } = require('../util/fsx');

/**
 * Busca carpetas/archivos que coinciden por nombre con el plugin o con su fabricante
 * en carpetas de soporte (Application Support, Presets, AppData, ProgramData…).
 *
 * Todo lo que devuelve va DESMARCADO: es una sugerencia, el usuario decide.
 * Nunca sugiere algo que contenga plugins de otros grupos.
 */
async function findByName({ group, roots, otherPluginPaths, otherVendorCount, pathMod = path }) {
  const nameKey = normalize(group.name);
  const vendorKey = group.vendorKey || '';
  const out = [];

  const nameMatches = (n) => n === nameKey || (nameKey.length >= 5 && n.includes(nameKey));
  const containsOtherPlugin = (p) => otherPluginPaths.some((o) => isInside(o, p));

  for (const root of roots) {
    for (const e of await readdirSafe(root)) {
      if (e.name.startsWith('.')) continue;
      const full = pathMod.join(root, e.name);
      const n = normalize(e.name.replace(/\.(plist|json|xml|txt|log)$/i, ''));
      if (!n) continue;

      const isVendor = vendorKey.length >= 3 && n === vendorKey;
      if (nameMatches(n) && !isVendor) {
        if (!containsOtherPlugin(full)) {
          out.push({ path: full, reason: `El nombre coincide con “${group.name}”`, checked: false, category: 'name' });
        }
        continue;
      }
      if (isVendor && e.isDirectory()) {
        // Dentro de la carpeta del fabricante, buscar la subcarpeta del plugin
        let foundInside = false;
        for (const c of await readdirSafe(full)) {
          const cn = normalize(c.name);
          if (cn && nameMatches(cn)) {
            const cfull = pathMod.join(full, c.name);
            if (!containsOtherPlugin(cfull)) {
              out.push({ path: cfull, reason: `Carpeta de “${group.name}” dentro de ${e.name}`, checked: false, category: 'name' });
              foundInside = true;
            }
          }
        }
        if (!containsOtherPlugin(full)) {
          const shared = otherVendorCount > 0
            ? `Carpeta del fabricante — compartida con ${otherVendorCount} plugin${otherVendorCount === 1 ? '' : 's'} más de ${group.vendor}`
            : `Carpeta del fabricante ${group.vendor} (no quedan otros plugins suyos)`;
          out.push({ path: full, reason: shared, checked: false, category: 'vendor', warn: otherVendorCount > 0 || foundInside });
        }
      }
    }
  }
  return out;
}

module.exports = { findByName };
