import { createServer } from 'vite'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const electronPath = require('electron')
let server
let electron
let stopping = false

async function stop(code = 0) {
  if (stopping) return
  stopping = true
  if (electron && electron.exitCode === null) electron.kill('SIGTERM')
  await server?.close()
  process.exit(code)
}

process.on('SIGINT', () => void stop())
process.on('SIGTERM', () => void stop())

try {
  server = await createServer()
  await server.listen()
  server.printUrls()
  const env = { ...process.env, VITE_DEV_SERVER_URL: 'http://127.0.0.1:5173' }
  // Some IDE terminals use this flag for their own Electron runtime.
  delete env.ELECTRON_RUN_AS_NODE
  electron = spawn(electronPath, ['.'], { env, stdio: 'inherit' })
  electron.on('error', (error) => {
    console.error(error)
    void stop(1)
  })
  electron.on('exit', (code) => void stop(code ?? 0))
} catch (error) {
  console.error(error)
  await stop(1)
}
