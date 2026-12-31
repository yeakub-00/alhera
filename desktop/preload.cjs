const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mfmDesktopUpdater', {
  isDesktop: true,
  onStateChange: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('mfm-updater:state', handler);
    return () => ipcRenderer.removeListener('mfm-updater:state', handler);
  },
  getState: () => ipcRenderer.invoke('mfm-updater:get-state'),
  checkNow: () => ipcRenderer.invoke('mfm-updater:check'),
  downloadAndInstall: () => ipcRenderer.invoke('mfm-updater:download-and-install'),
  dismiss: () => ipcRenderer.invoke('mfm-updater:dismiss'),
});
