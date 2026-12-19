const { app, BrowserWindow, session } = require('electron')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const developmentUrl = process.env.VITE_DEV_SERVER_URL
const indexPath = path.join(__dirname, '..', 'dist', 'index.html')
const allowedUrl = !app.isPackaged && developmentUrl === 'http://127.0.0.1:5173'
  ? developmentUrl
  : pathToFileURL(indexPath).href

function createWindow() {
  const window = new BrowserWindow({
    width: 1512,
    height: 982,
    minWidth: 960,
    minHeight: 680,
    backgroundColor: process.platform === 'darwin' ? '#00000000' : '#f5f5f2',
    ...(process.platform === 'darwin' ? {
      vibrancy: 'under-window',
      visualEffectState: 'followWindow',
    } : {}),
    show: false,
    title: 'Biosensor Studio',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  })

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event, url) => {
    if (url.split('#')[0] !== allowedUrl) event.preventDefault()
  })
  window.once('ready-to-show', () => window.show())
  window.loadURL(allowedUrl)
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
