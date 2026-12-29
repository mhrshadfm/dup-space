const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const engine = require('./isolation-engine');

const APP_NAME = 'Dup Space';
const LAUNCH_FLAG = '--launch-space=';

let mainWindow = null;
let currentStore = null;
let pendingLaunches = 0;

app.setAppUserModelId('com.mhrshadfm.dupspace');

// ---------------------------------------------------------------------------
// Saved data
// ---------------------------------------------------------------------------

function getStorePath() {
  return path.join(app.getPath('userData'), 'spaces.json');
}

/**
 * Version 1.0.0 was called Spaces and kept its list in a different folder. Copy it over once.
 */
function importFromOldName() {
  const oldFile = path.join(app.getPath('appData'), 'Spaces', 'spaces.json');
  if (fs.existsSync(getStorePath()) || !fs.existsSync(oldFile)) return;
  const old = engine.loadStore(oldFile);
  if (old.spaces.every(s => s.id && s.name && s.appName && s.exePath)) {
    engine.saveStore(getStorePath(), old);
  }
}

function getStore() {
  if (!currentStore) {
    importFromOldName();
    currentStore = engine.loadStore(getStorePath());
  }
  return currentStore;
}

function saveAppData() {
  engine.saveStore(getStorePath(), getStore());
}

function getBaseDir() {
  return getStore().settings.baseDir || engine.DEFAULT_BASE_DIR;
}

function requireSpace(spaceId) {
  const space = getStore().spaces.find(s => s.id === spaceId);
  if (!space) throw new Error('This space no longer exists.');
  if (!space.profileRoot) {
    space.profileRoot = engine.getProfileRoot(getBaseDir(), space.appName, space.name);
  }
  return space;
}

// ---------------------------------------------------------------------------
// Apps
// ---------------------------------------------------------------------------

async function extractIconDataUrl(exePath) {
  try {
    const icon = await app.getFileIcon(exePath, { size: 'large' });
    return icon.isEmpty() ? null : icon.toDataURL();
  } catch (err) {
    console.warn(`No icon for "${exePath}":`, err.message);
    return null;
  }
}

/**
 * Turn a dropped or chosen file into the program it stands for. Shortcuts are followed,
 * including the ones Discord and Slack make, which point at an updater.
 */
function resolveProgram(filePath) {
  if (!filePath || !fs.existsSync(filePath)) throw new Error('This file no longer exists.');

  let exePath = filePath;
  if (/\.lnk$/i.test(filePath)) {
    let link = {};
    try {
      link = shell.readShortcutLink(filePath);
    } catch (err) {
      // Handled below as a shortcut without a target.
    }
    exePath = link.target || '';
    const updaterTarget = /--processStart[= ](?:"([^"]+\.exe)"|([^"\s]+\.exe))/i.exec(link.args || '');
    if (/\\update\.exe$/i.test(exePath) && updaterTarget) {
      exePath = engine.findNewestVersionedExe(path.dirname(exePath), updaterTarget[1] || updaterTarget[2]) || '';
    }
    if (!exePath || !fs.existsSync(exePath)) {
      throw new Error('This shortcut doesn\'t lead to a program file. Microsoft Store apps can\'t be used in a space.');
    }
  }
  if (!/\.exe$/i.test(exePath)) throw new Error('Please choose a Windows program (.exe).');
  return exePath;
}

async function describeProgram(filePath) {
  const exePath = resolveProgram(filePath);
  const appName = path.parse(exePath).name
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, l => l.toUpperCase())
    .trim();
  return {
    exePath,
    appName,
    detectedMode: engine.detectAppMode(exePath),
    icon: await extractIconDataUrl(exePath)
  };
}

async function launchSpaceById(spaceId) {
  const space = requireSpace(spaceId);
  const exePath = engine.locateExecutable(space.exePath);
  if (!exePath) throw new Error(`App not found: ${space.exePath}`);
  const updated = exePath !== space.exePath;
  space.exePath = exePath;

  const result = await engine.launchSpace(space, space.profileRoot);
  space.lastLaunched = Date.now();
  saveAppData();
  if (updated) refreshSpaceShortcut(space);
  return { success: true, pid: result.pid, lastLaunched: space.lastLaunched };
}

// ---------------------------------------------------------------------------
// Desktop shortcuts
// ---------------------------------------------------------------------------

/**
 * The command that starts Dup Space itself, both installed and from source.
 */
function getSelfCommand(extraArgs = []) {
  const args = app.isPackaged ? extraArgs : [`"${app.getAppPath()}"`, ...extraArgs];
  return { target: process.execPath, args: args.join(' '), cwd: path.dirname(process.execPath) };
}

function readShortcut(file) {
  try {
    return shell.readShortcutLink(file);
  } catch (err) {
    return null;
  }
}

/**
 * Whether a desktop shortcut starts this space. Version 1.0.0 pointed them at a script in the profile folder.
 */
function isShortcutForSpace(file, space) {
  const args = readShortcut(file)?.args || '';
  return args.includes(LAUNCH_FLAG + space.id) || args.toLowerCase().includes(`${space.profileRoot}\\launch_silent.vbs`.toLowerCase());
}

function getSpaceShortcutPath(space) {
  const base = `${engine.sanitizeName(space.appName)} (${engine.sanitizeName(space.name)})`;
  const desktop = app.getPath('desktop');
  let file = path.join(desktop, `${base}.lnk`);
  for (let n = 2; fs.existsSync(file) && !isShortcutForSpace(file, space); n++) {
    file = path.join(desktop, `${base} ${n}.lnk`);
  }
  return file;
}

/**
 * All desktop shortcuts that start this space, whatever they are called now.
 */
function findSpaceShortcuts(space) {
  const desktop = app.getPath('desktop');
  if (!fs.existsSync(desktop)) return [];
  return fs.readdirSync(desktop)
    .filter(name => /\.lnk$/i.test(name))
    .map(name => path.join(desktop, name))
    .filter(file => isShortcutForSpace(file, space));
}

function writeShortcut(file, options) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!shell.writeShortcutLink(file, 'create', options)) {
    throw new Error('Windows didn\'t let Dup Space create the shortcut.');
  }
  return file;
}

/**
 * The shortcut of a space shows the icon from the app's own folder, which is gone after an update.
 */
function refreshSpaceShortcut(space) {
  const file = getSpaceShortcutPath(space);
  const link = fs.existsSync(file) && readShortcut(file);
  if (link) shell.writeShortcutLink(file, 'update', { ...link, icon: space.exePath, iconIndex: 0 });
}

function createAppShortcut() {
  return writeShortcut(path.join(app.getPath('desktop'), `${APP_NAME}.lnk`), {
    ...getSelfCommand(),
    icon: app.isPackaged ? process.execPath : path.join(__dirname, 'assets', 'icon.ico'),
    iconIndex: 0,
    description: 'Run separate copies of your apps, each with its own login'
  });
}

/**
 * Offer the desktop shortcut once. If the user deletes it, it stays deleted.
 */
function createAppShortcutOnFirstRun() {
  const store = getStore();
  if (store.settings.appShortcutOffered) return;
  try {
    if (!fs.existsSync(path.join(app.getPath('desktop'), `${APP_NAME}.lnk`))) createAppShortcut();
    store.settings.appShortcutOffered = true;
    saveAppData();
  } catch (err) {
    console.warn('Desktop shortcut:', err.message);
  }
}

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1040,
    height: 720,
    minWidth: 820,
    minHeight: 580,
    title: APP_NAME,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#121214',
    roundedCorners: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    },
    icon: path.join(__dirname, 'assets', 'icon.ico')
  });

  const contents = mainWindow.webContents;
  contents.on('will-navigate', event => event.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('maximize', () => contents.send('window-maximize-change', true));
  mainWindow.on('unmaximize', () => contents.send('window-maximize-change', false));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  mainWindow.loadFile(path.join(__dirname, 'index.html'));
}

function showMainWindow() {
  if (!mainWindow) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// ---------------------------------------------------------------------------
// Messages from the window
// ---------------------------------------------------------------------------

ipcMain.handle('window-minimize', () => mainWindow?.minimize());
ipcMain.handle('window-close', () => mainWindow?.close());
ipcMain.handle('window-is-maximized', () => Boolean(mainWindow?.isMaximized()));
ipcMain.handle('window-maximize', () => {
  if (!mainWindow) return false;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
  return mainWindow.isMaximized();
});

ipcMain.handle('app:get-version', () => app.getVersion());
ipcMain.handle('spaces:get-all', () => getStore());

ipcMain.handle('spaces:save-settings', (event, newSettings) => {
  const store = getStore();
  if (newSettings?.baseDir) {
    engine.assertWritableFolder(newSettings.baseDir);
    store.settings.baseDir = newSettings.baseDir;
  }
  saveAppData();
  return store.settings;
});

ipcMain.handle('spaces:select-exe', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose an App',
    properties: ['openFile'],
    filters: [{ name: 'Programs (*.exe)', extensions: ['exe'] }]
  });
  if (result.canceled || !result.filePaths.length) return null;
  return describeProgram(result.filePaths[0]);
});

ipcMain.handle('spaces:inspect-exe', (event, filePath) => describeProgram(filePath));

ipcMain.handle('spaces:preview-folder', (event, { appName, name }) =>
  engine.getUniqueProfileRoot(getBaseDir(), appName, name, getStore().spaces)
);

ipcMain.handle('spaces:create-space', async (event, spaceData) => {
  const store = getStore();
  const exePath = resolveProgram(spaceData.exePath);
  const name = (spaceData.name || '').trim();
  if (!name) throw new Error('Please give the space a name.');
  const appName = spaceData.appName || path.parse(exePath).name;

  const duplicate = store.spaces.some(
    s => s.appName.toLowerCase() === appName.toLowerCase() && s.name.toLowerCase() === name.toLowerCase()
  );
  if (duplicate) throw new Error(`A space named "${name}" already exists for ${appName}.`);

  const space = {
    id: `space_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    name,
    appName,
    exePath,
    appMode: spaceData.appMode || engine.detectAppMode(exePath),
    customArgs: spaceData.customArgs || '',
    profileRoot: engine.getUniqueProfileRoot(getBaseDir(), appName, name, store.spaces),
    icon: spaceData.icon || (await extractIconDataUrl(exePath)),
    createdAt: Date.now(),
    lastLaunched: null
  };

  engine.assertWritableFolder(getBaseDir());
  engine.writeLaunchScript(space, space.profileRoot);
  store.spaces.push(space);
  saveAppData();
  return space;
});

ipcMain.handle('spaces:launch', (event, spaceId) => launchSpaceById(spaceId));

ipcMain.handle('spaces:create-shortcut', (event, spaceId) => {
  const space = requireSpace(spaceId);
  const shortcutPath = writeShortcut(getSpaceShortcutPath(space), {
    ...getSelfCommand([LAUNCH_FLAG + space.id]),
    icon: engine.locateExecutable(space.exePath) || process.execPath,
    iconIndex: 0,
    description: `${space.appName} (${space.name}) in its own space`
  });
  return { success: true, shortcutPath };
});

ipcMain.handle('spaces:export-bat', async (event, spaceId) => {
  const space = requireSpace(spaceId);
  const fileName = `Launch_${engine.sanitizeName(space.appName)}_${engine.sanitizeName(space.name)}.bat`;
  const result = await dialog.showSaveDialog(mainWindow, {
    title: `Export Launch Script for ${space.appName} (${space.name})`,
    defaultPath: path.join(app.getPath('desktop'), fileName),
    filters: [{ name: 'Batch Files (*.bat)', extensions: ['bat'] }]
  });
  if (result.canceled || !result.filePath) return { success: false, canceled: true };

  const exePath = engine.locateExecutable(space.exePath) || space.exePath;
  fs.writeFileSync(result.filePath, engine.generateBatContent({ ...space, exePath }, space.profileRoot), 'utf8');
  return { success: true, exportedPath: result.filePath };
});

ipcMain.handle('spaces:open-folder', async (event, spaceId) => {
  const { profileRoot } = requireSpace(spaceId);
  engine.ensureProfileDirectories(profileRoot);
  const errMsg = await shell.openPath(profileRoot);
  if (errMsg) throw new Error(errMsg);
  return { success: true, path: profileRoot };
});

ipcMain.handle('spaces:delete-space', async (event, { spaceId, deleteDataFolder }) => {
  const store = getStore();
  const space = requireSpace(spaceId);
  const others = store.spaces.filter(s => s.id !== spaceId);

  // Data first: if the app is still running this throws, and the space stays in the list.
  const result = deleteDataFolder ? await engine.deleteProfileFolder(space.profileRoot, others) : {};

  for (const shortcut of findSpaceShortcuts(space)) fs.rmSync(shortcut, { force: true });

  store.spaces = store.spaces.filter(s => s.id !== spaceId);
  saveAppData();
  return { success: true, leftover: result.leftover || null };
});

ipcMain.handle('spaces:select-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose Where New Spaces Are Stored',
    properties: ['openDirectory', 'createDirectory']
  });
  return result.canceled || !result.filePaths.length ? null : result.filePaths[0];
});

ipcMain.handle('spaces:create-app-desktop-shortcut', () => ({
  success: true,
  shortcutPath: createAppShortcut()
}));

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------

function getRequestedSpaceId(argv) {
  const flag = argv.find(arg => arg.startsWith(LAUNCH_FLAG));
  return flag ? flag.slice(LAUNCH_FLAG.length) : null;
}

/**
 * Handle a desktop shortcut: start the space without opening the Dup Space window.
 */
async function launchFromShortcut(spaceId) {
  pendingLaunches++;
  try {
    await launchSpaceById(spaceId);
    mainWindow?.webContents.send('spaces-changed');
  } catch (err) {
    dialog.showErrorBox(APP_NAME, err.message);
  } finally {
    pendingLaunches--;
    if (!mainWindow && !pendingLaunches) app.quit();
  }
}

// Two running copies would overwrite each other's saved spaces, so the second hands over to the first.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (event, argv) => {
    const spaceId = getRequestedSpaceId(argv);
    if (spaceId) launchFromShortcut(spaceId);
    else showMainWindow();
  });

  app.whenReady().then(() => {
    const spaceId = getRequestedSpaceId(process.argv);
    if (spaceId) {
      launchFromShortcut(spaceId);
      return;
    }
    createAppShortcutOnFirstRun();
    showMainWindow();
  });

  app.on('window-all-closed', () => {
    if (!pendingLaunches) app.quit();
  });
}
