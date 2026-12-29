const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');
const { spawnSync, spawn } = require('child_process');
const engine = require('../isolation-engine');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dupspace_engine_'));
const node = process.execPath;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('names are safe for Windows folders', () => {
  assert.strictEqual(engine.sanitizeName('Google Chrome'), 'Google_Chrome');
  assert.strictEqual(engine.sanitizeName('Work / Personal: 2?'), 'Work_Personal_2');
  assert.strictEqual(engine.sanitizeName('   '), 'Untitled');
  assert.strictEqual(engine.sanitizeName('???'), 'Untitled');
  assert.strictEqual(engine.sanitizeName('..'), 'Untitled');
  assert.strictEqual(engine.sanitizeName('Acme Inc.'), 'Acme_Inc');
  assert.strictEqual(engine.sanitizeName('کار من'), 'کار_من');
  assert.strictEqual(engine.sanitizeName('😀'.repeat(80)), '😀'.repeat(64));
});

test('two spaces never share a folder', () => {
  const root = engine.getProfileRoot(tmp, 'Chrome', 'Work 1');
  assert.strictEqual(root, path.join(tmp, 'Chrome_Work_1'));
  const spaces = [{ profileRoot: root }, { profileRoot: `${root.toUpperCase()}_2` }];
  assert.strictEqual(engine.getUniqueProfileRoot(tmp, 'Chrome', 'Work_1', spaces), `${root}_3`);
  assert.strictEqual(engine.getUniqueProfileRoot(tmp, 'Chrome', 'Work 1', []), root);
});

test('a new space stays out of a folder that was already there', async () => {
  const base = path.join(tmp, 'Mine');
  const mine = path.join(base, 'Chrome_Work');
  fs.mkdirSync(mine, { recursive: true });
  assert.strictEqual(engine.getUniqueProfileRoot(base, 'Chrome', 'Work'), mine, 'an empty folder can be used');

  const file = path.join(mine, 'thesis.docx');
  fs.writeFileSync(file, 'important');
  const root = engine.getUniqueProfileRoot(base, 'Chrome', 'Work');
  assert.strictEqual(root, `${mine}_2`);
  engine.writeLaunchScript({ appName: 'Chrome', name: 'Work', exePath: node }, root);
  assert.deepStrictEqual(await engine.deleteProfileFolder(root), { removed: true });
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'important');

  // The data of a space that was removed from the list can still be picked up again.
  const kept = path.join(base, 'Chrome_Kept');
  engine.writeLaunchScript({ appName: 'Chrome', name: 'Kept', exePath: node }, kept);
  assert.strictEqual(engine.getUniqueProfileRoot(base, 'Chrome', 'Kept'), kept);

  fs.writeFileSync(path.join(base, 'Chrome_File'), 'a file, not a folder');
  assert.strictEqual(engine.getUniqueProfileRoot(base, 'Chrome', 'File'), path.join(base, 'Chrome_File_2'));
});

test('a drive that is not ready does not keep the search for a folder going', () => {
  const realReaddir = fs.readdirSync;
  let calls = 0;
  fs.readdirSync = () => {
    if (++calls > 20) return []; // ends the search, so that the test fails instead of hanging
    throw Object.assign(new Error('not ready'), { code: 'UNKNOWN' });
  };
  try {
    const base = path.join(tmp, 'NotReady');
    assert.strictEqual(engine.getUniqueProfileRoot(base, 'Chrome', 'Work'), path.join(base, 'Chrome_Work'));
  } finally {
    fs.readdirSync = realReaddir;
  }
});

test('isolation mode fits the app', () => {
  const cases = {
    ide: ['C:\\p\\cursor\\Cursor.exe', 'C:\\Program Files\\Microsoft VS Code\\Code.exe', 'C:\\x\\Code - Insiders.exe', 'C:\\p\\Antigravity IDE\\Antigravity IDE.exe'],
    browser: ['C:\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Discord\\app-1.0.9000\\Discord.exe', 'C:\\slack\\app-4.1.0\\slack.exe'],
    firefox: ['C:\\Program Files\\Mozilla Firefox\\firefox.exe'],
    standard: [
      'C:\\Windows\\System32\\notepad.exe', 'C:\\Users\\knowledge\\app.exe', 'C:\\Users\\Code\\Downloads\\calculator.exe',
      'C:\\JetBrains\\bin\\idea64.exe', 'C:\\JetBrains\\bin\\pycharm64.exe', 'C:\\VS\\IDE\\devenv.exe', 'C:\\Sublime Text\\sublime_text.exe', 'C:\\Telegram Desktop\\Telegram.exe'
    ]
  };
  for (const [mode, files] of Object.entries(cases)) {
    for (const file of files) assert.strictEqual(engine.detectAppMode(file), mode, file);
  }
});

test('arguments are split like a shell would', () => {
  assert.deepStrictEqual(engine.parseArgsString('--flag="hello world" --incognito "standalone quote" --num=42'),
    ['--flag=hello world', '--incognito', 'standalone quote', '--num=42']);
  assert.deepStrictEqual(engine.parseArgsString("--title=It's --x='a b' \"\""), ["--title=It's", '--x=a b', '']);
  assert.deepStrictEqual(engine.parseArgsString('  '), []);
  assert.deepStrictEqual(engine.parseArgsString(undefined), []);
});

test('each mode gets its own launch flags', () => {
  const data = path.join(tmp, 'Data');
  assert.deepStrictEqual(engine.getLaunchArgs('ide', tmp, '--locale=en-US'),
    ['--new-window', '--user-data-dir', data, '--extensions-dir', path.join(tmp, 'Exts'), '--locale=en-US']);
  assert.deepStrictEqual(engine.getLaunchArgs('browser', tmp, '--incognito'), [`--user-data-dir=${data}`, '--incognito']);
  assert.deepStrictEqual(engine.getLaunchArgs('firefox', tmp), ['-no-remote', '-profile', data]);
  assert.deepStrictEqual(engine.getLaunchArgs('standard', tmp), []);
});

test('every user folder points inside the space', () => {
  process.env.ELECTRON_RUN_AS_NODE = '1';
  process.env.VSCODE_PID = '1';
  const realHome = process.env.HOME;
  process.env.HOME = 'C:\\Users\\Me';
  const root = 'C:\\AppSpaces\\Test_Work';
  const env = engine.getEnvironmentVariables(root);
  if (realHome === undefined) delete process.env.HOME;
  else process.env.HOME = realHome;
  delete process.env.ELECTRON_RUN_AS_NODE;
  delete process.env.VSCODE_PID;
  assert.strictEqual(env.USERPROFILE, root);
  assert.strictEqual(env.HOME, root);
  assert.strictEqual(env.HOMEDRIVE + env.HOMEPATH, root);
  assert.strictEqual(env.APPDATA, `${root}\\AppData\\Roaming`);
  assert.strictEqual(env.LOCALAPPDATA, `${root}\\AppData\\Local`);
  assert.strictEqual(env.TEMP, `${root}\\AppData\\Local\\Temp`);
  assert.strictEqual(env.SSH_CONNECTION, '127.0.0.1 1234 127.0.0.1 22');
  assert(!('ELECTRON_RUN_AS_NODE' in env) && !('VSCODE_PID' in env));
  const names = Object.keys(env).map(k => k.toUpperCase());
  assert.strictEqual(new Set(names).size, names.length, 'no variable may appear twice');
});

// A tiny program that records what it was started with.
const probe = path.join(tmp, 'probe.js');
fs.writeFileSync(probe, `require('fs').writeFileSync(process.argv[2], JSON.stringify({
  args: process.argv.slice(3), cwd: process.cwd(), profile: process.env.USERPROFILE,
  home: process.env.HOMEDRIVE + process.env.HOMEPATH, unixHome: process.env.HOME, appdata: process.env.APPDATA }))`);

async function readWhenReady(file) {
  for (let i = 0; i < 100; i++) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      await new Promise(r => setTimeout(r, 100));
    }
  }
  throw new Error(`The app never started (no ${file})`);
}

const TRICKY_ARGS = '--url=http://x/?a=1&b=2 "--name=100% sure" "a|b <c> ^d" "--dir=C:\\some path\\" --p=%PATH% !bang! --متن=سلام';

test('the .bat file starts the app with the right folders and arguments', async () => {
  for (const [i, name] of ['Work', 'کار', '100% & me (x)'].entries()) {
    const root = engine.getProfileRoot(tmp, 'Probe', name);
    const out = path.join(tmp, `bat${i}.json`);
    const space = { appName: 'Probe', name, exePath: node, appMode: 'standard', customArgs: `"${probe}" "${out}" ${TRICKY_ARGS}` };
    const bat = engine.writeLaunchScript(space, root);
    // Quoted the same way Explorer does it on a double-click.
    const env = { ...process.env, HOME: 'C:\\Users\\Me' };
    const run = spawnSync('cmd.exe', ['/d', '/s', '/c', `""${bat}""`], { env, encoding: 'utf8', timeout: 20000, windowsHide: true, windowsVerbatimArguments: true });
    const seen = await readWhenReady(out);
    assert.strictEqual(run.stderr, '', 'the script must not print errors');
    assert.strictEqual(seen.profile, root);
    assert.strictEqual(seen.home, root);
    assert.strictEqual(seen.unixHome, root);
    assert.strictEqual(seen.appdata, path.join(root, 'AppData', 'Roaming'));
    assert.deepStrictEqual(seen.args, engine.parseArgsString(TRICKY_ARGS));
  }
});

test('the .bat file still works after the app updated itself', async () => {
  const install = path.join(tmp, "It's 100% & (x)");
  const exe = version => path.join(install, version, 'Discord.exe');
  const root = engine.getProfileRoot(tmp, 'Discord', 'Updated');
  const out = path.join(tmp, 'updated.json');
  const space = { appName: 'Discord', name: 'Updated', exePath: exe('app-1.0.9'), appMode: 'standard', customArgs: `"${probe}" "${out}" ${TRICKY_ARGS}` };
  const bat = engine.writeLaunchScript(space, root);

  // The update made two newer folders and removed the one the script was written for.
  fs.mkdirSync(path.join(install, 'app-1.0.10'), { recursive: true });
  fs.copyFileSync(node, exe('app-1.0.10'));
  fs.mkdirSync(path.join(install, 'app-1.0.11-unfinished'));
  const run = spawnSync('cmd.exe', ['/d', '/s', '/c', `""${bat}""`], { encoding: 'utf8', timeout: 20000, windowsHide: true, windowsVerbatimArguments: true });
  assert.strictEqual(run.stderr, '');
  const seen = await readWhenReady(out);
  assert.strictEqual(seen.cwd, path.dirname(exe('app-1.0.10')));
  assert.strictEqual(seen.profile, root);
  assert.deepStrictEqual(seen.args, engine.parseArgsString(TRICKY_ARGS));
});

test('embedded quotes survive the .bat file', () => {
  const out = path.join(tmp, 'quotes.json');
  const args = [probe, out, 'say "hi" & bye', 'C:\\x "y"\\'];
  const bat = path.join(tmp, 'quotes.bat');
  fs.writeFileSync(bat, `@echo off\r\n"${node}" ${engine.formatArgsForBat(args)}\r\n`);
  spawnSync('cmd.exe', ['/d', '/c', bat], { timeout: 20000 });
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(out, 'utf8')).args, args.slice(2));
});

test('launching starts the app inside its space', async () => {
  const root = engine.getProfileRoot(tmp, 'Probe', 'Direct');
  const out = path.join(tmp, 'direct.json');
  const result = await engine.launchSpace({ appName: 'Probe', name: 'Direct', exePath: node, appMode: 'standard', customArgs: `"${probe}" "${out}" ${TRICKY_ARGS}` }, root);
  assert(result.pid > 0);
  const seen = await readWhenReady(out);
  assert.strictEqual(seen.home, root);
  assert.deepStrictEqual(seen.args, engine.parseArgsString(TRICKY_ARGS));
});

test('a failed launch is reported', async () => {
  const bad = path.join(tmp, 'bad.exe');
  fs.writeFileSync(bad, 'not a program');
  await assert.rejects(engine.launchSpace({ appName: 'b', name: 'b', exePath: bad }, path.join(tmp, 'bad')), /isn't a program/);
  await assert.rejects(engine.launchSpace({ appName: 'b', name: 'b', exePath: path.join(tmp, 'gone.exe') }, path.join(tmp, 'bad')), /not found/);
});

test('an app that updated itself is found again', () => {
  const install = path.join(tmp, 'Discord');
  for (const v of ['app-1.0.9', 'app-1.0.10']) {
    fs.mkdirSync(path.join(install, v), { recursive: true });
    fs.writeFileSync(path.join(install, v, 'Discord.exe'), '');
  }
  const newest = path.join(install, 'app-1.0.10', 'Discord.exe');
  assert.strictEqual(engine.locateExecutable(path.join(install, 'app-1.0.8', 'Discord.exe')), newest);
  assert.strictEqual(engine.locateExecutable(path.join(install, 'app-1.0.9', 'Discord.exe')), newest);
  assert.strictEqual(engine.locateExecutable(node), node);
  assert.strictEqual(engine.locateExecutable('C:\\nope\\x.exe'), null);
});

test('deleting only ever removes a space folder', async () => {
  const other = path.join(tmp, 'important');
  fs.mkdirSync(other);
  await assert.rejects(engine.deleteProfileFolder(other), /left alone/);
  assert(fs.existsSync(other));

  const root = path.join(tmp, 'Del_Me');
  engine.writeLaunchScript({ appName: 'a', name: 'b', exePath: node }, root);
  await assert.rejects(engine.deleteProfileFolder(root, [{ profileRoot: root.toUpperCase() }]), /Another space/);

  // A program running inside the folder keeps it locked.
  const login = path.join(root, 'Data', 'login.txt');
  fs.writeFileSync(login, 'secret');
  const holder = spawn(node, ['-e', 'console.log(1);setInterval(()=>{},1000)'], { cwd: path.join(root, 'Exts') });
  await new Promise(r => holder.stdout.once('data', r));
  await assert.rejects(engine.deleteProfileFolder(root), /still in use/);
  assert.strictEqual(fs.readFileSync(login, 'utf8'), 'secret', 'nothing may be lost when deleting fails');
  holder.kill();
  await new Promise(r => holder.once('close', r));

  assert.deepStrictEqual(await engine.deleteProfileFolder(root), { removed: true });
  assert(!fs.existsSync(root));
  assert.deepStrictEqual(await engine.deleteProfileFolder(root), { removed: false });
});

test('data on a drive that is not connected is not reported as deleted', async () => {
  const letter = [...'ZYXWVUTSRQPONMLKJIHGFED'].find(l => !fs.existsSync(`${l}:\\`));
  await assert.rejects(engine.deleteProfileFolder(`${letter}:\\AppSpaces\\Chrome_Work`), /isn't connected/);
});

test('a damaged spaces file is recovered from the backup', () => {
  const file = path.join(tmp, 'store', 'spaces.json');
  assert.deepStrictEqual(engine.loadStore(file), { spaces: [], settings: { baseDir: 'C:\\AppSpaces' } });
  engine.saveStore(file, { spaces: [{ id: '1' }], settings: { baseDir: 'D:\\MySpaces' } });
  engine.saveStore(file, { spaces: [{ id: '1' }, { id: '2' }], settings: { baseDir: 'D:\\MySpaces' } });
  assert.strictEqual(engine.loadStore(file).spaces.length, 2);

  fs.writeFileSync(file, '{"spaces":[{"id":"1"');
  const loaded = engine.loadStore(file);
  assert.deepStrictEqual(loaded, { spaces: [{ id: '1' }], settings: { baseDir: 'D:\\MySpaces' }, recovered: true });
  engine.saveStore(file, loaded);
  engine.saveStore(file, loaded);
  assert.strictEqual(engine.loadStore(file).spaces.length, 1);
  assert(fs.readdirSync(path.dirname(file)).some(f => f.includes('.damaged-')), 'the damaged file must be kept');
});

test('a spaces file without its list is recovered from the backup', () => {
  const file = path.join(tmp, 'store-no-list', 'spaces.json');
  const good = { spaces: [{ id: '1' }], settings: { baseDir: 'D:\\MySpaces' } };
  engine.saveStore(file, good);
  engine.saveStore(file, good);

  // Valid JSON, but not what Dup Space writes.
  for (const content of ['{}', '{"settings":{"baseDir":"D:\\\\MySpaces"}}', '{"spaces":null}', '[]', 'null']) {
    fs.writeFileSync(file, content);
    const loaded = engine.loadStore(file);
    assert.deepStrictEqual(loaded, { ...good, recovered: true }, content);
    engine.saveStore(file, loaded);
    assert.deepStrictEqual(engine.loadStore(`${file}.bak`).spaces, good.spaces, 'the backup must stay good');
  }
  assert(fs.readdirSync(path.dirname(file)).some(f => f.includes('.damaged-')), 'the damaged file must be kept');

  engine.saveStore(file, { ...good, spaces: [] });
  assert.deepStrictEqual(engine.loadStore(file).spaces, [], 'an empty list is not damage');
});

test('a storage folder that can\'t be written to is refused', () => {
  engine.assertWritableFolder(path.join(tmp, 'new', 'folder'));
  const file = path.join(tmp, 'a-file');
  fs.writeFileSync(file, '');
  assert.throws(() => engine.assertWritableFolder(path.join(file, 'x')), /can't write/);
});

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try {
      await fn();
      console.log(`  ok    ${name}`);
    } catch (err) {
      failed++;
      console.log(`  FAIL  ${name}\n${err.stack}`);
    }
  }
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  console.log(`${tests.length - failed} of ${tests.length} passed`);
  process.exit(failed ? 1 : 0);
})();
