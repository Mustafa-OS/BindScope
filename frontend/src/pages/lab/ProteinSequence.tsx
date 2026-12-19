import { useId, useState } from 'react'
import type { CSSProperties } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { ChevronLeft, ChevronRight, Crosshair } from 'lucide-react'
import { hydropathyOf } from '../../structure'
import { SequenceDisclosure } from './SequenceDisclosure'
import './protein-sequence.css'

const residueNames: Record<string, string> = {
  A: 'Alanine', R: 'Arginine', N: 'Asparagine', D: 'Aspartic acid', C: 'Cysteine',
  Q: 'Glutamine', E: 'Glutamic acid', G: 'Glycine', H: 'Histidine', I: 'Isoleucine',
  L: 'Leucine', K: 'Lysine', M: 'Methionine', F: 'Phenylalanine', P: 'Proline',
  S: 'Serine', T: 'Threonine', W: 'Tryptophan', Y: 'Tyrosine', V: 'Valine',
}

type Props = { sequence: string; dnaSequence: string; candidateId: string }
const residueInk = (residue: string) => hydropathyOf(residue) >= 0 ? '#6243b5' : '#257e79'

/** Sequence-derived residue information, kept separate from a predicted 3D fold. */
export function ProteinSequence({ sequence, dnaSequence, candidateId }: Props) {
  const uid = useId()
  const reducedMotion = useReducedMotion()
  const [selected, setSelected] = useState(0)
  const [hovered, setHovered] = useState<number | null>(null)
  const [focused, setFocused] = useState<number | null>(null)
  const [direction, setDirection] = useState(1)
  const active = Math.min(hovered ?? focused ?? selected, Math.max(0, sequence.length - 1))
  const residue = sequence[active] ?? ''
  const name = residueNames[residue] ?? 'Unknown residue'
  const hydropathy = hydropathyOf(residue)
  const codon = dnaSequence.slice(active * 3, active * 3 + 3)
  const blocks = Array.from({ length: Math.ceil(sequence.length / 10) }, (_, index) => ({ start: index * 10, residues: sequence.slice(index * 10, index * 10 + 10) }))
  const move = (next: number) => { setDirection(next >= active ? 1 : -1); setSelected(Math.max(0, Math.min(sequence.length - 1, next))); setHovered(null); setFocused(null) }
  const animateSelection = !reducedMotion && hovered === null
  const selectionMotion = {
    initial: { opacity: animateSelection ? .35 : 1, y: animateSelection ? direction * 5 : 0 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: animateSelection ? .2 : 0, ease: [.22, 1, .36, 1] as const },
  }

  return <section className="protein-sequence-workspace" aria-label={`${candidateId} protein sequence explorer`}>
    <header className="protein-sequence-heading"><div><h2>{candidateId}</h2><span>{sequence.length} amino acids · N → C</span></div></header>
    <div className="protein-sequence-layout">
      <div className="protein-sequence-main">
        <div className="protein-residue-grid" role="group" aria-label="Protein residues" onPointerLeave={() => setHovered(null)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(null) }} onKeyDown={event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
          event.preventDefault()
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? sequence.length - 1 : Math.max(0, Math.min(sequence.length - 1, active + (event.key === 'ArrowLeft' ? -1 : 1)))
          setDirection(next >= active ? 1 : -1)
          setHovered(null)
          const button = event.currentTarget.querySelector<HTMLButtonElement>(`[data-residue-index="${next}"]`)
          button?.focus({ preventScroll: true })
          button?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'nearest', inline: 'nearest' })
        }}>
          {blocks.map(({ start, residues }) => <div className="protein-residue-block" key={start}><span className="protein-block-range">{start + 1}<span>—</span>{start + residues.length}</span><div>{[...residues].map((letter, offset) => {
            const index = start + offset
            return <button key={index} type="button" className={`protein-residue-tile ${active === index ? 'is-active' : ''}`} data-residue-index={index} tabIndex={index === (focused ?? selected) ? 0 : -1} aria-label={`Residue ${index + 1}: ${letter} (${residueNames[letter] ?? 'Unknown residue'})`} aria-pressed={selected === index} aria-describedby={`${uid}-residue`} style={{ '--residue-ink': residueInk(letter) } as CSSProperties} onPointerEnter={() => setHovered(index)} onFocus={() => { setHovered(null); setFocused(index) }} onClick={() => { setDirection(index >= selected ? 1 : -1); setSelected(index); setFocused(index) }}>{letter}</button>
          })}</div></div>)}
        </div>
        <div className="protein-hydropathy-legend"><span>More hydrophilic</span><i aria-hidden="true" /><span>More hydrophobic</span></div>
      </div>
      <aside className="protein-residue-inspector" aria-label="Protein residue details" data-selected-position={active + 1} style={{ '--residue-ink': residueInk(residue) } as CSSProperties}>
        <div className="protein-inspector-heading"><Crosshair size={17} /><span>{hovered !== null ? 'Residue preview' : 'Selected residue'}</span></div>
        <motion.div key={`identity-${active}`} className="protein-residue-identity" id={`${uid}-residue`} {...selectionMotion}><strong>{residue}</strong><div><h3 className="protein-residue-name">{name}</h3><span>Residue {active + 1} of {sequence.length}</span></div></motion.div>
        <motion.dl key={`facts-${active}`} className="protein-residue-facts" {...selectionMotion}><div><dt>Position</dt><dd>{active + 1}</dd></div><div><dt>DNA codon</dt><dd><code>{codon || 'Unavailable'}</code></dd></div><div><dt>DNA bases</dt><dd>{codon ? `${active * 3 + 1}–${active * 3 + codon.length}` : 'Unavailable'}</dd></div><div><dt>Hydropathy</dt><dd>{hydropathy > 0 ? '+' : ''}{hydropathy.toFixed(1)}</dd></div></motion.dl>
        <div className="protein-residue-navigation"><button type="button" className="icon-button" aria-label="Previous protein residue" disabled={active === 0} onClick={() => move(active - 1)}><ChevronLeft size={18} /></button><span>{active + 1} / {sequence.length}</span><button type="button" className="icon-button" aria-label="Next protein residue" disabled={active === sequence.length - 1} onClick={() => move(active + 1)}><ChevronRight size={18} /></button></div>
      </aside>
    </div>
    <SequenceDisclosure className="protein-full-sequence" label="View full protein sequence" meta={`${sequence.length} residues`}><code aria-label="Protein sequence">{(sequence.match(/.{1,60}/g) || []).map((line, index) => <span className="preparation-sequence-line" key={index}><span className="preparation-base-number" aria-hidden="true">{index * 60 + 1}</span><span>{line}</span></span>)}</code></SequenceDisclosure>
  </section>
}
