'use strict';
const fsp = require('fs/promises');
const path = require('path');
const plist = require('plist');
const bplist = require('bplist-parser');

async function readPlist(file) {
  const buf = await fsp.readFile(file);
  if (buf.subarray(0, 6).toString('ascii') === 'bplist') {
    const parsed = bplist.parseBuffer(buf);
    return Array.isArray(parsed) ? parsed[0] : parsed;
  }
  return plist.parse(buf.toString('utf8'));
}

/** moduleinfo.json de VST3 es JSON5: tolera comas finales y comentarios. */
function parseRelaxedJson(text) {
  const cleaned = String(text)
    .replace(/^﻿/, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/,\s*([}\]])/g, '$1');
  return JSON.parse(cleaned);
}

/**
 * Lee metadatos de un plugin. Nunca falla: devuelve lo que encuentre.
 * { bundleId?, version?, vendor? }
 */
async function readPluginMeta(item) {
  const meta = {};
  if (!item.isBundle) return meta;

  try {
    const info = await readPlist(path.join(item.path, 'Contents', 'Info.plist'));
    if (info && typeof info === 'object') {
      if (typeof info.CFBundleIdentifier === 'string') meta.bundleId = info.CFBundleIdentifier;
      // ShortVersionString es la versión visible ("1.7.1"); CFBundleVersion suele ser un número de compilación
      const short = info.CFBundleShortVersionString;
      const v = short != null && String(short).trim() ? short : info.CFBundleVersion;
      if (v != null) meta.version = String(v);
      const ac = Array.isArray(info.AudioComponents) ? info.AudioComponents[0] : null;
      if (ac && typeof ac.name === 'string' && ac.name.includes(':')) {
        meta.vendor = ac.name.split(':')[0].trim();
      }
    }
  } catch { /* sin Info.plist */ }

  try {
    const txt = await fsp.readFile(path.join(item.path, 'Contents', 'Resources', 'moduleinfo.json'), 'utf8');
    const mi = parseRelaxedJson(txt);
    const fi = mi['Factory Info'] || mi.FactoryInfo || {};
    if (!meta.vendor && typeof fi.Vendor === 'string') meta.vendor = fi.Vendor.trim();
    if (!meta.version && mi.Version != null) meta.version = String(mi.Version);
  } catch { /* sin moduleinfo.json */ }

  return meta;
}

module.exports = { readPlist, readPluginMeta, parseRelaxedJson };
