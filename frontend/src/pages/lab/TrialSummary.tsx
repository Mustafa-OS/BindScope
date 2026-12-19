import { ArrowUpRight, FlaskConical } from 'lucide-react'
import { analyse, channels, formatRatio, formatSignal, sampleValues, type ChannelKey, type ReadingLike } from './protocol'
import './trial-summary.css'

export type TrialSummaryItem = {
  id: string
  label: string
  candidate: string
  round: number
  status: 'running' | 'paused' | 'complete'
  readings: Record<number, ReadingLike | undefined>
}

type Props = { trials: TrialSummaryItem[]; onSelect: (id: string) => void }
type ChannelSamples = Record<ChannelKey, number[]>

const emptySamples = (): ChannelSamples => ({ blank: [], target: [], interferent: [], control: [] })
const mean = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
const deviation = (values: number[]) => {
  const average = mean(values)
  return average !== null && values.length > 1
    ? Math.sqrt(values.reduce((sum, value) => sum + (value - average) ** 2, 0) / (values.length - 1))
    : null
}
const signalSummary = (value: number | null, spread: number | null) => value === null ? '—' : `${formatSignal(value)}${spread === null ? '' : ` ± ${formatSignal(spread)}`}`

export function TrialSummary({ trials, onSelect }: Props) {
  const completed = trials.filter(trial => trial.status === 'complete').map(trial => ({ trial, analysis: analyse(trial.readings) }))
  const pending = trials.filter(trial => trial.status !== 'complete')
  const groups = new Map<string, ChannelSamples>()
  for (const { trial } of completed) {
    for (const channel of channels) {
      const reading = trial.readings[channel.step]
      const values = sampleValues(reading)
      if (!values.length) continue
      const unit = reading?.unit || 'Unit not recorded'
      const samples = groups.get(unit) ?? emptySamples()
      samples[channel.key].push(...values)
      groups.set(unit, samples)
    }
  }
  const totalSamples = [...groups.values()].reduce((sum, group) => sum + channels.reduce((count, channel) => count + group[channel.key].length, 0), 0)
  const candidateCount = new Set(completed.map(({ trial }) => trial.candidate)).size

  return <section className="trial-summary" aria-label="Trial summary">
    <header className="trial-summary-heading">
      <div><p className="lab-eyebrow">The study so far</p><h2>Trial comparison</h2></div>
      <span className="lab-tag tag-computed">All completed trials</span>
    </header>
    <dl className="trial-summary-totals">
      <div><dt>Completed trials</dt><dd>{completed.length}</dd></div>
      <div><dt>Sample readings</dt><dd>{totalSamples}</dd></div>
      <div><dt>Candidates tested</dt><dd>{candidateCount}</dd></div>
    </dl>

    {completed.length ? <>
      <section className="trial-pooled" aria-label="Aggregated results">
        <div className="trial-section-heading"><h3>Combined results</h3><span>Mean ± standard deviation</span></div>
        <p className="muted trial-summary-note">Each reading contributes equally. {groups.size > 1 ? 'Different units are shown separately.' : 'All completed trials contribute to the summary.'}</p>
        {[...groups].map(([unit, samples]) => <div className="trial-pooled-group" key={unit}>
          <p className="trial-unit">Signal · {unit}</p>
          <dl className="trial-pooled-values">{channels.map(channel => <div key={channel.key} className={`ch-${channel.key}`}>
            <dt><i aria-hidden="true" />{channel.label}</dt>
            <dd>{signalSummary(mean(samples[channel.key]), deviation(samples[channel.key]))}</dd>
            <small>{samples[channel.key].length} sample{samples[channel.key].length === 1 ? '' : 's'}</small>
          </div>)}</dl>
        </div>)}
        {!groups.size && <p className="muted trial-summary-note">The completed trials do not contain numerical readings yet.</p>}
      </section>

      {[...groups.keys()].map(unit => {
        const comparable = completed.filter(({ analysis }) => analysis.unitsMatch && analysis.unit === unit && (analysis.values.target !== null || analysis.values.interferent !== null))
        if (!comparable.length) return null
        const bounds = comparable.flatMap(({ analysis }) => (['target', 'interferent'] as const).flatMap(key => {
          const value = analysis.values[key]
          const spread = analysis.deviations[key] ?? 0
          return value === null ? [] : [value - spread, value + spread]
        }))
        const minimum = Math.min(0, ...bounds)
        const maximum = Math.max(0, ...bounds)
        const padding = (maximum - minimum || 1) * .08
        const lower = minimum < 0 ? minimum - padding : 0
        const upper = maximum + padding
        const position = (value: number) => (value - lower) / (upper - lower) * 100
        return <figure className="trial-comparison-chart" key={unit}>
          <figcaption><h3>Response by trial</h3><span>{unit} · mean ± SD</span></figcaption>
          <div className="trial-chart-legend"><span className="ch-target"><i />Target</span><span className="ch-interferent"><i />Interferent</span></div>
          {comparable.map(({ trial, analysis }) => <div className="trial-chart-row" key={trial.id}>
            <button type="button" className="trial-chart-label" onClick={() => onSelect(trial.id)}><strong>{trial.label}</strong><small>{trial.candidate}</small></button>
            <div className="trial-chart-signals">{(['target', 'interferent'] as const).map(key => {
              const value = analysis.values[key]
              const spread = analysis.deviations[key]
              return <div className={`trial-chart-signal ch-${key}`} key={key} role="img" aria-label={`${trial.label}, ${key}: ${signalSummary(value, spread)} ${unit}, ${analysis.samples[key].length} samples`}>
                <span className="trial-chart-zero" style={{ left: `${position(0)}%` }} />
                {value !== null && <>
                  <span className="trial-chart-range" style={{ left: `${position(value - (spread ?? 0))}%`, width: `${position(value + (spread ?? 0)) - position(value - (spread ?? 0))}%` }} />
                  <span className="trial-chart-mean" style={{ left: `${position(value)}%` }} />
                </>}
              </div>
            })}</div>
            <div className="trial-chart-values"><span>{signalSummary(analysis.values.target, analysis.deviations.target)}</span><span>{signalSummary(analysis.values.interferent, analysis.deviations.interferent)}</span></div>
          </div>)}
          <div className="trial-chart-axis" aria-hidden="true"><div><span>{formatSignal(lower)}</span><span>{formatSignal(upper)}</span></div></div>
        </figure>
      })}

      <section className="trial-detail" aria-label="Results by trial">
        <div className="trial-section-heading"><h3>Trial details</h3><span>Open a trial to see its full result</span></div>
        <div className="lab-table-scroll"><table className="trial-comparison-table" aria-label="Trial comparison">
          <thead><tr><th scope="col">Trial</th><th scope="col">Target · mean ± SD</th><th scope="col">Selectivity</th><th scope="col">Samples / channel</th></tr></thead>
          <tbody>{completed.map(({ trial, analysis }) => {
            const counts = channels.map(channel => analysis.samples[channel.key].length)
            const sameCount = new Set(counts).size === 1
            const targetUnit = trial.readings[2]?.unit || ''
            return <tr key={trial.id}>
              <th scope="row"><button type="button" onClick={() => onSelect(trial.id)}><strong>{trial.label}<ArrowUpRight size={13} aria-hidden="true" /></strong><small>{trial.candidate} · Round {trial.round}</small></button></th>
              <td><span>{signalSummary(analysis.values.target, analysis.deviations.target)}</span><small>{targetUnit || 'No target reading'}</small></td>
              <td>{analysis.selectivity === null ? '—' : formatRatio(analysis.selectivity)}{!analysis.unitsMatch && <small>Mixed units</small>}</td>
              <td title={channels.map(channel => `${channel.label}: ${analysis.samples[channel.key].length}`).join(', ')}>{sameCount ? counts[0] : `${Math.min(...counts)}–${Math.max(...counts)}`}</td>
            </tr>
          })}</tbody>
        </table></div>
        <p className="muted trial-summary-note">Selectivity compares target and interferent means after subtracting the blank. {completed.length === 1 ? 'Your next completed trial will appear alongside this one.' : 'Variation is calculated from the individual sample readings.'}</p>
      </section>
    </> : <div className="trial-summary-empty"><FlaskConical size={28} aria-hidden="true" /><h3>Your trials, together</h3><p className="muted">Complete a trial to see its sample measurements here. As you add trials, their results will be compared side by side.</p></div>}

    {pending.length > 0 && <section className="trial-pending" aria-label="Unfinished trials"><h3>Still in progress</h3><p className="muted trial-summary-note">These trials join the comparison once they are complete.</p><ul>{pending.map(trial => <li key={trial.id}><button type="button" onClick={() => onSelect(trial.id)}><span>{trial.label} <small>· {trial.candidate}</small></span><span className={`chip ${trial.status === 'paused' ? 'chip-warn' : ''}`}>{trial.status === 'paused' ? 'Paused' : 'In progress'}<ArrowUpRight size={13} aria-hidden="true" /></span></button></li>)}</ul></section>}
  </section>
}
