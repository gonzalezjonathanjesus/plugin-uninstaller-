'use strict';
/**
 * Touch ID para el permiso de administrador.
 *
 * macOS no deja que una app de terceros obtenga permisos de administrador con la
 * huella, así que se combina así:
 *  - La primera vez, el usuario escribe su contraseña; se valida con sudo y se guarda
 *    en el Llavero de inicio de sesión con la herramienta `security` de macOS.
 *  - En cada sesión, la primera vez que hace falta, la app pide Touch ID
 *    (systemPreferences.promptTouchID) y recién ahí la lee del Llavero.
 *  - Si la contraseña guardada deja de servir (la cambiaste), se borra sola.
 *  - Ver → "Olvidar contraseña guardada" la borra.
 *
 * Por qué `security` y no safeStorage de Electron: safeStorage ata el dato a la firma
 * de la app. Esta app se firma "ad-hoc" (sin certificado pago de Apple), así que cada
 * versión tiene otra firma y macOS pedía la contraseña del Llavero en cada actualización.
 * El ítem creado con `security` no depende de la firma de la app.
 * Contrapartida: otro programa que corra con tu usuario podría leerlo con `security`.
 */
const { app, systemPreferences } = require('electron');
const fs = require('fs');
const path = require('path');
const { run, runWithInput } = require('./util/exec');

const SECURITY = '/usr/bin/security';
const SERVICE = 'ar.johnny.pluginuninstaller.admin';
const ACCOUNT = 'admin';

/** La contraseña se guarda en hexadecimal: así nunca hay problemas de comillas o caracteres especiales. */
const toHex = (s) => Buffer.from(String(s), 'utf8').toString('hex');
const fromHex = (h) => Buffer.from(String(h).trim(), 'hex').toString('utf8');

function available() {
  try { return process.platform === 'darwin' && systemPreferences.canPromptTouchID(); } catch { return false; }
}

async function hasStored() {
  if (process.platform !== 'darwin') return false;
  const r = await run(SECURITY, ['find-generic-password', '-a', ACCOUNT, '-s', SERVICE]);
  return r.ok;
}

async function store(password) {
  // `security -i` lee el comando por stdin: la contraseña no aparece en la lista de procesos.
  const cmd = `add-generic-password -U -a ${ACCOUNT} -s ${SERVICE} -l "Plugin Uninstaller" -w ${toHex(password)}\n`;
  await runWithInput(SECURITY, ['-i'], cmd);
}

async function clear() {
  await run(SECURITY, ['delete-generic-password', '-a', ACCOUNT, '-s', SERVICE]);
}

/** Pide la huella y devuelve la contraseña guardada; null si se cancela o falla. */
async function unlock() {
  if (!available() || !(await hasStored())) return null;
  try {
    await systemPreferences.promptTouchID('mover plugins del sistema a la Papelera');
  } catch {
    return null; // cancelada o huella no reconocida → se pide la contraseña
  }
  const r = await run(SECURITY, ['find-generic-password', '-a', ACCOUNT, '-s', SERVICE, '-w']);
  if (!r.ok || !r.stdout.trim()) return null;
  try { return fromHex(r.stdout); } catch { return null; }
}

/** Borra la credencial de la 1.4.0 (safeStorage) para que no queden restos. */
function removeLegacy() {
  try { fs.rmSync(path.join(app.getPath('userData'), 'admin-credential.bin'), { force: true }); } catch {}
}

module.exports = { available, hasStored, store, clear, unlock, removeLegacy, toHex, fromHex };
