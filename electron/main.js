// Desktop wrapper. The point of shipping this as a desktop app rather than a
// website is the model: the lab plan runs on a 4B fine-tune on this machine's
// GPU, which no serverless host will do. So Electron starts the FastAPI backend
// as a child process, waits for it to answer, and only then shows the window.
//
//   npm run electron        from frontend/, after npm run build
//
// The backend keeps its own virtualenv and its own .env; this file only starts
// it and shuts it down cleanly.

const { app, BrowserWindow, shell, dialog } = require('electron')
const { spawn } = require('child_process')
const path = require('path')
const http = require('http')

const ROOT = path.resolve(__dirname, '..')
const PORT = Number(process.env.BIOSENSOR_PORT || 8000)
const HEALTH = `http://127.0.0.1:${PORT}/health`

let backend = null
let win = null

function pythonBin() {
  // Prefer the project venv so the adapter's dependencies are present.
  const venv = path.join(ROOT, '.venv', 'bin', 'python')
  return process.env.BIOSENSOR_PYTHON || (require('fs').existsSync(venv) ? venv : 'python3')
}

function startBackend() {
  if (process.env.BIOSENSOR_NO_SPAWN) return   // backend already running
  backend = spawn(
    pythonBin(),
    ['-m', 'uvicorn', 'backend.app:app', '--port', String(PORT), '--host', '127.0.0.1'],
    { cwd: ROOT, env: { ...process.env }, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  backend.stdout.on('data', (d) => process.stdout.write(`[backend] ${d}`))
  backend.stderr.on('data', (d) => process.stderr.write(`[backend] ${d}`))
  backend.on('exit', (code) => {
    if (code !== 0 && code !== null) console.error(`[backend] exited ${code}`)
  })
}

function waitForHealth(timeoutMs = 90_000) {
  // The first start loads nothing heavy - the 9GB model is loaded lazily on the
  // first lab plan - so this is quick. It is still worth waiting rather than
  // showing a window that cannot reach its own API.
  const deadline = Date.now() + timeoutMs
  return new Promise((resolve, reject) => {
    const tick = () => {
      http.get(HEALTH, (res) => {
        res.resume()
        if (res.statusCode === 200) return resolve()
        retry()
      }).on('error', retry)
    }
    const retry = () => {
      if (Date.now() > deadline) return reject(new Error('backend did not start'))
      setTimeout(tick, 500)
    }
    tick()
  })
}

function reachable(url) {
  // A quick HEAD-ish probe. Nothing is retried: either the dev server is up
  // right now or the app loads the built files instead.
  return new Promise((resolve) => {
    const request = http.get(url, (res) => {
      res.resume()
      resolve(res.statusCode !== undefined && res.statusCode < 500)
    })
    request.on('error', () => resolve(false))
    request.setTimeout(1200, () => { request.destroy(); resolve(false) })
  })
}

async function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 1024,
    minHeight: 720,
    show: false,
    backgroundColor: '#ffffff',
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      // The page never needs Node, so do not give it any.
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  })

  // External links open in the real browser, not inside the app shell.
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  // Prefer the dev server when one is running. During a working session the
  // frontend is rebuilt repeatedly, and loading the built files meant quitting
  // and reopening the app to see any change. With the dev server the window
  // picks up edits itself; a packaged build has no dev server and falls back
  // to the built files, which is the shipping path.
  const devUrl = process.env.BIOSENSOR_DEV_URL || 'http://127.0.0.1:5173'
  const dev = await reachable(devUrl)
  if (dev) {
    console.log(`[electron] loading the dev server at ${devUrl}`)
    await win.loadURL(devUrl)
  } else {
    await win.loadFile(path.join(__dirname, '..', 'frontend', 'dist', 'index.html'))
  }
  win.show()
}

app.whenReady().then(async () => {
  startBackend()
  try {
    await waitForHealth()
  } catch (err) {
    dialog.showErrorBox(
      'The backend did not start',
      `${err.message}\n\nCheck that the project venv has its dependencies and `
      + `that port ${PORT} is free, then reopen the app.`,
    )
    app.quit()
    return
  }
  await createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

function stopBackend() {
  if (backend && !backend.killed) {
    backend.kill('SIGTERM')
    backend = null
  }
}

app.on('window-all-closed', () => {
  stopBackend()
  if (process.platform !== 'darwin') app.quit()
})
app.on('before-quit', stopBackend)
process.on('exit', stopBackend)
