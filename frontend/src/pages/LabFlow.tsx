import { cloneElement, useEffect, useId, useRef, useState } from 'react'
import type { ChangeEvent, ReactElement, ReactNode, SetStateAction } from 'react'
import { useIsPresent } from 'motion/react'
import { ArrowLeft, ArrowRight, Check, CircleAlert, Download, FileText, FlaskConical, Pause, Play, Plus, Upload } from 'lucide-react'
import type { LabAssistantContext } from '../components/assistantContext'
import { LabPreparation } from './lab/LabPreparation'
import { TrialSummary, type TrialSummaryItem } from './lab/TrialSummary'
import { NewTrialDesign } from './lab/NewTrialDesign'
import { useCandidates } from './candidateData'
import { ResponseLadder, Runway, SensorStrip, StepTimer } from './lab/Bench'
import { useBenchPlan } from '../live'
import { analyse, buildPlan, channelForStep, channels, demoReading, formatRatio, formatSignal, formatSigned, readoutProfile, sampleValues, verdict, type Analysis } from './lab/protocol'
import './lab.css'

export type LabView = 'setup' | 'protocol' | 'runner' | 'results' | 'history'
type Props = { view: LabView; onNavigate: (view: string) => void; candidateId: string; projectId: string; onSelectCandidate: (id: string) => void; onAssistantContextChange: (context: LabAssistantContext | null) => void }
type Attachment = { id: string; name: string; size: number }
type Setup = { objective: string; readout: string; equipment: string; sample: string; batch: string; samplesPerChannel?: number; ready: boolean[]; reference?: Attachment }
type Reading = { value: string; unit: string; note: string; samples?: number[]; sampleEntries?: string[]; file?: Attachment }
type Run = { id: string; number: number; round?: number; candidate: string; setup: Setup; step: number; complete: number[]; readings: Record<number, Reading>; status: 'running' | 'paused' | 'complete'; created: string }
type DesignRound = { number: number; parent: number; candidate: string; objective: string; created: string; status: 'Preview started' | 'Trial started'; setup?: Setup; parentGeneration?: unknown; parentCandidates?: unknown }
type TrialDraft = { parent: number; candidate?: string; setup: Setup }
type LabState = { rounds: DesignRound[]; setupCandidate: string; selectedResult: string | null; setup: Setup; run: Run | null; previousRuns: Run[]; objective: string; designRounds: number; draft: boolean; iteration: 'design' | 'repeat'; trialDraft: TrialDraft | null }
const steps = ['Confirm setup', 'Record baseline', 'Target response', 'Interferent response', 'Controls', 'Review data']
const emptyReading = (unit = 'a.u.'): Reading => ({ value: '', unit, note: '' })
const freshSetup = (candidate: string): Setup => ({ objective: 'Target response vs interferents', readout: 'Optical signal', equipment: 'Shared lab reader', sample: `S-${candidate.replace('C-', '')}-A`, batch: 'B-001', samplesPerChannel: 5, ready: [false, false, false] })
const freshState = (candidate: string): LabState => ({ rounds: [], setupCandidate: candidate, selectedResult: null, setup: freshSetup(candidate), run: null, previousRuns: [], objective: 'Explore candidates with lower response to related proteins while preserving the target response.', designRounds: 1, draft: false, iteration: 'design', trialDraft: null })
const labKey = (project: string) => `biosensor-lab-v1:${project}`
const runLabel = (run: Run) => `Lab run ${String(run.number).padStart(2, '0')}`

function readState(project: string, candidate: string): LabState {
  try {
    const value = JSON.parse(localStorage.getItem(labKey(project)) || 'null')
    if (value?.setup && Array.isArray(value.setup.ready) && Array.isArray(value.previousRuns)) {
      const restored = { ...freshState(candidate), ...value }
      // The saved draft pins the candidate it was created for. A project that
      // has since produced real designs would otherwise stay on the fixture id
      // it started with, and the Prepare screen would report that no plan
      // exists for it - when the plan was written for the ranked design. Keep
      // the run history, refresh the setup, and only while nothing is mid-run.
      if (restored.setupCandidate !== candidate && !restored.run) {
        return { ...restored, setupCandidate: candidate, setup: freshSetup(candidate) }
      }
      return restored
    }
  } catch { /* A damaged or inaccessible local draft starts a new draft. */ }
  return freshState(candidate)
}

async function attachmentStore() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('biosensor-local-files', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('files')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function saveFile(file: File): Promise<Attachment> {
  const database = await attachmentStore()
  const id = crypto.randomUUID()
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction('files', 'readwrite')
    transaction.objectStore('files').put(file, id)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
  })
  database.close()
  return { id, name: file.name, size: file.size }
}

function download(content: Blob, filename: string) {
  const href = URL.createObjectURL(content)
  const link = document.createElement('a')
  link.href = href
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(href), 1000)
}

async function downloadFile(file: Attachment) {
  const database = await attachmentStore()
  const blob = await new Promise<Blob>((resolve, reject) => {
    const request = database.transaction('files').objectStore('files').get(file.id)
    request.onsuccess = () => request.result ? resolve(request.result) : reject(new Error('The attachment is no longer stored on this device.'))
    request.onerror = () => reject(request.error)
  })
  database.close()
  download(blob, file.name)
}

/** One primary action per screen (ink pill, right). Everything else is a quiet text action. */
function Action({ children, onClick, back, disabled, primary = false }: { children: ReactNode; onClick: () => void; back?: boolean; disabled?: boolean; primary?: boolean }) {
  return <button type="button" className={primary ? 'button-primary' : 'text-action lab-action'} onClick={onClick} disabled={disabled}>{back && <ArrowLeft size={17} aria-hidden="true" />}{children}{!back && <ArrowRight size={17} aria-hidden="true" />}</button>
}

function Field({ label, children }: { label: string; children: ReactElement<{ id?: string }> }) {
  const id = useId()
  return <div className="lab-field"><label htmlFor={id}>{label}</label>{cloneElement(children, { id })}</div>
}

function Metric({ label, value, formula, pending }: { label: string; value: string | null; formula: string; pending: string }) {
  return <div className={`lab-metric ${value === null ? 'is-pending' : ''}`}><dt>{label}</dt><dd>{value ?? '—'}</dd><small>{value === null ? pending : formula}</small></div>
}

/** What the readings already say, updated the moment each one is recorded. */
function LiveFacts({ analysis }: { analysis: Analysis }) {
  const facts = [
    analysis.signalToBlank !== null && <>Target is <strong>{formatRatio(analysis.signalToBlank)}</strong> the blank</>,
    analysis.selectivity !== null && <>Target over interferent <strong>{formatRatio(analysis.selectivity)}</strong></>,
    analysis.selectivity === null && analysis.comparable && analysis.netInterferent! <= 0 && <>Interferent stayed at the blank</>,
    analysis.nonSpecific !== null && <>Reference surface <strong>{formatSigned(analysis.nonSpecific)} {analysis.unit}</strong> vs blank</>,
  ].filter(Boolean)
  return <div className="lab-live-facts" aria-live="polite">{facts.length ? <ul>{facts.map((fact, index) => <li key={index}>{fact}</li>)}</ul> : <p className="muted">Comparisons appear here as soon as two channels are recorded.</p>}</div>
}

export function LabFlow(props: Props) { return <LabFlowProject key={props.projectId} {...props} /> }

function LabFlowProject({ view, onNavigate, candidateId, projectId, onSelectCandidate, onAssistantContextChange }: Props) {
  // The six bench steps for this project's run, when it has one. They name
  // the real target and interferents; buildPlan() cannot, because it has no
  // access to the run. Null until it arrives, so nothing waits on the network.

  const candidateData = useCandidates(projectId)
  // A new project starts on C-07, which is a fixture id and exists in no real
  // run. Jumping straight from the design stage to Prepare then showed C-07 and
  // "no model plan for this candidate", because the plan is written for the
  // design that was actually ranked. Fall back to the run's best candidate -
  // the list is ranked, so that is the first one - until the user picks another.
  const liveIds = candidateData.candidates.map(c => c.id)
  const effectiveCandidate = liveIds.includes(candidateId) || !liveIds.length
    ? candidateId : liveIds[0]
  // The candidates arrive after the first render, so the fallback above cannot
  // run at init - and a project created from the chat still carries the fixture
  // id C-07. Once the real ids are known, adopt the ranked one and persist it,
  // so Prepare and the bench session work without an extra click.
  useEffect(() => {
    if (liveIds.length && !liveIds.includes(candidateId)) onSelectCandidate(liveIds[0])
  }, [liveIds.join(','), candidateId, onSelectCandidate])
  const [state, setReactState] = useState<LabState>(() => readState(projectId, effectiveCandidate))
  const [saveError, setSaveError] = useState('')
  const [error, setError] = useState('')
  const [showNewTrial, setShowNewTrial] = useState(false)
  const [inspectedRound, setInspectedRound] = useState<DesignRound | null>(null)
  const [resultsTab, setResultsTab] = useState<'summary' | 'raw'>('summary')
  const [busyFile, setBusyFile] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const referenceRef = useRef<HTMLInputElement>(null)

  const latestState = useRef(state)
  const isPresent = useIsPresent()
  const wasPresent = useRef(isPresent)
  useEffect(() => {
    // A quick return can revive an exiting screen before it unmounts. Pick up
    // the run selected on the intervening screen instead of its stale copy.
    if (isPresent && !wasPresent.current) {
      const saved = readState(projectId, effectiveCandidate)
      latestState.current = saved
      setReactState(saved)
    }
    wasPresent.current = isPresent
  }, [isPresent, projectId, candidateId])
  const setState = (update: SetStateAction<LabState>) => {
    const next = typeof update === 'function' ? update(latestState.current) : update
    latestState.current = next
    try { localStorage.setItem(labKey(projectId), JSON.stringify(next)); setSaveError('') }
    catch { setSaveError('Local storage is full or unavailable. Keep this window open to retain your changes.') }
    setReactState(next)
  }
  useEffect(() => {
    if (view === 'setup' && latestState.current.setupCandidate !== effectiveCandidate) setState(previous => ({ ...previous, setupCandidate: effectiveCandidate, setup: { ...previous.setup, sample: freshSetup(effectiveCandidate).sample, ready: [false, false, false] } }))
  }, [candidateId, view])
  useEffect(() => { setError('') }, [view])

  const setup = state.setup
  const runPlan = useBenchPlan(projectId, setup.readout, setup.equipment)
  const run = state.run
  const step = run?.step || 0
  const assistantReadout = view === 'runner' ? run?.setup.readout : undefined
  const assistantEquipment = run?.setup.equipment
  useEffect(() => {
    const guidance = assistantReadout !== undefined && assistantEquipment !== undefined
      ? (runPlan ?? buildPlan(assistantReadout, assistantEquipment))[step]
      : undefined
    onAssistantContextChange(guidance ? { heading: guidance.heading, why: guidance.why, watch: guidance.watch } : null)
    // Outgoing pages remain mounted during the route transition. Let the new
    // page report its context so an old page cannot clear the next step's help.
  }, [assistantReadout, assistantEquipment, step, onAssistantContextChange])
  const runUnit = readoutProfile(run?.setup.readout || setup.readout).unit
  const reading = run?.readings[step] || emptyReading(runUnit)
  const sampleCount = run?.setup.samplesPerChannel ?? 1
  const sampleEntries = Array.from({ length: sampleCount }, (_, index) => reading.sampleEntries?.[index] ?? (reading.samples?.[index] === undefined ? '' : String(reading.samples[index])))
  const paused = run?.status === 'paused'
  const completed = run?.status === 'complete'
  const setupValid = setup.objective.trim() && setup.sample.trim() && setup.batch.trim()
  const editSetup = (patch: Partial<Setup>) => setState(previous => ({ ...previous, setup: { ...previous.setup, ...patch } }))
  const editReading = (patch: Partial<Reading>) => setState(previous => previous.run ? ({ ...previous, run: { ...previous.run, readings: { ...previous.run.readings, [previous.run.step]: { ...(previous.run.readings[previous.run.step] || emptyReading(readoutProfile(previous.run.setup.readout).unit)), ...patch } } } }) : previous)
  const editSample = (index: number, value: string) => {
    const entries = sampleEntries.map((entry, position) => position === index ? value : entry)
    const samples = entries.filter(entry => entry.trim() && Number.isFinite(Number(entry))).map(Number)
    editReading({ sampleEntries: entries, samples, value: samples.length ? String(samples.reduce((sum, sample) => sum + sample, 0) / samples.length) : '' })
  }
  const validReading = (item?: Reading) => !!item && (sampleCount === 1
    ? item.value.trim() !== '' && Number.isFinite(Number(item.value))
    : sampleValues(item).length === sampleCount && (!item.sampleEntries || item.sampleEntries.every(entry => entry.trim() !== '' && Number.isFinite(Number(entry)))))
  const setStep = (next: number) => { setError(''); setState(previous => previous.run ? ({ ...previous, run: { ...previous.run, step: next } }) : previous) }
  const startRun = () => {
    if (!setupValid) { setError('Add a sample ID, batch and experiment objective first.'); onNavigate('setup'); return }
    setState(previous => ({ ...previous, previousRuns: previous.run ? [...previous.previousRuns, previous.run] : previous.previousRuns, run: { id: crypto.randomUUID(), number: Math.max(0, ...previous.previousRuns.map(item => item.number), previous.run?.number ?? 0) + 1, round: previous.designRounds, candidate: candidateId, setup: { ...structuredClone(previous.setup), samplesPerChannel: previous.setup.samplesPerChannel ?? 5 }, step: 0, complete: [], readings: {}, status: 'running', created: new Date().toISOString() } }))
    setState(previous => ({ ...previous, selectedResult: null }))
    onNavigate('runner')
  }
  const nextStep = () => {
    if (!run || paused || completed) return
    if (step > 0 && step < 5 && !validReading(reading)) { setError(sampleCount === 1 ? 'Enter a numerical signal before continuing.' : `Enter a numerical signal for all ${sampleCount} samples before continuing.`); return }
    if (step === 5 && [1, 2, 3, 4].some(index => !validReading(run.readings[index]))) { setError('Record all baseline, target, interferent and control samples before finishing.'); return }
    setError('')
    setState(previous => previous.run ? ({ ...previous, run: { ...previous.run, complete: [...new Set([...previous.run.complete, step])], step: Math.min(5, step + 1), status: step === 5 ? 'complete' : 'running' } }) : previous)
    if (step === 5) { setState(previous => ({ ...previous, selectedResult: null })); onNavigate('results') }
  }
  const storeAttachment = async (file: File, reference: boolean) => {
    const capturedRunId = run?.id
    const capturedStep = step
    setBusyFile(true); setError('')
    try {
      const attachment = await saveFile(file)
      if (reference) editSetup({ reference: attachment })
      else setState(previous => {
        const applyFile = (item: Run): Run => item.id === capturedRunId ? { ...item, readings: { ...item.readings, [capturedStep]: { ...(item.readings[capturedStep] || emptyReading(readoutProfile(item.setup.readout).unit)), file: attachment } } } : item
        return { ...previous, run: previous.run ? applyFile(previous.run) : null, previousRuns: previous.previousRuns.map(applyFile) }
      })
    }
    catch { setError('The file could not be saved locally. Please try again.') }
    finally { setBusyFile(false) }
  }
  const attach = async (event: ChangeEvent<HTMLInputElement>, reference: boolean) => {
    const file = event.target.files?.[0]
    if (file) await storeAttachment(file, reference)
    event.target.value = ''
  }
  const openFile = (file?: Attachment) => {
    if (!file) { download(new Blob(['Biosensor Studio — demonstration protocol\n\nThis file is an interface fixture, not a laboratory procedure.\n\n1. Confirm setup\n2. Record baseline\n3. Record target response\n4. Record interferent response\n5. Record controls\n6. Review data\n\nUse an approved, sourced laboratory protocol before real experimental work.'], { type: 'text/plain' }), 'demo_reference_protocol.txt'); return }
    void downloadFile(file).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not retrieve this attachment.'))
  }
  const fileInputs = <><input ref={fileRef} className="lab-file-input" type="file" onChange={event => void attach(event, false)} aria-label="Upload raw data" /><input ref={referenceRef} className="lab-file-input" type="file" accept=".pdf,.txt,.md,.doc,.docx" onChange={event => void attach(event, true)} aria-label="Upload reference protocol" /></>
  const errors = <>{saveError && <p className="lab-error" role="alert">{saveError}</p>}{error && <p className="lab-error" role="alert">{error}</p>}</>

  if (view === 'setup' || view === 'protocol') return <>
    <LabPreparation view={view} projectId={projectId} candidateId={candidateId} setup={setup}
      onSetup={editSetup} onNavigate={onNavigate} onStart={startRun}
      resumable={!!run && run.status !== 'complete' && run.candidate === candidateId}
      errors={errors}
      reference={<div className="lab-field"><span>Reference protocol (optional)</span><div className="lab-reference"><FileText size={18} aria-hidden="true" />{setup.reference && <button type="button" className="lab-file-chip" onClick={() => openFile(setup.reference)}>{setup.reference.name}</button>}<button type="button" className="lab-underlined" onClick={() => referenceRef.current?.click()} disabled={busyFile}>{setup.reference ? 'Replace reference' : 'Attach a reference protocol'}</button></div></div>}
    />{fileInputs}
  </>

  if (view === 'runner') {
    if (!run) return <section className="lab-page lab-empty"><FlaskConical size={38} /><h1>Ready when you are.</h1><p className="muted">Review your setup to begin a simulated experiment.</p><Action primary onClick={() => onNavigate('setup')}>Set up experiment</Action></section>
    const plan = runPlan ?? buildPlan(run.setup.readout, run.setup.equipment)
    const planStep = plan[step]
    const channel = channelForStep(step)
    const live = analyse(run.readings)
    const locked = paused || completed
    return <section className="lab-page lab-run"><div className="lab-body">
      <header className="lab-run-heading">
        <div><p className="lab-eyebrow">Test demo · Step {step + 1} of 6 · {run.setup.sample}</p><h1>{planStep.heading}</h1></div>
        <span className={`lab-save ${saveError ? 'is-error' : ''}`} role="status">{saveError ? 'Unsaved' : 'Saved locally'} {!saveError && <Check size={14} />}</span>
        <button type="button" className="button-secondary" disabled={completed} onClick={() => setState(previous => previous.run ? ({ ...previous, run: { ...previous.run, status: paused ? 'running' : 'paused' } }) : previous)}>{paused ? <Play size={15} /> : <Pause size={15} />}{paused ? 'Resume' : 'Pause'}</button>
      </header>
      <Runway compact plan={plan} active={step} complete={run.complete} onSelect={next => { if (next <= step || run.complete.includes(next - 1)) setStep(next); else setError('Complete the current step before moving ahead.') }} />
      {paused && <div className="lab-paused"><Pause size={16} />Experiment paused. Your progress is saved on this device.</div>}
      <div className="lab-run-grid">
        <div className="lab-run-main" key={`run-${step}`}>
          {step === 0 ? <>
            <p className="lab-instruction">{planStep.instruction}</p>
            <dl className="lab-definition">{[['Candidate', run.candidate], ['Sample ID', run.setup.sample], ['Batch', run.setup.batch], ['Readout', run.setup.readout], ['Equipment', run.setup.equipment], ['Samples per channel', String(sampleCount)]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            <ol className="lab-actions">{planStep.actions.map((action: string, index: number) => <li key={action}><span>{index + 1}</span>{action}</li>)}</ol>
          </> : step === 5 ? <>
            <p className="lab-instruction">{planStep.instruction}</p>
            <ReadingTable readings={run.readings} onFile={openFile} />
            <Field label="Run notes (optional)"><textarea placeholder="What should be carried into the next experiment?" value={reading.note} onChange={event => editReading({ note: event.target.value })} disabled={locked} /></Field>
          </> : <>
            <ol className="lab-actions is-large">
              <li><span>1</span>{planStep.actions[0]}</li>
              <li><span>2</span><div>{planStep.actions[1]}<StepTimer minutes={planStep.wait} disabled={locked} /></div></li>
              <li><span>3</span>{planStep.actions[2]}</li>
            </ol>
            <div className="lab-capture">
              <div className="lab-capture-signal">
                <Field label={sampleCount > 1 ? 'Mean signal' : 'Signal'}><input className="lab-signal-input" type="number" step="any" value={reading.value ? Number(Number(reading.value).toFixed(6)) : ''} placeholder="0.00" readOnly={sampleCount > 1} onChange={event => editReading({ value: event.target.value, samples: undefined })} disabled={locked} /></Field>
                <Field label="Unit"><select value={reading.unit} onChange={event => editReading({ unit: event.target.value })} disabled={locked}><option>a.u.</option><option>mV</option><option>µA</option><option>RFU</option></select></Field>
                <button type="button" className="lab-underlined" disabled={locked} onClick={() => { const demo = demoReading(step, runUnit, sampleCount); editReading({ ...demo, sampleEntries: demo.samples.map(String) }) }}>Use demo reading</button>
              </div>
              {sampleCount > 1 && <fieldset className="lab-sample-inputs"><legend>{sampleCount} samples · {reading.unit}</legend><div>{sampleEntries.map((value, index) => <Field key={index} label={`Sample ${index + 1}`}><input aria-label={`Sample ${index + 1} signal`} type="number" step="any" placeholder="0.00" value={value} onChange={event => editSample(index, event.target.value)} disabled={locked} /></Field>)}</div></fieldset>}
              <div className="lab-upload" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const file = event.dataTransfer.files[0]; if (file && !locked && !busyFile) void storeAttachment(file, false) }}>
                <Upload size={16} aria-hidden="true" /><span>{busyFile ? 'Saving file…' : reading.file?.name || 'Drop the raw file here'}</span>
                {reading.file ? <div className="lab-upload-actions"><button type="button" className="lab-underlined" onClick={() => openFile(reading.file)}>Download file</button><button type="button" className="lab-underlined" onClick={() => fileRef.current?.click()} disabled={locked || busyFile}>Replace file</button></div> : <button type="button" className="lab-underlined" onClick={() => fileRef.current?.click()} disabled={locked || busyFile}>Browse files</button>}
              </div>
              <Field label="Observations (optional)"><textarea rows={2} placeholder="Add a note…" value={reading.note} onChange={event => editReading({ note: event.target.value })} disabled={locked} /></Field>
            </div>
          </>}
          {errors}
        </div>
        <aside className="lab-run-bench" aria-label="Live strip">
          <div className="lab-kit-head"><h3 className="lab-label">Live strip</h3><span className="chip chip-sim">Simulated lab run</span></div>
          <SensorStrip analysis={live} active={channel?.key ?? null} showSamples />
          <LiveFacts analysis={live} />
        </aside>
      </div>
      </div><footer className="lab-footer"><Action onClick={() => step === 0 ? onNavigate('protocol') : setStep(step - 1)} back>Previous</Action><Action onClick={nextStep} disabled={locked || busyFile} primary>{step === 5 ? 'Complete experiment' : 'Save & next step'}</Action></footer>{fileInputs}
    </section>
  }

  const allRuns = [...state.previousRuns, ...(run ? [run] : [])].sort((a, b) => a.number - b.number)
  const resultRun = (state.selectedResult ? allRuns.find(item => item.id === state.selectedResult) : null) || run || allRuns.at(-1)
  const fixture = !resultRun
  const resultReadings: Record<number, Reading> = resultRun?.readings || Object.fromEntries(channels.map(channel => [channel.step, { ...demoReading(channel.step), note: 'Illustrative demo samples.' }]))
  const resultCandidate = resultRun?.candidate || candidateId
  const resultSample = resultRun?.setup.sample || setup.sample
  const analysis = analyse(resultReadings)
  const priorRun = resultRun ? allRuns.slice(0, allRuns.indexOf(resultRun)).reverse().find(item => item.status === 'complete' && item.candidate === resultRun.candidate) : undefined
  const filesCount = Object.values(resultReadings).filter(item => item.file).length
  const exportReport = () => {
    const quote = (value: string) => `"${value.replaceAll('"', '""')}"`
    const computed = [['Signal to blank', analysis.signalToBlank, 'Target / blank'], ['Selectivity', analysis.selectivity, 'Net target / net interferent'], ['Non-specific signal', analysis.nonSpecific, 'Control - blank']] as const
    const rows = [['Biosensor Studio — simulated data', 'Candidate', resultCandidate, 'Sample', resultSample], ['Step', 'Signal', 'Unit', 'Notes', 'Raw file'], ...channels.map(({ step: index, key }) => [steps[index], analysis.values[key] === null ? '' : String(Number(analysis.values[key]!.toPrecision(12))), resultReadings[index]?.unit || '', resultReadings[index]?.note || '', resultReadings[index]?.file?.name || 'Not attached']), ['Computed', 'Value', 'Formula'], ...computed.map(([label, value, formula]) => [label, value === null ? 'Not available' : value.toFixed(3), formula])]
    rows.push(['Individual samples', 'Sample', 'Signal', 'Unit'])
    channels.forEach(channel => sampleValues(resultReadings[channel.step]).forEach((value, index) => rows.push([channel.label, String(index + 1), String(value), resultReadings[channel.step]?.unit || ''])))
    download(new Blob([rows.map(row => row.map(quote).join(',')).join('\n')], { type: 'text/csv;charset=utf-8;' }), `biosensor-${resultSample}-report.csv`)
  }

  if (view === 'results') {
    const summary = verdict(analysis)
    const confidence = candidateData.candidates.find(candidate => candidate.id === resultCandidate)?.confidence ?? null
    const { values, unit } = analysis
    const observed = channels.filter(channel => values[channel.key] !== null).map(channel => `${channel.label.toLowerCase()} ${formatSignal(values[channel.key]!)} ${resultReadings[channel.step]?.unit || ''}`).join(', ')
    const surfaceShare = analysis.nonSpecific !== null && analysis.netTarget !== null && analysis.netTarget > 0 ? analysis.nonSpecific / analysis.netTarget : null
    const interpretation = !analysis.comparable ? 'There is not enough matched data to interpret this run yet.'
      : analysis.netTarget! <= 0 ? 'The sensor did not distinguish the target from buffer in this run. Check the surface preparation before drawing conclusions about the candidate.'
      : `${analysis.selectivity === null || analysis.selectivity >= 1 ? 'The candidate surface responds more to the target than to the related protein.' : 'The candidate surface responds more to the related protein than to the target.'} ${surfaceShare === null ? 'Without a control reading, signal from the surface itself cannot be ruled out.' : surfaceShare < 0.25 ? 'The reference surface stays near the blank, so most of the signal is attributable to the candidate.' : 'The reference surface also responds, so part of the signal may not come from the candidate.'}`
    const checks: [boolean, string][] = [
      [analysis.unitsMatch, analysis.unitsMatch ? 'Units matched' : 'Check units'],
      [analysis.controlRecorded, analysis.controlRecorded ? 'Controls recorded' : 'Controls missing'],
      [filesCount > 0, filesCount ? `${filesCount} raw file${filesCount > 1 ? 's' : ''} linked` : 'No raw files attached'],
    ]
    const counts = channels.map(channel => analysis.samples[channel.key].length)
    const sampleSummary = counts.every(count => count === counts[0]) ? `${counts[0]} sample${counts[0] === 1 ? '' : 's'} per channel.` : `${counts.reduce((sum, count) => sum + count, 0)} samples across ${counts.filter(Boolean).length} channels.`
    return <section className="lab-page lab-results"><div className="lab-body">
      <header className="lab-results-heading"><div><h1 className="gradient-text">Results</h1><p className="lab-subtitle">{resultCandidate} · {resultSample} · Protocol v1</p></div><div className="lab-title-meta"><span className="chip chip-sim"><FlaskConical size={14} aria-hidden="true" />{fixture ? 'Illustrative demo data' : 'Simulated lab data'}</span><button type="button" className="button-secondary" onClick={exportReport}><Download size={14} aria-hidden="true" />Export report</button></div></header>
      <div className="lab-verdict">
        <div className="lab-verdict-copy"><span className="lab-tag tag-computed">Computed from this run</span><h2>{summary.headline}</h2><p className="muted">{summary.detail} {sampleSummary}</p></div>
        <dl className="lab-metrics is-ready">
          <Metric label="Signal to blank" value={analysis.signalToBlank === null ? null : formatRatio(analysis.signalToBlank)} formula="Target ÷ blank" pending="Needs target and blank" />
          <Metric label="Selectivity" value={analysis.selectivity === null ? null : formatRatio(analysis.selectivity)} formula="Net target ÷ net interferent" pending={analysis.comparable ? 'No net interferent response' : 'Needs three matched signals'} />
          <Metric label="Non-specific signal" value={analysis.nonSpecific === null ? null : `${formatSigned(analysis.nonSpecific)} ${unit}`} formula="Control − blank" pending="Needs control and blank" />
        </dl>
      </div>
      <div className="lab-results-grid">
        <div className="lab-results-main">
          <div className="lab-tabs" role="tablist" aria-label="Result views"><button type="button" role="tab" aria-selected={resultsTab === 'summary'} className={resultsTab === 'summary' ? 'active' : ''} onClick={() => setResultsTab('summary')}>Summary</button><button type="button" role="tab" aria-selected={resultsTab === 'raw'} className={resultsTab === 'raw' ? 'active' : ''} onClick={() => setResultsTab('raw')}>Raw data</button></div>
          {resultsTab === 'summary' ? channels.some(channel => analysis.samples[channel.key].length > 0) ? <ResponseLadder analysis={analysis} prior={priorRun ? analyse(priorRun.readings) : null} priorLabel={priorRun ? runLabel(priorRun) : undefined} /> : <div className="lab-chart-empty"><h2>More context needed.</h2><p className="muted">Record all three signals using matching units to compare them. Individual readings are available in Raw data.</p></div> : <div className="lab-raw-table"><ReadingTable readings={resultReadings} onFile={openFile} /></div>}
          <ul className="lab-quality" aria-label="Data checks">{checks.map(([pass, label]) => <li key={label} className={pass ? 'is-pass' : 'is-attention'}>{pass ? <Check size={15} aria-hidden="true" /> : <CircleAlert size={15} aria-hidden="true" />}{label}</li>)}</ul>
          {errors}
        </div>
        <aside className="lab-interpretation" aria-label="Evidence and interpretation">
          <section><span className="lab-tag tag-observed">Observed</span><p>{observed ? `Mean signals: ${observed}${observed.endsWith('.') ? '' : '.'}` : 'No readings recorded.'}</p></section>
          <section><span className="lab-tag tag-assistant">Interpretation · example</span><p className="lab-reveal">{interpretation}</p><p className="lab-small muted">Sample variation is shown in the chart. Further trials can check repeatability and wider selectivity.</p></section>
          <section className="lab-gap"><span className="lab-tag">Predicted before testing</span><div className="lab-gap-row"><div><small>Structure confidence</small><strong>{confidence === null ? 'Not available' : `${confidence} / 100 ${candidateData.metric}`}</strong></div><span className="lab-gap-break" aria-hidden="true" /><div><small>Sensor response</small><strong>No prediction</strong></div></div><p className="lab-small"><strong>No matched sensor-level prediction.</strong> Structure confidence describes the fold, not the signal, so it is not compared with this run.</p><button type="button" className="lab-underlined" disabled={!candidateData.candidates.some(candidate => candidate.id === resultCandidate)} onClick={() => { onSelectCandidate(resultCandidate); onNavigate('candidates') }}>Model evidence</button></section>
        </aside>
      </div>
      </div><footer className="lab-footer"><div className="lab-footer-end"><Action primary onClick={() => onNavigate('history')}>See full result</Action></div></footer></section>
  }

  const nextRoundNumber = Math.max(1, state.designRounds, ...state.rounds.map(round => round.number)) + 1
  const nextRunNumber = Math.max(0, ...allRuns.map(item => item.number)) + 1
  const draftFromRound = (parent: number): TrialDraft => {
    const parentRound = state.rounds.find(round => round.number === parent)
    const parentRun = allRuns.filter(item => (item.round ?? 1) === parent).at(-1)
    const source = parentRun?.setup || parentRound?.setup || setup
    return { parent, candidate: parentRun?.candidate || parentRound?.candidate || candidateId, setup: { ...source, sample: `${source.sample.replace(/-R\d+$/, '')}-R${nextRunNumber}`, samplesPerChannel: source.samplesPerChannel ?? 5, ready: [false, false, false] } }
  }
  const defaultDraft = () => draftFromRound(inspectedRound?.number ?? state.designRounds)
  const trialDraft = state.trialDraft || defaultDraft()
  const trialCandidate = trialDraft.candidate || candidateId
  const editTrialSetup = (patch: Partial<Setup>) => setState(previous => ({ ...previous, trialDraft: { ...trialDraft, setup: { ...trialDraft.setup, ...patch } } }))
  const trialValid = trialDraft.setup.objective.trim() && trialDraft.setup.sample.trim() && trialDraft.setup.batch.trim() && candidateData.candidates.some(candidate => candidate.id === trialCandidate)
  const openNewTrial = () => {
    if (!state.trialDraft) setState(previous => ({ ...previous, trialDraft: defaultDraft() }))
    setInspectedRound(null)
    setShowNewTrial(true)
  }
  const beginTrial = () => {
    if (!trialValid) { setError('Choose an available protein and add an objective, sample ID and batch to start the trial.'); return }
    const created = new Date().toISOString()
    const nextSetup = structuredClone(trialDraft.setup)
    const round: DesignRound = { number: nextRoundNumber, parent: trialDraft.parent, candidate: trialCandidate, objective: nextSetup.objective.trim(), setup: nextSetup, created, status: 'Trial started' }
    const nextRun: Run = { id: crypto.randomUUID(), number: nextRunNumber, round: round.number, candidate: trialCandidate, setup: nextSetup, step: 0, complete: [], readings: {}, status: 'running', created }
    setState(previous => ({ ...previous, rounds: [...previous.rounds, round], designRounds: round.number, previousRuns: previous.run ? [...previous.previousRuns, previous.run] : previous.previousRuns, run: nextRun, setup: nextSetup, setupCandidate: trialCandidate, objective: nextSetup.objective, selectedResult: null, trialDraft: null, draft: false }))
    onSelectCandidate(trialCandidate)
    onNavigate('runner')
  }
  const selectTrial = (id: string) => {
    const selected = allRuns.find(item => item.id === id)
    if (selected && selected.status !== 'complete') {
      setState(previous => ({ ...previous, run: selected, previousRuns: allRuns.filter(item => item.id !== selected.id), selectedResult: null, setup: structuredClone(selected.setup), setupCandidate: selected.candidate }))
      onSelectCandidate(selected.candidate)
      onNavigate('runner')
    } else {
      setState(previous => ({ ...previous, selectedResult: selected?.id ?? null }))
      onNavigate('results')
    }
  }
  const trials: TrialSummaryItem[] = allRuns.length ? allRuns.map(item => ({ id: item.id, label: runLabel(item), candidate: item.candidate, round: item.round ?? 1, status: item.status, readings: item.readings })) : [{ id: 'fixture', label: 'Lab run 01', candidate: candidateId, round: 1, status: 'complete', readings: resultReadings }]
  const runNode = (item: Run) => <button type="button" className="lab-tree-row lab-tree-child lab-tree-run" key={item.id} onClick={() => selectTrial(item.id)}><span className="lab-tree-node" /><div><strong>{runLabel(item)}</strong><p className="muted">{item.candidate} · {item.setup.sample}</p></div><span className={`chip ${item.status === 'complete' ? 'chip-ok' : item.status === 'paused' ? 'chip-warn' : ''}`}>{item.status === 'complete' ? 'Complete' : item.status === 'paused' ? 'Paused' : 'In progress'}</span></button>
  return <section className={`lab-page lab-history ${showNewTrial ? 'has-trial-designer' : ''}`}><div className="lab-body"><div className="lab-history-grid">
    <aside className="lab-lineage">
      <h1>Study history</h1>
      <p className="lab-subtitle">Every trial, connected.</p>
      <div className="lab-tree">
        <button type="button" className="lab-tree-row lab-saved-round" onClick={() => { setShowNewTrial(false); setInspectedRound(null) }}><span className="lab-tree-node" /><div><h3>Round 1</h3><p className="muted">Candidate exploration</p></div><span className="chip">{allRuns.length ? 'Original' : 'Demo'}</span></button>
        <div className="lab-tree-row lab-tree-child"><span className="lab-tree-node" /><strong>{allRuns.find(item => (item.round ?? 1) === 1)?.candidate || candidateId} selected</strong></div>
        {allRuns.filter(item => (item.round ?? 1) === 1).map(runNode)}
        {!allRuns.length && <button type="button" className="lab-tree-row lab-tree-child lab-tree-run" onClick={() => selectTrial('fixture')}><span className="lab-tree-node" /><div><strong>Lab run 01</strong><p className="muted">5 samples per channel</p></div><span className="chip chip-sim">Example</span></button>}
        {state.rounds.map(round => {
          const roundRuns = allRuns.filter(item => item.round === round.number)
          const status = roundRuns.length && roundRuns.every(item => item.status === 'complete') ? 'Complete' : roundRuns.some(item => item.status === 'running') ? 'In progress' : roundRuns.some(item => item.status === 'paused') ? 'Paused' : 'Preview'
          return <div className="lab-tree-branch" key={round.number}>
            <button type="button" className={`lab-tree-row lab-saved-round ${inspectedRound?.number === round.number ? 'is-selected' : ''}`} onClick={() => { setInspectedRound(round); setShowNewTrial(false) }}><span className="lab-tree-node" /><div><h3>Round {round.number}</h3><p className="muted">From Round {round.parent} · {round.candidate}</p></div><span className={`chip ${status === 'Complete' ? 'chip-ok' : ''}`}>{status}</span></button>
            {roundRuns.map(runNode)}
          </div>
        })}
        {showNewTrial && <div className="lab-tree-row lab-next-round"><span className="lab-tree-node gradient-node" /><div><h3>Round {nextRoundNumber}</h3><p className="muted">From Round {trialDraft.parent} · New trial</p></div><span className="chip">Draft</span></div>}
      </div>
      <button type="button" className="button-secondary lab-new-trial" onClick={openNewTrial} aria-pressed={showNewTrial}><Plus size={16} aria-hidden="true" />New trial</button>
    </aside>
    <div className="lab-iteration">
      {showNewTrial ? <NewTrialDesign number={nextRoundNumber} parent={trialDraft.parent}
        rounds={[{ number: 1, candidate: allRuns.find(item => (item.round ?? 1) === 1)?.candidate || candidateId }, ...state.rounds]}
        candidateId={trialCandidate} data={candidateData} setup={trialDraft.setup}
        onParent={number => setState(previous => ({ ...previous, trialDraft: draftFromRound(number) }))}
        onCandidate={candidate => setState(previous => ({ ...previous, trialDraft: { ...trialDraft, candidate } }))}
        onSetup={editTrialSetup}
      /> : <>
        {inspectedRound && <section className="lab-saved-round-detail" aria-label={`Round ${inspectedRound.number} record`}><div><h3>Round {inspectedRound.number} record</h3><button type="button" className="lab-underlined" onClick={() => setInspectedRound(null)}>Close record</button></div><p>{inspectedRound.objective}</p><p className="lab-small muted">From Round {inspectedRound.parent} · {inspectedRound.candidate}{inspectedRound.setup && ` · ${inspectedRound.setup.samplesPerChannel ?? 1} samples per channel · ${inspectedRound.setup.readout}`}</p></section>}
        {!allRuns.length && <span className="chip chip-sim lab-summary-demo"><FlaskConical size={14} aria-hidden="true" />Illustrative demo data</span>}
        <TrialSummary trials={trials} onSelect={selectTrial} />
      </>}
      {errors}
    </div>
  </div></div><footer className="lab-footer"><Action back onClick={() => { if (showNewTrial) setShowNewTrial(false); else onNavigate('results') }}>{showNewTrial ? 'Cancel' : 'Back to results'}</Action>{showNewTrial && <div className="lab-footer-end"><span className="round-footer-summary"><strong>{trialCandidate}</strong><span />{(trialDraft.setup.samplesPerChannel ?? 5) * 4} readings</span><Action primary disabled={!trialValid} onClick={beginTrial}>Go</Action></div>}</footer></section>
}

function ReadingTable({ readings, onFile }: { readings: Record<number, Reading>; onFile: (file?: Attachment) => void }) {
  const analysis = analyse(readings)
  return <div className="lab-table-scroll"><table className="lab-reading-table"><thead><tr><th>Channel</th><th>Measurement</th><th>Mean ± SD</th><th>Samples</th><th>Unit</th><th>Raw file</th></tr></thead><tbody>{channels.map(channel => {
    const index = channel.step
    const samples = sampleValues(readings[index])
    const mean = analysis.values[channel.key]
    const deviation = analysis.deviations[channel.key]
    return <tr key={index} className={`ch-${channel.key}`}><td><i className="lab-well-dot">{channel.well}</i></td><th>{steps[index]}</th><td className="is-number">{mean === null ? '—' : formatSignal(mean)}{deviation !== null && ` ± ${formatSignal(deviation)}`}<small className="lab-reading-count">n = {samples.length}</small></td><td>{samples.length ? samples.map(formatSignal).join(', ') : '—'}</td><td>{readings[index]?.unit || '—'}</td><td>{readings[index]?.file ? <button type="button" className="lab-underlined" onClick={() => onFile(readings[index].file)}>{readings[index].file?.name}</button> : <span className="muted">Not attached</span>}</td></tr>
  })}</tbody></table></div>
}
