import { useEffect, useRef, useState } from 'react'
import { Archive, RotateCcw, Play, TriangleAlert } from 'lucide-react'
import { replayStage, resetDemo, useDemoSettings, demoSettings } from '../demo/settings'

type Health = { ok: boolean; plan_source?: string; standin_model: string; supabase?: { configured: boolean; reachable?: boolean } } | null

/** Says what is actually connected, and holds the controls for the scripted parts. */
export function DemoControl({ canReplay, saveError, health }: { canReplay: boolean; saveError: boolean; health: Health }) {
  const [open, setOpen] = useState(false)
  const settings = useDemoSettings()
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: Event) => { if (event instanceof KeyboardEvent ? event.key === 'Escape' : !root.current?.contains(event.target as Node)) setOpen(false) }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', close)
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', close) }
  }, [open])
  const label = health ? 'Live' : 'Demo'
  return <div className="demo-control" ref={root}>
    <button type="button" className={`${saveError ? 'has-warning' : ''} ${health ? 'is-live' : ''}`} aria-label={health ? 'Backend connected' : 'Demo mode'} aria-haspopup="true" aria-expanded={open} title={health ? `Connected. ${health.standin_model}` : 'Demo mode: sample events, no services called'} onClick={() => setOpen(value => !value)}><i aria-hidden="true" />{label}</button>
    {open && <div className="demo-popover" role="group" aria-label="Connection and demo controls">
      <strong>{health ? 'Live backend' : 'Demo mode'}</strong>
      {health
        ? <p>Connected to the design pipeline on <code>{health.standin_model}</code>. {settings.fixtures ? 'Design runs replay saved results.' : 'Design runs submit real BoltzGen and Boltz-2 jobs to Tamarind.'} Results are model predictions; no experiment has been performed.{health.supabase?.reachable ? ' Work is synced.' : ' Work is saved on this device.'}</p>
        : <p>The backend is not reachable, so every step plays scripted sample events. No service is called, and work is saved on this device.</p>}
      {saveError && <p className="demo-warning">Saving is unavailable. Keep this window open to retain your changes.</p>}
      <button type="button" disabled={!canReplay} onClick={() => { replayStage(); setOpen(false) }}><Play size={15} aria-hidden="true" />Replay this stage</button>
      <label><TriangleAlert size={15} aria-hidden="true" />Include a failed step<input type="checkbox" checked={settings.failure} onChange={event => demoSettings.set({ ...settings, failure: event.target.checked })} /></label>
      {health && <label title="A live run submits BoltzGen and Boltz-2 jobs to Tamarind, which bills for the compute."><Archive size={15} aria-hidden="true" />Replay saved results<input type="checkbox" checked={settings.fixtures} onChange={event => demoSettings.set({ ...settings, fixtures: event.target.checked })} /></label>}
      <button type="button" onClick={resetDemo}><RotateCcw size={15} aria-hidden="true" />Reset demo</button>
    </div>}
  </div>
}
