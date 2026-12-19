import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { CheckCheck, Download, X } from 'lucide-react'
import type { LabAdaptation } from './adaptation'
import { buildPreparationTimeline, formatPlanDuration } from './preparationTimeline'
import { readoutProfile } from './protocol'
import { SequenceDisclosure } from './SequenceDisclosure'
import './grow-test-plan.css'

type Setup = { objective: string; readout: string; equipment: string; sample: string; batch: string }
type Props = { candidateId: string; adaptation: LabAdaptation; setup: Setup; stageIndex: number; onStage: (index: number) => void; onExport: () => void }

export function GrowTestPlan({ candidateId, adaptation, setup, stageIndex, onStage, onExport }: Props) {
  const uid = useId()
  const reducedMotion = useReducedMotion()
  const stageNav = useRef<HTMLElement>(null)
  const inspector = useRef<HTMLElement>(null)
  const axis = useRef<HTMLDivElement>(null)
  const [axisSize, setAxisSize] = useState({ width: 0, labelWidth: 0 })
  const [panelOpen, setPanelOpen] = useState(false)
  const { plan } = adaptation
  const timeline = buildPreparationTimeline(plan.stages, { axisWidth: axisSize.width, labelWidth: axisSize.labelWidth })
  const tickLabels = timeline.ticks.map(tick => tick.label).join('|')
  const tickWidth = Math.max(axisSize.labelWidth, ...timeline.ticks.map(tick => tick.label.length * 7), 0)
  const measureAxis = useCallback(() => {
    if (!axis.current) return
    const width = axis.current.getBoundingClientRect().width
    const measuredLabelWidth = Math.ceil(Math.max(0, ...Array.from(axis.current.querySelectorAll('span > span'), label => label.getBoundingClientRect().width)))
    setAxisSize(previous => {
      const labelWidth = Math.max(previous.labelWidth, measuredLabelWidth)
      return Math.abs(width - previous.width) < .25 && labelWidth === previous.labelWidth ? previous : { width, labelWidth }
    })
  }, [])
  useLayoutEffect(() => {
    measureAxis()
    const observer = new ResizeObserver(measureAxis)
    if (axis.current) observer.observe(axis.current)
    void document.fonts.ready.then(measureAxis)
    return () => observer.disconnect()
  }, [measureAxis])
  useLayoutEffect(measureAxis, [measureAxis, tickLabels])
  const index = Math.max(0, Math.min(stageIndex, plan.stages.length - 1))
  const stage = plan.stages[index]
  const readout = readoutProfile(setup.readout)
  const transition = { duration: reducedMotion ? 0 : .26, ease: [.22, 1, .36, 1] as const }
  const select = (next: number, reveal = false) => {
    onStage(Math.max(0, Math.min(plan.stages.length - 1, next)))
    setPanelOpen(true)
    requestAnimationFrame(() => {
      if (reveal && window.matchMedia('(max-width: 850px)').matches) inspector.current?.scrollIntoView({ block: 'start', behavior: reducedMotion ? 'instant' : 'smooth' })
    })
  }
  const close = () => {
    setPanelOpen(false)
    stageNav.current?.querySelectorAll<HTMLButtonElement>('.grow-test-row').item(index)?.focus({ preventScroll: true })
  }

  return <section className="grow-test-workspace" aria-label="Grow and test plan">
    <div className="grow-test-toolbar">
      <div className="grow-test-overview"><h2>Plan timeline</h2><p><strong>{candidateId}</strong><span>·</span>{setup.sample}<span>·</span>{plan.stages.length} stages{timeline.totalHours !== undefined && <><span>·</span>{formatPlanDuration(timeline.totalHours)} planned</>}</p></div>
      <button type="button" className="button-secondary grow-test-export" onClick={onExport}><Download size={15} aria-hidden="true" />Export plan</button>
    </div>
    {plan.issue && <p className="grow-test-issue" role="status">{plan.issue}</p>}
    <div className={`grow-test-layout ${panelOpen && stage ? 'has-details' : ''}`}>
      <div className="grow-test-timeline">
        <div className="grow-test-chart-meta"><span>{timeline.axisLabel}</span>{timeline.mode === 'time' ? <div className="grow-test-legend"><span><i />Work</span><span><i className="is-wait" />Wait</span></div> : <span className="grow-test-timing-pending">Timings not supplied</span>}</div>
        <div className="grow-test-chart-scroll"><div className="grow-test-chart" data-timeline-mode={timeline.mode} data-timeline-extent={timeline.extent}>
          <div className="grow-test-axis-row" aria-hidden="true"><span>Stages</span><div ref={axis} className="grow-test-axis">{timeline.ticks.map(tick => <span key={tick.value} style={{ left: `clamp(0px, calc(${tick.value / timeline.extent * 100}% - ${tickWidth / 2}px), max(0px, calc(100% - ${tickWidth}px)))`, width: tickWidth, transform: 'none', textAlign: tick.value === 0 ? 'left' : 'center' }}><span>{tick.label}</span></span>)}</div></div>
          <nav ref={stageNav} className="grow-test-stages" aria-label="Preparation stages">
            {timeline.rows.map((row, rowIndex) => {
              const item = plan.stages[rowIndex]
              const selected = panelOpen && rowIndex === index
              const length = row.end - row.start
              return <button key={item.id} type="button" className={`grow-test-row ${selected ? 'is-selected' : ''}`}
                aria-label={`${String(rowIndex + 1).padStart(2, '0')} ${item.title}`} aria-current={selected ? 'step' : undefined}
                aria-expanded={selected} aria-controls={`${uid}-detail`} onClick={event => select(rowIndex, event.detail > 0)} onKeyDown={event => {
                  if (event.key === 'Escape' && panelOpen) { event.preventDefault(); close(); return }
                  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
                  event.preventDefault()
                  const next = event.key === 'Home' ? 0 : event.key === 'End' ? plan.stages.length - 1 : Math.max(0, Math.min(plan.stages.length - 1, rowIndex + (['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1)))
                  select(next)
                  stageNav.current?.querySelectorAll<HTMLButtonElement>('.grow-test-row').item(next)?.focus({ preventScroll: true })
                }}>
                <span className="grow-test-row-label"><span className="grow-test-row-number">{String(rowIndex + 1).padStart(2, '0')}</span><span><strong>{item.title}</strong><small>{timeline.mode === 'time' ? formatPlanDuration(length) : `Stage ${rowIndex + 1}`}</small></span></span>
                <span className="grow-test-track" aria-hidden="true">
                  {timeline.ticks.map(tick => <i className="grow-test-gridline" key={tick.value} style={{ left: `${tick.value / timeline.extent * 100}%` }} />)}
                  <span className={`grow-test-bar ${length === 0 ? 'is-milestone' : ''}`} data-start={row.start} data-end={row.end} style={{ left: `${row.start / timeline.extent * 100}%`, width: `${length / timeline.extent * 100}%` }}>
                    {row.segments.map((segment, segmentIndex) => <span key={segmentIndex} className={`grow-test-segment is-${segment.kind}`} data-start={segment.start} data-end={segment.end} style={{ left: `${length ? (segment.start - row.start) / length * 100 : 0}%`, width: `${length ? (segment.end - segment.start) / length * 100 : 100}%` }} />)}
                    {(timeline.mode === 'order' || length / timeline.extent >= .12) && <span className="grow-test-bar-label">{timeline.mode === 'time' ? formatPlanDuration(length) : String(rowIndex + 1).padStart(2, '0')}</span>}
                  </span>
                </span>
              </button>
            })}
          </nav>
          {!plan.stages.length && <p className="grow-test-empty">No plan stages are available.</p>}
        </div></div>
        <div className="grow-test-chart-footer"><span className="chip chip-sim">{plan.pending ? 'Writing plan…' : plan.source === 'demo' ? 'Example plan' : 'Model output'}</span><span>{timeline.mode === 'time' && !plan.pending ? 'Sequential plan' : plan.sourceLabel}</span></div>
        {(plan.goal || plan.notes.length > 0) && <SequenceDisclosure className="grow-test-disclosure grow-test-notes" label="Plan notes">
          {plan.goal && <p className="grow-test-goal">{plan.goal}</p>}
          {plan.notes.length > 0 && <ul>{plan.notes.map((note, noteIndex) => <li key={`${noteIndex}-${note}`}>{note}</li>)}</ul>}
        </SequenceDisclosure>}
      </div>
      <AnimatePresence>
        {panelOpen && stage && <motion.aside ref={inspector} className="grow-test-inspector" id={`${uid}-detail`} aria-label="Stage details"
          initial={reducedMotion ? false : { opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: reducedMotion ? 0 : 12 }} transition={transition}
          onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); close() } }}>
          <div className="grow-test-panel-heading"><span>Stage {index + 1} of {plan.stages.length}</span><button type="button" className="icon-button" aria-label="Close stage details" onClick={close}><X size={18} /></button></div>
          <motion.div key={stage.id} className="grow-test-stage" initial={reducedMotion ? false : { opacity: .4, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={transition}>
            <header className="grow-test-stage-heading"><h2>{stage.title}</h2>{timeline.mode === 'time' && <span className="grow-test-stage-range">{timeline.rows[index].rangeLabel}</span>}{stage.summary && stage.summary !== stage.checkpoint && <p>{stage.summary}</p>}</header>
            {stage.actions.length > 0 && <ol className="grow-test-actions">{stage.actions.map((action, actionIndex) => <li key={`${actionIndex}-${action}`}><span>{String(actionIndex + 1).padStart(2, '0')}</span><p>{action}</p></li>)}</ol>}
            <div className="grow-test-checkpoint preparation-checkpoint"><CheckCheck size={18} aria-hidden="true" /><div><h3>Checkpoint</h3><p>{stage.checkpoint}</p></div></div>
            {stage.equipment.length > 0 && <section className="grow-test-resource"><h3>Equipment</h3><ul>{stage.equipment.map((item, itemIndex) => <li key={`${itemIndex}-${item}`}>{item}</li>)}</ul></section>}
            {stage.consumables.length > 0 && <section className="grow-test-resource"><h3>Materials</h3><ul>{stage.consumables.map((item, itemIndex) => <li key={`${itemIndex}-${item}`}>{item}</li>)}</ul></section>}
            {index === plan.stages.length - 1 && plan.controls.length > 0 && <section className="grow-test-resource" aria-label="Assay controls"><h3>Controls</h3><ul>{plan.controls.map((control, controlIndex) => <li key={`${controlIndex}-${control}`}>{control}</li>)}</ul></section>}
            {stage.modelParameters.length > 0 && <SequenceDisclosure className="grow-test-disclosure" label="Stage parameters" meta={stage.modelParameters.length}><dl className="grow-test-parameters">{stage.modelParameters.map((parameter, parameterIndex) => <div key={`${parameterIndex}-${parameter.label}`}><dt>{parameter.label}</dt><dd>{parameter.value}</dd></div>)}</dl></SequenceDisclosure>}
          </motion.div>
          <dl className="grow-test-experiment"><div><dt>Protein</dt><dd>{candidateId}</dd></div><div><dt>Sample</dt><dd>{setup.sample.trim() || '—'}</dd></div><div><dt>Batch</dt><dd>{setup.batch.trim() || '—'}</dd></div><div><dt>Readout</dt><dd>{readout.noun} <small>{readout.unit}</small></dd></div></dl>
        </motion.aside>}
      </AnimatePresence>
    </div>
  </section>
}
