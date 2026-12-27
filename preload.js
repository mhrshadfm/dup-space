const { contextBridge, ipcRenderer, webUtils } = require('electron');

function subscribe(channel, callback) {
  const handler = (event, value) => callback(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('api', {
  getPathForFile: file => webUtils.getPathForFile(file),
  getVersion: () => ipcRenderer.invoke('app:get-version'),

  // Window controls
  minimize: () => ipcRenderer.invoke('window-minimize'),
  maximize: () => ipcRenderer.invoke('window-maximize'),
  close: () => ipcRenderer.invoke('window-close'),
  isMaximized: () => ipcRenderer.invoke('window-is-maximized'),
  onMaximizeChange: callback => subscribe('window-maximize-change', callback),

  // Spaces
  getStore: () => ipcRenderer.invoke('spaces:get-all'),
  onSpacesChanged: callback => subscribe('spaces-changed', callback),
  saveSettings: settings => ipcRenderer.invoke('spaces:save-settings', settings),
  selectExe: () => ipcRenderer.invoke('spaces:select-exe'),
  inspectExe: filePath => ipcRenderer.invoke('spaces:inspect-exe', filePath),
  previewFolder: (appName, name) => ipcRenderer.invoke('spaces:preview-folder', { appName, name }),
  createSpace: spaceData => ipcRenderer.invoke('spaces:create-space', spaceData),
  launchSpace: spaceId => ipcRenderer.invoke('spaces:launch', spaceId),
  createDesktopShortcut: spaceId => ipcRenderer.invoke('spaces:create-shortcut', spaceId),
  exportBat: spaceId => ipcRenderer.invoke('spaces:export-bat', spaceId),
  openFolder: spaceId => ipcRenderer.invoke('spaces:open-folder', spaceId),
  deleteSpace: (spaceId, deleteDataFolder) =>
    ipcRenderer.invoke('spaces:delete-space', { spaceId, deleteDataFolder }),
  selectFolder: () => ipcRenderer.invoke('spaces:select-folder'),
  createAppDesktopShortcut: () => ipcRenderer.invoke('spaces:create-app-desktop-shortcut')
});
