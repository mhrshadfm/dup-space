const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getPathForFile: (file) => {
    try {
      if (webUtils && typeof webUtils.getPathForFile === 'function') {
        return webUtils.getPathForFile(file);
      }
    } catch (e) {}
    return file?.path || '';
  },

  // Window controls
  minimize: () => ipcRenderer.invoke('window-minimize'),
  maximize: () => ipcRenderer.invoke('window-maximize'),
  close: () => ipcRenderer.invoke('window-close'),
  isMaximized: () => ipcRenderer.invoke('window-is-maximized'),
  onMaximizeChange: (callback) => {
    const handler = (event, isMax) => callback(isMax);
    ipcRenderer.on('window-maximize-change', handler);
    return () => ipcRenderer.removeListener('window-maximize-change', handler);
  },

  // Spaces store and operations
  getStore: () => ipcRenderer.invoke('spaces:get-all'),
  saveSettings: (settings) => ipcRenderer.invoke('spaces:save-settings', settings),
  selectExe: () => ipcRenderer.invoke('spaces:select-exe'),
  inspectExe: (exePath) => ipcRenderer.invoke('spaces:inspect-exe', exePath),
  createSpace: (spaceData) => ipcRenderer.invoke('spaces:create-space', spaceData),
  launchSpace: (spaceId) => ipcRenderer.invoke('spaces:launch', spaceId),
  createDesktopShortcut: (spaceId) => ipcRenderer.invoke('spaces:create-shortcut', spaceId),
  exportBat: (spaceId) => ipcRenderer.invoke('spaces:export-bat', spaceId),
  openFolder: (spaceId) => ipcRenderer.invoke('spaces:open-folder', spaceId),
  deleteSpace: (spaceId, deleteDataFolder) =>
    ipcRenderer.invoke('spaces:delete-space', { spaceId, deleteDataFolder }),
  selectFolder: () => ipcRenderer.invoke('spaces:select-folder'),
  createAppDesktopShortcut: () => ipcRenderer.invoke('spaces:create-app-desktop-shortcut')
});
