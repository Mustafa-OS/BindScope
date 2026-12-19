import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowDown, ArrowRight, Check, ChevronDown, Clock3, Dna, FileText, FlaskConical, GitBranch, Minus, Pause, RotateCcw, ScanLine, Search } from 'lucide-react'
import { StageIcon } from '../../components/StageIcon'
import { StatusDot, StepFailure } from '../../components/StepStatus'
import { useWorkflow, type StepState, type StepStatus } from '../../demo/workflow'
import { linkFor, useRun } from '../../live'
import { candidates as sampleCandidates } from '../candidateData'
import type { RunResult } from '../../api'
import { DEFAULT_DESIGN_COUNT, DEFAULT_ANALYSIS_COUNT } from '../../designCounts'
import { runCounts } from '../../runCounts'
import './generation.css'

type Props = { projectId: string; onNavigate: (view: string) => void; onSelect: (id: string) => void }
type BranchState = 'queued' | 'designing' | 'generated' | 'checking' | 'checked' | 'review'
type Branch = { id: string; state: BranchState; label: string }
type Ranked = { id: string; value: string; note: string }
const clock = (ms: number) => `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`
const liveStatus = (status?: string): StepStatus => status === 'done' || status === 'done_with_warnings' ? 'completed' : status === 'running' ? 'running' : status === 'failed' ? 'failed' : 'queued'

export function Generation(props: Props) {
  const live = useRun(props.projectId)
  if (!live.run && linkFor(props.projectId).runId) return <section className="candidate-generation" aria-label="Design generation">
    <header className="design-heading"><h1>{live.error ? 'Run unavailable.' : 'Loading your design run.'}</h1></header>
    <p className="muted">Waiting for reported generation and analysis counts.</p>
    {live.error && <button type="button" className="text-action" onClick={() => window.location.reload()}>Retry loading</button>}
  </section>
  return live.run ? <LiveGeneration {...props} live={live} /> : <PreviewGeneration {...props} />
}

const sectionIcons = { research: Search, brief: FileText, design: Dna, test: FlaskConical, rank: GitBranch }
const previewSections = ['brief', 'generate', 'structure'] as const
const liveSections = ['research', 'spec', 'design', 'score', 'rank'] as const
const sectionFinished = (status?: string) => ['completed', 'done', 'done_with_warnings', 'skipped'].includes(status ?? '')

/** Keep completed work visible and reveal only the next section. Historical
 * snapshots can omit earlier stages; show the recorded work without inventing it. */
function visibleSections(order: readonly string[], stages: Record<string, { status: string }>) {
  const visible = new Set<string>()
  for (const [index, id] of order.entries()) {
    const item = stages[id]
    if (!item && order.slice(index + 1).some(next => sectionFinished(stages[next]?.status) || ['running', 'failed'].includes(stages[next]?.status))) continue
    visible.add(id)
    if (!sectionFinished(item?.status)) break
  }
  return visible
}
const durationLabel = (ms: number) => {
  const seconds = Math.max(0, ms / 1000)
  if (seconds < 10) return `${Number(seconds.toFixed(1))}s`
  if (seconds < 60) return `${Math.floor(seconds)}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${Math.floor(seconds % 60)}s`
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`
}
const previewDuration = (step: StepState, elapsed: number) => step.startedAt === undefined ? 0 : Math.max(0, (step.finishedAt ?? elapsed) - step.startedAt)

function GenerationStep({ title, description, status, detail, icon, durationMs, skipped = false, children }: {
  title: string; description?: string; status: StepStatus; detail?: string | null; icon: keyof typeof sectionIcons; durationMs?: number; skipped?: boolean; children?: ReactNode
}) {
  const Icon = sectionIcons[icon]
  return <li className="design-step" data-status={skipped ? 'skipped' : status} data-kind={icon}>
    <div className="design-step-track">
      <span className="design-section-icon" aria-hidden="true"><Icon size={17} strokeWidth={1.8} /></span>
      <span className="design-section-status">{skipped ? <span className="design-skipped" role="img" aria-label="Skipped"><Minus size={8} aria-hidden="true" /></span> : <StatusDot status={status} size={12} />}</span>
    </div>
    <div className="design-step-body">
      <div className="design-step-heading"><h2>{title}</h2></div>
      {description && <p>{description}</p>}
      <div className="design-step-meta">{detail && <span className="design-step-detail">{detail}</span>}<time className="design-step-time" dateTime={durationMs === undefined ? undefined : `PT${Math.max(0, durationMs / 1000).toFixed(1)}S`} title={durationMs === undefined ? 'This earlier stage has no recorded start time' : 'Time spent in this section'}><Clock3 size={12} aria-hidden="true" />{durationMs === undefined ? 'Time not recorded' : durationLabel(durationMs)}</time></div>
      {children}
    </div>
  </li>
}

/** Each vertical stem fans out to individual designs and joins the shared testing stage. */
function DesignBranches({ branches, active }: { branches: Branch[]; active: boolean }) {
  const container = useRef<HTMLDivElement>(null)
  const [columns, setColumns] = useState(4)
  useLayoutEffect(() => {
    const element = container.current
    if (!element) return
    const measure = () => setColumns(element.clientWidth < 520 ? 2 : 4)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const count = Math.min(columns, Math.max(1, branches.length))
  const rows = Math.ceil(branches.length / count)
  return <div ref={container} className={`design-tree ${active ? 'is-active' : ''}`} style={{ '--branch-columns': count, '--branch-rows': rows } as CSSProperties}>
    <svg className="design-tree-split" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => <path key={index} d={`M 50 0 C 50 20, ${index * 100 / count} 8, ${index * 100 / count} 32`} />)}
    </svg>
    <div className="design-tree-body">
      <div className="design-tree-stems" aria-hidden="true">{Array.from({ length: count }, (_, index) => <i key={index} />)}</div>
      <ul className="design-branches" aria-label="Design branches">{branches.map(branch => <li key={branch.id} className="design-branch" data-state={branch.state}>
        <span className="design-branch-icon" aria-hidden="true">{branch.state === 'checked' ? <Check size={13} /> : branch.state === 'review' ? <Minus size={13} /> : <Dna size={15} />}</span>
        <span><strong>{branch.id}</strong><small>{branch.label}</small></span>
        {(branch.state === 'designing' || branch.state === 'checking') && active && <span className="design-working-dot" aria-hidden="true" />}
      </li>)}</ul>
    </div>
    <svg className="design-tree-join" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => <path key={index} d={`M ${index * 100 / count} 0 C ${index * 100 / count} 24, 50 12, 50 32`} />)}
    </svg>
    <span className="design-tree-end" aria-hidden="true"><ArrowDown size={13} /></span>
  </div>
}

function RankedCandidates({ ranked, label, onOpen }: { ranked: Ranked[]; label: string; onOpen: (id: string) => void }) {
  return <section className="design-ranked" aria-label="Ranked candidates">
    <div className="design-ranked-heading"><GitBranch size={15} aria-hidden="true" /><span>{label}</span><span>Top {ranked.length}</span></div>
    <div className="design-shortlist">{ranked.map((candidate, index) => <button type="button" className="design-finalist" key={candidate.id} onClick={() => onOpen(candidate.id)} aria-label={`Inspect ${candidate.id}`}>
      <span className="design-rank">{String(index + 1).padStart(2, '0')}</span>
      <span className="design-finalist-copy"><strong>{candidate.id}</strong><small>{candidate.note}</small></span>
      <span className="design-finalist-score">{candidate.value}<ArrowRight size={14} aria-hidden="true" /></span>
    </button>)}</div>
  </section>
}

function GenerationShell({ title, source, summary, children, footer, details, failure, onView, canView = true, done }: {
  title: string; source: string; summary: string; children: ReactNode; footer?: ReactNode; details: ReactNode; failure?: ReactNode; onView: () => void; canView?: boolean; done: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  return <section className="candidate-generation" aria-label="Design generation">
    <header className="design-header">
      <StageIcon view="generation" size={96} glossy />
      <div className="design-heading"><h1>{title}</h1><p className="design-session">{summary}</p></div>
    </header>
    <div className="generation-progress"><ol>{children}</ol></div>
    {failure}
    <div className="design-handoff"><button type="button" className={done ? 'button-primary' : 'text-action'} disabled={!canView} onClick={onView}>View candidates <ArrowRight size={16} aria-hidden="true" /></button></div>
    <footer className="design-footer"><button type="button" className="design-details-toggle" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} aria-controls="design-run-details">Run details<ChevronDown size={14} aria-hidden="true" /></button>{footer}</footer>
    {expanded && <div className="design-run-details" id="design-run-details">{details}</div>}
  </section>
}

function PreviewGeneration({ projectId, onNavigate, onSelect }: Props) {
  const workflow = useWorkflow('generation', `biosensor:generation:${projectId}`)
  const { state, elapsed, cancelled } = workflow
  const done = state.status === 'completed'
  const failed = state.status === 'failed' ? Object.values(state.steps).find(step => step.status === 'failed') : undefined
  const active = !done && !failed && !cancelled
  const ready = state.progress?.ready ?? 0
  const total = state.progress?.total ?? DEFAULT_DESIGN_COUNT
  const structure = state.steps.structure
  const checked = done ? DEFAULT_ANALYSIS_COUNT : Number(structure.detail?.match(/^(\d+) of/)?.[1] ?? 0)
  const shown = (status: StepStatus) => cancelled && status === 'running' ? 'idle' : status
  const visible = visibleSections(previewSections, state.steps)
  const sorted = [...sampleCandidates].sort((a, b) => a.id.localeCompare(b.id))
  const branches: Branch[] = Array.from({ length: total }, (_, index) => {
    const candidate = sorted[index]
    const branchState: BranchState = index < checked ? candidate?.confidence === null ? 'review' : 'checked' : active && structure.status === 'running' && index < DEFAULT_ANALYSIS_COUNT && index < checked + 3 ? 'checking' : index < ready ? 'generated' : active && state.steps.generate.status === 'running' && index < ready + Math.ceil(total / 5) ? 'designing' : 'queued'
    return { id: candidate?.id ?? `Design ${String(index + 1).padStart(2, '0')}`, state: branchState, label: { queued: 'Queued', designing: 'Designing', generated: ready === total && index >= DEFAULT_ANALYSIS_COUNT ? 'Not selected' : 'Generated', checking: 'Analysing', checked: 'Analysed', review: 'Needs review' }[branchState] }
  })
  const ranked = [...sampleCandidates].filter(candidate => candidate.confidence !== null).sort((a, b) => b.confidence! - a.confidence!).slice(0, 3).map(candidate => ({ id: candidate.id, value: `${candidate.confidence}`, note: 'Structure confidence' }))
  const open = (id: string) => { onSelect(id); onNavigate('candidates') }
  return <GenerationShell
    title={cancelled ? 'Design paused.' : failed ? 'One step needs another try.' : done ? 'Your candidates are ready.' : 'Your candidates are taking shape.'}
    source="Demo preview" summary={`${ready} of ${total} generated · ${checked} of ${DEFAULT_ANALYSIS_COUNT} analysed`} done={done}
    onView={() => onNavigate('candidates')}
    footer={<><span className="design-elapsed">{clock(elapsed)} total</span><button type="button" className="design-replay" onClick={active ? workflow.cancel : workflow.replay}>{active ? <Pause size={13} aria-hidden="true" /> : <RotateCcw size={13} aria-hidden="true" />}{active ? 'Cancel preview' : 'Replay preview'}</button></>}
    failure={failed && !cancelled ? <StepFailure error={failed.error} onRetry={workflow.retry} /> : undefined}
    details={<><p>This preview illustrates {DEFAULT_DESIGN_COUNT} generated designs and {DEFAULT_ANALYSIS_COUNT} analysed sample candidates. The ranking illustrates structure confidence; no design jobs or lab tests are running.</p><ol className="design-events">{state.activity.map(entry => <li key={entry.at}><time>{clock(entry.at)}</time>{entry.message}</li>)}</ol></>}
  >
    <GenerationStep title="Design brief" icon="brief" durationMs={previewDuration(state.steps.brief, elapsed)} status={shown(state.steps.brief.status)} />
    {visible.has('generate') && <GenerationStep title="Generating candidates" icon="design" durationMs={previewDuration(state.steps.generate, elapsed)} status={shown(state.steps.generate.status)} detail={`${ready} / ${total} generated`}>
      <DesignBranches branches={branches} active={active} />
    </GenerationStep>}
    {visible.has('structure') && <GenerationStep title="Testing and ranking" icon="test" durationMs={previewDuration(structure, elapsed)} status={shown(structure.status)} detail={`${checked} of ${DEFAULT_ANALYSIS_COUNT} analysed`}>
      <div className="design-checks"><span><Check size={13} aria-hidden="true" />Predicted structure</span><span><Dna size={13} aria-hidden="true" />Confidence</span><span><GitBranch size={13} aria-hidden="true" />Rank candidates</span></div>
      {done && <RankedCandidates ranked={ranked} label="Sample ranking · pLDDT" onOpen={open} />}
    </GenerationStep>}
  </GenerationShell>
}

function runBranches(run: RunResult, active: boolean): Branch[] {
  const counts = runCounts(run)
  const candidates = run.candidates ?? []
  // Keep the full pool visible after the smaller analysed shortlist returns.
  // Saved results without pool evidence only show their recorded candidates.
  const total = Math.max(candidates.length, counts.generated ?? (counts.saved ? counts.shortlisted : counts.requested) ?? 0)
  return Array.from({ length: total }, (_, index) => {
    const candidate = candidates[index]
    if (candidate) {
      const review = candidate.target_iptm == null || candidate.flags?.length
      return { id: candidate.design_id, state: review ? 'review' : 'checked', label: review ? 'Needs review' : 'Analysed' }
    }
    const id = `Design ${String(index + 1).padStart(2, '0')}`
    if (counts.generated !== null) {
      if (index < counts.shortlisted) return { id, state: active && run.stages?.score?.status === 'running' ? 'checking' : 'generated', label: active && run.stages?.score?.status === 'running' ? 'Analysing' : 'Selected for analysis' }
      return { id, state: 'generated', label: 'Not selected' }
    }
    return { id, state: active && run.stages?.design?.status === 'running' ? 'designing' : 'queued', label: 'Awaiting results' }
  })
}

function LiveGeneration({ onNavigate, onSelect, live }: Props & { live: ReturnType<typeof useRun> }) {
  const run = live.run!
  const done = run.state === 'done' || liveStatus(run.stages?.rank?.status) === 'completed'
  const stopped = !done && (run.state === 'failed' || run.state === 'refused')
  const active = live.running && !live.error && !done
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [active])
  const ready = run.candidates?.length ?? 0
  const counts = runCounts(run)
  const { analysisRequested: total, requested: pool, saved } = counts
  const stage = (id: string) => {
    const item = run.stages?.[id]
    const status = liveStatus(item?.status)
    const started = Date.parse(item?.started_at ?? (item?.status === 'running' ? item.at ?? '' : ''))
    const finished = item?.finished_at ? Date.parse(item.finished_at) : item?.status === 'running' ? now : Date.parse(item?.at ?? '')
    const durationMs = Number.isFinite(started) && Number.isFinite(finished) ? Math.max(0, finished - started) : !item || item.status === 'pending' || item.status === 'queued' || item.status === 'skipped' ? 0 : undefined
    return { durationMs, status: !active && status === 'running' ? 'idle' as const : status, skipped: item?.status === 'skipped', detail: item?.status === 'skipped' ? 'Skipped' : item?.detail }
  }
  const branches = runBranches(run, active)
  const visible = visibleSections(liveSections, run.stages ?? {})
  const ranked = (run.candidates ?? []).slice(0, 3).map(candidate => ({ id: candidate.design_id, value: Number.isFinite(candidate.selectivity_margin) ? candidate.selectivity_margin.toFixed(2) : '—', note: candidate.flags?.length ? 'Review flagged evidence' : 'Selectivity margin' }))
  const open = (id: string) => { onSelect(id); onNavigate('candidates') }
  return <GenerationShell
    title={stopped ? 'The run stopped.' : done ? 'Your candidates are ready.' : 'Designing your candidates.'}
    source={saved ? 'Saved results' : 'Live run'} summary={counts.summary}
    done={done} onView={() => onNavigate('candidates')} canView={ready > 0}
    failure={!done && (stopped || live.error) ? <StepFailure error={live.error ?? run.error ?? 'The run stopped before it finished.'} onRetry={() => void live.start()} label="Start another run" /> : undefined}
    details={<><dl><div><dt>Run</dt><dd>{run.run_id}</dd></div><div><dt>Source</dt><dd>{saved ? 'Saved results' : 'Tamarind'}</dd></div><div><dt>Requested</dt><dd>{pool ?? 'Not reported'}</dd></div><div><dt>Generated</dt><dd>{counts.generated ?? 'Not reported'}</dd></div><div><dt>Analysis limit</dt><dd>{total ?? 'Not reported'}</dd></div><div><dt>Analysed</dt><dd>{counts.analysed}</dd></div></dl><p>Branches show requested slots until generation is reported. Only the selected shortlist is analysed. Testing here means computational predictions; lab testing comes after you choose a candidate.</p></>}
  >
    {visible.has('research') && <GenerationStep title="Target research" icon="research" {...stage('research')} />}
    {visible.has('spec') && <GenerationStep title="Design brief" icon="brief" {...stage('spec')} />}
    {visible.has('design') && <GenerationStep title="Generating candidates" icon="design" description={pool ? `${pool} designs requested${total && total < pool ? ` · Up to ${total} selected for analysis` : ''}` : undefined} {...stage('design')} detail={counts.generated === null ? stage('design').detail : `${counts.generated} generated · ${counts.shortlisted} selected for analysis`}>
      {branches.length ? <DesignBranches branches={branches} active={active} /> : <div className="design-pending-result"><Dna size={17} aria-hidden="true" /><span>Waiting for batch size.</span></div>}
    </GenerationStep>}
    {visible.has('score') && <GenerationStep title="Testing candidates" icon="test" {...stage('score')}>
      <div className="design-testing-summary"><h2>{counts.analysis}</h2><span>Computational checks</span></div>
      <div className="design-checks"><span><ScanLine size={13} aria-hidden="true" />Target binding</span><span><Dna size={13} aria-hidden="true" />Related molecules</span><span><GitBranch size={13} aria-hidden="true" />Selectivity</span></div>
    </GenerationStep>}
    {visible.has('rank') && <GenerationStep title="Ranking candidates" icon="rank" {...stage('rank')}>
      {ready > 0 && (done || run.stages?.rank?.status === 'done') && <RankedCandidates ranked={ranked} label="Ranked by selectivity margin" onOpen={open} />}
    </GenerationStep>}
  </GenerationShell>
}
