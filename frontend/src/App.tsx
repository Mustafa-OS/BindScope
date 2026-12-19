import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { ArrowLeft, Check, Plus } from 'lucide-react'
import { Asset, DesignIcon, projectIcons, type ProjectIconKind } from './components/Asset'
import { StageTransition } from './components/StageTransition'
import { StageTimeline } from './components/StageTimeline'
import { PromptOverlay } from './components/PromptOverlay'
import { ProjectSearch } from './components/ProjectSearch'
import { AssistantNotch } from './components/AssistantNotch'
import type { LabAssistantContext } from './components/assistantContext'
import { ProjectIcon } from './components/ProjectIcon'
import { api } from './api'
import { useRun, seedRealRun } from './live'
import { DefineProject, Identify, Projects } from './pages/Projects'
import { Candidates } from './pages/Candidates'
import { LabFlow } from './pages/LabFlow'
import { loadProjects, REAL_RUNS, stages, type Project, type View, projectsKey, sweepStaleStorage } from './model'

interface Route { view: View; projectId: string; direction: number; editingDefinition: boolean }
const viewOrder: View[] = ['projects', 'define', 'identify', 'generation', 'candidates', 'compare', 'setup', 'protocol', 'runner', 'results', 'history']
function nextRoute(view: View, projectId: string, previous?: Route, editingDefinition = false): Route {
  if (previous?.view === view && previous.projectId === projectId && previous.editingDefinition === editingDefinition) return previous
  return { view, projectId, editingDefinition, direction: previous && viewOrder.indexOf(view) < viewOrder.indexOf(previous.view) ? -1 : 1 }
}
function readRoute(previous?: Route): Route {
  const [view, id, mode] = window.location.hash.slice(1).split('/')
  return nextRoute(view && view in stages ? view as View : 'projects', id || 'protein', previous, view === 'define' && mode === 'edit')
}

export default function App() {
  // Connect each seeded project to its measured run before first render.
  useState(() => {
    sweepStaleStorage()
    Object.entries(REAL_RUNS).forEach(([id, runId]) => seedRealRun(id, runId))
    return null
  })
  const [projects, setProjects] = useState(loadProjects)
  const [route, setRoute] = useState<Route>(readRoute)
  const [search, setSearch] = useState('')
  const [overlay, setOverlay] = useState<'assistant' | null>(null)
  const [assistantContext, setAssistantContext] = useState<LabAssistantContext | null>(null)
  const [profileOpen, setProfileOpen] = useState(false)
  const [railExpanded, setRailExpanded] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [health, setHealth] = useState<Awaited<ReturnType<typeof api.health>> | null>(null)
  const liveRun = useRun(route.projectId)
  const pageRef = useRef<HTMLDivElement>(null)
  const railRef = useRef<HTMLElement>(null)
  const current = projects.find(p => p.id === route.projectId) || projects[0]
  const isHome = route.view === 'projects'
  const isDefine = route.view === 'define'
  const isNewProject = isDefine && !route.editingDefinition

  useEffect(() => { pageRef.current?.scrollTo({ top: 0 }) }, [route.view, route.projectId])
  useEffect(() => {
    const desktopPointer = window.matchMedia('(min-width: 601px) and (hover: hover) and (pointer: fine)')
    const approachRail = (event: PointerEvent) => {
      if (!desktopPointer.matches || event.pointerType === 'touch') return
      const rail = railRef.current?.getBoundingClientRect()
      if (rail) setRailExpanded(event.clientX <= rail.right + 20 && event.clientY >= rail.top && event.clientY <= rail.bottom)
    }
    const collapseRail = () => setRailExpanded(false)
    const leaveWindow = (event: PointerEvent) => { if (!event.relatedTarget) collapseRail() }
    window.addEventListener('pointermove', approachRail)
    window.addEventListener('pointerout', leaveWindow)
    window.addEventListener('blur', collapseRail)
    desktopPointer.addEventListener('change', collapseRail)
    return () => {
      window.removeEventListener('pointermove', approachRail)
      window.removeEventListener('pointerout', leaveWindow)
      window.removeEventListener('blur', collapseRail)
      desktopPointer.removeEventListener('change', collapseRail)
    }
  }, [])
  // Say what is actually connected rather than asserting a demo.
  useEffect(() => { api.health().then(setHealth).catch(() => setHealth(null)) }, [])

  useEffect(() => {
    const change = () => { setRoute(previous => readRoute(previous)); setOverlay(null) }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  useEffect(() => {
    try { localStorage.setItem(projectsKey(), JSON.stringify(projects)); setSaveError(false) } catch { setSaveError(true) }
  }, [projects])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileOpen(false)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const navigate = useCallback((view: string, projectId?: string, editingDefinition = false) => {
    if (!(view in stages)) return
    const targetId = projectId || current.id
    window.location.hash = `${view}/${targetId}${editingDefinition ? '/edit' : ''}`
    setRoute(previous => nextRoute(view as View, targetId, previous, editingDefinition))
    setSearch(''); setOverlay(null)
    if (view !== 'projects' && view !== 'define' && view !== 'compare' && view !== 'history') setProjects(ps => ps.map(p => p.id === targetId ? { ...p, view: view as View } : p))
  }, [current.id])
  function openProject(id: string) { const p = projects.find(item => item.id === id); if (p) navigate(p.view, id) }
  function createProject(brief: string, asset: ProjectIconKind) {
    const id = crypto.randomUUID()
    const name = brief.replace(/^i (want|would like) to (detect|test|explore)\s+/i, '').replace(/[.!?]$/, '')
    const project: Project = { id, name: name.charAt(0).toUpperCase() + name.slice(1, 55), brief, asset, description: brief, detail: 'A new sensing study, ready to explore.', view: 'identify', candidate: 'C-07', sampleContext: '' }
    setProjects(ps => [...ps, project]); navigate('identify', id)
  }
  function selectCandidate(id: string) { setProjects(ps => ps.map(p => p.id === current.id ? { ...p, candidate: id } : p)) }
  function updateBrief(brief: string, asset: ProjectIconKind) {
    setProjects(ps => ps.map(p => p.id === current.id ? { ...p, brief, asset, description: brief } : p))
    navigate('identify')
  }
  const candidateView = route.view === 'generation' || route.view === 'candidates' || route.view === 'compare'
  const labView = route.view === 'setup' || route.view === 'protocol' || route.view === 'runner' || route.view === 'results' || route.view === 'history'

  return <MotionConfig reducedMotion="user" transition={{ duration: .32, ease: [.22, 1, .36, 1] }}>
    <div className={`app-shell ${railExpanded ? 'rail-expanded' : ''}`}>
      <aside ref={railRef} className="project-rail" aria-label="Project navigation">
        <button className={`home-button ${isHome ? 'is-active' : ''}`} aria-label="All projects" aria-current={isHome ? 'page' : undefined} title="All projects" onClick={() => navigate('projects')}><span className="rail-action-icon"><DesignIcon name="home" /></span><span className="rail-label">All projects</span></button>
        <ProjectSearch projects={projects} value={search} onChange={setSearch} onSelect={openProject} showResults={!isHome} />
        <div className="rail-divider" />
        <div className="rail-projects">{projects.slice(0, 5).map(p => <button key={p.id} aria-label={`Open ${p.name}`} aria-current={!isHome && !isDefine && current.id === p.id ? 'page' : undefined} title={`${p.name} · ${stages[p.view][0]}, stage ${stages[p.view][1]} of 7`} className={`rail-project ${!isHome && !isDefine && current.id === p.id ? 'selected' : ''}`} onClick={() => openProject(p.id)}><ProjectIcon project={p} size={44} /><span className="rail-label rail-project-summary"><strong>{p.name}</strong><small>{stages[p.view][0]} · Step {stages[p.view][1]} of 7</small></span></button>)}
          <button className="rail-new" title="New project" aria-label="New project" onClick={() => navigate('define')}><span className="rail-action-icon"><Plus size={22} /></span><span className="rail-label">New project</span></button>
        </div>
        <button className="profile-button" title="Workspace information" aria-label="Workspace information" aria-expanded={profileOpen} onClick={() => setProfileOpen(v => !v)}>SK</button>
      </aside>
      <main className={`workspace ${isHome ? 'home-workspace' : ''}`}>
        <AssistantNotch open={overlay === 'assistant'} onOpen={() => setOverlay('assistant')} />
        {!isHome && <header className={`workspace-header ${isDefine ? 'define-header' : ''}`}>
          {!isNewProject ? <button className="project-heading" onClick={() => navigate('projects')} title="Back to projects"><Asset kind={current.asset} size={38} /><span>{current.name}</span></button> : <button className="icon-button back-to-projects" aria-label="Back to projects" onClick={() => navigate('projects')}><ArrowLeft size={18} /></button>}
          <div className="header-right">{saveError && <span className="demo-warning" role="alert">Saving is unavailable. Keep this window open to retain your changes.</span>}<StageTimeline view={route.view} projectName={isNewProject ? 'New project' : current.name} isNewProject={isNewProject} onNavigate={view => navigate(view, current.id, view === 'define')} /></div>
        </header>}
        <div ref={pageRef} className={`page-scroll ${candidateView && route.view !== 'generation' ? 'candidate-scroll' : ''} ${labView ? 'lab-scroll' : ''}`}>
          <div className="route-stack"><AnimatePresence mode="sync" initial={false} custom={route.direction}><StageTransition key={`${stages[route.view][1]}/${current.id}/${route.editingDefinition}`}>
            {isHome && <Projects projects={projects} search={search} onOpen={openProject} onNew={() => navigate('define')} />}
            {isDefine && <DefineProject project={route.editingDefinition ? current : undefined} defaultAsset={projectIcons[projects.length % projectIcons.length].kind} onCreate={route.editingDefinition ? updateBrief : createProject} />}
            {route.view === 'identify' && <Identify project={current} onProceed={() => { if (health) void liveRun.start().finally(() => navigate('generation')); else navigate('generation') }} />}
            {candidateView && <Candidates view={route.view as 'generation' | 'candidates' | 'compare'} projectId={current.id} selectedId={current.candidate} onSelect={selectCandidate} onNavigate={navigate} />}
            {labView && <LabFlow view={route.view as 'setup' | 'protocol' | 'runner' | 'results' | 'history'} projectId={current.id} candidateId={current.candidate} onNavigate={navigate} onSelectCandidate={selectCandidate} onAssistantContextChange={setAssistantContext} />}
          </StageTransition></AnimatePresence></div>
        </div>
      </main>
      <AnimatePresence>{profileOpen && <motion.div className="profile-popover" initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}><strong>Biosensor Studio</strong><p>A space for your next discovery.</p><div><Check size={15} />{health ? 'Connected to the design pipeline' : 'Saved on this device'}</div><button className="text-action" onClick={() => setProfileOpen(false)}>Back to workspace<DesignIcon name="arrow" /></button></motion.div>}</AnimatePresence>
      <AnimatePresence>{overlay && <PromptOverlay key={overlay} context={route.view === 'runner' ? assistantContext : null} onClose={() => setOverlay(null)} />}</AnimatePresence>
    </div>
  </MotionConfig>
}
