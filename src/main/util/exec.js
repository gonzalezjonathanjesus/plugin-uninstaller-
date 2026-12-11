'use strict';
const { execFile, spawn } = require('child_process');

/** execFile en forma de promesa. Nunca rechaza: devuelve { ok, stdout, stderr, code }. */
function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { maxBuffer: 128 * 1024 * 1024, windowsHide: true, ...opts }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || ''), code: err ? (err.code ?? 1) : 0 });
    });
  });
}

/** Como run, pero escribe `input` en stdin (para sudo -S). */
function runWithInput(cmd, args, input) {
  return new Promise((resolve) => {
    let stdout = '', stderr = '';
    let child;
    try { child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); }
    catch (e) { resolve({ ok: false, stdout: '', stderr: String(e), code: 1 }); return; }
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (e) => resolve({ ok: false, stdout, stderr: stderr + String(e), code: 1 }));
    child.on('close', (code) => resolve({ ok: code === 0, stdout, stderr, code }));
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

module.exports = { run, runWithInput };
