const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('matrixConnector', {
  connect: (credentials) => ipcRenderer.invoke('connector:connect', credentials),
  status: () => ipcRenderer.invoke('connector:status'),
  version: () => ipcRenderer.invoke('connector:version'),
  discover: () => ipcRenderer.invoke('connector:discover'),
  retry: () => ipcRenderer.invoke('connector:retry'),
  readClipboard: () => ipcRenderer.invoke('connector:clipboard'),
  stop: () => ipcRenderer.invoke('connector:stop'),
  remove: () => ipcRenderer.invoke('connector:remove'),
  openExternal: (url) => ipcRenderer.invoke('connector:open-external', url),
  onStatus: (callback) => {
    const listener = (_event, status) => callback(status)
    ipcRenderer.on('connector:status', listener)
    return () => ipcRenderer.removeListener('connector:status', listener)
  },
})
