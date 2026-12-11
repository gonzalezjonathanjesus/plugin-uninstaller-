'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// sudo falso: lee la contraseña de stdin; "secreto" es la correcta, "noadmin" simula usuario sin permisos.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pu-sudo-'));
const fake = path.join(dir, 'sudo');
fs.writeFileSync(fake, `#!/bin/bash
read -r pw
if [ "$pw" = "noadmin" ]; then echo "johnny is not in the sudoers file." >&2; exit 1; fi
if [ "$pw" != "secreto" ]; then echo "Sorry, try again." >&2; exit 1; fi
shift 4; exec "$@"
`, { mode: 0o755 });
process.env.PU_TEST_SUDO = fake;

function fresh() {
  delete require.cache[require.resolve('../src/main/remover')];
  return require('../src/main/remover');
}

test('pide la contraseña una sola vez por sesión', async () => {
  const r = fresh();
  let asks = 0;
  const ask = async () => { asks++; return 'secreto'; };
  assert.strictEqual(await r.ensureAdmin(ask), 'sudo');
  assert.strictEqual(await r.ensureAdmin(ask), 'sudo');
  assert.strictEqual(await r.ensureAdmin(ask), 'sudo');
  assert.strictEqual(asks, 1);
  r.forgetPassword();
  assert.strictEqual(await r.ensureAdmin(ask), 'sudo');
  assert.strictEqual(asks, 2, 'después de olvidarla (cerrar la app) la vuelve a pedir');
});

test('contraseña incorrecta: avisa y reintenta; cancelar corta', async () => {
  const r = fresh();
  const hints = [];
  const answers = ['mal', 'secreto'];
  assert.strictEqual(await r.ensureAdmin(async (h) => { hints.push(h); return answers.shift(); }), 'sudo');
  assert.deepStrictEqual(hints, ['', 'Contraseña incorrecta. Probá de nuevo.']);

  const r2 = fresh();
  assert.strictEqual(await r2.ensureAdmin(async () => null), 'cancelled');
  const r3 = fresh();
  assert.strictEqual(await r3.ensureAdmin(async () => 'mal'), 'cancelled', 'tres intentos fallidos');
});

test('usuario sin permisos de admin → diálogo del sistema', async () => {
  const r = fresh();
  assert.strictEqual(await r.ensureAdmin(async () => 'noadmin'), 'osascript');
  let asked = false;
  assert.strictEqual(await r.ensureAdmin(async () => { asked = true; return 'x'; }), 'osascript');
  assert.strictEqual(asked, false, 'no vuelve a pedir la contraseña inútilmente');
});

test('avisa si la contraseña sirvió (para guardarla con Touch ID) y luego no vuelve a pedir', async () => {
  const r = fresh();
  const results = [];
  const answers = ['mal', 'secreto'];
  const ask = async () => answers.shift();
  ask.onResult = (pw, ok) => results.push([pw, ok]);
  assert.strictEqual(await r.ensureAdmin(ask), 'sudo');
  assert.deepStrictEqual(results, [['mal', false], ['secreto', true]]);
  let again = false;
  const ask2 = async () => { again = true; return 'secreto'; };
  assert.strictEqual(await r.ensureAdmin(ask2), 'sudo');
  assert.strictEqual(again, false, 'en la misma sesión no pide nada (ni huella)');
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
