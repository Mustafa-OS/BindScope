import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { ArrowLeft, ArrowRight, Box, Copy, Dna, Download, RotateCcw } from 'lucide-react'
import { api, type RunResult } from '../../api'
import { linkFor } from '../../live'
import { Asset } from '../../components/Asset'
import { StructureView } from '../../components/StructureView'
import { stageIdentityForView } from '../../stageIdentity'
import { buildLabAdaptation, dnaFasta, planText } from './adaptation'
import { CircularSequence } from './CircularSequence'
import { ProteinSequence } from './ProteinSequence'
import { ExperimentSetup as ExperimentSetupView } from './ExperimentSetup'
import { GrowTestPlan } from './GrowTestPlan'
import './preparation.css'

type ExperimentSetup = { objective: string; readout: string; equipment: string; sample: string; batch: string; samplesPerChannel?: number }
type Props = {
  view: 'setup' | 'protocol'; projectId: string; candidateId: string
  setup: ExperimentSetup; onSetup: (patch: Partial<ExperimentSetup>) => void
  onNavigate: (view: string) => void; onStart: () => void; resumable: boolean
  errors: ReactNode; reference: ReactNode
}
type Draft = { screen: 'dna' | 'setup'; stage: number }
const preparationTint = stageIdentityForView('setup')?.tint

function saveDownload(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url; anchor.download = name; anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function LabPreparation(props: Props) {
  return <Preparation key={`${props.projectId}:${props.candidateId}`} {...props} />
}

function Preparation({ view, projectId, candidateId, setup, onSetup, onNavigate, onStart, resumable, errors, reference }: Props) {
  const reducedMotion = useReducedMotion()
  const storageKey = `biosensor-preparation-v1:${projectId}:${candidateId}`
  const [draft, setDraft] = useState<Draft>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || 'null')
      if (saved && ['dna', 'setup'].includes(saved.screen)) return { screen: saved.screen, stage: Number.isInteger(saved.stage) ? Math.max(0, saved.stage) : 0 }
    } catch { /* Start with DNA when a saved draft is unavailable. */ }
    return { screen: 'dna', stage: 0 }
  })
  const [run, setRun] = useState<RunResult | null>(null)
  const [loadError, setLoadError] = useState('')
  const [retry, setRetry] = useState(0)
  const [tab, setTab] = useState<'dna' | 'protein' | 'model'>('dna')
  const [modelReset, setModelReset] = useState(0)
  const sequenceId = useId()
  const [contextTab, setContextTab] = useState<'details' | 'handoff'>('details')
  const contextId = useId()
  const [notice, setNotice] = useState('')
  const [storageError, setStorageError] = useState('')
  const bodyRef = useRef<HTMLDivElement>(null)
  const runId = linkFor(projectId).runId
  useEffect(() => {
    setRun(null); setLoadError('')
    if (!runId) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let attempts = 0
    // The lab plan is written after ranking, so arriving here while the run is
    // still going returns a run with no protocol. Fetching once would strand
    // the screen on the demo preview even after the model's plan lands.
    //
    // A failed fetch has to retry too. The desktop app and the server start
    // together, so the first request can easily land before the server is
    // answering, and giving up there strands the same screen for a different
    // reason. Back off rather than hammering a server that may be down.
    const load = () => api.result(runId).then(result => {
      if (cancelled) return
      attempts = 0
      setLoadError('')
      setRun(result)
      if (result.state !== 'done' && result.state !== 'error') timer = setTimeout(load, 4000)
    }).catch(() => {
      if (cancelled) return
      attempts += 1
      if (attempts >= 5) {
        setLoadError('The selected protein could not be loaded. Reconnect and retry to view its sequence.')
        return
      }
      timer = setTimeout(load, Math.min(8000, 1000 * attempts))
    })
    load()
    return () => { cancelled = true; if (timer) clearTimeout(timer) }
  }, [runId, retry])
  const update = (patch: Partial<Draft>) => {
    const next = { ...draft, ...patch }
    setDraft(next)
    try { localStorage.setItem(storageKey, JSON.stringify(next)); setStorageError('') }
    catch { setStorageError('Progress could not be saved on this device. Keep this window open.') }
  }
  const adaptation = buildLabAdaptation(candidateId, run)
  const waitingForProtein = !!runId && !run
  const { dna, plan } = adaptation
  const structure = run?.candidates?.find(candidate => candidate.design_id === candidateId)?.structure
  const structureUrl = structure ? (structure.url.startsWith('/') ? `${api.base.replace(/\/$/, '')}${structure.url}` : structure.url) : undefined
  const target = run?.identified_target ?? run?.job_spec?.target
  const targetId = !structureUrl ? target?.pdb_id ?? undefined : undefined
  const hasModel = !!(structureUrl || targetId)
  const modelLabel = structureUrl ? `${candidateId} · ${structure?.method} predicted complex` : targetId ? `Target reference · PDB ${targetId}` : `No 3D model available for ${candidateId}`
  const sequence = waitingForProtein ? '' : tab === 'dna' ? dna.sequence : adaptation.proteinSequence
  const gc = dna.sequence.length ? Math.round((dna.sequence.match(/[GC]/g) || []).length / dna.sequence.length * 100) : 0
  const screen = view === 'protocol' ? 'plan' : draft.screen
  useEffect(() => { bodyRef.current?.scrollTo({ top: 0 }) }, [screen])
  const stageIndex = Math.min(draft.stage, plan.stages.length - 1)
  const valid = !!(setup.sample.trim() && setup.batch.trim() && setup.objective.trim())
  const navigateScreen = (next: 'dna' | 'setup' | 'plan') => {
    if (next === 'plan') onNavigate('protocol')
    else { update({ screen: next }); if (view === 'protocol') onNavigate('setup') }
  }
  const exportDna = () => {
    saveDownload(dnaFasta(adaptation), `${candidateId.replace(/[^a-zA-Z0-9_-]/g, '_')}-${dna.source === 'demo' ? 'demo' : 'draft'}-dna.fasta`)
    setNotice('FASTA downloaded. No order has been placed.')
  }
  const copySequence = async () => {
    try { await navigator.clipboard.writeText(sequence); setNotice('Sequence copied.') }
    catch { setNotice('Copy unavailable. Select the sequence text or export the FASTA file.') }
  }

  return <section className="lab-page preparation-page"><div ref={bodyRef} className="lab-body">
    <nav className="preparation-progress" aria-label="Lab preparation">
      {[['dna', 'Review DNA'], ['setup', 'Experiment setup'], ['plan', 'Grow & test']].map(([id, title], index) => <div key={id}>
        <button type="button" aria-current={screen === id ? 'step' : undefined} onClick={() => navigateScreen(id as 'dna' | 'setup' | 'plan')} disabled={id === 'plan' && !valid}>
          <span>{index + 1}</span>{title}
        </button>
      </div>)}
    </nav>
    <header className="lab-title lab-title-row preparation-heading">
      <div><h1>{screen === 'dna' ? 'Review DNA sequence' : screen === 'setup' ? 'Set up your experiment' : 'From DNA to tested protein'}</h1>
      </div>
    </header>

    {screen === 'dna' && <div className="preparation-dna-grid">
      <div className="preparation-sequence-card">
        <div className="preparation-sequence-toolbar">
          <div className="lab-tabs" role="tablist" aria-label="Sequence and model views">{(['dna', 'protein', 'model'] as const).map(value => <button key={value} type="button" id={`${sequenceId}-${value}`} role="tab" aria-selected={tab === value} aria-controls={`${sequenceId}-panel`} tabIndex={tab === value ? 0 : -1} className={tab === value ? 'active' : ''} onClick={() => { setTab(value); setNotice('') }} onKeyDown={event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
            event.preventDefault()
            const views = ['dna', 'protein', 'model'] as const
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? 2 : (views.indexOf(tab) + (event.key === 'ArrowRight' ? 1 : 2)) % views.length
            setTab(views[next]); setNotice('')
            document.getElementById(`${sequenceId}-${views[next]}`)?.focus()
          }}>{value === 'dna' ? 'DNA sequence' : value === 'protein' ? 'Protein sequence' : <><Box size={14} aria-hidden="true" />3D model</>}</button>)}</div>
          <div className="preparation-export-actions">{tab === 'model'
            ? hasModel && <button type="button" className="button-secondary" onClick={() => setModelReset(value => value + 1)}><RotateCcw size={14} aria-hidden="true" />Reset model</button>
            : <><button type="button" className="button-secondary" onClick={exportDna} disabled={waitingForProtein || !dna.exportable}><Download size={14} />Export DNA (.fasta)</button><button type="button" className="icon-button" onClick={() => void copySequence()} disabled={!sequence} aria-label="Copy sequence" title="Copy sequence"><Copy size={15} /></button></>}</div>
        </div>
        {notice && <p className="preparation-notice" role="status">{notice}</p>}
        <div className={`preparation-sequence-panel ${tab === 'protein' ? 'is-protein' : tab === 'model' ? 'is-model' : ''}`} id={`${sequenceId}-panel`} role="tabpanel" aria-labelledby={`${sequenceId}-${tab}`}>
          <motion.div key={tab} className="preparation-view-content" initial={reducedMotion ? false : { opacity: .65, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reducedMotion ? 0 : .24, ease: [.22, 1, .36, 1] }}>
          {tab === 'model' ? <div className="preparation-structure-view">
            {hasModel ? <><div className="preparation-structure-canvas"><StructureView url={structureUrl} format={structure?.format} pdbId={targetId} label={modelLabel} resetKey={modelReset} /></div><div className="preparation-structure-note"><span>{modelLabel}{!structureUrl && ' · candidate structure unavailable'}</span></div></>
              : <div className="preparation-sequence-empty"><Box size={30} aria-hidden="true" /><strong>{waitingForProtein ? 'Loading the selected protein…' : modelLabel}</strong><p>{loadError || (waitingForProtein ? 'Checking for returned structure coordinates.' : run ? 'This result does not include a predicted structure file.' : 'This example has no predicted structure file.')}</p>{loadError && <button className="button-secondary" onClick={() => setRetry(value => value + 1)}>Retry loading model</button>}</div>}
          </div> : sequence ? tab === 'dna'
            ? <CircularSequence key={`${candidateId}:${dna.sequence}`} sequence={dna.sequence} proteinSequence={adaptation.proteinSequence} candidateId={candidateId} />
            : <ProteinSequence key={`${candidateId}:${sequence}`} sequence={sequence} dnaSequence={dna.sequence} candidateId={candidateId} />
            : <div className="preparation-sequence-empty"><Dna size={28} /><p>{loadError || (waitingForProtein ? 'Loading the selected protein…' : 'No valid sequence is available for this protein.')}</p>{loadError && <button className="button-secondary" onClick={() => setRetry(value => value + 1)}>Retry loading sequence</button>}</div>}
          </motion.div>
        </div>
      </div>
      <section className="preparation-context" aria-label="Sequence context">
        <div className="preparation-context-tabs" role="tablist" aria-label="Sequence context">
          {(['details', 'handoff'] as const).map(value => <button key={value} type="button" id={`${contextId}-${value}`} role="tab" aria-selected={contextTab === value} aria-controls={`${contextId}-panel`} tabIndex={contextTab === value ? 0 : -1} onClick={() => setContextTab(value)} onKeyDown={event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
            event.preventDefault()
            const next = event.key === 'Home' ? 'details' : event.key === 'End' ? 'handoff' : contextTab === 'details' ? 'handoff' : 'details'
            setContextTab(next)
            document.getElementById(`${contextId}-${next}`)?.focus()
          }}>{value === 'details' ? 'Sequence details' : 'Synthesis handoff'}</button>)}
        </div>
        <div className="preparation-context-panel" id={`${contextId}-panel`} role="tabpanel" aria-labelledby={`${contextId}-${contextTab}`} tabIndex={0}>
          <motion.div key={contextTab} className="preparation-context-content" initial={reducedMotion ? false : { opacity: .65, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reducedMotion ? 0 : .24, ease: [.22, 1, .36, 1] }}>
          {contextTab === 'details' ? <>
            <div className="preparation-sequence-overview">
              <div className="preparation-protein"><Asset kind="helix" tone={preparationTint} size={56} /><div><span className="lab-eyebrow">Selected protein</span><h2>{candidateId}</h2><p>{adaptation.targetName}</p></div></div>
              <dl className="preparation-specs"><div><dt>DNA length</dt><dd>{waitingForProtein ? '—' : dna.sequence.length || '—'} <small>bp</small></dd></div><div><dt>Protein length</dt><dd>{waitingForProtein ? '—' : adaptation.proteinSequence.length || '—'} <small>aa</small></dd></div><div><dt>GC content</dt><dd>{waitingForProtein || !dna.sequence ? '—' : `${gc}%`}</dd></div></dl>
            </div>
            <div className="preparation-provenance"><div className="preparation-context-section"><h3>Sequence provenance</h3><p>{waitingForProtein ? 'Loading sequence' : dna.source === 'demo' ? 'Saved demo sequence · not a verified candidate gene.' : dna.source === 'reverse-translation' ? 'Reverse-translated from the selected protein · not codon-optimised.' : 'Protein sequence unavailable.'}</p></div><div className="preparation-context-section"><h3>Fragment</h3><p>Linear coding DNA · no vector or tags.</p></div></div>
          </> : <div className="preparation-context-section preparation-handoff"><dl className="preparation-handoff-facts"><div><dt>File format</dt><dd>FASTA</dd></div><div><dt>Contents</dt><dd>Linear coding DNA</dd></div><div><dt>Construct status</dt><dd>{waitingForProtein ? 'Loading sequence' : !dna.exportable ? 'Unavailable' : dna.source === 'demo' ? 'Illustrative demo · not synthesis-ready' : 'Draft · not synthesis-ready'}</dd></div></dl><a className="preparation-source" href="https://www.idtdna.com/pages/tools/codon-optimization-tool" target="_blank" rel="noreferrer">Sequence preparation reference <ArrowRight size={14} /></a></div>}
          </motion.div>
        </div>
      </section>
    </div>}

    {screen === 'setup' && <ExperimentSetupView candidateId={candidateId} adaptation={adaptation} setup={setup} onSetup={onSetup} reference={reference} loading={waitingForProtein} />}

    {screen === 'plan' && <GrowTestPlan candidateId={candidateId} adaptation={adaptation} setup={setup} stageIndex={stageIndex} onStage={index => update({ stage: index })} onExport={() => saveDownload(planText(adaptation), `${candidateId.replace(/[^a-zA-Z0-9_-]/g, '_')}-lab-plan.txt`)} />}
    {errors}{storageError && <p role="alert" className="lab-error">{storageError}</p>}
  </div><footer className="lab-footer"><button type="button" className="text-action lab-action" onClick={() => screen === 'dna' ? onNavigate('candidates') : navigateScreen(screen === 'plan' ? 'setup' : 'dna')}><ArrowLeft size={17} />{screen === 'dna' ? 'Back to candidates' : screen === 'setup' ? 'Review DNA' : 'Edit setup'}</button><div className="lab-footer-end"><button className="button-primary" type="button" disabled={screen !== 'dna' && !valid} onClick={() => screen === 'dna' ? navigateScreen('setup') : screen === 'setup' ? navigateScreen('plan') : resumable ? onNavigate('runner') : onStart()}>{screen === 'dna' ? 'Continue to setup' : screen === 'setup' ? 'View lab plan' : resumable ? 'Resume test demo' : 'Start test demo'}<ArrowRight size={17} /></button></div></footer></section>
}
