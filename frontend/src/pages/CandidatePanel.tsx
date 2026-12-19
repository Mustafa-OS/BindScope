import { useEffect, useId, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ArrowRight, ChevronDown, Copy, Expand, RotateCcw, X } from 'lucide-react'
import { api, type Candidate as ApiCandidate, type Target } from '../api'
import { Asset } from '../components/Asset'
import { SequenceMap, StructureView } from '../components/StructureView'
import { confidenceRank, scoredIn, type Candidate, type LiveCandidates } from './candidateData'
import { ConfidenceDistribution, ConfidenceSummary, PropertyBars } from './CandidateStats'
import { CompareMenu } from './CompareMenu'

const sampleSequence = 'MAKVLEETGKVTALDQRIEKAFNVLSGKPEKIAEQLGIDPNKVTYEFGKSEKAVLDKAGVEVVNTDDEKLAKLEELGADVVVVSTSKPVEEAKKAGVEVVK'

/** The same model and evidence panel is used alone and beside another design. */
export function CandidatePanel({ candidate, candidates, detail, metric, source, live, target, comparing, focused, onSelect, onCompare, onRemove }: {
  candidate: Candidate; candidates: Candidate[]; detail?: ApiCandidate
  metric: LiveCandidates['metric']; source: LiveCandidates['source']; live: boolean; target: Target | null
  comparing: boolean; focused: boolean
  onSelect: () => void; onCompare: (otherId: string) => void; onRemove: () => void
}) {
  const uid = useId()
  const reducedMotion = useReducedMotion()
  const [sequenceOpen, setSequenceOpen] = useState(false)
  const [copyStatus, setCopyStatus] = useState('')
  const [downloadStatus, setDownloadStatus] = useState('')
  const [rotation, setRotation] = useState(0)
  const [resetKey, setResetKey] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const sequence = detail?.sequence || (live ? '' : sampleSequence.repeat(2).slice(0, candidate.length))
  const structure = detail?.structure
  const structureUrl = structure ? (structure.url.startsWith('/') ? `${api.base.replace(/\/$/, '')}${structure.url}` : structure.url) : undefined
  const targetId = !structure ? target?.pdb_id ?? undefined : undefined
  const hasModel = Boolean(structureUrl || targetId)
  const modelLabel = structure ? `${candidate.id} · ${structure.method} predicted complex` : targetId ? `Target · PDB ${targetId}` : 'No candidate structure available'
  const disclaimer = source === 'tamarind' ? 'Boltz-2 predictions · confidence is not experimental validation.' : source === 'saved' ? 'Saved results replayed · not a live run.' : 'Illustrative data · model confidence is not experimental validation.'
  const rank = confidenceRank(candidate, candidates)
  const headline = rank === null ? `No ${metric} returned.` : rank === 1 ? `Highest ${metric} in this set.` : `Ranked #${rank} of ${scoredIn(candidates).length} by ${metric}.`

  useEffect(() => { if (expanded) dialogRef.current?.showModal() }, [expanded])

  async function copySequence() {
    try { await navigator.clipboard.writeText(sequence); setCopyStatus(live ? 'Copied candidate sequence' : 'Copied illustrative sequence') }
    catch { setCopyStatus('Select the sequence below to copy it.') }
  }
  async function downloadStructure() {
    if (!structureUrl) return
    setDownloadStatus('Downloading…')
    try {
      const response = await fetch(structureUrl)
      if (!response.ok) throw new Error('Structure unavailable')
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = `${candidate.id}.${structure?.format === 'mmcif' ? 'cif' : 'pdb'}`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setDownloadStatus('Structure downloaded')
    } catch { setDownloadStatus('Could not download the structure. Please try again.') }
  }
  function model() {
    return <StructureView url={structureUrl} format={structure?.format} pdbId={targetId} label={modelLabel} turn={(rotation * Math.PI) / 180} resetKey={resetKey} />
  }

  return <article id={`viewer-${candidate.id}`} className={`candidate-viewer-column ${focused ? 'is-focused' : ''}`} data-candidate-id={candidate.id} aria-label={`${candidate.id} design viewer`} tabIndex={0}>
    <div className="candidate-stage">
      <header className="stage-head">
        <div className="stage-title"><p className="stage-eyebrow">Candidate</p><div className="stage-candidate-name"><h1>{candidate.id}</h1>{comparing && <button className="candidate-remove" onClick={onRemove} aria-label={`Remove ${candidate.id} from the comparison`} title="Remove from comparison"><X size={18} /></button>}</div></div>
        {!comparing && <CompareMenu candidate={candidate} candidates={candidates} metric={metric} onCompare={onCompare} />}
        <button className="button-primary" onClick={onSelect}>{comparing ? `Use ${candidate.id}` : 'Select candidate'} <ArrowRight size={17} aria-hidden="true" /></button>
      </header>
      <div className="stage-canvas" aria-label={modelLabel}>
        {hasModel ? <div className="stage-art is-structure">{model()}</div>
          : <div className="structure-empty"><Asset kind="ribbon" size={120} /><strong>No candidate structure available</strong><p>{live ? 'This result does not include a predicted structure file.' : 'This example has no predicted structure file.'}</p></div>}
        <div className="stage-legend"><span className="is-structure-label">{structure ? `${structure.method} · predicted complex` : targetId ? `Target · PDB ${targetId}` : 'Structure unavailable'}</span></div>
        {hasModel && <>
          <span className="stage-interaction-hint">Drag to rotate · scroll to zoom</span>
          <div className="stage-controls">
            <button aria-label="Reset structure view" title="Reset view" onClick={() => { setRotation(0); setResetKey(value => value + 1) }}><RotateCcw size={16} /></button>
            <button aria-label="Rotate structure" title="Rotate" onClick={() => setRotation(value => value + 30)}><img src="./design/76f60.svg" alt="" /></button>
            <button aria-label="Expand structure" title="Expand" onClick={() => setExpanded(true)}><Expand size={16} /></button>
          </div>
        </>}
      </div>
      <div className="structure-caption"><span>{structure ? 'Predicted complex · chains shown in different colours' : targetId ? 'Target reference only · no predicted complex returned for this candidate' : 'A returned PDB or mmCIF file will appear here.'}</span>{structureUrl && <button onClick={() => void downloadStructure()}>Structure file <ArrowRight size={13} /></button>}</div>
      {downloadStatus && <p className="candidate-disclaimer" role="status">{downloadStatus}</p>}
      {sequence && <section className="candidate-sequence" aria-label={`${candidate.id} sequence`}>
        <header className="candidate-sequence-heading">
          <div><h2>Sequence</h2><span>{sequence.length} aa{!live && ' · illustrative'}</span></div>
          <div className="candidate-sequence-actions">
            <button onClick={copySequence} aria-label="Copy sequence" title="Copy sequence"><Copy size={14} /><span>Copy</span></button>
            <button onClick={() => setSequenceOpen(!sequenceOpen)} aria-expanded={sequenceOpen} aria-controls={`${uid}-sequence`}>
              {sequenceOpen ? 'Hide sequence' : 'Show sequence'}<ChevronDown size={14} className={sequenceOpen ? 'is-expanded' : ''} />
            </button>
          </div>
        </header>
        <SequenceMap sequence={sequence} label={candidate.id} />
        <AnimatePresence initial={false}>
          {sequenceOpen && <motion.div className="candidate-sequence-reveal"
            initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : .32, ease: [.22, 1, .36, 1] }}>
            <div id={`${uid}-sequence`} className="candidate-sequence-details" aria-label="Amino acid sequence">
              {Array.from({ length: Math.ceil(sequence.length / 10) }, (_, index) => {
                const start = index * 10
                return <div className="sequence-block" key={start}><span>{start + 1}–{Math.min(start + 10, sequence.length)}</span><code>{sequence.slice(start, start + 10)}</code></div>
              })}
            </div>
          </motion.div>}
        </AnimatePresence>
        {copyStatus && <p className="candidate-sequence-status" role="status">{copyStatus}</p>}
      </section>}
    </div>
    <section className="candidate-insights" aria-label={`${candidate.id} evidence and statistics`}>
      <h2 className="candidate-evidence-heading">Evidence</h2>
      <div className="candidate-context-panel">
        <div className="candidate-context-content">
          <div className="candidate-insight-note"><strong>{headline}</strong><span>Binding and selectivity still need experimental validation.</span></div>
          <div className="candidate-stats-grid">
            <ConfidenceSummary candidate={candidate} set={candidates} metric={metric} />
            <ConfidenceDistribution candidate={candidate} set={candidates} metric={metric} />
            <div className="stat-card"><span className="stat-label">Design properties</span><PropertyBars candidate={candidate} set={candidates} keys={['length', 'interface', 'stability', 'hydrophobicity', 'charge']} /><p className="stat-foot">{live ? 'Properties not returned by the run are shown as unavailable.' : "Bars span the set's range. The notch marks the set average."}</p></div>
            <div className="stat-card stat-gaps"><span className="stat-label">{detail?.interferents?.length ? 'Interferent predictions' : 'Missing evidence'}</span>
              {detail?.interferents?.length ? <><dl className="interferent-scores">{detail.interferents.map((item, index) => <div key={`${item.name}-${index}`}><dt>{item.name}</dt><dd>{item.iptm == null ? 'Unavailable' : `${(item.iptm * 100).toFixed(0)} / 100 iPTM`}</dd></div>)}</dl><p className="stat-foot">Selectivity margin: {detail.selectivity_margin == null ? 'unavailable' : detail.selectivity_margin.toFixed(3)} · predicted, not measured</p></> : <ul><li><span className="stat-gap-dot" />Interferent selectivity<em>not available</em></li></ul>}
              <ul>{['Target binding', 'Physical validation'].map(gap => <li key={gap}><span className="stat-gap-dot" />{gap}<em>not tested</em></li>)}</ul>
            </div>
          </div>
          <p className="candidate-disclaimer">{disclaimer}</p>
        </div>
      </div>
    </section>
    {expanded && <motion.dialog ref={dialogRef} className="candidate-viewer-dialog" aria-labelledby={`${uid}-expanded`} onClose={() => setExpanded(false)}
      initial={{ opacity: 0, y: reducedMotion ? 0 : 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reducedMotion ? 0 : .28, ease: [.22, 1, .36, 1] }}>
      <div className="candidate-expanded-heading"><h2 id={`${uid}-expanded`}>{candidate.id} <span className="muted">· {structure ? 'predicted complex' : 'target reference'}</span></h2><button aria-label="Close expanded structure" onClick={() => dialogRef.current?.close()}><X size={24} /></button></div>
      <div className="candidate-expanded-art">{model()}</div><p className="muted">{modelLabel} · drag to rotate, scroll to zoom</p>
    </motion.dialog>}
  </article>
}
