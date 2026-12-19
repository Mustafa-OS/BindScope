import { Fragment, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowRight, ChevronDown } from 'lucide-react'
import { Asset, DesignIcon, projectIcons, type ProjectIconKind } from '../components/Asset'
import { ProjectIcon } from '../components/ProjectIcon'
import { StageIcon } from '../components/StageIcon'
import { FollowUpQuestion } from '../components/FollowUpQuestion'
import { ElapsedTime, ResearchActivity, ResearchStep, ResearchText } from '../components/ResearchActivity'
import { useResearchScroll } from '../components/useResearchScroll'
import '../components/research.css'
import type { Project } from '../model'
import { linkFor, useIntake, useRun } from '../live'
import { stages } from '../model'
import { DEFAULT_ANALYSIS_COUNT, DEFAULT_DESIGN_COUNT } from '../designCounts'
import { runCounts } from '../runCounts'

function ProjectProgress({ project }: { project: Project }) {
  const { run } = useRun(project.id)
  const detail = run ? runCounts(run).summary : linkFor(project.id).runId ? 'Waiting for run results' : project.view === 'identify' ? 'Research in progress'
    : ['generation', 'candidates', 'compare'].includes(project.view) ? `${DEFAULT_DESIGN_COUNT} generated · ${DEFAULT_ANALYSIS_COUNT} analysed · Demo`
    : project.view === 'results' ? 'Run 01' : 'Saved locally'
  return <small>{stages[project.view][0]} · {detail}</small>
}

export function Projects({ projects, search, onOpen, onNew }: { projects: Project[]; search: string; onOpen: (id: string) => void; onNew: () => void }) {
  const visible = projects.filter(p => `${p.name} ${p.description}`.toLowerCase().includes(search.trim().toLowerCase()))
  return <section className="projects-page" aria-labelledby="projects-title">
    <div className="projects-title"><h1 id="projects-title">Projects</h1><button className="text-action new-action" onClick={onNew}><span className="gradient-text">New</span><DesignIcon name="plus" /></button></div>
    <div className="project-list">{visible.map((project, index) => <motion.button type="button" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.045 }} className="project-row" key={project.id} onClick={() => onOpen(project.id)}>
      <ProjectIcon project={project} size={88} />
      <span className="project-summary"><strong>{project.name}</strong><span>{project.description}<br />{project.detail}</span><ProjectProgress project={project} /></span>
      <span className="resume-action">Resume<DesignIcon name="arrow" /></span>
    </motion.button>)}</div>
    {!visible.length && <div className="empty-projects"><h2>No matching projects</h2><p className="muted">Try a different name in the side menu search.</p></div>}
  </section>
}

export function DefineProject({ project, defaultAsset, onCreate }: { project?: Project; defaultAsset: ProjectIconKind; onCreate: (brief: string, asset: ProjectIconKind) => void }) {
  const draftKey = project ? `biosensor-project-brief:${project.id}` : 'biosensor-new-brief'
  const [brief, setBrief] = useState(() => { try { return localStorage.getItem(draftKey) ?? project?.brief ?? '' } catch { return project?.brief ?? '' } })
  const [asset, setAsset] = useState<ProjectIconKind>(project?.asset ?? defaultAsset)
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { input.current?.focus() }, [])
  function update(value: string) { setBrief(value); try { localStorage.setItem(draftKey, value) } catch { /* Draft remains in memory. */ } }
  function create() { if (brief.trim()) { onCreate(brief.trim(), asset); try { localStorage.removeItem(draftKey) } catch { /* No-op. */ } } }
  return <section className="define-page">
    <div className="define-title"><Asset key={asset} kind={asset} size={64} /><h1>{project ? 'Define your project' : 'New Project'}</h1></div>
    <form onSubmit={e => { e.preventDefault(); create() }}>
      <label htmlFor="project-brief">What do you want to detect?</label>
      <textarea ref={input} id="project-brief" className="plain-input" rows={2} maxLength={500} placeholder="Type here…" value={brief} onChange={e => update(e.target.value)} onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); create() } }} />
      <button className="button-primary" disabled={!brief.trim()}>{project ? 'Save & continue' : 'Begin your new discovery'}<ArrowRight size={17} aria-hidden="true" /></button>
      <p className="input-hint">⌘ / Ctrl + Enter to continue</p>
      <fieldset className="icon-picker"><legend>Project icon</legend>{projectIcons.map(icon => <label key={icon.kind} className={asset === icon.kind ? 'is-selected' : ''} title={icon.name}><input type="radio" name="project-icon" checked={asset === icon.kind} onChange={() => setAsset(icon.kind)} aria-label={icon.name} /><Asset kind={icon.kind} size={40} /></label>)}</fieldset>
    </form>
  </section>
}

export function Identify({ project, onProceed }: { project: Project; onProceed: () => void }) {
  const { messages, calls, activity, question, turnId, startedAt, finishedAt, target, busy, error, send } = useIntake(project.id, project.brief)
  const [draft, setDraft] = useState('')
  const [dismissedQuestion, setDismissedQuestion] = useState<string | null>(null)
  const [sourcesOpen, setSourcesOpen] = useState(false)
  const content = useRef<HTMLElement>(null)
  const end = useRef<HTMLDivElement>(null)
  const follow = useResearchScroll(content, end, !!question)

  const reply = async (text: string) => {
    const answer = text.trim()
    if (!answer || busy) return
    follow.current = true
    if (await send(answer)) setDraft('')
  }
  const active = [...activity].reverse().find(item => item.turn_id === turnId && item.status === 'running')
  const currentActivity = busy
    ? active?.title ?? 'Considering your request'
    : error ? 'Research paused' : question ? 'Waiting for your answer' : target ? 'Research complete' : 'Ready to continue'
  const databaseCalls = calls.filter(call => !['ask_question', 'confirm_target'].includes(call.tool))
  const sampleContext = project.sampleContext || target?.sample_context
  const normalise = (text: string) => text.trim().replace(/\s+/g, ' ')
  const hasStreamedReply = (text: string, messageTurn?: string) => {
    if (!messageTurn || !text.trim()) return false
    const response = activity.filter(item => item.turn_id === messageTurn && item.kind === 'response').map(item => item.text).join(' ')
    return normalise(response).includes(normalise(text))
  }

  return <section ref={content} className="identify-page research-live" aria-label="Initial research">
    <h1 className="research-page-title">Identifying the molecule</h1>
    <div className="research-start">
      <StageIcon view="identify" size={34} />
      <span>Initial research started</span>
    </div>

    <div className="research-timeline">
      {messages.map((m, i) => <Fragment key={`${m.turn_id ?? 'legacy'}-${i}`}>
        {m.role === 'user'
          ? <motion.div className="research-user" initial={{ opacity: 0 }} animate={{ opacity: 1 }}><p>{m.text}</p></motion.div>
          : !hasStreamedReply(m.text, m.turn_id) && <ResearchStep title="Research update" animate={m.turn_id === turnId}><ResearchText text={m.text} animate={m.turn_id === turnId} /></ResearchStep>}
        {m.role === 'user' && m.turn_id && activity
          .filter(item => item.turn_id === m.turn_id && (item.kind !== 'reasoning' || item.text.trim()))
          .filter(item => item.kind === 'response' || !messages.some(message => message.role === 'assistant' && message.turn_id === m.turn_id && message.text.trim() === item.text.trim()))
          .map(item => <ResearchActivity key={item.id} item={item} animate={m.turn_id === turnId} />)}
      </Fragment>)}
    </div>

    <footer className="research-footer">
      <div className="research-status-row">
        <StageIcon view="identify" size={32} />
        <div className="research-status-content">
          <span className="research-status-label" role="status" aria-live="polite">{currentActivity}</span>
          <div className="research-metadata">
            <ElapsedTime startedAt={startedAt} finishedAt={finishedAt} running={busy} prefix={busy ? 'Working for' : 'Worked for'} />
            {!!databaseCalls.length && <button type="button" className="research-sources-toggle" id="research-sources-label"
              aria-expanded={sourcesOpen} aria-controls="research-sources" onClick={() => setSourcesOpen(value => !value)}>
              {databaseCalls.length} database {databaseCalls.length === 1 ? 'lookup' : 'lookups'}<ChevronDown size={13} aria-hidden="true" />
            </button>}
            {sampleContext && <span className="research-sample" title={target?.sample_context ?? undefined}>{sampleContext}</span>}
          </div>
        </div>
        {question && <button className="button-secondary research-question-action" onClick={() => setDismissedQuestion(null)}>Answer question<ArrowRight size={16} /></button>}
      </div>
      <AnimatePresence initial={false}>{sourcesOpen && <motion.div className="research-sources" id="research-sources" key="sources"
        initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
        <ol aria-labelledby="research-sources-label">{databaseCalls.map((call, index) => <li key={index} className={call.ok ? '' : 'failed'}>
          <span className="lookup-name">{LOOKUP[call.tool] ?? call.tool}</span><span>{call.summary}</span>
        </li>)}</ol>
      </motion.div>}</AnimatePresence>
      {error && <div className="research-error-row"><p className="research-error" role="alert">{error}</p>
        <button className="text-action" disabled={busy} onClick={() => { void reply([...messages].reverse().find(message => message.role === 'user')?.text || project.brief) }}>Retry research</button>
      </div>}

    <div className="research-next">
      <div className="research-conclusion">
        {target
          ? <><p>{target.name}</p>
              <small>
                {target.verified_against}
                {target.pdb_id ? ` · structure ${target.pdb_id}` : ''}
                {target.resolution_a ? ` at ${target.resolution_a} Å` : ''}
                {target.length ? ` · ${target.length} aa` : ''}
              </small></>
          : <><p>Still narrowing to one molecule.</p>
              <small>The design tool builds against a single target with a known structure.</small></>}
      </div>
      <button className="button-primary" onClick={onProceed} disabled={!target || busy || !!question || !!error}>
        Design binders<ArrowRight size={17} aria-hidden="true" />
      </button>
    </div>
    </footer>
    <div ref={end} className="research-end" />
    <AnimatePresence>{question && dismissedQuestion !== question.id && <FollowUpQuestion key={question.id}
      question={question} answer={draft} busy={busy} error={error} onChange={setDraft}
      onSubmit={() => { void reply(draft) }} onClose={() => setDismissedQuestion(question.id)} />}</AnimatePresence>
  </section>
}

const LOOKUP: Record<string, string> = {
  uniprot_search: 'UniProt search',
  uniprot_entry: 'UniProt record',
  pubchem_search: 'PubChem search',
  rcsb_best_structure: 'RCSB structure',
  confirm_target: 'Target confirmed',
}
