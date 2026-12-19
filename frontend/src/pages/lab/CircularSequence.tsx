import { useEffect, useId, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { ArrowRight, ChevronLeft, ChevronRight, Crosshair, Minus, Plus, RotateCcw } from 'lucide-react'
import { SequenceDisclosure } from './SequenceDisclosure'
import './circular-sequence.css'

type Props = { sequence: string; proteinSequence: string; candidateId: string }
type Base = 'A' | 'T' | 'G' | 'C'
const BASES: Base[] = ['A', 'T', 'G', 'C']
const COMPLEMENT: Record<Base, Base> = { A: 'T', T: 'A', G: 'C', C: 'G' }
const BASE_NAMES: Record<Base, string> = { A: 'Adenine', T: 'Thymine', G: 'Guanine', C: 'Cytosine' }
const WINDOWS = [15, 30, 60]
const START = -82
const SWEEP = 344
const CENTER = 210
const RADIUS = 142

function point(radius: number, degrees: number) {
  const angle = degrees * Math.PI / 180
  return { x: CENTER + Math.cos(angle) * radius, y: CENTER + Math.sin(angle) * radius }
}

function arc(radius: number, start: number, end: number) {
  const a = point(radius, start), b = point(radius, end)
  return `M ${a.x} ${a.y} A ${radius} ${radius} 0 ${end - start > 180 ? 1 : 0} 1 ${b.x} ${b.y}`
}

/** The geometry wraps a linear coding fragment around a circle for inspection.
 * The break marks its two ends; no circular vector or unprovided features are implied. */
export function CircularSequence(props: Props) {
  return <SequenceMap key={`${props.candidateId}:${props.sequence}`} {...props} />
}

function SequenceMap({ sequence, proteinSequence, candidateId }: Props) {
  const titleId = useId()
  const reducedMotion = useReducedMotion()
  const [windowIndex, setWindowIndex] = useState(0)
  const [windowSize, setWindowSize] = useState(30)
  const [jump, setJump] = useState('')
  const [jumpError, setJumpError] = useState('')
  const [selectedBase, setSelectedBase] = useState(0)
  const [hoverBase, setHoverBase] = useState<number | null>(null)
  const [keyboardFocus, setKeyboardFocus] = useState(false)
  const [direction, setDirection] = useState(1)
  const sequenceScroll = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const length = sequence.length
  const windowCount = Math.max(1, Math.ceil(length / windowSize))
  const from = windowIndex * windowSize
  const to = Math.min(length, from + windowSize)
  const selectedSequence = sequence.slice(from, to)
  const counts = Object.fromEntries(BASES.map(base => [base, [...sequence].filter(letter => letter === base).length])) as Record<Base, number>
  const selectedGc = selectedSequence ? Math.round([...selectedSequence].filter(base => base === 'G' || base === 'C').length / selectedSequence.length * 100) : 0
  const selectedProtein = proteinSequence.slice(from / 3, Math.ceil(to / 3))
  const centerLabel = candidateId.length > 16 ? `${candidateId.slice(0, 14)}…` : candidateId
  const codons = selectedSequence.match(/.{1,3}/g) || []
  const inspectedBase = hoverBase ?? selectedBase
  const base = sequence[inspectedBase] as Base
  const complement = COMPLEMENT[base]
  const residueIndex = Math.floor(inspectedBase / 3)
  const inspectedCodon = sequence.slice(residueIndex * 3, residueIndex * 3 + 3)
  const residue = proteinSequence[residueIndex] || '—'
  const angleAt = (index: number) => START + index / Math.max(1, length) * SWEEP
  const inspectedPoint = point(154, angleAt(inspectedBase + .5))
  const move = (next: number) => {
    const index = Math.max(0, Math.min(windowCount - 1, next))
    setDirection(index >= windowIndex ? 1 : -1)
    setWindowIndex(index); setSelectedBase(index * windowSize); setHoverBase(null)
  }
  const changeDetail = (size: number) => {
    setWindowSize(size)
    setWindowIndex(Math.floor(selectedBase / size))
    setHoverBase(null)
  }
  const reset = () => { setWindowIndex(0); setWindowSize(30); setSelectedBase(0); setHoverBase(null); setJump(''); setJumpError('') }
  const handleKey = (event: KeyboardEvent<SVGSVGElement>) => {
    setKeyboardFocus(true)
    if (event.key === 'Escape') setHoverBase(null)
    if (['ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'Home', 'End'].includes(event.key)) event.preventDefault()
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') move(windowIndex - 1)
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') move(windowIndex + 1)
    if (event.key === 'Home') move(0)
    if (event.key === 'End') move(windowCount - 1)
  }
  const baseAtPointer = (event: PointerEvent<SVGSVGElement>) => {
    const matrix = event.currentTarget.getScreenCTM()
    if (!matrix) return null
    const position = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    const x = position.x - CENTER
    const y = position.y - CENTER
    const radius = Math.hypot(x, y)
    if (radius < 112 || radius > 166 || !length) return null
    const relativeAngle = (Math.atan2(y, x) * 180 / Math.PI - START + 360) % 360
    if (relativeAngle > SWEEP) return null
    return Math.min(length - 1, Math.floor(relativeAngle / SWEEP * length))
  }
  const selectBase = (index: number) => { setDirection(index >= selectedBase ? 1 : -1); setSelectedBase(index); setWindowIndex(Math.floor(index / windowSize)); setHoverBase(null) }
  useEffect(() => { sequenceScroll.current?.scrollTo({ left: 0, behavior: reducedMotion ? 'instant' : 'smooth' }) }, [from, windowSize, reducedMotion])
  // Every plotted GC value is calculated from the same displayed sequence.
  const gcWindowCount = Math.min(60, Math.max(1, Math.ceil(length / 9)))
  const gcWindows = Array.from({ length: gcWindowCount }, (_, index) => {
    const start = Math.floor(index / gcWindowCount * length)
    const end = Math.max(start + 1, Math.floor((index + 1) / gcWindowCount * length))
    const piece = sequence.slice(start, end)
    const gc = piece ? [...piece].filter(base => base === 'G' || base === 'C').length / piece.length : 0
    return point(100 + gc * 15, angleAt((start + end) / 2))
  })
  const gcPath = gcWindows.map((p, index) => `${index ? 'L' : 'M'} ${p.x} ${p.y}`).join(' ')
  const coordinateStep = length <= 60 ? 3 : Math.ceil(length / 12 / 10) * 10
  const coordinates = Array.from({ length: Math.ceil(length / coordinateStep) }, (_, index) => index * coordinateStep)

  return <div className="circular-sequence">
    <div className="sequence-map-layout">
      <div className="sequence-map-canvas">
        <div className="sequence-map-graphic">
        <svg className="sequence-map-svg" data-keyboard-focus={keyboardFocus} viewBox="0 0 420 420" role="slider" aria-label="Sequence map position" aria-valuemin={1} aria-valuemax={Math.max(1, (windowCount - 1) * windowSize + 1)} aria-valuenow={from + 1} aria-valuetext={`Bases ${from + 1} to ${to} of ${length}`} tabIndex={0} onFocus={() => setKeyboardFocus(true)} onBlur={() => setKeyboardFocus(false)} onKeyDown={handleKey} onPointerDown={event => {
          const index = baseAtPointer(event)
          if (event.button !== 0 || index === null) return
          selectBase(index)
          dragging.current = true
          event.currentTarget.setPointerCapture(event.pointerId)
          event.currentTarget.focus({ preventScroll: true })
          setKeyboardFocus(false)
        }} onPointerMove={event => {
          const index = baseAtPointer(event)
          if (dragging.current && index !== null) selectBase(index)
          else if (event.pointerType !== 'touch') setHoverBase(index)
        }} onPointerLeave={() => setHoverBase(null)} onPointerUp={() => { dragging.current = false }} onPointerCancel={() => { dragging.current = false; setHoverBase(null) }} onLostPointerCapture={() => { dragging.current = false }}>
          <title>{candidateId}: {length} base linear coding fragment displayed as a circular sequence map</title>
          <circle className="sequence-keyboard-focus" cx={CENTER} cy={CENTER} r="196" aria-hidden="true" />
          <g className="sequence-map-grid" aria-hidden="true">
            <path d="M210 19V50 M210 370V401 M19 210H50 M370 210H401" />
            <circle cx={CENTER} cy={CENTER} r="185" />
            <circle cx={CENTER} cy={CENTER} r="164" />
            <path d={arc(124, START, START + SWEEP)} />
            <path d={arc(100, START, START + SWEEP)} />
          </g>
          <g className="sequence-map-ticks" aria-hidden="true">{coordinates.map(index => {
            const angle = angleAt(Math.max(0, index - 1))
            const a = point(158, angle), b = point(166, angle), label = point(177, angle)
            return <g key={index}><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} /><text x={label.x} y={label.y} dominantBaseline="middle" textAnchor="middle">{index === 0 ? 1 : index}</text></g>
          })}</g>
          <path className="sequence-map-selection-underlay" d={arc(RADIUS, angleAt(from), angleAt(to))} aria-hidden="true" />
          <g className="sequence-map-bases" aria-hidden="true">{[...sequence].map((base, index) => <path key={index} d={arc(RADIUS, angleAt(index) + Math.min(.1, SWEEP / length * .15), angleAt(index + 1) - Math.min(.1, SWEEP / length * .15))} className={`base-${base} ${index >= from && index < to ? 'is-selected' : ''} ${index === inspectedBase ? 'is-inspected' : ''}`} />)}</g>
          <g className="sequence-map-codons" aria-hidden="true">{Array.from({ length: Math.ceil(length / 3) }, (_, index) => <path key={index} d={arc(124, angleAt(index * 3) + Math.min(.25, SWEEP / length * .2), angleAt(Math.min(length, (index + 1) * 3)) - Math.min(.25, SWEEP / length * .2))} className={index * 3 >= from && index * 3 < to ? 'is-selected' : ''} />)}</g>
          <path className="sequence-map-gc" d={gcPath} aria-hidden="true" />
          <path className="sequence-map-selection" d={arc(151, angleAt(from), angleAt(to))} aria-hidden="true" />
          <circle className="sequence-base-marker" cx={inspectedPoint.x} cy={inspectedPoint.y} r="3" aria-hidden="true" />
          <g className="sequence-map-center" aria-hidden="true">
            <text className="sequence-map-id" x={CENTER} y="201" textAnchor="middle" style={{ fontSize: centerLabel.length > 10 ? 18 : 29 }}>{centerLabel}</text>
            <text className="sequence-map-length" x={CENTER} y="230" textAnchor="middle">{length.toLocaleString()} <tspan>bp</tspan></text>
            <text className="sequence-map-frame" x={CENTER} y="262" textAnchor="middle">5′ → 3′</text>
          </g>
          <g className="sequence-map-end-label" aria-hidden="true"><text x="231" y="53" textAnchor="middle">5′</text><text x="189" y="53" textAnchor="middle">3′</text></g>
        </svg>
        {hoverBase !== null && <div className="sequence-base-tooltip" role="tooltip" style={{ left: `clamp(105px, ${inspectedPoint.x / 420 * 100}%, calc(100% - 105px))`, top: `${inspectedPoint.y / 420 * 100}%` }}><span>Base {inspectedBase + 1}</span><strong>{base}–{complement} <small>{BASE_NAMES[base]} · {BASE_NAMES[complement]}</small></strong><span>{inspectedCodon} · residue {residueIndex + 1} ({residue})</span></div>}
        </div>
        <div className="sequence-explorer-tools">
          <div className="sequence-detail-controls" role="group" aria-label="Sequence detail level"><span>Detail</span><button type="button" className="icon-button" aria-label="Show more bases" title="Show more bases" disabled={windowSize === WINDOWS[WINDOWS.length - 1]} onClick={() => changeDetail(WINDOWS[WINDOWS.indexOf(windowSize) + 1])}><Minus size={17} /></button><output aria-live="polite">{windowSize} bp</output><button type="button" className="icon-button" aria-label="Show fewer bases" title="Show fewer bases" disabled={windowSize === WINDOWS[0]} onClick={() => changeDetail(WINDOWS[WINDOWS.indexOf(windowSize) - 1])}><Plus size={17} /></button></div>
          <button type="button" className="icon-button" aria-label="Reset sequence view" title="Reset view" onClick={reset}><RotateCcw size={17} /></button>
        </div>
      </div>

      <aside className="sequence-map-inspector" aria-label="Sequence map details">
        <div className="sequence-inspector-head"><Crosshair size={17} /><span>Selected region</span></div>
        <div className="sequence-range" aria-live="polite"><strong>{(from + 1).toLocaleString()}<span>—</span>{to.toLocaleString()}</strong><small>base pairs</small></div>
        <div className="sequence-base-detail" aria-label="Base pair details"><motion.div key={selectedBase} className="sequence-base-content"
          initial={{ opacity: reducedMotion || dragging.current ? 1 : .35, x: reducedMotion || dragging.current ? 0 : direction * 10 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: reducedMotion || dragging.current ? 0 : .22, ease: [.22, 1, .36, 1] }}>
          <div className="sequence-base-detail-heading"><span>{hoverBase === null ? 'Selected base pair' : 'Base pair'}</span><span className="sequence-base-position">Base {inspectedBase + 1}</span></div><div className="sequence-base-identity"><strong className="sequence-base-pair"><span className={`base-${base}`}>{base}</span>–<span className={`base-${complement}`}>{complement}</span></strong><span>{BASE_NAMES[base]}<br />{BASE_NAMES[complement]}</span></div><dl><div><dt>Codon</dt><dd>{inspectedCodon}</dd></div><div><dt>Residue</dt><dd>{residue} · {residueIndex + 1}</dd></div></dl>
        </motion.div></div>
        <dl className="sequence-region-facts"><div><dt>Residues in region</dt><dd>{Math.floor(from / 3) + 1}–{Math.ceil(to / 3)}</dd></div><div><dt>Region GC content</dt><dd>{selectedGc}%</dd></div></dl>
        <form className="sequence-jump" onSubmit={event => {
          event.preventDefault()
          const position = Number(jump)
          if (!Number.isInteger(position) || position < 1 || position > length) { setJumpError(`Enter a base from 1 to ${length}.`); return }
          selectBase(position - 1); setJumpError('')
        }} noValidate>
          <label htmlFor={`${titleId}-jump`}>Jump to base</label><div><input id={`${titleId}-jump`} type="number" inputMode="numeric" min={1} max={length} step={1} placeholder={`1–${length}`} value={jump} aria-invalid={!!jumpError} aria-describedby={jumpError ? `${titleId}-jump-error` : undefined} onChange={event => { setJump(event.target.value); setJumpError('') }} /><button type="submit" className="icon-button" aria-label="Go to base"><ArrowRight size={18} /></button></div>
          {jumpError && <p id={`${titleId}-jump-error`} role="alert">{jumpError}</p>}
        </form>
        <SequenceDisclosure className="sequence-composition" label="Base composition"><div className="sequence-composition-bar" aria-hidden="true">{BASES.map(base => <span key={base} className={`base-${base}`} style={{ flex: counts[base] }} />)}</div><ul>{BASES.map(base => <li key={base}><span className={`sequence-base-key base-${base}`}>{base}</span><span>{counts[base]}</span><small>{length ? Math.round(counts[base] / length * 100) : 0}%</small></li>)}</ul></SequenceDisclosure>
        <div className="sequence-track-key"><span><i className="is-coding" />Codon positions</span><span><i className="is-gc" />Local GC profile</span></div>
      </aside>
    </div>

    <div className="sequence-window">
      <div className="sequence-window-heading"><span>Sequence detail <small>{from + 1}–{to} bp</small></span><div><button type="button" className="icon-button" aria-label="Previous sequence region" disabled={windowIndex === 0} onClick={() => move(windowIndex - 1)}><ChevronLeft size={18} /></button><span>Region {windowIndex + 1} of {windowCount}</span><button type="button" className="icon-button" aria-label="Next sequence region" disabled={windowIndex === windowCount - 1} onClick={() => move(windowIndex + 1)}><ChevronRight size={18} /></button></div></div>
      <div ref={sequenceScroll} className="sequence-codon-scroll"><div className="sequence-codon-labels" aria-hidden="true"><span>bp</span><span>DNA</span><span>aa</span></div><motion.div key={`${from}:${windowSize}`} className="sequence-codon-strip" aria-label={`Selected sequence: ${selectedSequence}. Protein residues: ${selectedProtein}`} style={{ '--codon-count': codons.length } as CSSProperties}
        initial={{ opacity: reducedMotion ? 1 : .4, x: reducedMotion ? 0 : direction * 18 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: reducedMotion ? 0 : .26, ease: [.22, 1, .36, 1] }}>{codons.map((codon, index) => <div className="sequence-codon" key={index}><small>{from + index * 3 + 1}</small><code>{[...codon].map((letter, baseIndex) => {
        const position = from + index * 3 + baseIndex
        return <button type="button" className={`base-${letter} ${position === inspectedBase ? 'is-inspected' : ''}`} key={baseIndex} aria-label={`Base ${position + 1}: ${letter}`} onPointerEnter={event => { if (event.pointerType !== 'touch') setHoverBase(position) }} onPointerLeave={() => setHoverBase(null)} onFocus={() => setHoverBase(position)} onBlur={() => setHoverBase(null)} onClick={() => selectBase(position)}>{letter}</button>
      })}</code><span className="sequence-residue">{selectedProtein[index] || '—'}</span></div>)}</motion.div></div>
    </div>
    <SequenceDisclosure className="sequence-full" label="View full sequence" meta={`${length} bases`}><code aria-label="DNA sequence">{(sequence.match(/.{1,60}/g) || []).map((line, index) => <span className="preparation-sequence-line" key={index}><span className="preparation-base-number" aria-hidden="true">{index * 60 + 1}</span><span>{line}</span></span>)}</code></SequenceDisclosure>
  </div>
}
