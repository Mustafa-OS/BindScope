import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { GLViewer } from '3dmol'
import { api } from '../api'
import { hydropathyOf, loadStructureText, type StructureFormat } from '../structure'

export type StructureViewProps = {
  /** Returned candidate coordinates take precedence over the reference target. */
  url?: string
  format?: StructureFormat
  pdbId?: string
  label?: string
  /** Rotation in radians, retained for the viewer's external rotate control. */
  turn?: number
  resetKey?: number
  size?: number
  candidateChain?: string
}

const chainColors = ['#79bbc4', '#8764db', '#d39c5d', '#86a97a', '#c97b9f', '#7892c9']

/** PDB/mmCIF coordinates rendered locally with 3Dmol; every returned chain is kept. */
export function StructureView({ url, format = 'pdb', pdbId, label, turn = 0, resetKey = 0, candidateChain }: StructureViewProps) {
  const source = url || (pdbId ? api.structureUrl(pdbId) : '')
  const title = label || (pdbId ? `PDB ${pdbId}` : 'candidate')
  const host = useRef<HTMLDivElement>(null)
  const viewer = useRef<GLViewer | null>(null)
  const initialView = useRef<number[] | null>(null)
  const currentTurn = useRef(turn)
  const appliedTurn = useRef(0)
  const appliedReset = useRef(resetKey)
  const [result, setResult] = useState<{ source: string; state: 'loading' | 'ready' | 'error'; message?: string; atoms?: number; chains?: number }>({ source: '', state: 'loading' })
  const state = result.source === source ? result.state : 'loading'
  currentTurn.current = turn

  useEffect(() => {
    let cancelled = false
    setResult({ source, state: 'loading' })
    if (initialView.current) viewer.current?.setView(initialView.current)
    initialView.current = null
    viewer.current?.clear()

    if (!source) {
      setResult({ source, state: 'error', message: 'No structure file is available for this candidate.' })
      return
    }

    // The renderer is bundled with the app and loaded only when a structure is shown.
    // No coordinates are sent to an external visualization service.
    Promise.all([import('3dmol'), loadStructureText(source)])
      .then(([mol, text]) => {
        if (cancelled || !host.current) return
        let active = viewer.current
        if (!active) {
          try {
            active = mol.createViewer(host.current, {
              backgroundColor: '#f5f5f7', backgroundAlpha: 0,
              antialias: true, cartoonQuality: 6,
            }) ?? null
          } catch {
            throw new Error('The 3D viewer needs WebGL. Enable hardware acceleration and reload to view this structure.')
          }
          if (!active) throw new Error('The 3D viewer could not start.')
          viewer.current = active
        }
        const model = active.addModel(text, format === 'mmcif' ? 'cif' : 'pdb', { doAssembly: false, multimodel: false })
        const atoms = model.selectedAtoms({})
        if (!atoms.length || atoms.some(atom => !Number.isFinite(atom.x) || !Number.isFinite(atom.y) || !Number.isFinite(atom.z))) {
          active.clear()
          throw new Error('This structure file contains no readable atom coordinates.')
        }
        const chains = [...new Set(atoms.map(atom => atom.chain || ''))]
        // Color each chain separately without guessing which chain is the binder.
        // When the run provides a binder chain explicitly, it gets the accent color.
        const color = (chain: string) => candidateChain ? (chain === candidateChain ? '#8764db' : '#79bbc4') : chainColors[chains.indexOf(chain) % chainColors.length]
        for (const chain of chains) {
          active.setStyle({ chain }, { cartoon: { color: color(chain), arrows: true } })
        }
        // Small molecules and ions in a predicted complex should remain visible too.
        active.setStyle({ hetflag: true }, { stick: { radius: 0.18, colorscheme: 'Jmol' }, sphere: { scale: 0.24, colorscheme: 'Jmol' } })
        active.zoomTo()
        active.zoom(0.86)
        initialView.current = active.getView()
        appliedTurn.current = currentTurn.current
        if (currentTurn.current) active.rotate(currentTurn.current * 180 / Math.PI, 'y')
        active.resize()
        active.render()
        setResult({ source, state: 'ready', atoms: atoms.length, chains: chains.length })
      })
      .catch(reason => {
        if (!cancelled) setResult({ source, state: 'error', message: reason instanceof Error ? reason.message : 'The structure could not be displayed.' })
      })
    return () => { cancelled = true }
  }, [source, format, candidateChain])

  useEffect(() => {
    const active = viewer.current
    if (!active || state !== 'ready') return
    if (resetKey !== appliedReset.current && initialView.current) {
      active.setView(initialView.current)
      appliedReset.current = resetKey
      appliedTurn.current = 0
    }
    if (turn !== appliedTurn.current) active.rotate((turn - appliedTurn.current) * 180 / Math.PI, 'y')
    appliedTurn.current = turn
    active.render()
  }, [turn, resetKey, state])

  useEffect(() => () => {
    const active = viewer.current
    viewer.current = null
    if (!active) return
    active.stopAnimate()
    active.spin(false)
    active.clear()
    // 3Dmol 2.x has no public destroy method. Disconnect its element observers
    // after clearing the geometry. Its WebGL context can be shared with the
    // other comparison column, so deliberately leave that shared context alive.
    const observers = active as unknown as { divwatcher?: ResizeObserver; intwatcher?: IntersectionObserver }
    observers.divwatcher?.disconnect()
    observers.intwatcher?.disconnect()
    active.getCanvas().remove()
  }, [])

  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    const active = viewer.current
    if (!active || state !== 'ready') return
    switch (event.key) {
      case 'ArrowLeft': active.rotate(-15, 'y'); break
      case 'ArrowRight': active.rotate(15, 'y'); break
      case 'ArrowUp': active.rotate(-15, 'x'); break
      case 'ArrowDown': active.rotate(15, 'x'); break
      case '+': case '=': active.zoom(1.15); break
      case '-': active.zoom(1 / 1.15); break
      case '0': if (initialView.current) active.setView(initialView.current); break
      default: return
    }
    event.preventDefault()
    active.render()
  }

  return <div
    className="structure-viewer"
    data-state={state} data-source={source} data-format={format}
    data-atoms={state === 'ready' ? result.atoms : undefined}
    data-chains={state === 'ready' ? result.chains : undefined}
    role="application" aria-label={`3D structure of ${title}`}
    aria-description="Drag to rotate. Scroll or pinch to zoom. Keyboard: arrow keys rotate, plus and minus zoom, zero resets the view."
    aria-busy={state === 'loading'} tabIndex={0} onKeyDown={handleKey}
    style={{ position: 'relative', width: '100%', height: '100%', touchAction: 'none' }}
  >
    <div ref={host} className="structure-renderer" aria-hidden="true" style={{ position: 'absolute', inset: 0, visibility: state === 'ready' ? 'visible' : 'hidden' }} />
    {state !== 'ready' && <p className="structure-note" role="status">{state === 'loading' ? `Loading ${title}…` : result.message}</p>}
  </div>
}

/** Per-residue hydropathy is sequence data, separate from the predicted fold. */
export function SequenceMap({ sequence, label }: { sequence: string; label: string }) {
  const [hovered, setHovered] = useState<number | null>(null)
  const [focused, setFocused] = useState<number | null>(null)
  const [cursor, setCursor] = useState(0)
  if (!sequence) return null
  const active = hovered ?? focused
  const residue = active === null ? undefined : sequence[active]
  const value = residue ? hydropathyOf(residue) : 0
  return <div className="candidate-sequence-map-inspector">
    <div className="sequence-map" role="group" aria-label={`Hydropathy along the ${sequence.length} residues of ${label}`}
      onMouseLeave={() => setHovered(null)}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(null) }}
      onKeyDown={event => {
        const direction = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
        if (event.key === 'Escape') { setHovered(null); setFocused(null); (event.target as HTMLElement).blur(); return }
        if (!direction && event.key !== 'Home' && event.key !== 'End') return
        event.preventDefault()
        setHovered(null)
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? sequence.length - 1 : Math.max(0, Math.min(sequence.length - 1, cursor + direction))
        event.currentTarget.querySelectorAll('button')[next]?.focus()
      }}>
    {[...sequence].map((residue, index) => {
      const value = hydropathyOf(residue)
      const scale = Math.min(1, Math.abs(value) / 4.5)
      return <button type="button"
        key={index}
        className={`sequence-residue ${active === index ? 'is-active' : ''}`}
        aria-label={`Residue ${index + 1}, ${residue}, hydropathy ${value}`}
        tabIndex={index === Math.min(cursor, sequence.length - 1) ? 0 : -1}
        onMouseEnter={() => setHovered(index)}
        onFocus={() => { setFocused(index); setCursor(index) }}
        style={{
          background: value >= 0 ? `rgb(123 92 240 / ${0.18 + scale * 0.82})` : `rgb(120 203 208 / ${0.18 + scale * 0.82})`,
          height: `${28 + scale * 72}%`,
        }}
      />
    })}
    </div>
    <p className="sequence-map-readout"><span>Hydropathy</span><span>{residue && active !== null ? `Residue ${active + 1} · ${residue} · ${value > 0 ? '+' : ''}${value.toFixed(1)}` : 'Hover to inspect residues'}</span></p>
  </div>
}
