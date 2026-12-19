import { _electron as electron } from '@playwright/test'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'

if (!existsSync(new URL('../dist/index.html', import.meta.url))) {
  throw new Error('Production renderer is missing. Run npm run build first.')
}

const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
delete env.VITE_DEV_SERVER_URL
let application
try {
  application = await electron.launch({ args: ['.'], env })
  const window = await application.firstWindow()
  const rendererErrors = []
  window.on('pageerror', (error) => rendererErrors.push(error.message))
  await window.locator('#root').waitFor({ state: 'visible' })
  await window.waitForFunction(() => document.querySelector('#root')?.textContent?.trim())
  const renderer = await window.evaluate(() => ({
    protocol: location.protocol,
    platform: window.desktop?.platform,
    electronVersion: window.desktop?.electronVersion,
    hasRequire: typeof window.require !== 'undefined',
  }))
  const security = await application.evaluate(({ BrowserWindow }) => {
    const preferences = BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences()
    return {
      sandbox: preferences.sandbox,
      contextIsolation: preferences.contextIsolation,
      nodeIntegration: preferences.nodeIntegration,
    }
  })
  assert.equal(renderer.protocol, 'file:')
  assert.ok(renderer.electronVersion)
  assert.ok(renderer.platform)
  assert.equal(renderer.hasRequire, false)
  assert.deepEqual(security, { sandbox: true, contextIsolation: true, nodeIntegration: false })
  assert.deepEqual(rendererErrors, [])
  console.log('Desktop smoke passed: production renderer loaded with sandboxed, isolated Electron bridge.')
} finally {
  await application?.close()
}
