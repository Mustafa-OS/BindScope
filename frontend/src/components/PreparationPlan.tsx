import { useEffect, useState } from 'react'
import { FlaskConical } from 'lucide-react'
import { api, type RunResult } from '../api'
import { linkFor } from '../live'

/* The preparation plan: how to make the binder before any assay runs.
 *
 * This is the fine-tuned model's output, and it sits before the experiment
 * plan rather than replacing it. The experiment plan says how to run the
 * assay; this says how to get a binder to run it with.
 *
 * It renders nothing when no run exists, so the existing lab flow is
 * untouched for fixture projects.
 */

type Stage = {
  n: number; name: string; duration_hours: number; wait_days: number
  equipment: string[]; consumables: string[]; checkpoint: string
}

const asList = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(String)
  : typeof v === 'string' ? v.split('\n').map(s => s.trim()).filter(Boolean)
  : []

export function PreparationPlan({ projectId }: { projectId: string }) {
  const [run, setRun] = useState<RunResult | null>(null)
  const [open, setOpen] = useState<number | null>(null)

  useEffect(() => {
    const runId = linkFor(projectId).runId
    if (!runId) return
    let cancelled = false
    api.result(runId).then(r => { if (!cancelled) setRun(r) }).catch(() => {})
    return () => { cancelled = true }
  }, [projectId])

  const protocol = run?.protocol as Record<string, unknown> | undefined
  const stages = (Array.isArray(protocol?.stages) ? protocol!.stages : []) as Stage[]
  if (!stages.length) return null

  const bench = stages.reduce((a, s) => a + (Number(s.duration_hours) || 0), 0)
  const wait = stages.reduce((a, s) => a + (Number(s.wait_days) || 0), 0)
  const problems = run?.protocol_problems ?? []

  return <section className="prep-plan">
    <header className="prep-head">
      <div>
        <h2><FlaskConical size={18} aria-hidden="true" /> Before the experiment</h2>
        <p className="muted">{String(protocol?.goal ?? 'Produce and validate the binder.')}</p>
      </div>
      <div className="prep-meta">
        <span><strong>{bench}</strong> h at the bench</span>
        <span><strong>{wait}</strong> d waiting</span>
        {protocol?.containment ? <span className="chip chip-sim">{String(protocol.containment)}</span> : null}
      </div>
    </header>

    {problems.length > 0 && <div className="prep-warn" role="status">
      <strong>Consistency check</strong>
      <ul>{problems.map(p => <li key={p}>{p}</li>)}</ul>
    </div>}

    <ol className="prep-steps">
      {stages.map(s => (
        <li key={s.n} className={open === s.n ? 'is-open' : ''}>
          <button type="button" onClick={() => setOpen(open === s.n ? null : s.n)}
                  aria-expanded={open === s.n}>
            <span className="prep-n">{s.n}</span>
            <span className="prep-name">{s.name}</span>
            <span className="muted prep-time">
              {s.duration_hours}h{s.wait_days ? ` + ${s.wait_days}d` : ''}
            </span>
          </button>
          {open === s.n && <div className="prep-detail">
            <div>
              <h4>Equipment</h4>
              <ul>{asList(s.equipment).map(e => <li key={e}>{e}</li>)}</ul>
            </div>
            <div>
              <h4>Consumables</h4>
              <ul>{asList(s.consumables).map(c => <li key={c}>{c}</li>)}</ul>
            </div>
            <p className="prep-check"><strong>Checkpoint.</strong> {s.checkpoint}</p>
          </div>}
        </li>
      ))}
    </ol>

    <footer className="prep-foot muted">
      {run?.plan_source
        ? <>Written by {run.plan_source}.</>
        : null}{' '}
      Laboratory actions are simulated. No experiment has been performed.
    </footer>
  </section>
}
