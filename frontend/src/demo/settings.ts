import { useSyncExternalStore } from 'react'

/** Demo-mode switches, shared by the header control and every workflow. */
export type DemoSettings = { failure: boolean; fixtures: boolean }
const key = 'biosensor-demo-v1'
const listeners = new Set<() => void>()
let current: DemoSettings = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}')
    return { failure: Boolean(saved.failure), fixtures: Boolean(saved.fixtures) }
  } catch { return { failure: false, fixtures: false } }
})()

export const demoSettings = {
  get: () => current,
  set(next: DemoSettings) {
    current = next
    try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* Kept for this session only. */ }
    listeners.forEach(listener => listener())
  },
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
}
export const useDemoSettings = () => useSyncExternalStore(demoSettings.subscribe, demoSettings.get)

/** Replays the sample events of whichever workflow is on screen. */
export const replayStage = () => window.dispatchEvent(new Event('demo:replay'))

/** Clears every locally stored project, run and attachment, then starts again from Projects. */
export function resetDemo() {
  try {
    Object.keys(localStorage).filter(name => name.startsWith('biosensor')).forEach(name => localStorage.removeItem(name))
    indexedDB.deleteDatabase('biosensor-local-files')
  } catch { /* Storage may be unavailable; the reload still restores the fixtures in memory. */ }
  window.location.hash = ''
  window.location.reload()
}
