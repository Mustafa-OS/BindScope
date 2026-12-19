/* Live state for a project: the intake conversation and the design run.

   Kept apart from the view components so the pages stay declarative, and so a
   project that has not been connected to the backend yet simply renders with
   nothing — which is what the demo fixtures already do. */

import { useCallback, useEffect, useRef, useState } from 'react'
import { demoSettings } from './demo/settings'
import { api, type Candidate, type FollowUpQuestion, type IntakeMessage, type IntakeState, type ResearchActivity, type RunResult, type Target, type ToolCall, type PlanStepPayload } from './api'

const KEY = 'biosensor-live-v1'

interface Link { conversationId?: string; runId?: string }
type Links = Record<string, Link>

function readLinks(): Links {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') as Links } catch { return {} }
}
function writeLinks(l: Links) {
  try { localStorage.setItem(KEY, JSON.stringify(l)) } catch { /* private window */ }
}
export function linkFor(projectId: string): Link { return readLinks()[projectId] ?? {} }
export const LINK_EVENT = 'biosensor:link'
export function setLink(projectId: string, patch: Link) {
  const l = readLinks(); l[projectId] = { ...l[projectId], ...patch }; writeLinks(l)
  window.dispatchEvent(new CustomEvent(LINK_EVENT, { detail: projectId }))
}

/** Connect a seeded project to its measured run, once, on a fresh install.
 *
 *  Electron keeps its own storage, so without this a new window opens on
 *  projects with no run behind them - and the project list then falls back to
 *  a hardcoded "Demo" label on work that is actually measured.
 */
export function seedRealRun(projectId: string, runId: string): void {
  if (readLinks()[projectId]?.runId) return    // the user has their own run here
  setLink(projectId, { runId })
}


export interface LiveIntake {
  messages: IntakeMessage[]
  calls: ToolCall[]
  activity: ResearchActivity[]
  question: FollowUpQuestion | null
  turnId?: string
  startedAt?: string | null
  finishedAt?: string | null
  target: Target | null
  busy: boolean
  error: string | null
  send: (text: string) => Promise<boolean>
  begin: (brief: string) => Promise<void>
  conversationId?: string
}

export function useIntake(projectId: string, brief: string): LiveIntake {
  const [state, setState] = useState<IntakeState>({ conversation_id: '', messages: [], tool_calls: [], target: null, busy: false })
  const [error, setError] = useState<string | null>(null)
  const cid = useRef<string | undefined>(linkFor(projectId).conversationId)
  const started = useRef(false)

  const poll = useRef<number | undefined>(undefined)
  const source = useRef<EventSource | null>(null)
  const generation = useRef(0)
  const sending = useRef(false)
  const mounted = useRef(true)

  const stopWatching = useCallback(() => {
    window.clearTimeout(poll.current)
    source.current?.close()
    source.current = null
  }, [])

  const apply = useCallback((d: IntakeState) => {
    cid.current = d.conversation_id
    if (linkFor(projectId).conversationId !== d.conversation_id) setLink(projectId, { conversationId: d.conversation_id })
    setState(d)
    setError(d.error ?? null)
  }, [projectId])

  // SSE delivers token-sized updates. Polling is a compatibility fallback for
  // proxies/older servers that cannot keep an event stream open.
  const watch = useCallback((conversationId: string, version: number) => {
    stopWatching()
    const pollState = async () => {
      if (!mounted.current || version !== generation.current) return
      try {
        const s = await api.intakeState(conversationId)
        if (!mounted.current || version !== generation.current) return
        apply(s)
        if (s.busy) poll.current = window.setTimeout(pollState, 700)
      } catch (e) {
        if (!mounted.current || version !== generation.current) return
        setError(String((e as Error).message))
        setState(s => ({ ...s, busy: false }))
      }
    }
    try {
      const events = api.intakeEvents(conversationId)
      source.current = events
      events.addEventListener('state', event => {
        if (!mounted.current || version !== generation.current) return
        try {
          const next = JSON.parse((event as MessageEvent<string>).data) as IntakeState
          apply(next)
          if (!next.busy) stopWatching()
        } catch { events.close(); void pollState() }
      })
      events.onerror = () => { events.close(); void pollState() }
    } catch { void pollState() }
  }, [apply, stopWatching])

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; stopWatching() }
  }, [stopWatching])

  const send = useCallback(async (text: string) => {
    if (sending.current || !text.trim()) return false
    sending.current = true
    stopWatching()
    const version = ++generation.current
    setError(null)
    setState(s => ({ ...s, busy: true, busy_at: new Date().toISOString(), finished_at: null }))
    try {
      const d = await api.intake(text, cid.current)
      // Keep the link even if navigation happened while the POST was pending.
      // Reopening the project resumes this turn instead of starting another.
      setLink(projectId, { conversationId: d.conversation_id })
      if (!mounted.current || version !== generation.current) return false
      apply(d)
      if (d.busy) watch(d.conversation_id, version)
      return true
    } catch (e) {
      if (!mounted.current || version !== generation.current) return false
      const message = String((e as Error).message)
      // 409 means a turn really is in flight - most likely this page was
      // reopened while one was running. Watch it rather than reporting a fault.
      if (message.includes('409') && cid.current) {
        watch(cid.current, version)
      } else {
        setError(message)
        setState(s => ({ ...s, busy: false }))
      }
      return false
    } finally { sending.current = false }
  }, [apply, watch, stopWatching, projectId])

  const begin = useCallback(async (text: string) => {
    if (started.current) return
    started.current = true
    await send(text)
  }, [send])

  // Re-open an existing conversation rather than starting it again.
  useEffect(() => {
    const existing = linkFor(projectId).conversationId
    if (!existing) return
    cid.current = existing
    started.current = true
    const version = generation.current
    api.intakeState(existing)
      .then(s => { if (!mounted.current || version !== generation.current) return; apply(s); if (s.busy) watch(existing, version) })
      .catch(() => { /* the backend may not be running; the page still renders */ })
  }, [projectId, apply, watch])

  // A brand new project begins by sending its own brief.
  useEffect(() => {
    if (started.current || !brief) return
    void begin(brief)
  }, [brief, begin])

  return {
    messages: state.messages ?? [], calls: state.tool_calls ?? [], target: state.target,
    activity: state.activity ?? [], question: state.question ?? null,
    turnId: state.turn_id, startedAt: state.busy_at, finishedAt: state.finished_at,
    busy: state.busy, error, send, begin, conversationId: cid.current,
  }
}

export interface LiveRun {
  run: RunResult | null
  running: boolean
  error: string | null
  start: () => Promise<void>
  candidates: Candidate[]
}

type RunStage = RunResult['stages'][string]
type StageTiming = Pick<RunStage, 'started_at' | 'finished_at'>
const terminalStage = (status?: string) => ['done', 'done_with_warnings', 'failed', 'skipped'].includes(status ?? '')
const timestamp = (value?: string) => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : undefined
const timingKey = (runId: string) => `biosensor:run-timing:${runId}`

/** Older servers only report the latest stage timestamp. Remember a running
 * timestamp before a terminal snapshot replaces it, and retain it on reload. */
function mergeRunSnapshot(previous: RunResult | null, incoming: RunResult): RunResult {
  const prior = previous?.run_id === incoming.run_id ? previous : null
  let timings: Record<string, StageTiming> = {}
  try {
    const saved = JSON.parse(localStorage.getItem(timingKey(incoming.run_id)) || '{}')
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) timings = saved
  } catch { /* Memory still preserves this visit. */ }
  const stages = { ...prior?.stages }
  for (const [id, update] of Object.entries(incoming.stages ?? {})) {
    const old = prior?.stages?.[id]
    const remembered = timings[id]
    const started = timestamp(update.started_at) ?? timestamp(old?.started_at) ?? timestamp(remembered?.started_at)
      ?? (update.status === 'running' ? timestamp(update.at) : undefined)
    const finished = terminalStage(update.status)
      ? timestamp(update.finished_at) ?? timestamp(old?.finished_at) ?? timestamp(remembered?.finished_at) ?? timestamp(update.at)
      : undefined
    stages[id] = { ...old, ...update, started_at: started, finished_at: finished }
    if (started || finished) timings[id] = { started_at: started, finished_at: finished }
  }
  try {
    const serialized = JSON.stringify(timings)
    if (serialized !== localStorage.getItem(timingKey(incoming.run_id))) localStorage.setItem(timingKey(incoming.run_id), serialized)
  } catch { /* Storage can be unavailable without interrupting the run. */ }
  return {
    ...prior, ...incoming, stages,
    request: incoming.request ?? prior?.request ?? '',
    candidates: incoming.candidates ?? prior?.candidates ?? [],
    job_spec: incoming.job_spec ?? prior?.job_spec,
    identified_target: incoming.identified_target ?? prior?.identified_target,
  }
}

export function useRun(projectId: string): LiveRun {
  const [run, setRun] = useState<RunResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const current = useRef<RunResult | null>(null)
  const requestedRun = useRef<string | null>(null)
  const watchVersion = useRef(0)
  const mounted = useRef(true)

  const apply = useCallback((snapshot: RunResult) => {
    if (!mounted.current || snapshot.run_id !== requestedRun.current) return null
    const next = mergeRunSnapshot(current.current, snapshot)
    current.current = next
    setRun(next)
    return next
  }, [])

  const watch = useCallback((id: string) => {
    requestedRun.current = id
    const version = ++watchVersion.current
    setLink(projectId, { runId: id })
    window.clearInterval(timer.current)
    let inFlight = false
    let resultStage = current.current?.run_id === id ? current.current.stage : undefined
    let resultAt = current.current?.run_id === id ? Date.now() : 0
    timer.current = window.setInterval(async () => {
      if (inFlight || !mounted.current || version !== watchVersion.current || requestedRun.current !== id) return
      inFlight = true
      try {
        const snapshot = await api.status(id)
        if (!mounted.current || version !== watchVersion.current) return
        const next = apply(snapshot)
        if (!next) return
        const terminal = ['done', 'failed', 'refused'].includes(snapshot.state)
        // Old /status endpoints omit the spec and candidate results. Refresh the
        // full snapshot at stage boundaries, with a slow retry while spec is missing.
        const refresh = terminal || snapshot.stage !== resultStage || (!next.job_spec && Date.now() - resultAt >= 5000)
        if (terminal) window.clearInterval(timer.current)
        if (refresh) {
          resultStage = snapshot.stage
          resultAt = Date.now()
          const result = await api.result(id)
          if (!mounted.current || version !== watchVersion.current) return
          apply(result)
          resultStage = result.stage
          if (['done', 'failed', 'refused'].includes(result.state)) window.clearInterval(timer.current)
        }
      } catch (e) {
        if (mounted.current && version === watchVersion.current && requestedRun.current === id) {
          setError(String((e as Error).message))
          window.clearInterval(timer.current)
        }
      } finally { inFlight = false }
    }, 1500)
  }, [projectId, apply])

  useEffect(() => {
    mounted.current = true
    let attached: string | null = null
    const attach = () => {
      const existing = linkFor(projectId).runId
      if (!existing || existing === attached) return
      attached = existing
      requestedRun.current = existing
      setError(null)
      api.result(existing)
        .then(r => {
          if (!mounted.current || requestedRun.current !== existing) return
          apply(r)
          if (!['done', 'failed', 'refused'].includes(r.state)) watch(existing)
        })
        .catch(e => {
          if (mounted.current && requestedRun.current === existing) setError(String((e as Error).message))
        })
    }
    attach()
    const onLink = (event: Event) => { if ((event as CustomEvent).detail === projectId) attach() }
    window.addEventListener(LINK_EVENT, onLink)
    return () => {
      mounted.current = false
      ++watchVersion.current
      window.removeEventListener(LINK_EVENT, onLink)
      window.clearInterval(timer.current)
    }
  }, [projectId, apply, watch])

  const start = useCallback(async () => {
    const conversationId = linkFor(projectId).conversationId
    if (!conversationId) { setError('No conversation to start from.'); return }
    setError(null)
    try { watch((await api.start(conversationId, demoSettings.get().fixtures)).run_id) }
    catch (e) { setError(String((e as Error).message)) }
  }, [projectId, watch])

  return {
    run,
    running: !!run && !['done', 'failed', 'refused'].includes(run.state),
    error, start,
    candidates: run?.candidates ?? [],
  }
}

/** The bench plan for a project's run, when there is one.
 *
 *  Returns null until it arrives, so the caller keeps using buildPlan() and the
 *  screen never waits on the network. A run that cannot be reached simply stays
 *  on the generic session rather than failing.
 */
export function useBenchPlan(projectId: string, readout: string, equipment: string) {
  const [steps, setSteps] = useState<PlanStepPayload[] | null>(null)
  useEffect(() => {
    const runId = linkFor(projectId).runId
    if (!runId) { setSteps(null); return }
    let cancelled = false
    api.benchPlan(runId, readout, equipment)
      .then(r => { if (!cancelled) setSteps(r.steps?.length === 6 ? r.steps : null) })
      .catch(() => { if (!cancelled) setSteps(null) })
    return () => { cancelled = true }
  }, [projectId, readout, equipment])
  return steps
}
