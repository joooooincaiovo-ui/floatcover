const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('subtitleCover', {
  getState: () => ipcRenderer.invoke('get-state'),
  showColorMenu: () => ipcRenderer.send('show-color-menu'),
  moveWindow: (delta) => ipcRenderer.send('move-window', delta),
  resizeWindow: (payload) => ipcRenderer.send('resize-window', payload),
  toggleLock: () => ipcRenderer.send('toggle-lock'),
  onShowHelp: (callback) => {
    ipcRenderer.on('show-help', callback);
  },
  onStateChanged: (callback) => {
    ipcRenderer.on('state-changed', (_event, state) => callback(state));
  }
});
