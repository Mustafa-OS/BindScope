const { contextBridge } = require('electron')

// Keep the renderer isolated. Add individually scoped IPC methods here only
// when a real native feature is introduced; never expose ipcRenderer itself.
contextBridge.exposeInMainWorld('desktop', Object.freeze({
  platform: process.platform,
  electronVersion: process.versions.electron,
}))
