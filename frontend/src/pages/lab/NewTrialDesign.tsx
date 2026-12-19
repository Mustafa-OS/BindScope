import { useId } from 'react'
import { ArrowRight, Dna, GitBranch, Layers3, SlidersHorizontal } from 'lucide-react'
import { SelectMenu, type SelectMenuOption } from '../../components/SelectMenu'
import type { LiveCandidates } from '../candidateData'
import { readoutNames, readoutProfile } from './protocol'
import { TrialProtein } from './TrialProtein'
import './new-trial-design.css'

export type TrialDesignSetup = {
  objective: string; readout: string; equipment: string; sample: string; batch: string; samplesPerChannel?: number
}
type Props = {
  number: number
  parent: number
  rounds: { number: number; candidate?: string }[]
  candidateId: string
  data: LiveCandidates
  setup: TrialDesignSetup
  onParent: (number: number) => void
  onCandidate: (id: string) => void
  onSetup: (patch: Partial<TrialDesignSetup>) => void
}
const roundLabel = (number: number) => String(number).padStart(2, '0')

export function NewTrialDesign({ number, parent, rounds, candidateId, data, setup, onParent, onCandidate, onSetup }: Props) {
  const uid = useId()
  const selected = data.candidates.find(candidate => candidate.id === candidateId)
  const options: SelectMenuOption[] = data.candidates.map(candidate => ({
    value: candidate.id, label: candidate.id,
    description: `${data.detail.get(candidate.id)?.sequence?.replace(/\s/g, '').length || candidate.length || '—'} amino acids · ${candidate.status}`,
    meta: candidate.confidence === null ? 'Unscored' : `${candidate.confidence} ${data.metric}`,
  }))
  if (!selected && candidateId) options.unshift({ value: candidateId, label: candidateId, description: 'Unavailable in this design set', meta: 'Choose a protein', disabled: true })
  const sampleCount = setup.samplesPerChannel ?? 5

  return <section className="round-designer" aria-label="New design round">
    <header className="round-design-heading">
      <div><p className="round-kicker"><span />THE NEXT EXPERIMENT</p><h2>New design round</h2><p>A fresh question. A new branch in your study.</p></div>
      <span className="round-edition" aria-label={`Round ${number}`}><small>ROUND</small>{roundLabel(number)}</span>
    </header>
    <div className="round-origin">
      <div className="round-origin-path"><GitBranch size={17} aria-hidden="true" /><span>Round {roundLabel(parent)}</span><ArrowRight size={15} aria-hidden="true" /><strong>Round {roundLabel(number)}</strong></div>
      <SelectMenu label="Based on round" value={String(parent)} options={rounds.map(round => ({ value: String(round.number), label: `Round ${round.number}`, description: round.candidate ? `Protein ${round.candidate}` : 'Original experiment' }))} onChange={value => onParent(Number(value))} className="round-parent-select" />
    </div>
    <div className="round-design-grid">
      <div className="round-design-controls">
        <section className="round-control-section" aria-labelledby={`${uid}-protein`}>
          <div className="round-section-heading"><span className="round-section-icon"><Dna size={17} aria-hidden="true" /></span><div><h3 id={`${uid}-protein`}>Choose your protein</h3><p>{data.candidates.length} candidates in this design set</p></div><span className="round-section-index">01</span></div>
          <SelectMenu label="Protein to test" value={candidateId} options={options} onChange={onCandidate} disabled={!data.candidates.length} className="round-protein-select" />
          {!selected && <p className="round-selection-note" role="status">{data.candidates.length ? 'Choose an available protein to start this trial.' : 'Candidate results are not available yet. Return to Design to review this set.'}</p>}
        </section>
        <section className="round-control-section" aria-labelledby={`${uid}-experiment`}>
          <div className="round-section-heading"><span className="round-section-icon"><SlidersHorizontal size={17} aria-hidden="true" /></span><div><h3 id={`${uid}-experiment`}>Shape the experiment</h3><p>Choose what to measure and how.</p></div><span className="round-section-index">02</span></div>
          <div className="round-text-field"><label htmlFor={`${uid}-objective`}>Experiment objective</label><textarea id={`${uid}-objective`} rows={3} value={setup.objective} onChange={event => onSetup({ objective: event.target.value })} placeholder="What would you like this trial to tell you?" /></div>
          <div className="round-control-pair">
            <SelectMenu label="Readout" value={setup.readout} options={readoutNames.map(name => ({ value: name, label: name, description: `${readoutProfile(name).noun} measurement`, meta: readoutProfile(name).unit }))} onChange={value => onSetup({ readout: value })} />
            <SelectMenu label="Equipment" value={setup.equipment} options={[...new Set(['Shared lab reader', 'Plate reader', 'Potentiostat', setup.equipment])].map(name => ({ value: name, label: name }))} onChange={value => onSetup({ equipment: value })} />
          </div>
        </section>
        <section className="round-control-section" aria-labelledby={`${uid}-samples`}>
          <div className="round-section-heading"><span className="round-section-icon"><Layers3 size={17} aria-hidden="true" /></span><div><h3 id={`${uid}-samples`}>Build your sample set</h3><p>Independent readings for each channel.</p></div><span className="round-section-index">03</span></div>
          <div className="round-sample-design">
            <SelectMenu label="Samples per channel" value={String(sampleCount)} options={[1, 3, 5, 10].map(count => ({ value: String(count), label: `${count} sample${count === 1 ? '' : 's'}`, description: `${count * 4} readings across 4 channels` }))} onChange={value => onSetup({ samplesPerChannel: Number(value) })} />
            <div className="round-sample-map" role="img" aria-label={`${sampleCount} samples in each of four channels, ${sampleCount * 4} readings total`}>
              {['blank', 'target', 'interferent', 'control'].map(channel => <span className={`ch-${channel}`} key={channel}>{Array.from({ length: sampleCount }, (_, index) => <i key={index} />)}</span>)}
              <small>{sampleCount * 4} readings · 4 channels</small>
            </div>
          </div>
          <div className="round-control-pair">
            <div className="round-text-field"><label htmlFor={`${uid}-sample`}>Sample ID</label><input id={`${uid}-sample`} value={setup.sample} onChange={event => onSetup({ sample: event.target.value })} /></div>
            <div className="round-text-field"><label htmlFor={`${uid}-batch`}>Batch</label><input id={`${uid}-batch`} value={setup.batch} onChange={event => onSetup({ batch: event.target.value })} /></div>
          </div>
        </section>
      </div>
      <aside className="round-protein-column" aria-label="Selected protein preview">
        <TrialProtein key={candidateId} candidateId={candidateId} data={data} />
        <div className="round-run-preview"><span className="round-kicker">THIS TRIAL</span><p><strong>{candidateId}</strong><span>{readoutProfile(setup.readout).noun} readout</span></p><div><span>{sampleCount} samples / channel</span><i /><span>{sampleCount * 4} readings</span></div></div>
      </aside>
    </div>
  </section>
}
