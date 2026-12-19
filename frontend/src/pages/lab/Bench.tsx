import { useEffect, useRef, useState } from 'react'
import { Check, Pause, Play, RotateCcw } from 'lucide-react'
import { StatusDot } from '../../components/StepStatus'
import type { StepStatus } from '../../demo/workflow'
import { channels, formatSignal, formatSigned, type Analysis, type ChannelKey, type PlanStep } from './protocol'
import './sample-chart.css'

/**
 * The sensor strip: one object that shows what goes where in the plan,
 * fills as readings arrive in bench mode, and stays on screen in review.
 */
export function SensorStrip({ analysis, active, caption, showSamples = false, onSelect }: {
  analysis?: Analysis
  active?: ChannelKey | null
  caption?: string
  showSamples?: boolean
  onSelect?: (channel: ChannelKey) => void
}) {
  const max = analysis?.max || 0
  const summary = channels.map(channel => {
    const value = analysis?.values[channel.key]
    return `${channel.well} ${channel.label}: ${value == null ? 'not recorded' : `${formatSignal(value)} ${analysis!.unit}`}`
  }).join(', ')
  return <figure className="strip" aria-label={`Sensor strip. ${summary}`}>
    <div className="strip-body">{channels.map(channel => {
      const value = analysis?.values[channel.key] ?? null
      const level = value !== null && max > 0 ? Math.max(8, Math.min(100, (Math.abs(value) / max) * 100)) : 0
      const state = `strip-channel ch-${channel.key} ${active === channel.key ? 'is-active' : ''} ${value !== null ? 'has-value' : ''}`
      const content = <>
        <span className="strip-well-id">{channel.well}</span>
        <span className="strip-well"><span className="strip-fill" style={{ height: `${level}%` }} /></span>
        <span className="strip-value">{value === null ? '—' : formatSignal(value)}</span>
        <span className="strip-label">{channel.label}</span>
        {showSamples && <span className="strip-sample">{channel.sample}</span>}
      </>
      return onSelect
        ? <button type="button" key={channel.key} className={state} onClick={() => onSelect(channel.key)} aria-label={`Channel ${channel.well}, ${channel.label}`} aria-pressed={active === channel.key}>{content}</button>
        : <div key={channel.key} className={state} aria-hidden="true">{content}</div>
    })}</div>
    {caption && <figcaption>{caption}</figcaption>}
  </figure>
}

/**
 * The runway: every step of the run on one line, sized by how long it takes.
 * Solid bar is time at the bench; striped bar is time waiting.
 */
export function Runway({ plan, active, complete, onSelect, compact = false, statuses }: {
  plan: PlanStep[]
  active: number
  complete: number[]
  onSelect: (step: number) => void
  compact?: boolean
  /** While a plan is being drafted, each segment shows its own step state and opens once it is completed. */
  statuses?: StepStatus[]
}) {
  return <nav className={`runway ${compact ? 'is-compact' : ''}`} aria-label="Experiment steps">{plan.map((step, index) => {
    const done = complete.includes(index)
    const minutes = step.handsOn + step.wait
    const status = statuses?.[index]
    const drafted = !status || status === 'completed'
    return <button type="button" key={step.short} className={`runway-step ${index === active && drafted ? 'is-active' : ''} ${done ? 'is-complete' : ''}`} data-status={status} style={{ flexGrow: minutes }} disabled={!drafted} onClick={() => onSelect(index)} aria-current={index === active ? 'step' : undefined}>
      <span className="runway-head">{drafted ? <span className="runway-dot">{done ? <Check size={13} strokeWidth={2.6} aria-label="Done" /> : index + 1}</span> : <StatusDot status={status}>{index + 1}</StatusDot>}<span className="runway-name">{step.short}</span></span>
      <span className="runway-bar" aria-hidden="true"><i style={{ flexGrow: step.handsOn }} />{step.wait > 0 && <i className="is-wait" style={{ flexGrow: step.wait }} />}</span>
      {!compact && <span className="runway-time">{minutes} min{step.wait > 0 && <span> · {step.wait} waiting</span>}</span>}
    </button>
  })}</nav>
}

const demoSpeed = 30
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

/** A wait timer for one step. It runs fast in the demo and never blocks saving. */
export function StepTimer({ minutes, disabled }: { minutes: number; disabled?: boolean }) {
  const total = minutes * 60
  const [remaining, setRemaining] = useState(total)
  const [running, setRunning] = useState(false)
  const last = useRef(0)
  useEffect(() => { if (disabled) setRunning(false) }, [disabled])
  useEffect(() => {
    if (!running) return
    last.current = performance.now()
    const tick = window.setInterval(() => {
      const now = performance.now()
      const elapsed = ((now - last.current) / 1000) * demoSpeed
      last.current = now
      setRemaining(value => { const next = Math.max(0, value - elapsed); if (next === 0) setRunning(false); return next })
    }, 200)
    return () => window.clearInterval(tick)
  }, [running])
  const done = remaining === 0
  const progress = 1 - remaining / total
  return <span className={`step-timer ${running ? 'is-running' : ''} ${done ? 'is-done' : ''}`}>
    <span className="step-timer-ring" style={{ background: `conic-gradient(var(--ink) ${progress * 360}deg, var(--line) 0)` }} aria-hidden="true" />
    <span className="step-timer-clock" role="timer" aria-label={`${clock(Math.ceil(remaining))} remaining`}>{done ? 'Ready to read' : clock(Math.ceil(remaining))}</span>
    {!done && <button type="button" className="step-timer-button" disabled={disabled} onClick={() => setRunning(value => !value)} aria-label={running ? 'Pause timer' : 'Start timer'}>{running ? <Pause size={13} /> : <Play size={13} />}{running ? 'Pause' : remaining === total ? 'Start' : 'Continue'}</button>}
    {remaining !== total && <button type="button" className="step-timer-button is-quiet" disabled={disabled} onClick={() => { setRunning(false); setRemaining(total) }} aria-label="Reset timer"><RotateCcw size={13} /></button>}
    <span className="step-timer-note">Demo timer · {demoSpeed}× speed</span>
  </span>
}

/**
 * Individual observations and mean ± sample SD share the same signal axis.
 * The faint bars retain the blank-adjusted response comparison.
 */
export function ResponseLadder({ analysis, prior, priorLabel }: { analysis: Analysis; prior?: Analysis | null; priorLabel?: string }) {
  const order: ChannelKey[] = ['target', 'interferent', 'control', 'blank']
  const rows = order.map(key => ({ channel: channels.find(channel => channel.key === key)!, value: analysis.values[key] })).filter(row => row.value !== null)
  const blank = analysis.values.blank
  const comparablePrior = prior?.unitsMatch && prior.unit === analysis.unit ? prior : null
  const extent = (source: Analysis) => order.flatMap(key => source.values[key] === null ? [] : [...source.samples[key], source.values[key]! - (source.deviations[key] ?? 0), source.values[key]! + (source.deviations[key] ?? 0)])
  const plotted = [...extent(analysis), ...(comparablePrior ? extent(comparablePrior) : [])]
  const low = Math.min(0, ...plotted)
  const high = Math.max(0.0001, ...plotted)
  const padding = (high - low) * 0.06
  const minimum = low < 0 ? low - padding : 0
  const maximum = high + padding
  const x = (value: number) => ((value - minimum) / (maximum - minimum)) * 100
  const segment = (from: number, to: number) => ({ left: `${x(Math.min(from, to))}%`, width: `${Math.abs(x(to) - x(from))}%` })
  const label = rows.map(({ channel, value }) => `${channel.label}: mean ${formatSignal(value!)} ${analysis.unit}, ${analysis.samples[channel.key].length} sample${analysis.samples[channel.key].length === 1 ? '' : 's'}${analysis.deviations[channel.key] === null ? '' : `, standard deviation ${formatSignal(analysis.deviations[channel.key]!)}`}`).join('; ')
  if (!analysis.unitsMatch) return <div className="lab-chart-empty"><h2>Signals use different units.</h2><p className="muted">Use matching units to compare the samples on one graph. Individual measurements are available in Raw data.</p></div>
  return <div className="ladder ladder-samples" role="img" aria-label={label}>
    <div className="ladder-axis" aria-hidden="true"><span>Signal ({analysis.unit})</span><span className="ladder-scale"><span>{formatSignal(minimum)}</span><span>{formatSignal(maximum)}</span></span><span>Mean ± SD</span></div>
    {rows.map(({ channel, value }) => {
      const split = channel.key !== 'blank' && blank !== null && blank > 0 && value! > blank
      const before = comparablePrior?.values[channel.key]
      const deviation = analysis.deviations[channel.key]
      const samples = analysis.samples[channel.key]
      return <div className={`ladder-row ch-${channel.key}`} key={channel.key} aria-hidden="true">
        <span className="ladder-name"><i>{channel.well}</i><span>{channel.label}<small>n = {samples.length}</small></span></span>
        <span className="ladder-track">
          <span className={`ladder-base ${split ? '' : 'is-whole'} ${channel.key === 'blank' || blank === null || blank <= 0 ? 'is-colored' : ''}`} style={segment(0, split ? blank! : value!)} />
          {split && <span className="ladder-net" style={segment(blank!, value!)} />}
          {blank !== null && <span className="ladder-blank-line" style={{ left: `${x(blank)}%` }} />}
          {before != null && <span className="ladder-prior" style={{ left: `${x(before)}%` }} title={`${priorLabel}: ${formatSignal(before)} ${comparablePrior!.unit}`} />}
          {deviation !== null && <span className="ladder-deviation" style={segment(value! - deviation, value! + deviation)} />}
          {samples.map((sample, index) => <span key={index} className="ladder-sample-dot" style={{ left: `${x(sample)}%`, top: `${12 + (index % 5) * 8}px` }} title={`Sample ${index + 1}: ${formatSignal(sample)} ${analysis.unit}`} />)}
          <span className="ladder-mean" style={{ left: `${x(value!)}%` }} />
        </span>
        <span className="ladder-value"><strong>{formatSignal(value!)}{deviation !== null && <small> ± {formatSignal(deviation)}</small>}</strong>{channel.key !== 'blank' && blank !== null && <span>{formatSigned(value! - blank)} vs blank</span>}</span>
      </div>
    })}
    <div className="ladder-sample-legend" aria-hidden="true"><span><i className="is-sample" />Individual sample</span><span><i className="is-mean" />Mean ± SD</span>{blank !== null && <span><i className="is-blank" />Blank mean</span>}{comparablePrior && <span><i className="is-prior" />{priorLabel}</span>}</div>
  </div>
}
