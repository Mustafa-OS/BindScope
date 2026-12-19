import type { Candidate as ApiCandidate, Target } from '../api'
import { linkFor, useRun } from '../live'
import { DEFAULT_ANALYSIS_COUNT } from '../designCounts'

/**
 * The candidate shape the interface renders, and the statistics drawn from a set of them.
 *
 * The fixture below is the fallback so every page renders with no backend. A real design
 * run is mapped into the same shape, so the explorer, filters, comparison and charts work
 * unchanged. Numbers a run does not supply stay undefined and are shown as not available —
 * never as a zero.
 */
export type Candidate = {
  id: string
  confidence: number | null
  length: number
  status: 'Ready' | 'Needs review'
  /** Buried interface area, Å². Fixture only. */
  interface?: number
  /** Net charge at pH 7. Fixture only. */
  charge?: number
  /** Mean residue hydropathy. Fixture only. */
  hydrophobicity?: number
  /** Predicted folding free energy, kcal/mol. More negative is more stable. Fixture only. */
  stability?: number
  /** The design's own amino acid sequence, when a run supplied one. */
  sequence?: string
}

/** A small deterministic spread, so the fixture looks like a real set without being random. */
const spread = (seed: number, low: number, high: number, step = 1) => {
  const value = low + (((seed * 2654435761) % 1000) / 1000) * (high - low)
  return Math.round(value / step) * step
}

const build = (number: number, confidence: number | null, length: number): Candidate => ({
  id: `C-${String(number).padStart(2, '0')}`,
  confidence,
  length,
  status: confidence === null ? 'Needs review' : 'Ready',
  interface: spread(number * 7 + 3, 620, 1180, 5),
  charge: spread(number * 13 + 11, -4, 4, 0.5),
  hydrophobicity: spread(number * 17 + 5, -0.62, 0.34, 0.01),
  stability: spread(number * 23 + 2, -13.4, -3.8, 0.1),
})

export const candidates: Candidate[] = [
  build(1, 78, 106), build(2, 81, 110), build(5, 82, 98), build(7, 84, 104), build(8, 73, 112),
  ...Array.from({ length: DEFAULT_ANALYSIS_COUNT }, (_, index) => index + 1)
    .filter(number => ![1, 2, 5, 7, 8].includes(number))
    .map(number => build(number, [6, 9].includes(number) ? null : 68 + ((number * 7) % 18), 96 + ((number * 3) % 22))),
]

/** What each number means, which way is better, and how to draw it. */
export type Property = {
  key: 'confidence' | 'interface' | 'stability' | 'hydrophobicity' | 'charge' | 'length'
  label: string
  unit: string
  /** Which direction counts as stronger evidence, where the method supports that reading at all. */
  better: 'high' | 'low' | 'none'
  note: string
  domain: [number, number]
  format: (value: number) => string
}

export const properties: Property[] = [
  { key: 'confidence', label: 'Structure confidence', unit: '', better: 'high', note: 'Confidence in the predicted fold or interface. Not evidence of binding.', domain: [0, 100], format: value => value.toFixed(0) },
  { key: 'interface', label: 'Interface area', unit: 'Å²', better: 'high', note: 'Buried area in the predicted complex.', domain: [600, 1200], format: value => value.toFixed(0) },
  { key: 'stability', label: 'Predicted stability', unit: 'kcal/mol', better: 'low', note: 'Lower is more stable in this illustrative model.', domain: [-14, -3], format: value => value.toFixed(1) },
  { key: 'hydrophobicity', label: 'Hydrophobicity', unit: 'GRAVY', better: 'none', note: 'A design property, not a quality score.', domain: [-0.7, 0.4], format: value => value.toFixed(2) },
  { key: 'charge', label: 'Net charge', unit: 'at pH 7', better: 'none', note: 'A design property, not a quality score.', domain: [-4.5, 4.5], format: value => (value > 0 ? `+${value.toFixed(1)}` : value.toFixed(1)) },
  { key: 'length', label: 'Sequence length', unit: 'aa', better: 'none', note: 'Residue count of the designed binder.', domain: [90, 120], format: value => value.toFixed(0) },
]

export const valueOf = (candidate: Candidate, property: Property): number | null =>
  property.key === 'confidence' ? candidate.confidence : candidate[property.key] ?? null

/** Where a value sits in its domain, 0–1, with the better end always to the right. */
export function position(value: number, property: Property) {
  const [low, high] = property.domain
  const fraction = Math.max(0, Math.min(1, (value - low) / (high - low)))
  return property.better === 'low' ? 1 - fraction : fraction
}

/* Statistics are computed over whichever set is on screen, fixture or live. */

export const scoredIn = (set: Candidate[]) => set.filter(candidate => candidate.confidence !== null)

/** 1-based rank by structure confidence, highest first. No score means no rank. */
export function confidenceRank(candidate: Candidate, set: Candidate[]) {
  if (candidate.confidence === null) return null
  return scoredIn(set).filter(other => other.confidence! > candidate.confidence!).length + 1
}

export function confidenceAverage(set: Candidate[]) {
  const scored = scoredIn(set)
  return scored.length ? scored.reduce((sum, candidate) => sum + candidate.confidence!, 0) / scored.length : null
}

/** Ten equal bins cover 0–100; only the final bin includes its upper edge. */
export function confidenceHistogram(set: Candidate[]) {
  const buckets = Array.from({ length: 10 }, (_, index) => ({ from: index * 10, to: (index + 1) * 10, count: 0 }))
  for (const candidate of scoredIn(set)) {
    const index = bucketOf(candidate.confidence!, buckets)
    if (index >= 0) buckets[index].count += 1
  }
  return buckets
}

export const bucketOf = (confidence: number, buckets: { from: number; to: number }[]) =>
  buckets.findIndex((bucket, index) => confidence >= bucket.from && (confidence < bucket.to || (index === buckets.length - 1 && confidence === bucket.to)))

/* ------------------------------------------------------------------ */
/* Live candidates                                                      */
/*                                                                      */
/* One honest difference: the fixture calls its number pLDDT. A real run */
/* reports iPTM, interface confidence between the binder and the target, */
/* which is a different quantity. `metric` carries the right label so the */
/* interface never shows a number under the wrong name.                  */

export interface LiveCandidates {
  candidates: Candidate[]
  metric: 'pLDDT' | 'iPTM'
  /** A run supplied these candidates, rather than the built-in fixture. */
  live: boolean
  /** Where a run's numbers came from. A live run that fails falls back to a saved
   *  result, so this is not the same question as whether a run exists. */
  source: 'tamarind' | 'saved' | 'none'
  /** The target the run designed against, when a run supplied one. */
  target: Target | null
  detail: Map<string, ApiCandidate>
  run: ReturnType<typeof useRun>['run']
}

export function useCandidates(projectId: string): LiveCandidates {
  // Follow the same run subscription as generation. Moving into the design
  // viewer does not remount this workspace, so a one-time fetch would leave
  // completed jobs showing the fixture instead of their returned candidates.
  const { run } = useRun(projectId)
  if (!run) {
    const linked = !!linkFor(projectId).runId
    return { candidates: linked ? [] : candidates, metric: linked ? 'iPTM' : 'pLDDT', live: linked, source: 'none', target: null, detail: new Map(), run: null }
  }
  const stageDetail = run.stages?.design?.detail ?? ''
  const replayed = run.design_counts ? run.design_counts.source !== 'live' : run.use_fixtures === true || /fixture|placeholder/i.test(stageDetail)
  const target = run.identified_target ?? run.job_spec?.target ?? null

  // A run supplies identity and interface confidence. The fixture-only design
  // properties stay undefined, and the interface says so rather than inventing them.
  const mapped: Candidate[] = (run.candidates ?? []).map(candidate => ({
    id: candidate.design_id,
    confidence: candidate.target_iptm == null ? null : Math.round(candidate.target_iptm * 100),
    length: candidate.length ?? candidate.sequence?.length ?? 0,
    sequence: candidate.sequence,
    status: candidate.flags?.includes('not_selective') || candidate.target_iptm == null ? 'Needs review' : 'Ready',
  }))
  return { candidates: mapped, metric: 'iPTM', live: true, source: replayed ? 'saved' : 'tamarind', target, detail: new Map((run.candidates ?? []).map(candidate => [candidate.design_id, candidate])), run }
}
