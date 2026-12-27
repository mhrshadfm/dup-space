const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const assert = require('assert');

app.whenReady().then(async () => {
  console.log('--- Starting Comprehensive UI Tests ---');
  let maximizeCalled = false;

  ipcMain.handle('window-maximize', () => {
    maximizeCalled = true;
    return true;
  });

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

  let mockSpaces = [];

  ipcMain.handle('spaces:get-all', async () => {
    return {
      spaces: mockSpaces,
      settings: { baseDir: 'C:\\AppSpaces' }
    };
  });

  await win.loadFile(path.join(__dirname, '..', 'index.html'));

  // Test 1: Verify getPathForFile exposed via preload
  console.log('Testing preload getPathForFile API...');
  const hasGetPath = await win.webContents.executeJavaScript('typeof window.api.getPathForFile === "function"');
  if (!hasGetPath) throw new Error('window.api.getPathForFile must be exposed');

  // Test 2: Verify Empty State when 0 spaces
  console.log('Testing Empty State...');
  const emptyVisible = await win.webContents.executeJavaScript('!document.getElementById("empty-state").classList.contains("hidden")');
  console.log('Empty state visible:', emptyVisible);
  if (!emptyVisible) throw new Error('Empty state should be visible when 0 spaces exist');

  const emptyTitleText = await win.webContents.executeJavaScript('document.querySelector(".empty-title").textContent.trim()');
  assert.strictEqual(emptyTitleText, 'Drag and drop any app (.exe) here, or click + New Space');

  // Test 3: Clicking empty state dropzone card opens creation modal
  console.log('Testing click on empty dropzone card...');
  await win.webContents.executeJavaScript('document.getElementById("empty-dropzone").click()');
  let modalOpen = await win.webContents.executeJavaScript('!document.getElementById("creation-modal").classList.contains("hidden")');
  if (!modalOpen) throw new Error('Clicking empty dropzone card should open creation modal');

  // Test 4: Verify "Choose App..." button in Step 1
  const hasChooseAppBtn = await win.webContents.executeJavaScript('!!document.getElementById("btn-choose-app")');
  if (!hasChooseAppBtn) throw new Error('#btn-choose-app must exist in Step 1');

  // Test 5: Verify Advanced Options toggle and label flip
  console.log('Testing Advanced Options toggle...');
  let labelBefore = await win.webContents.executeJavaScript('document.getElementById("advanced-toggle-label").textContent.trim()');
  assert.strictEqual(labelBefore, 'Advanced Options ▾');

  await win.webContents.executeJavaScript('document.getElementById("btn-toggle-advanced").click()');
  let isDrawerOpen = await win.webContents.executeJavaScript('document.getElementById("advanced-drawer").classList.contains("open")');
  let labelAfterOpen = await win.webContents.executeJavaScript('document.getElementById("advanced-toggle-label").textContent.trim()');
  assert(isDrawerOpen, 'Drawer should be open after clicking toggle');
  assert.strictEqual(labelAfterOpen, 'Advanced Options ▴');

  await win.webContents.executeJavaScript('document.getElementById("btn-close-modal").click()');
  let modalClosed = await win.webContents.executeJavaScript('document.getElementById("creation-modal").classList.contains("hidden")');
  if (!modalClosed) throw new Error('Creation modal should be closed');

  // Test 6: Titlebar double-click to maximize
  console.log('Testing titlebar dblclick...');
  await win.webContents.executeJavaScript('document.querySelector(".titlebar").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))');
  await new Promise(r => setTimeout(r, 200));
  assert(maximizeCalled, 'Titlebar dblclick should trigger maximize');

  // Test 7: Add spaces and re-render
  console.log('Testing Cards Grid with multiple spaces...');
  mockSpaces = [
    {
      id: 'space-1',
      name: 'Work',
      appName: 'Google Chrome',
      exePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      appMode: 'browser',
      customArgs: '',
      profileRoot: 'C:\\AppSpaces\\Google_Chrome_Work',
      icon: null,
      createdAt: Date.now() - 60000,
      lastLaunched: Date.now() - 30000
    },
    {
      id: 'space-2',
      name: 'Personal',
      appName: 'Cursor',
      exePath: 'C:\\Users\\User\\AppData\\Local\\Programs\\cursor\\Cursor.exe',
      appMode: 'ide',
      customArgs: '',
      profileRoot: 'C:\\AppSpaces\\Cursor_Personal',
      icon: null,
      createdAt: Date.now() - 120000,
      lastLaunched: null
    }
  ];

  await win.webContents.executeJavaScript('loadStoreData()');
  await new Promise(r => setTimeout(r, 500));

  const cardCount = await win.webContents.executeJavaScript('document.querySelectorAll(".space-card").length');
  console.log('Card count rendered:', cardCount);
  if (cardCount !== 2) throw new Error(`Expected 2 cards, got ${cardCount}`);

  // Test 8: Search filter
  console.log('Testing Search Filter...');
  await win.webContents.executeJavaScript(`
    const input = document.getElementById("search-input");
    input.value = "cursor";
    input.dispatchEvent(new Event("input"));
  `);
  await new Promise(r => setTimeout(r, 300));
  const filteredCount = await win.webContents.executeJavaScript('document.querySelectorAll(".space-card").length');
  console.log('Filtered card count for "cursor":', filteredCount);
  if (filteredCount !== 1) throw new Error(`Expected 1 card for search "cursor", got ${filteredCount}`);

  // Test 9: Clear search
  await win.webContents.executeJavaScript(`
    document.getElementById("clear-search-btn").click();
  `);
  await new Promise(r => setTimeout(r, 300));
  const restoredCount = await win.webContents.executeJavaScript('document.querySelectorAll(".space-card").length');
  console.log('Restored card count after clear search:', restoredCount);
  if (restoredCount !== 2) throw new Error(`Expected 2 cards after clear search, got ${restoredCount}`);

  console.log('✅ ALL UI TESTS PASSED SUCCESSFULLY!');
  app.quit();
  process.exit(0);
});
