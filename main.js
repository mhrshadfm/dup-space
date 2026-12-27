const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const engine = require('./isolation-engine');

let mainWindow = null;
let storePath = null;
let currentStore = null;

function getStorePath() {
  if (!storePath) {
    storePath = path.join(app.getPath('userData'), 'spaces.json');
  }
  return storePath;
}

function loadAppData() {
  const file = getStorePath();
  currentStore = engine.loadStore(file);
  return currentStore;
}

function saveAppData() {
  const file = getStorePath();
  if (currentStore) {
    engine.saveStore(file, currentStore);
  }
}

async function extractIconDataUrl(exePath) {
  try {
    if (fs.existsSync(exePath)) {
      const nativeIcon = await app.getFileIcon(exePath, { size: 'large' });
      if (nativeIcon && !nativeIcon.isEmpty()) {
        return nativeIcon.toDataURL();
      }
    }
  } catch (err) {
    console.warn(`Failed to extract icon for "${exePath}":`, err.message);
  }
  return null;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1040,
    height: 720,
    minWidth: 820,
    minHeight: 580,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#121214',
    roundedCorners: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    },
    icon: path.join(__dirname, 'assets', 'icon.ico')
  });

  mainWindow.loadFile('index.html');

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('maximize', () => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window-maximize-change', true);
    }
  });

  mainWindow.on('unmaximize', () => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window-maximize-change', false);
    }
  });

  // Automatically put Spaces on desktop
  try {
    const desktopPath = app.getPath('desktop');
    engine.createAppDesktopShortcut(__dirname, desktopPath);
  } catch (err) {
    console.warn('Auto desktop shortcut creation note:', err.message);
  }
}

// Window control handlers
ipcMain.handle('window-minimize', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.minimize();
  }
});

ipcMain.handle('window-maximize', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
    return mainWindow.isMaximized();
  }
  return false;
});

ipcMain.handle('window-close', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.close();
  }
});

ipcMain.handle('window-is-maximized', () => {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow.isMaximized() : false;
});

// Spaces & Settings IPC handlers
ipcMain.handle('spaces:get-all', async () => {
  const data = loadAppData();
  return data;
});

ipcMain.handle('spaces:save-settings', async (event, newSettings) => {
  if (!currentStore) loadAppData();
  currentStore.settings = {
    ...currentStore.settings,
    ...newSettings
  };
  saveAppData();
  return currentStore.settings;
});

ipcMain.handle('spaces:select-exe', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose Application Executable',
    properties: ['openFile'],
    filters: [
      { name: 'Executables (*.exe)', extensions: ['exe'] },
      { name: 'All Files (*.*)', extensions: ['*'] }
    ]
  });

  if (result.canceled || !result.filePaths.length) {
    return null;
  }

  const exePath = result.filePaths[0];
  const parsed = path.parse(exePath);
  const detectedMode = engine.detectAppMode(exePath);
  const icon = await extractIconDataUrl(exePath);

  // Form a pleasant default app name (capitalize words)
  let appName = parsed.name
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, l => l.toUpperCase())
    .trim();

  return {
    exePath,
    appName,
    detectedMode,
    icon
  };
});

ipcMain.handle('spaces:inspect-exe', async (event, exePath) => {
  if (!exePath || !fs.existsSync(exePath)) {
    throw new Error('File does not exist');
  }

  const parsed = path.parse(exePath);
  const detectedMode = engine.detectAppMode(exePath);
  const icon = await extractIconDataUrl(exePath);
  let appName = parsed.name
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, l => l.toUpperCase())
    .trim();

  return {
    exePath,
    appName,
    detectedMode,
    icon
  };
});

ipcMain.handle('spaces:create-space', async (event, spaceData) => {
  if (!currentStore) loadAppData();

  if (!spaceData.exePath || !fs.existsSync(spaceData.exePath)) {
    throw new Error('Valid executable path is required');
  }
  if (!spaceData.name || !spaceData.name.trim()) {
    throw new Error('Space / Account name is required');
  }

  const baseDir = spaceData.customBaseDir || currentStore.settings.baseDir || engine.DEFAULT_BASE_DIR;
  const appName = spaceData.appName || path.parse(spaceData.exePath).name;
  const spaceName = spaceData.name.trim();

  // Validate duplicate space
  const duplicate = currentStore.spaces.find(
    s => s.appName.toLowerCase() === appName.toLowerCase() &&
         s.name.toLowerCase() === spaceName.toLowerCase()
  );
  if (duplicate) {
    throw new Error(`A space named "${spaceName}" already exists for ${appName}`);
  }

  const profileRoot = engine.getProfileRoot(baseDir, appName, spaceName);

  // Extract icon if not provided
  let icon = spaceData.icon;
  if (!icon) {
    icon = await extractIconDataUrl(spaceData.exePath);
  }

  const newSpace = {
    id: `space_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    name: spaceName,
    appName: appName,
    exePath: spaceData.exePath,
    appMode: spaceData.appMode || engine.detectAppMode(spaceData.exePath),
    customArgs: spaceData.customArgs || '',
    profileRoot: profileRoot,
    icon: icon,
    createdAt: Date.now(),
    lastLaunched: null
  };

  // Write launch scripts & directories ahead of time
  engine.writeLaunchScripts(newSpace, profileRoot);

  currentStore.spaces.push(newSpace);
  saveAppData();

  return newSpace;
});

ipcMain.handle('spaces:launch', async (event, spaceId) => {
  if (!currentStore) loadAppData();
  const space = currentStore.spaces.find(s => s.id === spaceId);
  if (!space) {
    throw new Error('Space not found');
  }

  const baseDir = currentStore.settings.baseDir || engine.DEFAULT_BASE_DIR;
  const profileRoot = space.profileRoot || engine.getProfileRoot(baseDir, space.appName, space.name);

  const result = engine.launchSpace(space, profileRoot);

  // Update lastLaunched timestamp
  space.lastLaunched = Date.now();
  saveAppData();

  return {
    success: true,
    pid: result.pid,
    lastLaunched: space.lastLaunched
  };
});

ipcMain.handle('spaces:create-shortcut', async (event, spaceId) => {
  if (!currentStore) loadAppData();
  const space = currentStore.spaces.find(s => s.id === spaceId);
  if (!space) {
    throw new Error('Space not found');
  }

  const baseDir = currentStore.settings.baseDir || engine.DEFAULT_BASE_DIR;
  const profileRoot = space.profileRoot || engine.getProfileRoot(baseDir, space.appName, space.name);
  const desktopDir = app.getPath('desktop');

  const res = engine.createSpaceDesktopShortcut(space, profileRoot, desktopDir);
  return {
    success: true,
    shortcutPath: res.shortcutPath,
    shortcutFilename: res.shortcutFilename
  };
});

ipcMain.handle('spaces:export-bat', async (event, spaceId) => {
  if (!currentStore) loadAppData();
  const space = currentStore.spaces.find(s => s.id === spaceId);
  if (!space) {
    throw new Error('Space not found');
  }

  const baseDir = currentStore.settings.baseDir || engine.DEFAULT_BASE_DIR;
  const profileRoot = space.profileRoot || engine.getProfileRoot(baseDir, space.appName, space.name);
  const { batPath } = engine.writeLaunchScripts(space, profileRoot);

  // Ask where to save or copy, or reveal
  const saveResult = await dialog.showSaveDialog(mainWindow, {
    title: `Export Launch Script for ${space.appName} (${space.name})`,
    defaultPath: path.join(app.getPath('desktop'), `Launch_${engine.sanitizeName(space.appName)}_${engine.sanitizeName(space.name)}.bat`),
    filters: [{ name: 'Batch Files (*.bat)', extensions: ['bat'] }]
  });

  if (!saveResult.canceled && saveResult.filePath) {
    fs.copyFileSync(batPath, saveResult.filePath);
    return {
      success: true,
      exportedPath: saveResult.filePath
    };
  }

  return { success: false, canceled: true };
});

ipcMain.handle('spaces:open-folder', async (event, spaceId) => {
  if (!currentStore) loadAppData();
  const space = currentStore.spaces.find(s => s.id === spaceId);
  if (!space) {
    throw new Error('Space not found');
  }

  const baseDir = currentStore.settings.baseDir || engine.DEFAULT_BASE_DIR;
  const profileRoot = space.profileRoot || engine.getProfileRoot(baseDir, space.appName, space.name);

  engine.ensureProfileDirectories(profileRoot);
  const errMsg = await shell.openPath(profileRoot);
  if (errMsg) {
    throw new Error(errMsg);
  }
  return { success: true, path: profileRoot };
});

ipcMain.handle('spaces:delete-space', async (event, { spaceId, deleteDataFolder }) => {
  if (!currentStore) loadAppData();
  const index = currentStore.spaces.findIndex(s => s.id === spaceId);
  if (index === -1) {
    throw new Error('Space not found');
  }

  const space = currentStore.spaces[index];
  const baseDir = currentStore.settings.baseDir || engine.DEFAULT_BASE_DIR;
  const profileRoot = space.profileRoot || engine.getProfileRoot(baseDir, space.appName, space.name);

  // Clean up desktop shortcut if present
  try {
    const desktopDir = app.getPath('desktop');
    const safeAppName = engine.sanitizeName(space.appName);
    const safeSpaceName = engine.sanitizeName(space.name);
    const shortcutFile = path.join(desktopDir, `${safeAppName} (${safeSpaceName}).lnk`);
    if (fs.existsSync(shortcutFile)) {
      fs.unlinkSync(shortcutFile);
    }
  } catch (e) {}

  if (deleteDataFolder && fs.existsSync(profileRoot)) {
    try {
      fs.rmSync(profileRoot, { recursive: true, force: true });
    } catch (err) {
      console.warn(`Could not completely remove folder "${profileRoot}":`, err.message);
    }
  }

  currentStore.spaces.splice(index, 1);
  saveAppData();

  return { success: true };
});

ipcMain.handle('spaces:select-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Base Directory for Spaces',
    properties: ['openDirectory', 'createDirectory']
  });

  if (result.canceled || !result.filePaths.length) {
    return null;
  }
  return result.filePaths[0];
});

ipcMain.handle('spaces:create-app-desktop-shortcut', async () => {
  const desktopPath = app.getPath('desktop');
  const res = engine.createAppDesktopShortcut(__dirname, desktopPath);
  return { success: true, shortcutPath: res.shortcutPath };
});

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
