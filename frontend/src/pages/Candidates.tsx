import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'motion/react'
import { LayoutGrid } from 'lucide-react'
import { Asset } from '../components/Asset'
import { MoleculeArt, sequenceFor } from '../components/MoleculeArt'
import { Generation } from './generation/Generation'
import { CandidatePanel } from './CandidatePanel'
import { useCandidates, type Candidate } from './candidateData'
import { MiniGauge } from './CandidateStats'
import { DEFAULT_DESIGN_COUNT } from '../designCounts'
import { runCounts } from '../runCounts'
import './candidates.css'

type ExplorerState = { compared: string[]; scrollTop: number }
const defaultExplorer: ExplorerState = { compared: [], scrollTop: 0 }

function readExplorer(projectId: string): ExplorerState {
  try {
    const saved = JSON.parse(localStorage.getItem(`biosensor:candidates:${projectId}`) || 'null')
    if (!saved) return defaultExplorer
    const compared = saved.compared ?? saved.checked ?? []
    return {
      compared: Array.isArray(compared) ? [...new Set(compared.filter((id: unknown) => typeof id === 'string'))].slice(0, 2) as string[] : [],
      scrollTop: typeof saved.scrollTop === 'number' ? saved.scrollTop : 0,
    }
  } catch { return defaultExplorer }
}

type Props = {
  view: 'generation' | 'candidates' | 'compare'
  onNavigate: (view: string) => void
  selectedId: string
  onSelect: (id: string) => void
  projectId: string
}

export function Candidates(props: Props) {
  return <CandidateWorkspace key={props.projectId} {...props} />
}

function CandidateWorkspace({ view, onNavigate, selectedId, onSelect, projectId }: Props) {
  // Real run results when the project has one, the fixture otherwise. Same shape either way.
  const { candidates, metric, live, source, target, detail, run } = useCandidates(projectId)
  const [explorer, setExplorer] = useState(() => readExplorer(projectId))
  const [savedLocally, setSavedLocally] = useState(true)
  const reducedMotion = useReducedMotion()
  const listRef = useRef<HTMLDivElement>(null)
  const selected = candidates.find(candidate => candidate.id === selectedId) || candidates[Math.min(3, candidates.length - 1)]
  // A new project carries a placeholder candidate id that no real run contains.
  // Left alone it survives into the lab screens, where the run's own lab plan is
  // written for the top-ranked design and so reads as a plan for someone else.
  // Adopt the ranked winner instead, which is what the placeholder stood for.
  useEffect(() => {
    if (!live || !candidates.length) return
    if (!candidates.some(candidate => candidate.id === selectedId)) onSelect(candidates[0].id)
  }, [live, candidates, selectedId, onSelect])
  const comparison = explorer.compared.map(id => candidates.find(candidate => candidate.id === id)).filter((item): item is Candidate => Boolean(item))
  const comparing = comparison.length === 2
  const focused = comparing ? comparison.find(candidate => candidate.id === selected?.id) ?? comparison[0] : selected


  useEffect(() => {
    try {
      localStorage.setItem(`biosensor:candidates:${projectId}`, JSON.stringify(explorer))
      setSavedLocally(true)
    } catch { setSavedLocally(false) }
  }, [explorer, projectId])

  useEffect(() => { if (!comparing && listRef.current) listRef.current.scrollTop = explorer.scrollTop }, [comparing])

  function compareAgainst(currentId: string, otherId: string) {
    if (currentId === otherId || !candidates.some(candidate => candidate.id === otherId)) return
    onSelect(currentId)
    setExplorer(previous => ({ ...previous, compared: [currentId, otherId] }))
  }

  function removeComparison(id: string) {
    const remaining = comparison.find(candidate => candidate.id !== id)
    if (!remaining) return
    onSelect(remaining.id)
    setExplorer(previous => ({ ...previous, compared: [] }))
    requestAnimationFrame(() => document.getElementById(`viewer-${remaining.id}`)?.focus({ preventScroll: true }))
  }

  function selectCandidate(id: string) {
    onSelect(id)
    document.getElementById(`viewer-${id}`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  if (view === 'generation') return <Generation projectId={projectId} onNavigate={onNavigate} onSelect={onSelect} />
  if (!selected) return <section className="candidate-explorer" aria-label="Candidate explorer"><div className="empty-projects"><h2>No analysed candidates yet</h2><p className="muted">{run ? runCounts(run).summary : 'Waiting for results'}</p><button type="button" className="text-action" onClick={() => onNavigate('generation')}>View design progress</button></div></section>

  const countSummary = run ? runCounts(run).summary : `${DEFAULT_DESIGN_COUNT} generated · ${candidates.length} analysed · Demo`

  const sidebar = <aside className={`candidate-sidebar ${comparing ? 'is-collapsed' : ''}`} aria-labelledby="candidates-heading">
    <motion.div key={comparing ? 'rail' : 'list'} className="candidate-sidebar-content"
      initial={{ opacity: 0, x: reducedMotion ? 0 : -6 }} animate={{ opacity: 1, x: 0 }}
      transition={{ duration: reducedMotion ? 0 : .28, ease: [.22, 1, .36, 1] }}>
    {comparing ? <>
      <h2 id="candidates-heading" className="candidate-rail-title">Comparing</h2>
      <div className="candidate-rail">{comparison.map(candidate => <div key={candidate.id} className={`candidate-rail-item ${candidate.id === focused.id ? 'is-active' : ''}`}>
        <button type="button" className="candidate-rail-focus" onClick={() => selectCandidate(candidate.id)} aria-pressed={candidate.id === focused.id} aria-label={`Focus ${candidate.id}`}>
          <MoleculeArt sequence={sequenceFor(selected.id, selected.length, selected.sequence)} size={44} />
          <strong>{candidate.id}</strong>
        </button>
      </div>)}</div>
      <button type="button" className="candidate-rail-all" onClick={() => { onSelect(focused.id); setExplorer(previous => ({ ...previous, compared: [] })) }} aria-label="All candidates"><LayoutGrid size={16} aria-hidden="true" />All {candidates.length}</button>
    </> : <>
      <div className="candidate-list-heading"><h2 id="candidates-heading">Candidates</h2><span className="muted">{countSummary}</span></div>
      <div className="candidate-list" ref={listRef} onScroll={event => { const scrollTop = event.currentTarget.scrollTop; setExplorer(previous => ({ ...previous, scrollTop })) }}>
        {candidates.map(candidate => <div className={`candidate-row ${candidate.id === selected.id ? 'is-active' : ''}`} key={candidate.id}>
          <button type="button" className="candidate-row-select" onClick={() => selectCandidate(candidate.id)} aria-pressed={candidate.id === selected.id} aria-label={`Inspect ${candidate.id}`}>
            <MoleculeArt sequence={sequenceFor(candidate.id, candidate.length, candidate.sequence)} size={48} />
            <span className="candidate-row-copy">
              <strong>{candidate.id}</strong>
              <MiniGauge value={candidate.confidence} label={`${candidate.id} ${metric}`} />
            </span>
            <span className="candidate-row-score">{candidate.confidence ?? '—'}<small>{metric}</small></span>
          </button>
        </div>)}
      </div>
      <p className="candidate-selection-notice" role="status">{!savedLocally ? 'Local save unavailable. Keep this window open.' : ''}</p>
    </>}
    </motion.div>
  </aside>

  return <section className={`candidate-explorer ${comparing ? 'is-comparing' : ''}`} aria-label="Candidate explorer">
    {sidebar}
    <div className="candidate-viewers" aria-label={comparing ? 'Candidate comparison' : 'Design viewer'}>
      <div className="candidate-viewer-grid">
      <AnimatePresence initial={false} mode="popLayout">
      {(comparing ? comparison : [selected]).map(candidate => <motion.div key={candidate.id}
        className="candidate-viewer-slot" layout={reducedMotion ? false : 'position'}
        initial={{ opacity: 0, x: reducedMotion ? 0 : 18 }} animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: reducedMotion ? 0 : -10 }}
        transition={{ duration: reducedMotion ? 0 : .38, ease: [.22, 1, .36, 1], opacity: { duration: reducedMotion ? 0 : .2 }, layout: { duration: reducedMotion ? 0 : .48 } }}>
        <ViewerPresence><CandidatePanel
        candidate={candidate} candidates={candidates} detail={detail.get(candidate.id)}
        metric={metric} source={source} live={live} target={target} comparing={comparing}
        focused={focused.id === candidate.id}
        onSelect={() => { onSelect(candidate.id); onNavigate('setup') }}
        onCompare={otherId => compareAgainst(candidate.id, otherId)}
        onRemove={() => removeComparison(candidate.id)} /></ViewerPresence>
      </motion.div>)}
      </AnimatePresence>
      </div>
    </div>
  </section>
}

/** Departing viewers fade out without retaining focusable controls or duplicate labels. */
function ViewerPresence({ children }: { children: ReactNode }) {
  const present = useIsPresent()
  return <div className="candidate-viewer-presence" inert={!present} aria-hidden={!present || undefined}>{children}</div>
}
