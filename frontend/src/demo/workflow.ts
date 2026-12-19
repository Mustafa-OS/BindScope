import { useCallback, useEffect, useMemo, useState } from 'react'
import { definitions, type WorkflowId } from './scripts'
import { demoSettings } from './settings'

/**
 * The frontend event/state contract. Every animated step in the app is drawn from a
 * WorkflowState, and a WorkflowState is nothing more than a list of events applied in order.
 * docs/frontend-contract.md describes which provider response becomes which event.
 */
export type StepStatus = 'idle' | 'queued' | 'running' | 'completed' | 'failed'
export type WorkflowEvent =
  | { at: number; type: 'step.status'; step: string; status: StepStatus; detail?: string; error?: string }
  | { at: number; type: 'step.output'; step: string; output: unknown }
  | { at: number; type: 'progress'; ready: number; total: number }
  | { at: number; type: 'activity'; message: string }
export type StepState = { status: StepStatus; detail?: string; error?: string; output?: unknown; startedAt?: number; finishedAt?: number }
export type WorkflowState = {
  /** Roll-up of the steps: failed beats running, running beats queued, completed needs every step. */
  status: StepStatus
  steps: Record<string, StepState>
  progress: { ready: number; total: number } | null
  activity: { at: number; message: string }[]
}
export type WorkflowDefinition = { steps: string[]; events: WorkflowEvent[]; duration: number; failAt?: number }
export type Variant = 'success' | 'failure'

/** Apply every event up to `elapsed` milliseconds. Pure, so a reload lands on the same state. */
export function reduceEvents(definition: WorkflowDefinition, elapsed: number): WorkflowState {
  const steps: Record<string, StepState> = Object.fromEntries(definition.steps.map(step => [step, { status: 'idle' as StepStatus }]))
  const state: WorkflowState = { status: 'idle', steps, progress: null, activity: [] }
  for (const event of definition.events) {
    if (event.at > elapsed) continue
    if (event.type === 'progress') state.progress = { ready: event.ready, total: event.total }
    else if (event.type === 'activity') state.activity.push({ at: event.at, message: event.message })
    else if (event.type === 'step.output') steps[event.step] = { ...steps[event.step], output: event.output }
    else {
      const previous = steps[event.step]
      steps[event.step] = {
        ...previous, status: event.status, detail: event.detail, error: event.error,
        startedAt: event.status === 'running' ? previous.startedAt ?? event.at : previous.startedAt,
        finishedAt: event.status === 'completed' || event.status === 'failed' ? event.at : undefined,
      }
    }
  }
  const all = Object.values(steps).map(step => step.status)
  state.status = all.includes('failed') ? 'failed' : all.every(status => status === 'completed') ? 'completed' : all.includes('running') || all.includes('completed') ? 'running' : all.includes('queued') ? 'queued' : 'idle'
  return state
}

type RunRecord = { started: number; stoppedAt?: number; variant: Variant }
const readRecord = (key: string): RunRecord | null => {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null')
    if (saved && typeof saved.started === 'number') return { started: saved.started, stoppedAt: typeof saved.stoppedAt === 'number' ? saved.stoppedAt : undefined, variant: saved.variant === 'failure' ? 'failure' : 'success' }
  } catch { /* A run can still play without storage. */ }
  return null
}
const writeRecord = (key: string, record: RunRecord) => { try { localStorage.setItem(key, JSON.stringify(record)) } catch { /* Kept in memory only. */ } }
const freshRecord = (): RunRecord => ({ started: Date.now(), variant: demoSettings.get().failure ? 'failure' : 'success' })
const load = (key: string) => {
  const record = readRecord(key) ?? freshRecord()
  writeRecord(key, record)
  return { key, record }
}

/**
 * Plays one workflow's sample events against the clock. The run's start time is stored,
 * so leaving and returning resumes at the right moment and a finished run stays finished.
 * `param` feeds the script (the brief, for example) and never changes the timing.
 */
export function useWorkflow(id: WorkflowId, storageKey: string, param = '') {
  const [slot, setSlot] = useState(() => load(storageKey))
  let current = slot
  if (slot.key !== storageKey) { current = load(storageKey); setSlot(current) }
  const record = current.record
  const definition = useMemo(() => definitions[id](record.variant, param), [id, record.variant, param])
  const [now, setNow] = useState(Date.now)
  const update = useCallback((next: RunRecord) => { writeRecord(storageKey, next); setSlot({ key: storageKey, record: next }); setNow(Date.now()) }, [storageKey])

  useEffect(() => {
    if (record.stoppedAt !== undefined || Date.now() - record.started >= definition.duration) return
    const timer = window.setInterval(() => {
      const timestamp = Date.now()
      setNow(timestamp)
      if (timestamp - record.started >= definition.duration) window.clearInterval(timer)
    }, 100)
    return () => window.clearInterval(timer)
  }, [record.started, record.stoppedAt, definition.duration])

  const replay = useCallback(() => update(freshRecord()), [update])
  useEffect(() => {
    window.addEventListener('demo:replay', replay)
    return () => window.removeEventListener('demo:replay', replay)
  }, [replay])

  const elapsed = Math.max(0, Math.min(definition.duration, (record.stoppedAt ?? Math.max(now, record.started)) - record.started))
  const state = useMemo(() => reduceEvents(definition, elapsed), [definition, elapsed])
  return {
    state,
    elapsed,
    cancelled: record.stoppedAt !== undefined,
    replay,
    cancel: () => update({ ...record, stoppedAt: Date.now() }),
    /** A retry resumes the successful script from the moment the failure happened. */
    retry: () => update({ started: Date.now() - (definition.failAt ?? 0), variant: 'success' }),
  }
}

export const statusLabel: Record<StepStatus, string> = { idle: 'Not started', queued: 'Queued', running: 'Running', completed: 'Done', failed: 'Failed' }
