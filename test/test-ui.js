// Tests the window on its own, with made-up spaces instead of the real app behind it.
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const assert = require('assert');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dupspace_ui_'));
app.setPath('userData', tmp);

const makeSpace = (n, name, appName, appMode) => ({
  id: `space-${n}`, name, appName, appMode, exePath: `C:\\Apps\\${appName}.exe`, customArgs: '',
  profileRoot: `D:\\Old Place\\${appName}_${n}`, icon: null, createdAt: Date.now(), lastLaunched: null
});

async function run() {
  await app.whenReady();
  let maximized = 0;
  let spaces = [];
  ipcMain.handle('app:get-version', () => '9.9.9');
  ipcMain.handle('window-maximize', () => ++maximized);
  ipcMain.handle('spaces:get-all', () => ({ spaces, settings: { baseDir: 'E:\\Mine' } }));
  ipcMain.handle('spaces:preview-folder', (e, { appName, name }) => `E:\\Mine\\${appName}_${name}`);
  ipcMain.handle('spaces:launch', () => {
    throw new Error('App not found: C:\\x.exe');
  });

  const win = new BrowserWindow({
    show: false, width: 1040, height: 720, frame: false,
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), sandbox: true }
  });
  const problems = [];
  win.webContents.on('console-message', event => {
    if (event.level === 'error') problems.push(event.message);
  });
  await win.loadFile(path.join(__dirname, '..', 'index.html'));
  const page = code => win.webContents.executeJavaScript(`(async () => { ${code} })()`);
  const hidden = id => page(`return document.getElementById("${id}").classList.contains("hidden")`);

  assert.strictEqual(await page('return document.title'), 'Dup Space');
  assert.strictEqual(await page('return document.getElementById("storage-note").textContent'), 'E:\\Mine');
  assert.strictEqual(await hidden('empty-state'), false);
  console.log('  ok    empty state and storage folder');

  await page('document.getElementById("empty-dropzone").click()');
  assert.strictEqual(await hidden('creation-modal'), false);
  await page('document.getElementById("btn-toggle-advanced").click()');
  assert.strictEqual(await page('return advancedDrawer.classList.contains("open")'), true);
  await page('inputSpaceName.value = "Half typed"; window.dispatchEvent(new KeyboardEvent("keydown", { key: "n", ctrlKey: true }))');
  assert.strictEqual(await page('return inputSpaceName.value'), 'Half typed', 'Ctrl+N must not clear an open form');

  await page(`
    const drag = type => new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() });
    dragOverlay.classList.remove("hidden");
    unselectedAppDropzone.dispatchEvent(drag("drop"));
  `);
  assert.strictEqual(await hidden('drag-overlay'), true, 'the drop overlay must not stay on screen');
  await page('document.getElementById("btn-close-modal").click()');
  assert.strictEqual(await hidden('creation-modal'), true);
  console.log('  ok    new space form and drag overlay');

  await page('document.querySelector(".titlebar").dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); await window.api.maximize()');
  assert(maximized >= 1);

  spaces = [makeSpace(1, 'Personal', 'Google Chrome', 'browser'), makeSpace(2, 'Work', 'Cursor', 'ide'), makeSpace(3, '<b>x</b>', 'Firefox', 'firefox')];
  for (let n = 4; n <= 12; n++) spaces.push(makeSpace(n, `Account ${n}`, 'Slack', 'browser'));
  await page('await loadStoreData()');
  assert.strictEqual(await page('return document.querySelectorAll(".space-card").length'), 12);
  assert.strictEqual(await page('return document.querySelectorAll(".space-card b").length'), 0, 'names must not run as HTML');
  await page('searchInput.value = "cursor"; searchInput.dispatchEvent(new Event("input"))');
  assert.strictEqual(await page('return document.querySelectorAll(".space-card").length'), 1);
  await page('clearSearchBtn.click()');
  assert.strictEqual(await page('return document.querySelectorAll(".space-card").length'), 12);
  console.log('  ok    cards and search');

  const suggest = app => page(`inputSpaceName.value = ""; setExecutable({ appName: ${JSON.stringify(app)}, exePath: "x", detectedMode: "browser" }); return inputSpaceName.value`);
  assert.strictEqual(await suggest('Google Chrome'), 'Work');
  assert.strictEqual(await suggest('Cursor'), 'Personal');
  assert.strictEqual(await suggest('Notion'), 'Work');
  console.log('  ok    suggested names are always free');

  for (const position of ['first', 'last']) {
    const box = await page(`
      const buttons = [...document.querySelectorAll(".btn-card-more")];
      const button = buttons[${position === 'first' ? 0 : 'buttons.length - 1'}];
      button.scrollIntoView({ block: "end" });
      await new Promise(r => setTimeout(r, 100));
      button.click();
      await new Promise(r => setTimeout(r, 300));
      const { top, left, right, bottom } = contextMenu.getBoundingClientRect();
      return { top, left, right, bottom, w: innerWidth, h: innerHeight };
    `);
    assert(box.top >= 0 && box.left >= 0 && box.right <= box.w && box.bottom <= box.h, `menu off screen: ${JSON.stringify(box)}`);
  }
  console.log('  ok    the options menu always fits in the window');

  await page('openDeleteModal(currentSpaces[1])');
  assert.strictEqual(await page('return deleteFolderPath.textContent'), 'D:\\Old Place\\Cursor_2', 'must show the folder that is really deleted');
  await page('closeDeleteModal(); await handleLaunch(currentSpaces[0], document.querySelector(".btn-launch"))');
  assert.strictEqual(await page('return toastMessage.textContent'), 'App not found: C:\\x.exe');
  console.log('  ok    delete shows the real folder, errors are readable');

  assert.deepStrictEqual(problems, []);
}

const timer = setTimeout(() => finish(new Error('Timed out')), 50000);
function finish(err) {
  clearTimeout(timer);
  if (err) console.log(`  FAIL\n${err.stack}`);
  try {
    fs.rmSync(tmp, { recursive: true, force: true });
  } catch (cleanupError) {
    // Electron may still hold its own cache files.
  }
  app.exit(err ? 1 : 0);
}
run().then(() => finish(), finish);
