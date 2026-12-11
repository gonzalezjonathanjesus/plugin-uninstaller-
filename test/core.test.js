'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const plist = require('plist');

const { macLocations, winLocations, parseRegQuery } = require('../src/main/scanner/locations');
const { scan } = require('../src/main/scanner/scan');
const { groupKey, vendorFromBundleId } = require('../src/main/util/names');
const { collapseReceipt, unitOf, parseFileInfo, parsePkgInfo } = require('../src/main/leftovers/receipts');
const { findByName } = require('../src/main/leftovers/heuristics');
const { prefsAndCaches, macRoots, finalize } = require('../src/main/leftovers/mac');
const { splitCommand, matchUninstallers } = require('../src/main/leftovers/win');
const { isProtected, collapseNested, removePaths, appleScriptString } = require('../src/main/remover');

function mk(p, content = 'x') { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, content); }
function bundle(p, info, moduleinfo) {
  mk(path.join(p, 'Contents/MacOS/bin'), 'binary-data');
  if (info) mk(path.join(p, 'Contents/Info.plist'), plist.build(info));
  if (moduleinfo) mk(path.join(p, 'Contents/Resources/moduleinfo.json'), moduleinfo);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pu-test-'));
const HOME = path.join(tmp, 'Users/johnny');
// Reemplazamos /Library por una carpeta temporal reescribiendo las ubicaciones
const SYS = path.join(tmp, 'Library');
const locs = macLocations(HOME).map((l) => ({ ...l, dir: l.dir.startsWith('/Library') ? path.join(tmp, l.dir) : l.dir }));

// --- Árbol falso ---
bundle(path.join(SYS, 'Audio/Plug-Ins/Components/Serum.component'), {
  CFBundleIdentifier: 'com.xferrecords.Serum', CFBundleShortVersionString: '1.368',
  AudioComponents: [{ name: 'Xfer Records: Serum', manufacturer: 'XfRc' }],
});
bundle(path.join(SYS, 'Audio/Plug-Ins/VST3/Serum.vst3'), { CFBundleIdentifier: 'com.xferrecords.Serum.vst3' });
bundle(path.join(SYS, 'Audio/Plug-Ins/VST/Serum.vst'), null);
bundle(path.join(SYS, 'Audio/Plug-Ins/VST3/FabFilter/FabFilter Pro-Q 3.vst3'), { CFBundleIdentifier: 'com.fabfilter.Pro-Q.3' },
  '{ "Name": "FabFilter Pro-Q 3", "Version": "3.21", "Factory Info": { "Vendor": "FabFilter", }, }');
bundle(path.join(SYS, 'Audio/Plug-Ins/Components/FabFilter Pro-Q 3.component'), {
  CFBundleIdentifier: 'com.fabfilter.Pro-Q.AU.3', AudioComponents: [{ name: 'FabFilter: Pro-Q 3' }],
});
bundle(path.join(SYS, 'Audio/Plug-Ins/Components/FabFilter Pro-C 2.component'), {
  CFBundleIdentifier: 'com.fabfilter.Pro-C.AU.2', AudioComponents: [{ name: 'FabFilter: Pro-C 2' }],
});
bundle(path.join(HOME, 'Library/Audio/Plug-Ins/CLAP/Vital.clap'), { CFBundleIdentifier: 'audio.vital.synth' });
// Info.plist binario
bundle(path.join(SYS, 'Audio/Plug-Ins/VST3/Binario.vst3'), null);
fs.writeFileSync(path.join(SYS, 'Audio/Plug-Ins/VST3/Binario.vst3/Contents/Info.plist'),
  require('bplist-creator')({ CFBundleIdentifier: 'com.test.binario', CFBundleShortVersionString: '2.0' }));
// Basura que no es plugin
mk(path.join(SYS, 'Audio/Plug-Ins/VST3/readme.txt'));
// Symlink loop
fs.symlinkSync(path.join(SYS, 'Audio/Plug-Ins/VST3'), path.join(SYS, 'Audio/Plug-Ins/VST3/FabFilter/loop'));

let result;
test('escanea y agrupa por plugin', async () => {
  result = await scan(locs);
  const names = result.groups.map((g) => g.name).sort();
  assert.deepStrictEqual(names, ['Binario', 'FabFilter Pro-C 2', 'FabFilter Pro-Q 3', 'Serum', 'Vital']);
  const serum = result.groups.find((g) => g.name === 'Serum');
  assert.deepStrictEqual(serum.formats, ['AU', 'VST3', 'VST2']);
  assert.strictEqual(serum.vendor, 'Xfer Records');
  assert.strictEqual(serum.version, '1.368');
  const proq = result.groups.find((g) => g.name === 'FabFilter Pro-Q 3');
  assert.deepStrictEqual(proq.formats, ['AU', 'VST3']);
  assert.strictEqual(proq.vendor, 'FabFilter');
  assert.strictEqual(proq.items.length, 2, 'el symlink en loop no duplica');
  const vital = result.groups.find((g) => g.name === 'Vital');
  assert.deepStrictEqual(vital.scopes, ['user']);
  assert.ok(serum.size > 0);
});

test('Info.plist binario', async () => {
  const b = result.groups.find((g) => g.name === 'Binario');
  assert.strictEqual(b.items[0].bundleId, 'com.test.binario');
  assert.strictEqual(b.version, '2.0');
});

test('nombres y claves de agrupado', () => {
  assert.strictEqual(groupKey('Serum_x64'), 'serum');
  assert.strictEqual(groupKey('Serum (x64)'), 'serum');
  assert.strictEqual(groupKey('Pro-Q 3'), 'proq3');
  assert.strictEqual(groupKey('Massive X'), 'massivex');
  assert.strictEqual(vendorFromBundleId('com.fabfilter.Pro-Q.3'), 'Fabfilter');
});

test('recibos: parseo de pkgutil', () => {
  assert.deepStrictEqual(parseFileInfo('volume: /\npath: /x\n\npkgid: com.a.b\npkg-version: 1\n\npkgid: com.a.c\n'), ['com.a.b', 'com.a.c']);
  assert.deepStrictEqual(parsePkgInfo('package-id: x\nvolume: /\nlocation: Library/Audio\n'), { volume: '/', location: 'Library/Audio' });
  assert.strictEqual(unitOf('/L/Serum.vst3/Contents/MacOS/x'), '/L/Serum.vst3');
});

test('recibos: carpeta propia completa → se ofrece entera; carpeta compartida → sólo lo suyo', async () => {
  const AS = path.join(SYS, 'Application Support');
  const PR = path.join(SYS, 'Audio/Presets');
  mk(path.join(AS, 'Xfer/Serum Presets/Bass/a.fxp'));
  mk(path.join(AS, 'Xfer/Serum Presets/Lead/b.fxp'));
  mk(path.join(AS, 'Xfer/Serum Presets/Lead/.DS_Store'));
  mk(path.join(PR, 'Shared/serum1.fxp'));
  mk(path.join(PR, 'Shared/otro-plugin.fxp')); // ajeno → la carpeta Shared NO se borra
  const serum = result.groups.find((g) => g.name === 'Serum');
  const groupPaths = serum.items.map((i) => i.path);
  const others = result.groups.filter((g) => g !== serum).flatMap((g) => g.items.map((i) => i.path));
  const files = [
    AS, path.join(AS, 'Xfer'), path.join(AS, 'Xfer/Serum Presets'), path.join(AS, 'Xfer/Serum Presets/Bass'),
    path.join(AS, 'Xfer/Serum Presets/Bass/a.fxp'), path.join(AS, 'Xfer/Serum Presets/Lead'), path.join(AS, 'Xfer/Serum Presets/Lead/b.fxp'),
    path.join(PR, 'Shared'), path.join(PR, 'Shared/serum1.fxp'),
    ...groupPaths.map((p) => p + '/Contents/MacOS/bin'),
    path.join(SYS, 'Audio/Plug-Ins/VST3'), // carpeta de formato: jamás
  ];
  const roots = macRoots(HOME).map((r) => (r.startsWith('/Library') ? path.join(tmp, r) : r));
  const r = await collapseReceipt({ files, groupPaths, otherPluginPaths: others, roots });
  const got = r.items.map((i) => path.relative(tmp, i.path)).sort();
  assert.deepStrictEqual(got, ['Library/Application Support/Xfer', 'Library/Audio/Presets/Shared/serum1.fxp']);
  assert.deepStrictEqual(r.sharedWith, []);

  // Paquete que también instaló otro plugin que se queda → se avisa
  const proc = result.groups.find((g) => g.name === 'FabFilter Pro-C 2').items[0].path;
  const r2 = await collapseReceipt({ files: [...files, proc + '/Contents/MacOS/bin'], groupPaths, otherPluginPaths: others, roots });
  assert.deepStrictEqual(r2.sharedWith, [proc]);
});

test('heurística por nombre: nunca sugiere carpetas con otros plugins', async () => {
  const AS = path.join(HOME, 'Library/Application Support');
  mk(path.join(AS, 'FabFilter/Pro-Q 3/settings.xml'));
  mk(path.join(AS, 'FabFilter/Pro-C 2/settings.xml'));
  mk(path.join(AS, 'Unrelated/x'));
  const proq = result.groups.find((g) => g.name === 'FabFilter Pro-Q 3');
  // nombre de grupo "FabFilter Pro-Q 3" no coincide con "Pro-Q 3": la subcarpeta no aparece, pero sí el fabricante
  const others = result.groups.filter((g) => g !== proq);
  const found = await findByName({
    group: { ...proq, name: 'Pro-Q 3' }, roots: [AS], otherPluginPaths: others.flatMap((g) => g.items.map((i) => i.path)),
    otherVendorCount: others.filter((g) => g.vendorKey === proq.vendorKey).length,
  });
  const rel = found.map((f) => [path.relative(AS, f.path), f.checked, f.category]);
  assert.deepStrictEqual(rel, [[path.join('FabFilter', 'Pro-Q 3'), false, 'name'], ['FabFilter', false, 'vendor']]);
  assert.match(found[1].reason, /compartida con 1 plugin más/);

  // Una carpeta que contiene otro plugin no se sugiere
  const vst3 = path.join(SYS, 'Audio/Plug-Ins');
  const found2 = await findByName({ group: { name: 'VST3', vendorKey: '' }, roots: [vst3], otherPluginPaths: others.flatMap((g) => g.items.map((i) => i.path)), otherVendorCount: 0 });
  assert.deepStrictEqual(found2, []);
});

test('preferencias por bundle id', async () => {
  mk(path.join(HOME, 'Library/Preferences/com.xferrecords.Serum.plist'));
  mk(path.join(HOME, 'Library/Preferences/com.xferrecords.SerumFX.plist')); // otro producto: NO por id
  mk(path.join(HOME, 'Library/Caches/com.xferrecords.Serum/x'));
  const serum = result.groups.find((g) => g.name === 'Serum');
  const out = await prefsAndCaches(serum, HOME);
  const byId = out.filter((o) => o.checked).map((o) => path.basename(o.path)).sort();
  assert.deepStrictEqual(byId, ['com.xferrecords.Serum', 'com.xferrecords.Serum.plist']);
  const guess = out.filter((o) => !o.checked).map((o) => path.basename(o.path));
  assert.deepStrictEqual(guess, ['com.xferrecords.SerumFX.plist']);
});

test('finalize descarta raíces y duplicados', async () => {
  const roots = ['/Library/Application Support'];
  const out = await finalize([
    { path: '/Library/Application Support', category: 'name' },
    { path: '/Library', category: 'name' },
    { path: '/Library/Application Support/X', category: 'name' },
    { path: '/Library/Application Support/X', category: 'receipt' },
  ], [], roots);
  assert.deepStrictEqual(out.map((o) => [o.path, o.category]), [['/Library/Application Support/X', 'receipt']]);
});

test('protecciones del borrado', () => {
  const roots = ['/Library/Audio/Plug-Ins/VST3', '/Users/j'];
  assert.ok(isProtected('/Library/Audio/Plug-Ins/VST3', roots));
  assert.ok(isProtected('/Library/Audio', roots));
  assert.ok(isProtected('/', roots));
  assert.ok(isProtected('relativa/x', roots));
  assert.ok(isProtected('/a\nb', roots));
  assert.ok(!isProtected('/Library/Audio/Plug-Ins/VST3/Serum.vst3', roots));
  assert.deepStrictEqual(collapseNested(['/a/b/c', '/a/b', '/x']), ['/x', '/a/b'].sort((a, b) => a.length - b.length));
  assert.strictEqual(appleScriptString('a"b\\c'), '"a\\"b\\\\c"');
});

test('removePaths mueve a la papelera y rechaza raíces', async () => {
  const victim = path.join(tmp, 'victim.vst3');
  mk(path.join(victim, 'Contents/x'));
  const trash = path.join(tmp, 'Trash');
  fs.mkdirSync(trash);
  const trashItem = async (p) => fs.renameSync(p, path.join(trash, path.basename(p)));
  const r = await removePaths({ paths: [victim, path.join(victim, 'Contents'), tmp] }, { trashItem, roots: [tmp] });
  const byPath = Object.fromEntries(r.results.map((x) => [x.path, x.ok]));
  assert.strictEqual(byPath[tmp], false, 'la raíz no se toca');
  assert.strictEqual(byPath[victim], true);
  assert.ok(fs.existsSync(path.join(trash, 'victim.vst3/Contents/x')));
  assert.ok(fs.existsSync(tmp));
});

test('Windows: ubicaciones, registro y desinstaladores', () => {
  const env = { ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', CommonProgramFiles: 'C:\\Program Files\\Common Files', LOCALAPPDATA: 'C:\\Users\\j\\AppData\\Local', USERPROFILE: 'C:\\Users\\j' };
  const l = winLocations(env, ['C:\\Program Files\\VSTPlugins', 'D:\\VST']);
  assert.ok(l.some((x) => x.dir === 'C:\\Program Files\\Common Files\\VST3' && x.format === 'VST3'));
  assert.ok(l.some((x) => x.dir === 'D:\\VST' && x.format === 'VST2'));
  assert.strictEqual(l.filter((x) => x.dir.toLowerCase() === 'c:\\program files\\vstplugins').length, 1, 'sin duplicados');

  const reg = parseRegQuery([
    '',
    'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Serum_is1',
    '    DisplayName    REG_SZ    Serum x64',
    '    Publisher    REG_SZ    Xfer Records',
    '    UninstallString    REG_SZ    "C:\\Program Files\\Xfer\\Serum\\unins000.exe"',
    '    NoModify    REG_DWORD    0x1',
    '',
    'HKEY_LOCAL_MACHINE\\SOFTWARE\\VST',
    '    VSTPluginsPath    REG_SZ    C:\\Program Files\\VSTPlugins',
  ].join('\r\n'));
  assert.strictEqual(reg.length, 2);
  assert.strictEqual(reg[0].values.DisplayName, 'Serum x64');
  assert.strictEqual(reg[1].values.VSTPluginsPath, 'C:\\Program Files\\VSTPlugins');

  assert.deepStrictEqual(splitCommand('"C:\\Program Files\\Xfer\\Serum\\unins000.exe" /SILENT'), { file: 'C:\\Program Files\\Xfer\\Serum\\unins000.exe', args: '/SILENT' });
  assert.deepStrictEqual(splitCommand('MsiExec.exe /I{1234-ABCD}'), { file: 'MsiExec.exe', args: '/X{1234-ABCD}' });
  assert.deepStrictEqual(splitCommand('C:\\Prog\\uninst.exe'), { file: 'C:\\Prog\\uninst.exe', args: '' });

  const entries = [{ displayName: 'Serum x64' }, { displayName: 'Microsoft Edge' }, { displayName: 'SerumFX' }];
  assert.deepStrictEqual(matchUninstallers({ name: 'Serum' }, entries).map((e) => e.displayName), ['Serum x64', 'SerumFX']);
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
