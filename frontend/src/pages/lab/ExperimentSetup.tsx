import type { KeyboardEvent, ReactElement, ReactNode } from 'react'
import { cloneElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Check, ChevronDown } from 'lucide-react'
import { Asset } from '../../components/Asset'
import { stageIdentityForView } from '../../stageIdentity'
import type { LabAdaptation } from './adaptation'
import { readoutNames, readoutProfile } from './protocol'
import { SequenceDisclosure } from './SequenceDisclosure'
import './experiment-setup.css'

type Setup = { objective: string; readout: string; equipment: string; sample: string; batch: string; samplesPerChannel?: number }
type Props = {
  candidateId: string
  adaptation: LabAdaptation
  setup: Setup
  onSetup: (patch: Partial<Setup>) => void
  reference: ReactNode
  loading: boolean
}

function Field({ label, children }: { label: string; children: ReactElement<{ id?: string }> }) {
  const id = useId()
  return <div className="experiment-field"><label htmlFor={id}>{label}</label>{cloneElement(children, { id })}</div>
}

const readerOptions = ['Shared lab reader', 'Plate reader', 'Potentiostat']

function ReaderDropdown({ value, onChange }: { value: string; onChange: (reader: string) => void }) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [position, setPosition] = useState({ left: 0, top: 0, width: 0, above: false })
  const reducedMotion = useReducedMotion()

  const placeMenu = useCallback(() => {
    const rect = trigger.current?.getBoundingClientRect()
    if (!rect) return
    const height = menu.current?.offsetHeight || 144
    const width = Math.min(rect.width, window.innerWidth - 32)
    const above = window.innerHeight - rect.bottom < height + 8 && rect.top > height + 8
    setPosition({ left: Math.min(Math.max(16, rect.left), window.innerWidth - width - 16), top: above ? rect.top - height - 8 : rect.bottom + 8, width, above })
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    placeMenu()
    window.addEventListener('resize', placeMenu)
    window.addEventListener('scroll', placeMenu, true)
    return () => {
      window.removeEventListener('resize', placeMenu)
      window.removeEventListener('scroll', placeMenu, true)
    }
  }, [open, placeMenu])

  useEffect(() => {
    if (!open) return
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !trigger.current?.contains(event.target) && !menu.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])

  function show(index = Math.max(0, readerOptions.indexOf(value))) {
    placeMenu()
    setActive(index)
    setOpen(true)
  }

  function choose(index: number) {
    onChange(readerOptions[index])
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) show()
      else setActive(index => Math.max(0, Math.min(readerOptions.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1))))
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      show(event.key === 'Home' ? 0 : readerOptions.length - 1)
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (open) choose(active)
      else show()
    } else if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    } else if (event.key === 'Tab') setOpen(false)
  }

  return <div className="experiment-reader">
    <span id={`${id}-label`}>Available reader</span>
    <button ref={trigger} type="button" className="experiment-reader-trigger" role="combobox" aria-labelledby={`${id}-label`} aria-haspopup="listbox" aria-expanded={open} aria-controls={`${id}-options`} aria-activedescendant={open ? `${id}-option-${active}` : undefined}
      onClick={() => open ? setOpen(false) : show()} onKeyDown={handleKeyDown} onBlur={() => setOpen(false)}>
      <span>{value}</span><ChevronDown size={16} aria-hidden="true" />
    </button>
    {createPortal(<AnimatePresence>{open && <motion.div ref={menu} id={`${id}-options`} className="experiment-reader-menu" role="listbox" aria-labelledby={`${id}-label`} style={{ left: position.left, top: position.top, width: position.width, transformOrigin: position.above ? 'bottom' : 'top' }}
      initial={reducedMotion ? false : { opacity: 0, y: position.above ? 4 : -4, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: reducedMotion ? 1 : .98 }} transition={{ duration: reducedMotion ? 0 : .16 }}>
      {readerOptions.map((reader, index) => <button key={reader} id={`${id}-option-${index}`} type="button" role="option" aria-selected={value === reader} data-active={active === index} tabIndex={-1}
        onPointerMove={() => setActive(index)} onPointerDown={event => event.preventDefault()} onClick={() => choose(index)}>
        <span>{reader}</span>{value === reader && <Check size={15} aria-hidden="true" />}
      </button>)}
    </motion.div>}</AnimatePresence>, document.body)}
  </div>
}

export function ExperimentSetup({ candidateId, adaptation, setup, onSetup, reference, loading }: Props) {
  const id = useId()
  const reducedMotion = useReducedMotion()
  const readout = readoutProfile(setup.readout)
  const transition = { duration: reducedMotion ? 0 : .24, ease: [.22, 1, .36, 1] as const }

  return <motion.div className="experiment-layout" initial={reducedMotion ? false : { opacity: .6, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={transition}>
    <div className="experiment-form">
      <section className="experiment-section" aria-labelledby={`${id}-sample`}>
        <h2 id={`${id}-sample`}>Sample & objective</h2>
        <div className="experiment-field-row">
          <Field label="Sample ID"><input value={setup.sample} onChange={event => onSetup({ sample: event.target.value })} autoComplete="off" /></Field>
          <Field label="Batch"><input value={setup.batch} onChange={event => onSetup({ batch: event.target.value })} autoComplete="off" /></Field>
        </div>
        <Field label="What are you testing?"><textarea value={setup.objective} onChange={event => onSetup({ objective: event.target.value })} rows={3} /></Field>
      </section>

      <section className="experiment-section experiment-measurement" aria-labelledby={`${id}-measurement`}>
        <h2 id={`${id}-measurement`}>Measurement</h2>
        <div className="experiment-measurement-controls"><fieldset className="experiment-readouts">
          <legend>Readout</legend>
          <div className="experiment-readout-options">{readoutNames.map(name => {
            const profile = readoutProfile(name)
            return <label className={`experiment-readout-option ${setup.readout === name ? 'is-selected' : ''}`} key={name}>
              <input type="radio" name={`${id}-readout`} checked={setup.readout === name} onChange={() => onSetup({ readout: name })} />
              <span>{profile.noun}</span><small>{profile.unit}</small>
            </label>
          })}</div>
        </fieldset>
        <div className="experiment-section">
          <ReaderDropdown value={setup.equipment} onChange={equipment => onSetup({ equipment })} />
          <Field label="Samples per channel"><select className="experiment-reader-trigger" value={setup.samplesPerChannel ?? 5} onChange={event => onSetup({ samplesPerChannel: Number(event.target.value) })}>{[1, 3, 5, 10].map(count => <option key={count} value={count}>{count} sample{count === 1 ? '' : 's'}</option>)}</select></Field>
        </div></div>
      </section>

      <div className="experiment-reference">{reference}</div>
    </div>

    <aside className="experiment-inspector" aria-label="Experiment summary">
      <div className="experiment-protein">
        <Asset kind="helix" size={52} tone={stageIdentityForView('setup')?.tint} />
        <div><span>Selected protein</span><h2>{candidateId}</h2><p>{loading ? 'Loading protein' : adaptation.targetName}</p></div>
      </div>
      <dl className="experiment-sequence-metrics">
        <div><dt>Protein</dt><dd>{loading || !adaptation.proteinSequence ? '—' : adaptation.proteinSequence.length}<small>aa</small></dd></div>
        <div><dt>DNA</dt><dd>{loading || !adaptation.dna.sequence ? '—' : adaptation.dna.sequence.length}<small>bp</small></dd></div>
      </dl>

      <dl className="experiment-record">
        <div><dt>Sample</dt><dd>{setup.sample.trim() || '—'}</dd></div>
        <div><dt>Batch</dt><dd>{setup.batch.trim() || '—'}</dd></div>
        <div><dt>Samples per channel</dt><dd>{setup.samplesPerChannel ?? 5}</dd></div>
        <div><dt>Readout</dt><dd><motion.span key={setup.readout} initial={reducedMotion ? false : { opacity: .4, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={transition}>{readout.noun}<small>{readout.unit}</small></motion.span></dd></div>
        <div><dt>Reader</dt><dd><motion.span key={setup.equipment} initial={reducedMotion ? false : { opacity: .4, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={transition}>{setup.equipment}</motion.span></dd></div>
      </dl>

      {!loading && <SequenceDisclosure className="experiment-plan-overview" label="Plan overview" meta={`${adaptation.plan.stages.length} stages`}>
        <ol>{adaptation.plan.stages.map((stage, index) => <li key={stage.id}><span>{String(index + 1).padStart(2, '0')}</span><strong>{stage.title}</strong></li>)}</ol>
      </SequenceDisclosure>}
      <div className="experiment-plan-source"><span>{loading ? 'Loading plan' : adaptation.plan.pending ? 'Writing plan…' : adaptation.plan.source === 'demo' ? 'Example plan' : 'Model output'}</span>{!loading && <small>{adaptation.plan.sourceLabel}</small>}</div>
    </aside>
  </motion.div>
}
