import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { bucketOf, confidenceAverage, confidenceHistogram, confidenceRank, position, properties, scoredIn, valueOf, type Candidate, type Property } from './candidateData'
import './candidate-stats.css'

type Inspection<Key> = { key: Key; anchor: HTMLElement }

function useInspection<Key>() {
  const [hovered, setHovered] = useState<Inspection<Key> | null>(null)
  const [focused, setFocused] = useState<Inspection<Key> | null>(null)
  return {
    current: hovered ?? focused,
    hover: (key: Key, anchor: HTMLElement) => setHovered({ key, anchor }),
    focus: (key: Key, anchor: HTMLElement) => { setHovered(null); setFocused({ key, anchor }) },
    leave: () => setHovered(null),
    blur: () => setFocused(null),
    dismiss: () => { setHovered(null); setFocused(null) },
  }
}

/** Fixed to the viewport so scrollable comparison columns never crop hover details. */
function ChartTooltip({ id, anchor, children, onDismiss }: { id: string; anchor: HTMLElement; children: ReactNode; onDismiss: () => void }) {
  const tooltip = useRef<HTMLDivElement>(null)
  const dismiss = useRef(onDismiss)
  dismiss.current = onDismiss
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    // A retained keyboard focus should not compete with a newly inspected graph.
    const closePrevious = (event: Event) => { if ((event as CustomEvent<string>).detail !== id) dismiss.current() }
    window.dispatchEvent(new CustomEvent('biosensor:chart-inspection', { detail: id }))
    window.addEventListener('biosensor:chart-inspection', closePrevious)
    return () => window.removeEventListener('biosensor:chart-inspection', closePrevious)
  }, [id])
  useLayoutEffect(() => {
    const place = () => {
      if (!tooltip.current) return
      const rect = anchor.getBoundingClientRect()
      const viewport = anchor.closest('.candidate-viewer-column')?.getBoundingClientRect()
      if (rect.bottom < Math.max(0, viewport?.top ?? 0) || rect.top > Math.min(innerHeight, viewport?.bottom ?? innerHeight)) {
        onDismiss()
        return
      }
      const box = tooltip.current.getBoundingClientRect()
      const left = Math.max(12, Math.min(innerWidth - box.width - 12, rect.left + rect.width / 2 - box.width / 2))
      const preferredTop = rect.top >= box.height + 20 ? rect.top - box.height - 10 : rect.bottom + 10
      const top = Math.max(12, Math.min(innerHeight - box.height - 12, preferredTop))
      setPosition({ left, top })
    }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onDismiss() }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); window.removeEventListener('keydown', onKey) }
  }, [anchor, children, onDismiss])
  return createPortal(<div ref={tooltip} id={id} role="tooltip" className="candidate-chart-tooltip"
    style={{ left: position?.left ?? 0, top: position?.top ?? 0, visibility: position ? 'visible' : 'hidden' }}>{children}</div>, document.body)
}


/** Confidence across the whole set, with the inspected candidate's bucket marked. */
export function ConfidenceDistribution({ candidate, set, metric }: { candidate: Candidate; set: Candidate[]; metric: string }) {
  const tooltipId = useId()
  const inspection = useInspection<number>()
  const buckets = confidenceHistogram(set)
  const tallest = Math.max(1, ...buckets.map(bucket => bucket.count))
  const average = confidenceAverage(set)
  const averageLabel = average === null ? null : Number(average.toFixed(1))
  const scored = scoredIn(set).length
  const active = candidate.confidence === null ? -1 : bucketOf(candidate.confidence, buckets)
  const inspected = inspection.current
  const range = (index: number) => `${buckets[index].from}–${index === buckets.length - 1 ? buckets[index].to : `<${buckets[index].to}`}`
  const members = inspected ? scoredIn(set).filter(item => bucketOf(item.confidence!, buckets) === inspected.key) : []
  return <figure className="stat-card">
    <figcaption><span>{metric} across the set</span><span className="stat-note">{scored} scored</span></figcaption>
    <div className="histogram" role="group" aria-label={`${metric} distribution across ${scored} candidates, on a 0 to 100 scale. ${candidate.id} ${candidate.confidence === null ? 'has no score' : `scores ${candidate.confidence}`}.${averageLabel === null ? '' : ` Set average ${averageLabel}.`}`}>
      {buckets.map((bucket, index) => <button type="button" key={bucket.from}
        className={`histogram-bar ${index === active ? 'is-active' : ''} ${inspected?.key === index ? 'is-inspected' : ''}`}
        data-from={bucket.from} data-to={bucket.to} data-count={bucket.count}
        aria-label={`${metric} ${range(index)}: ${bucket.count} ${bucket.count === 1 ? 'candidate' : 'candidates'}`}
        aria-describedby={inspected?.key === index ? tooltipId : undefined}
        onPointerEnter={event => { if (event.pointerType !== 'touch') inspection.hover(index, event.currentTarget) }} onPointerLeave={inspection.leave}
        onFocus={event => inspection.focus(index, event.currentTarget)} onBlur={inspection.blur}
        onClick={event => inspection.focus(index, event.currentTarget)}
        onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); inspection.dismiss() } }}>
        <i style={{ flex: 'none', height: `${(bucket.count / tallest) * 75}%` }} />
        <small>{index === buckets.length - 1 ? `${bucket.from}–100` : bucket.from}</small>
      </button>)}
    </div>
    {inspected && <ChartTooltip id={tooltipId} anchor={inspected.anchor} onDismiss={inspection.dismiss}>
      <strong>{metric} {range(inspected.key)}</strong>
      <span>{members.length} {members.length === 1 ? 'candidate' : 'candidates'} in this range</span>
      {members.length ? <ul className="chart-tooltip-candidates">{members.map(item => <li key={item.id} className={item.id === candidate.id ? 'is-current' : ''}><span>{item.id}{item.id === candidate.id ? ' · viewing' : ''}</span><b>{item.confidence} / 100</b></li>)}</ul>
        : <p>No candidates scored in this range.</p>}
    </ChartTooltip>}
    <p className="stat-foot">{candidate.confidence === null || average === null
      ? <>No score for {candidate.id}.</>
      : <><strong>{candidate.id}</strong> is {candidate.confidence === average ? 'at' : candidate.confidence > average ? 'above' : 'below'} the set average · {averageLabel}</>}</p>
  </figure>
}

/** Each property as a bar against the set's range, with the set average marked. */
export function PropertyBars({ candidate, set, keys }: { candidate: Candidate; set: Candidate[]; keys?: Property['key'][] }) {
  const tooltipId = useId()
  const inspection = useInspection<Property['key']>()
  const shown = properties.filter(property => (keys ?? ['interface', 'stability', 'hydrophobicity', 'charge']).includes(property.key))
  return <dl className="property-bars">{shown.map(property => {
    const value = valueOf(candidate, property)
    const present = set.map(item => valueOf(item, property)).filter((item): item is number => item !== null)
    const average = present.length ? present.reduce((sum, item) => sum + item, 0) / present.length : null
    const inspected = inspection.current?.key === property.key ? inspection.current : null
    const number = (value: number) => Number(value.toFixed(2))
    const unit = property.unit ? ` ${property.unit}` : ''
    return <div key={property.key} className={`property-bar ${property.better === 'none' ? 'is-neutral' : ''} ${inspected ? 'is-inspected' : ''}`}
      onPointerEnter={event => { if (event.pointerType !== 'touch') inspection.hover(property.key, event.currentTarget) }} onPointerLeave={inspection.leave}>
      <dt>{property.label}<small>{property.unit}</small></dt>
      <dd>
        <button type="button" className="property-inspect"
          aria-label={`${property.label} for ${candidate.id}: ${value === null ? 'Not available' : `${property.format(value)}${unit}`}`}
          aria-describedby={inspected ? tooltipId : undefined}
          onFocus={event => inspection.focus(property.key, event.currentTarget)} onBlur={inspection.blur}
          onClick={event => inspection.focus(property.key, event.currentTarget)}
          onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); inspection.dismiss() } }}>
          <span className="property-track" aria-hidden="true">
            {value !== null && <span className="property-fill" style={{ width: `${position(value, property) * 100}%` }} />}
            {average !== null && <span className="property-average" style={{ left: `${position(average, property) * 100}%` }} />}
          </span>
          <strong>{value === null ? '—' : property.format(value)}</strong>
        </button>
      </dd>
      {inspected && <ChartTooltip id={tooltipId} anchor={inspected.anchor} onDismiss={inspection.dismiss}>
        <strong>{property.label}</strong>
        <div className="chart-tooltip-values">
          <span>{candidate.id}</span><b>{value === null ? 'Not available' : `${property.format(value)}${unit}`}</b>
          <span>Set average</span><b>{average === null ? 'Not available' : `${number(average)}${unit}`}</b>
          <span>Set range</span><b>{present.length ? `${number(Math.min(...present))}–${number(Math.max(...present))}${unit}` : 'Not available'}</b>
        </div>
        <p>{value === null ? 'This property was not returned for this candidate. ' : ''}{property.note}</p>
      </ChartTooltip>}
    </div>
  })}</dl>
}

/** The headline number, its rank in the set, and what it does not tell you. */
export function ConfidenceSummary({ candidate, set, metric }: { candidate: Candidate; set: Candidate[]; metric: string }) {
  const rank = confidenceRank(candidate, set)
  const scored = scoredIn(set).length
  return <div className="stat-card stat-headline">
    <div>
      <span className="stat-label">Structure confidence</span>
      {candidate.confidence === null
        ? <p className="stat-missing">Not available<small>This candidate returned no score.</small></p>
        : <p className="stat-value">{candidate.confidence}<span>/ 100 {metric}</span></p>}
    </div>
    {rank !== null && <span className="stat-rank" title={`Ranked by ${metric} among ${scored} scored candidates`}>#{rank}<small>of {scored}</small></span>}
  </div>
}

/** A compact gauge for one candidate, used in list rows and comparison columns. */
export function MiniGauge({ value, label }: { value: number | null; label?: string }) {
  const filled = value === null ? 0 : Math.max(0, Math.min(1, value / 100))
  return <span className={`mini-gauge ${value === null ? 'is-empty' : ''}`} role="img" aria-label={`${label ? `${label}: ` : ''}${value === null ? 'No score' : `${value} of 100`}`}>
    <span style={{ width: `${filled * 100}%` }} />
  </span>
}
