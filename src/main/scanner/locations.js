'use strict';
const path = require('path');
const os = require('os');
const { run } = require('../util/exec');

/**
 * Cada ubicación: { dir, format, exts, scope }
 *  - format: AU | VST2 | VST3 | CLAP | AAX
 *  - exts:   extensiones que identifican un plugin en esa carpeta
 *  - scope:  'system' (todos los usuarios) | 'user'
 */

function macLocations(home = os.homedir()) {
  const out = [];
  const bases = [['/Library/Audio/Plug-Ins', 'system'], [path.join(home, 'Library/Audio/Plug-Ins'), 'user']];
  for (const [base, scope] of bases) {
    out.push({ dir: path.join(base, 'Components'), format: 'AU', exts: ['.component'], scope });
    out.push({ dir: path.join(base, 'VST'), format: 'VST2', exts: ['.vst'], scope });
    out.push({ dir: path.join(base, 'VST3'), format: 'VST3', exts: ['.vst3'], scope });
    out.push({ dir: path.join(base, 'CLAP'), format: 'CLAP', exts: ['.clap'], scope });
  }
  out.push({ dir: '/Library/Application Support/Avid/Audio/Plug-Ins', format: 'AAX', exts: ['.aaxplugin'], scope: 'system' });
  out.push({ dir: path.join(home, 'Library/Application Support/Avid/Audio/Plug-Ins'), format: 'AAX', exts: ['.aaxplugin'], scope: 'user' });
  return out;
}

function winEnv(env = process.env) {
  const pf = env.ProgramFiles || 'C:\\Program Files';
  const pf86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  return {
    pf,
    pf86,
    cpf: env.CommonProgramFiles || path.win32.join(pf, 'Common Files'),
    cpf86: env['CommonProgramFiles(x86)'] || path.win32.join(pf86, 'Common Files'),
    local: env.LOCALAPPDATA || path.win32.join(env.USERPROFILE || 'C:\\Users\\Default', 'AppData', 'Local'),
    roaming: env.APPDATA || path.win32.join(env.USERPROFILE || 'C:\\Users\\Default', 'AppData', 'Roaming'),
    programData: env.ProgramData || 'C:\\ProgramData',
    documents: path.win32.join(env.USERPROFILE || 'C:\\Users\\Default', 'Documents'),
  };
}

function winLocations(env = process.env, extraVst2Dirs = []) {
  const w = winEnv(env);
  const j = path.win32.join;
  const out = [];
  for (const cpf of [w.cpf, w.cpf86]) {
    out.push({ dir: j(cpf, 'VST3'), format: 'VST3', exts: ['.vst3'], scope: 'system' });
    out.push({ dir: j(cpf, 'CLAP'), format: 'CLAP', exts: ['.clap'], scope: 'system' });
    out.push({ dir: j(cpf, 'Avid', 'Audio', 'Plug-Ins'), format: 'AAX', exts: ['.aaxplugin'], scope: 'system' });
    out.push({ dir: j(cpf, 'VST2'), format: 'VST2', exts: ['.dll'], scope: 'system' });
    out.push({ dir: j(cpf, 'Steinberg', 'VST2'), format: 'VST2', exts: ['.dll'], scope: 'system' });
  }
  out.push({ dir: j(w.local, 'Programs', 'Common', 'VST3'), format: 'VST3', exts: ['.vst3'], scope: 'user' });
  out.push({ dir: j(w.local, 'Programs', 'Common', 'CLAP'), format: 'CLAP', exts: ['.clap'], scope: 'user' });
  for (const pf of [w.pf, w.pf86]) {
    out.push({ dir: j(pf, 'VSTPlugins'), format: 'VST2', exts: ['.dll'], scope: 'system' });
    out.push({ dir: j(pf, 'Steinberg', 'VSTPlugins'), format: 'VST2', exts: ['.dll'], scope: 'system' });
  }
  for (const d of extraVst2Dirs) out.push({ dir: d, format: 'VST2', exts: ['.dll'], scope: 'system' });
  return dedupeLocations(out, true);
}

function dedupeLocations(list, caseInsensitive) {
  const seen = new Set();
  return list.filter((l) => {
    const k = (caseInsensitive ? l.dir.toLowerCase() : l.dir).replace(/[\\/]+$/, '') + '|' + l.format;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Parsea la salida de `reg query ... [/s]` → [{ key, values: { Nombre: valor } }] */
function parseRegQuery(text) {
  const out = [];
  let cur = null;
  for (const raw of String(text).split(/\r?\n/)) {
    if (!raw.trim()) continue;
    if (/^HKEY_/i.test(raw)) { cur = { key: raw.trim(), values: {} }; out.push(cur); continue; }
    const m = raw.match(/^\s{2,}(.+?)\s{2,}(REG_\w+)\s{2,}(.*)$/) || raw.match(/^\s{2,}(.+?)\s{2,}(REG_\w+)\s*$/);
    if (m && cur) cur.values[m[1].trim()] = (m[3] || '').trim();
  }
  return out;
}

/** Carpetas VST2 personalizadas declaradas en el registro (HKLM\SOFTWARE\VST). */
async function winRegistryVst2Dirs() {
  const dirs = [];
  for (const key of ['HKLM\\SOFTWARE\\VST', 'HKLM\\SOFTWARE\\WOW6432Node\\VST', 'HKCU\\SOFTWARE\\VST']) {
    const r = await run('reg', ['query', key, '/v', 'VSTPluginsPath']);
    if (!r.ok) continue;
    for (const entry of parseRegQuery(r.stdout)) {
      const v = entry.values.VSTPluginsPath;
      if (v) dirs.push(v.replace(/%([^%]+)%/g, (_, n) => process.env[n] || `%${n}%`));
    }
  }
  return dirs;
}

async function getLocations() {
  if (process.platform === 'darwin') return macLocations();
  if (process.platform === 'win32') return winLocations(process.env, await winRegistryVst2Dirs());
  return [];
}

module.exports = { macLocations, winLocations, winEnv, parseRegQuery, getLocations };
