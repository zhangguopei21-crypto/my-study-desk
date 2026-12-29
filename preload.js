const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (s) => ipcRenderer.invoke('settings:save', s),
  clearKey: () => ipcRenderer.invoke('settings:clearKey'),
  aiChat: (messages, purpose) => ipcRenderer.invoke('ai:chat', { messages, purpose }),
  aiTest: () => ipcRenderer.invoke('ai:test'),
  getUsage: () => ipcRenderer.invoke('usage:get'),
  exportFile: (filename, content) => ipcRenderer.invoke('file:export', { filename, content }),
  userDataPath: () => ipcRenderer.invoke('app:userDataPath'),
  updateInfo: () => ipcRenderer.invoke('update:info'),
  checkAndInstallUpdate: () => ipcRenderer.invoke('update:checkAndInstall'),
  reloadAfterUpdate: () => ipcRenderer.invoke('update:reload'),
});
