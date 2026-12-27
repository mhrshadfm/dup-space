const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const engine = require('../isolation-engine');

app.whenReady().then(async () => {
  console.log('App ready, creating window...');
  const win = new BrowserWindow({
    show: false,
    width: 1040,
    height: 720,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#121214',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  // Wire main IPC handlers for smoke test
  ipcMain.handle('spaces:get-all', async () => {
    return {
      spaces: [
        {
          id: 'test-1',
          name: 'Work',
          appName: 'Google Chrome',
          exePath: 'C:\\Windows\\notepad.exe',
          appMode: 'browser',
          customArgs: '',
          profileRoot: 'C:\\AppSpaces\\Google_Chrome_Work',
          icon: null,
          createdAt: Date.now(),
          lastLaunched: null
        }
      ],
      settings: { baseDir: 'C:\\AppSpaces' }
    };
  });

  win.webContents.on('console-message', (event, level, message, line, sourceId) => {
    console.log(`[Renderer Console L${level}]:`, message);
  });

  win.webContents.on('did-fail-load', (event, errorCode, errorDescription) => {
    console.error('Failed to load:', errorCode, errorDescription);
    process.exit(1);
  });

  await win.loadFile(path.join(__dirname, '..', 'index.html'));
  console.log('index.html loaded successfully!');

  // Wait 1.5s for renderer scripts to execute and render
  setTimeout(async () => {
    const title = await win.webContents.executeJavaScript('document.title');
    console.log('Document title:', title);
    const cardCount = await win.webContents.executeJavaScript('document.querySelectorAll(".space-card").length');
    console.log('Rendered cards count:', cardCount);
    if (cardCount === 1) {
      console.log('✅ UI & Renderer Smoke Test PASSED!');
      app.quit();
      process.exit(0);
    } else {
      console.error('Expected 1 card, got:', cardCount);
      process.exit(1);
    }
  }, 1500);
});
