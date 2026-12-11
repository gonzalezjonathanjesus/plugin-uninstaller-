'use strict';
const path = require('path');

const PLUGIN_EXT_RE = /\.(component|vst3|vst|clap|aaxplugin|dll)$/i;

/** Minúsculas, sin acentos, sólo letras y números. */
function normalize(s) {
  return String(s || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** Nombre visible de un plugin a partir de su archivo. */
function displayName(file) {
  return path.basename(file).replace(PLUGIN_EXT_RE, '');
}

/**
 * Clave para agrupar el mismo plugin en distintos formatos
 * ("Serum.vst3", "Serum.component", "Serum_x64.dll" → "serum").
 */
function groupKey(name) {
  let n = String(name).toLowerCase().trim();
  n = n.replace(/[\s_.\-(]*(x64|x86|64[\s-]?bits?|32[\s-]?bits?|win64|win32)\)?$/i, '');
  return normalize(n);
}

const TLDS = new Set(['com', 'net', 'org', 'de', 'fr', 'io', 'uk', 'co', 'it', 'es', 'nl', 'se', 'ch', 'at', 'jp', 'ru', 'pl', 'be', 'fi', 'dk', 'no', 'au', 'ca', 'us']);

/** "com.fabfilter.Pro-Q.3" → "Fabfilter" (sólo como último recurso). */
function vendorFromBundleId(id) {
  if (!id || typeof id !== 'string') return '';
  const parts = id.split('.');
  if (parts.length < 2) return '';
  const v = TLDS.has(parts[0].toLowerCase()) ? parts[1] : parts[0];
  if (!v) return '';
  return v.charAt(0).toUpperCase() + v.slice(1);
}

/** Quita sufijos de formato de un bundle id para comparar con preferencias. */
function stripFormatSuffix(id) {
  return String(id || '').replace(/\.(au|vst3?|component|clap|aax|aaxplugin|audiounit|plugin)$/i, '');
}

module.exports = { normalize, displayName, groupKey, vendorFromBundleId, stripFormatSuffix, PLUGIN_EXT_RE };
