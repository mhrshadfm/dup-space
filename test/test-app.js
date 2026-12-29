// Runs the real app (main.js, preload.js and the window) against a temporary desktop and settings folder.
const { app, BrowserWindow, dialog, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');
const { spawn } = require('child_process');
const engine = require('../isolation-engine');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dupspace_app_'));
const desktop = path.join(tmp, 'Desktop');
const userData = path.join(tmp, 'userData');
const baseDir = path.join(tmp, 'AppSpaces');
const storeFile = path.join(userData, 'spaces.json');
fs.mkdirSync(desktop);
app.setPath('appData', tmp);
app.setPath('userData', userData);
app.setPath('desktop', desktop);

// A small Windows program that is always there and closes by itself.
const program = path.join(process.env.SystemRoot, 'System32', 'whoami.exe');

// What version 1.0.0, then called Spaces, leaves behind.
const oldSpace = { id: 'old', name: 'Old', appName: 'Who', exePath: program, appMode: 'standard', profileRoot: path.join(baseDir, 'Who_Old') };
engine.saveStore(path.join(tmp, 'Spaces', 'spaces.json'), { spaces: [oldSpace], settings: { baseDir } });

BrowserWindow.prototype.show = () => {}; // keep the test window off the screen
require('../main.js');

const delay = ms => new Promise(r => setTimeout(r, ms));
const savedSpaces = () => engine.loadStore(storeFile).spaces;

async function run() {
  await app.whenReady();
  let win;
  while (!(win = BrowserWindow.getAllWindows()[0])) await delay(50);
  if (win.webContents.isLoading()) await new Promise(r => win.webContents.once('did-finish-load', r));
  const page = code => win.webContents.executeJavaScript(code);
  const api = (name, ...args) => page(`window.api.${name}(...${JSON.stringify(args)})`);
  await delay(300);

  assert.strictEqual(await page('document.title'), 'Dup Space');
  assert.strictEqual(await page('document.getElementById("app-version").textContent'), `Version ${app.getVersion()}`);
  assert.strictEqual(await page('document.getElementById("storage-note").textContent'), baseDir);
  assert.strictEqual(await page('document.querySelectorAll(".space-card").length'), 1);
  assert.strictEqual(savedSpaces()[0].id, 'old');
  console.log('  ok    the window opens with the new name and the spaces from version 1.0.0');

  const appLink = shell.readShortcutLink(path.join(desktop, 'Dup Space.lnk'));
  assert.strictEqual(appLink.target.toLowerCase(), process.execPath.toLowerCase());
  assert.strictEqual(engine.loadStore(storeFile).settings.appShortcutOffered, true);
  console.log('  ok    the desktop shortcut is made once, on first run');

  // Create two spaces whose names clean up to the same folder.
  const a = await api('createSpace', { exePath: program, appName: 'Who', name: 'کار 1', appMode: 'standard' });
  const b = await api('createSpace', { exePath: program, appName: 'Who', name: 'کار_1', appMode: 'standard' });
  assert.notStrictEqual(a.profileRoot, b.profileRoot);
  await assert.rejects(api('createSpace', { exePath: program, appName: 'who', name: 'کار 1' }), /already exists/);
  await assert.rejects(api('createSpace', { exePath: path.join(tmp, 'x.txt'), name: 'x' }), /no longer exists/);
  assert.strictEqual(savedSpaces().length, 3);
  console.log('  ok    spaces are created and saved');

  const linkA = (await api('createDesktopShortcut', a.id)).shortcutPath;
  const linkB = (await api('createDesktopShortcut', b.id)).shortcutPath;
  assert.notStrictEqual(linkA, linkB);
  assert.strictEqual((await api('createDesktopShortcut', a.id)).shortcutPath, linkA, 'making it again replaces it');
  assert(shell.readShortcutLink(linkA).args.endsWith(`--launch-space=${a.id}`));
  console.log('  ok    space shortcuts work with Persian names and never replace each other');

  const discord = path.join(tmp, 'Discord');
  for (const v of ['app-1.0.9', 'app-1.0.10']) {
    fs.mkdirSync(path.join(discord, v), { recursive: true });
    fs.copyFileSync(program, path.join(discord, v, 'Discord.exe'));
  }
  fs.copyFileSync(program, path.join(discord, 'Update.exe'));
  const dropped = path.join(tmp, 'Discord.lnk');
  shell.writeShortcutLink(dropped, { target: path.join(discord, 'Update.exe'), args: '--processStart Discord.exe' });
  const found = await api('inspectExe', dropped);
  assert.strictEqual(found.exePath, path.join(discord, 'app-1.0.10', 'Discord.exe'));
  assert.strictEqual(found.detectedMode, 'browser');
  fs.copyFileSync(program, path.join(discord, 'app-1.0.10', 'My Chat App.exe'));
  shell.writeShortcutLink(dropped, { target: path.join(discord, 'Update.exe'), args: '--processStart "My Chat App.exe"' });
  assert.strictEqual((await api('inspectExe', dropped)).exePath, path.join(discord, 'app-1.0.10', 'My Chat App.exe'));
  await assert.rejects(api('inspectExe', __filename), /choose a Windows program/);
  console.log('  ok    dropped shortcuts lead to the real program');

  const launched = await api('launchSpace', a.id);
  assert(launched.success && launched.pid > 0);
  assert(savedSpaces().find(s => s.id === a.id).lastLaunched > 0);
  // A desktop shortcut opened while the app is running arrives like this.
  app.emit('second-instance', {}, ['app.exe', `--launch-space=${b.id}`]);
  await delay(1200);
  assert(savedSpaces().find(s => s.id === b.id).lastLaunched > 0);
  assert.strictEqual(await page('[...document.querySelectorAll(".card-meta-time")].filter(e => e.textContent.trim() === "Just now").length'), 2);
  console.log('  ok    spaces launch from the window and from a shortcut');

  // After an update the app sits in a new folder, and the icon of the shortcut has to follow it.
  const exeIn = version => path.join(discord, version, 'Discord.exe');
  const c = await api('createSpace', { exePath: exeIn('app-1.0.10'), appName: 'Discord', name: 'Work', appMode: 'standard' });
  const linkC = (await api('createDesktopShortcut', c.id)).shortcutPath;
  assert.strictEqual(shell.readShortcutLink(linkC).icon, exeIn('app-1.0.10'));
  fs.renameSync(path.join(discord, 'app-1.0.10'), path.join(discord, 'app-1.0.11'));
  await api('launchSpace', c.id);
  const updated = shell.readShortcutLink(linkC);
  assert.strictEqual(updated.icon, exeIn('app-1.0.11'));
  assert(updated.args.endsWith(`--launch-space=${c.id}`));
  await api('deleteSpace', c.id, false);
  console.log('  ok    a shortcut keeps its icon when the app updates itself');

  const exported = path.join(tmp, 'out.bat');
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: exported });
  await api('exportBat', a.id);
  assert(fs.readFileSync(exported, 'utf8').includes('chcp 65001'));
  console.log('  ok    the .bat export is written');

  // Delete through the real dialog while a program still uses the folder.
  const holder = spawn(program.replace('whoami', 'cmd'), ['/k'], { cwd: path.join(a.profileRoot, 'Data'), windowsHide: true });
  await delay(500);
  await page(`openDeleteModal(currentSpaces.find(s => s.id === ${JSON.stringify(a.id)}))`);
  assert.strictEqual(await page('document.getElementById("delete-folder-path").textContent'), a.profileRoot);
  await page('confirmDelete()');
  assert.strictEqual(await page('toastMessage.textContent'), 'This space is still in use. Close its app and any open files, then try again.');
  assert.strictEqual(savedSpaces().length, 3, 'a failed delete keeps the space');
  holder.kill();
  await delay(500);
  await page('confirmDelete()');
  assert.strictEqual(await page('toastMessage.textContent'), 'Space removed.');
  assert(!fs.existsSync(a.profileRoot) && !fs.existsSync(linkA));
  assert(fs.existsSync(b.profileRoot) && fs.existsSync(linkB), 'the other space is untouched');
  assert.deepStrictEqual(savedSpaces().map(s => s.id), ['old', b.id]);
  console.log('  ok    deleting removes one space, and only when nothing uses it');

  // The first name is free again now, so B's own shortcut is no longer the first one to look at.
  const renamed = path.join(desktop, 'My work account.lnk');
  fs.copyFileSync(linkB, renamed);
  await api('deleteSpace', b.id, true);
  assert.deepStrictEqual(fs.readdirSync(desktop), ['Dup Space.lnk']);
  console.log('  ok    every desktop shortcut of a deleted space goes with it');

  await assert.rejects(api('saveSettings', { baseDir: path.join(exported, 'x') }), /can't write/);
  assert.strictEqual(engine.loadStore(storeFile).settings.baseDir, baseDir);
  console.log('  ok    a bad storage folder is refused');
}

const timer = setTimeout(() => finish(new Error('Timed out')), 50000);
function finish(err) {
  clearTimeout(timer);
  if (err) console.log(`  FAIL\n${err.stack}`);
  process.exitCode = err ? 1 : 0;
  try {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (cleanupError) {
    // Electron may still hold its own cache files.
  }
  app.exit(process.exitCode);
}
run().then(() => finish(), finish);
