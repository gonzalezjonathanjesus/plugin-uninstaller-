'use strict';
/**
 * Desinstalación = mover a la Papelera / Papelera de reciclaje.
 * Nada se borra definitivamente: si te arrepentís, lo recuperás de ahí.
 *
 * 1) Intenta sin permisos especiales (shell.trashItem).
 * 2) Lo que falla por permisos se mueve en UNA sola operación con contraseña
 *    de administrador (macOS) o UAC (Windows).
 */
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { run, runWithInput } = require('./util/exec');
const { isInside } = require('./util/fsx');

const MAC_ELEVATED_SCRIPT = `#!/bin/bash
TRASH="$1"; LIST="$2"; PKGS="$3"; OWNER="$4"
while IFS= read -r p || [ -n "$p" ]; do
  [ -z "$p" ] && continue
  { [ -e "$p" ] || [ -L "$p" ]; } || continue
  base=$(basename "$p")
  dest="$TRASH/$base"
  if [ -e "$dest" ] || [ -L "$dest" ]; then dest="$TRASH/$(date +%Y%m%d-%H%M%S)-$RANDOM $base"; fi
  mv "$p" "$dest" && chown -R "$OWNER" "$dest" 2>/dev/null
done < "$LIST"
while IFS= read -r id || [ -n "$id" ]; do
  [ -n "$id" ] && /usr/sbin/pkgutil --forget "$id" >/dev/null 2>&1
done < "$PKGS"
exit 0
`;

const WIN_ELEVATED_SCRIPT = `param([string]$ListFile)
Add-Type -AssemblyName Microsoft.VisualBasic
Get-Content -LiteralPath $ListFile -Encoding UTF8 | ForEach-Object {
  $p = $_
  if ([string]::IsNullOrWhiteSpace($p)) { return }
  try {
    if (Test-Path -LiteralPath $p -PathType Container) {
      [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p, 'OnlyErrorDialogs', 'SendToRecycleBin')
    } elseif (Test-Path -LiteralPath $p) {
      [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin')
    }
  } catch { }
}
exit 0
`;

/** Una ruta es "protegida" si es una carpeta estructural o contiene una. */
function isProtected(p, roots) {
  const ci = process.platform === 'win32' || process.platform === 'darwin';
  if (!path.isAbsolute(p)) return true;
  if (/[\r\n]/.test(p)) return true;
  if (path.parse(p).root === p) return true;
  return roots.some((r) => isInside(r, p, ci));
}

/** Si se eligió una carpeta y también algo adentro, alcanza con la carpeta. */
function collapseNested(paths) {
  const ci = process.platform === 'win32' || process.platform === 'darwin';
  const sorted = [...new Set(paths)].sort((a, b) => a.length - b.length);
  const out = [];
  for (const p of sorted) if (!out.some((o) => isInside(p, o, ci))) out.push(p);
  return out;
}

function existsNow(p) {
  try { fs.lstatSync(p); return true; } catch { return false; }
}

function appleScriptString(s) {
  return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

/*
 * Contraseña de administrador en macOS: se pide UNA vez por sesión.
 * Queda sólo en memoria del proceso principal (nunca en disco) y se pierde al cerrar la app.
 * Se valida con sudo antes de guardarla. Si el usuario no es administrador (no está en sudoers),
 * se vuelve al diálogo del sistema de siempre (osascript), que pide usuario y contraseña de un admin.
 */
const SUDO = process.env.PU_TEST_SUDO || '/usr/bin/sudo';
let sessionPassword = null;
let sudoUnavailable = false;

function forgetPassword() { sessionPassword = null; }

const isAuthFailure = (stderr) => /incorrect password|sorry, try again|no password was provided|a password is required/i.test(stderr);
const isNotSudoer = (stderr) => /not in the sudoers|is not allowed to run sudo|may not run sudo/i.test(stderr);

/** @returns 'sudo' | 'osascript' | 'cancelled' */
async function ensureAdmin(askPassword, preferSystemDialog = false) {
  if (sessionPassword) return 'sudo';
  // Mac con Touch ID: el diálogo del sistema ofrece la huella (y "Usar contraseña").
  if (preferSystemDialog) return 'osascript';
  if (sudoUnavailable || typeof askPassword !== 'function') return 'osascript';
  let hint = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    const pw = await askPassword(hint);
    if (pw == null) return 'cancelled';
    const r = await runWithInput(SUDO, ['-S', '-k', '-p', '', '/usr/bin/true'], pw + '\n');
    if (r.ok) {
      sessionPassword = pw;
      return 'sudo';
    }
    if (isNotSudoer(r.stderr)) { sudoUnavailable = true; return 'osascript'; }
    hint = 'Contraseña incorrecta. Probá de nuevo.';
  }
  return 'cancelled';
}

async function elevatedMac(paths, pkgIds, askPassword, preferSystemDialog) {
  const mode = await ensureAdmin(askPassword, preferSystemDialog);
  if (mode === 'cancelled') return { cancelled: true };

  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'plugin-uninstaller-'));
  const script = path.join(dir, 'remove.sh');
  const list = path.join(dir, 'paths.txt');
  const pkgs = path.join(dir, 'pkgs.txt');
  await fsp.writeFile(script, MAC_ELEVATED_SCRIPT, { mode: 0o700 });
  await fsp.writeFile(list, paths.join('\n') + '\n');
  await fsp.writeFile(pkgs, pkgIds.join('\n') + '\n');
  const trash = path.join(os.homedir(), '.Trash');
  const owner = String(process.getuid());

  try {
    if (mode === 'sudo') {
      const r = await runWithInput(SUDO, ['-S', '-k', '-p', '', '/bin/bash', script, trash, list, pkgs, owner], sessionPassword + '\n');
      if (!r.ok && isAuthFailure(r.stderr)) {
        // La contraseña cambió mientras la app estaba abierta: la olvidamos y volvemos a pedirla.
        forgetPassword();
        await fsp.rm(dir, { recursive: true, force: true });
        return elevatedMac(paths, pkgIds, askPassword, preferSystemDialog);
      }
      return { cancelled: false, error: r.ok ? '' : r.stderr.trim() };
    }
    const q = (s) => `quoted form of ${appleScriptString(s)}`;
    const cmd = `do shell script "/bin/bash " & ${q(script)} & " " & ${q(trash)} & " " & ${q(list)} & " " & ${q(pkgs)} & " " & ${q(owner)} with administrator privileges with prompt "Plugin Uninstaller quiere mover plugins del sistema a la Papelera."`;
    const r = await run('/usr/bin/osascript', ['-e', cmd]);
    if (!r.ok && /-128|cancel/i.test(r.stderr)) return { cancelled: true };
    return { cancelled: false, error: r.ok ? '' : r.stderr.trim() };
  } finally {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

function psEncode(script) {
  return Buffer.from(script, 'utf16le').toString('base64');
}

function psQuote(s) {
  return "'" + String(s).replace(/'/g, "''") + "'";
}

async function elevatedWin(paths) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'plugin-uninstaller-'));
  const script = path.join(dir, 'remove.ps1');
  const list = path.join(dir, 'paths.txt');
  await fsp.writeFile(script, '﻿' + WIN_ELEVATED_SCRIPT, 'utf8');
  await fsp.writeFile(list, '﻿' + paths.join('\r\n') + '\r\n', 'utf8');
  // Start-Process une los argumentos con espacios sin comillas: por eso van entre comillas dobles.
  const outer = `$ErrorActionPreference='Stop'; try { $p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',${psQuote('"' + script + '"')},${psQuote('"' + list + '"')}); exit $p.ExitCode } catch { exit 1223 }`;
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', psEncode(outer)]);
  await fsp.rm(dir, { recursive: true, force: true });
  if (!r.ok && Number(r.code) === 1223) return { cancelled: true };
  return { cancelled: false, error: r.ok ? '' : (r.stderr || '').trim() };
}

/**
 * @param paths   rutas a mover a la papelera (ya validadas contra la lista permitida)
 * @param pkgIds  recibos a olvidar (macOS)
 * @param trashItem función de Electron shell.trashItem
 */
async function removePaths({ paths, pkgIds = [] }, { trashItem, roots, askPassword, preferSystemDialog = false }) {
  const results = [];
  const toRemove = [];
  const safe = [];
  for (const p of [...new Set(paths)]) {
    if (isProtected(p, roots)) results.push({ path: p, ok: false, error: 'Ruta protegida: no se toca.' });
    else safe.push(p);
  }
  toRemove.push(...collapseNested(safe));

  const needAdmin = [];
  for (const p of toRemove) {
    if (!existsNow(p)) { results.push({ path: p, ok: true, note: 'Ya no existía' }); continue; }
    try {
      await trashItem(p);
      if (existsNow(p)) needAdmin.push(p); else results.push({ path: p, ok: true });
    } catch {
      needAdmin.push(p);
    }
  }

  let elevation = null;
  if (needAdmin.length || (process.platform === 'darwin' && pkgIds.length)) {
    if (process.platform === 'darwin') elevation = await elevatedMac(needAdmin, pkgIds, askPassword, preferSystemDialog);
    else if (process.platform === 'win32' && needAdmin.length) elevation = await elevatedWin(needAdmin);
    for (const p of needAdmin) {
      const gone = !existsNow(p);
      results.push({
        path: p,
        ok: gone,
        error: gone ? '' : (elevation && elevation.cancelled ? 'Cancelaste el permiso de administrador.' : 'No se pudo mover (¿el DAW está abierto?).'),
      });
    }
  }

  return { results, cancelled: !!(elevation && elevation.cancelled), pkgsForgotten: process.platform === 'darwin' && elevation && !elevation.cancelled ? pkgIds : [] };
}

/** Tras borrar Audio Units, macOS conserva una caché: la limpiamos para que el DAW no los "vea". */
async function refreshAudioUnitCache() {
  if (process.platform !== 'darwin') return;
  const cache = path.join(os.homedir(), 'Library/Caches/AudioUnitCache');
  try {
    for (const f of await fsp.readdir(cache)) await fsp.rm(path.join(cache, f), { recursive: true, force: true });
  } catch {}
  await run('/usr/bin/killall', ['-9', 'AudioComponentRegistrar']);
}

/** Abre el desinstalador oficial (Windows). Usa ShellExecute, así Windows pide UAC si hace falta. */
async function launchUninstaller(file, args) {
  const cmd = `Start-Process -FilePath ${psQuote(file)}${args ? ` -ArgumentList ${psQuote(args)}` : ''}`;
  return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', psEncode(cmd)]);
}

module.exports = { forgetPassword, ensureAdmin, removePaths, refreshAudioUnitCache, launchUninstaller, isProtected, collapseNested, appleScriptString };
