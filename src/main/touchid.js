'use strict';
/**
 * Touch ID para el permiso de administrador.
 *
 * macOS no deja que una app de terceros obtenga permisos de administrador con la
 * huella, así que se combina así:
 *  - La primera vez, el usuario escribe su contraseña; se valida con sudo y se
 *    guarda CIFRADA con safeStorage (la clave vive en el Llavero, ligada a esta app).
 *  - En cada sesión, la primera vez que hace falta, la app pide Touch ID
 *    (LocalAuthentication, vía systemPreferences.promptTouchID) y recién ahí la descifra.
 *  - Si la contraseña guardada deja de servir (la cambiaste), se borra sola y se vuelve a pedir.
 *  - Ver → "Olvidar contraseña guardada" la borra.
 */
const { app, safeStorage, systemPreferences } = require('electron');
const fs = require('fs');
const path = require('path');

const file = () => path.join(app.getPath('userData'), 'admin-credential.bin');

function available() {
  try {
    return process.platform === 'darwin'
      && systemPreferences.canPromptTouchID()
      && safeStorage.isEncryptionAvailable();
  } catch { return false; }
}

function hasStored() {
  try { return fs.statSync(file()).size > 0; } catch { return false; }
}

function store(password) {
  try { fs.writeFileSync(file(), safeStorage.encryptString(password), { mode: 0o600 }); } catch {}
}

function clear() {
  try { fs.rmSync(file(), { force: true }); } catch {}
}

/** Pide la huella y devuelve la contraseña guardada; null si se cancela o falla. */
async function unlock() {
  if (!available() || !hasStored()) return null;
  try {
    await systemPreferences.promptTouchID('mover plugins del sistema a la Papelera');
  } catch {
    return null; // cancelada o huella no reconocida → se pide la contraseña
  }
  try { return safeStorage.decryptString(fs.readFileSync(file())); } catch { clear(); return null; }
}

module.exports = { available, hasStored, store, clear, unlock };
