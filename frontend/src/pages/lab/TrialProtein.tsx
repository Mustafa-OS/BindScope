import { useEffect, useId, useRef, useState } from 'react'
import { Box, Check, ChevronDown, Copy, Expand, RotateCcw, X } from 'lucide-react'
import { api } from '../../api'
import { SequenceMap, StructureView } from '../../components/StructureView'
import type { LiveCandidates } from '../candidateData'
import './trial-protein.css'

type Props = { candidateId: string; data: LiveCandidates }

export function TrialProtein({ candidateId, data }: Props) {
  const candidate = data.candidates.find(item => item.id === candidateId)
  const detail = data.detail.get(candidateId)
  const structure = detail?.structure
  const sequence = detail?.sequence?.replace(/\s/g, '') || ''
  const length = sequence.length || candidate?.length || 0
  const structureUrl = structure?.url
    ? new URL(structure.url, new URL(`${api.base.replace(/\/$/, '')}/`, window.location.href)).href
    : undefined
  const referenceId = !structureUrl ? data.target?.pdb_id || undefined : undefined
  const hasModel = Boolean(structureUrl || referenceId)
  const modelLabel = structureUrl ? `${candidateId} · ${structure?.method} predicted complex` : `Target reference · PDB ${referenceId}`
  const sourceLabel = data.source === 'tamarind' ? 'Run evidence' : data.source === 'saved' ? 'Saved run evidence' : data.live ? 'Awaiting run evidence' : 'Illustrative candidate'
  const confidence = candidate?.confidence ?? null
  const [resetKey, setResetKey] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const [sequenceOpen, setSequenceOpen] = useState(false)
  const [copyStatus, setCopyStatus] = useState('')
  const dialogRef = useRef<HTMLDialogElement>(null)
  const uid = useId()

  useEffect(() => { setExpanded(false); setSequenceOpen(false); setCopyStatus(''); setResetKey(0) }, [candidateId])
  useEffect(() => {
    if (expanded && dialogRef.current && !dialogRef.current.open) dialogRef.current.showModal()
  }, [expanded])

  async function copySequence() {
    try { await navigator.clipboard.writeText(sequence); setCopyStatus('Sequence copied') }
    catch { setSequenceOpen(true); setCopyStatus('Select the sequence below to copy it.') }
  }

  const model = () => <StructureView url={structureUrl} format={structure?.format} pdbId={referenceId} label={modelLabel} resetKey={resetKey} />
  const modelCaption = structureUrl ? `${structure?.method} · predicted complex` : referenceId ? `Target reference · PDB ${referenceId}` : 'Structure not available'

  return <aside className="trial-protein" aria-label={`${candidateId} protein details`} data-candidate-id={candidateId}>
    <header className="trial-protein-heading">
      <div><p className="lab-eyebrow">Protein to test</p><h3>{candidateId || 'Choose a protein'}</h3></div>
      <span className="trial-protein-source"><i aria-hidden="true" />{sourceLabel}</span>
    </header>

    <div className={`trial-protein-stage ${hasModel ? 'has-model' : 'is-empty'}`}>
      <div className="trial-protein-registration" aria-hidden="true"><i /><i /><i /><i /></div>
      <span className="trial-protein-stage-label">{structureUrl ? 'Predicted structure' : referenceId ? 'Reference structure' : 'Molecular view'}</span>
      {hasModel ? <div className="trial-protein-model" key={candidateId}>{model()}</div> : <div className="trial-protein-missing">
        <span className="trial-protein-missing-icon"><Box size={32} strokeWidth={1.1} aria-hidden="true" /></span>
        <strong>No structure file yet</strong>
        <p>{data.live ? 'This candidate has no returned 3D coordinates.' : 'This illustrative candidate has no 3D coordinates.'}</p>
      </div>}
      {hasModel && <div className="trial-protein-stage-footer"><span>Drag to rotate · scroll to zoom</span><div>
        <button type="button" aria-label="Reset protein structure" title="Reset view" onClick={() => setResetKey(value => value + 1)}><RotateCcw size={15} /></button>
        <button type="button" aria-label="Expand protein structure" title="Expand structure" onClick={() => setExpanded(true)}><Expand size={15} /></button>
      </div></div>}
    </div>

    <div className="trial-protein-model-caption"><span>{modelCaption}</span>{structureUrl && <span className="trial-protein-chain-key"><i /><i />Chains</span>}</div>
    {referenceId && <p className="trial-protein-reference-note">Target reference only. A predicted structure for {candidateId} has not been returned.</p>}

    <dl className="trial-protein-evidence">
      <div><dt>Structure confidence</dt><dd>{confidence === null ? 'Unavailable' : <>{confidence}<small>/ 100 {data.metric}</small></>}</dd></div>
      <div><dt>Sequence length</dt><dd>{length ? <>{length}<small>amino acids</small></> : 'Unavailable'}</dd></div>
    </dl>

    {data.target && <div className="trial-protein-target"><span>Designed for</span><strong>{data.target.name}</strong>{data.target.organism && <small>{data.target.organism}</small>}</div>}

    <section className="trial-protein-sequence" aria-label={`${candidateId} amino acid sequence`}>
      <header><div><h4>Protein sequence</h4><span>{sequence ? `${sequence.length} residues · N → C` : 'Sequence not supplied'}</span></div>{sequence && <button type="button" className="trial-protein-copy" onClick={() => void copySequence()} aria-label={`Copy ${candidateId} sequence`}>{copyStatus === 'Sequence copied' ? <Check size={14} /> : <Copy size={14} />}<span>{copyStatus === 'Sequence copied' ? 'Copied' : 'Copy'}</span></button>}</header>
      {sequence ? <>
        <SequenceMap key={candidateId} sequence={sequence} label={candidateId} />
        <button type="button" className="trial-protein-disclosure" onClick={() => setSequenceOpen(value => !value)} aria-expanded={sequenceOpen} aria-controls={`${uid}-sequence`}>{sequenceOpen ? 'Hide sequence' : 'View full sequence'}<ChevronDown size={13} className={sequenceOpen ? 'is-open' : ''} /></button>
        {sequenceOpen && <code id={`${uid}-sequence`} className="trial-protein-sequence-code">{sequence.match(/.{1,10}/g)?.join(' ')}</code>}
        {copyStatus && <p className="trial-protein-copy-status" role="status">{copyStatus}</p>}
      </> : <p className="trial-protein-sequence-empty">A returned amino acid sequence will appear here.</p>}
    </section>

    {detail?.interferents?.length ? <div className="trial-protein-detail-strip"><span>{detail.interferents.length} interferent{detail.interferents.length === 1 ? '' : 's'} compared</span>{detail.selectivity_margin != null && <span>Predicted margin <strong>{detail.selectivity_margin.toFixed(3)}</strong></span>}</div> : null}
    <p className="trial-protein-note">{data.live ? 'Model confidence describes the prediction. The trial will test its response.' : 'Illustrative design metrics. No candidate structure or sequence is assumed.'}</p>

    {expanded && hasModel && <dialog ref={dialogRef} className="trial-protein-dialog" aria-labelledby={`${uid}-expanded-title`} onClose={() => setExpanded(false)}>
      <header><div><p>Protein to test</p><h2 id={`${uid}-expanded-title`}>{candidateId}<span>· {structureUrl ? 'predicted complex' : 'target reference'}</span></h2></div><button type="button" aria-label="Close expanded protein structure" onClick={() => dialogRef.current?.close()}><X size={21} /></button></header>
      <div className="trial-protein-dialog-model">{model()}</div>
      <footer><p>{modelCaption}{referenceId && ` · Reference only; not a model of ${candidateId}`}</p><button type="button" onClick={() => setResetKey(value => value + 1)}><RotateCcw size={14} />Reset view</button></footer>
    </dialog>}
  </aside>
}
