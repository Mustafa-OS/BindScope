import type { RunResult } from './api'

/** A shortlist is not the generated pool. Older runs may not record the pool at all. */
export function runCounts(run: RunResult) {
  const counts = run.design_counts
  const requested = counts?.requested ?? run.job_spec?.n_designs
  const analysisRequested = counts?.analysis_requested ?? run.job_spec?.n_candidates
  const generated = counts?.generated ?? null
  const analysed = counts?.analysed ?? run.candidates?.length ?? 0
  const shortlisted = counts?.shortlisted ?? run.candidates?.length ?? 0
  const saved = counts ? counts.source !== 'live' : run.use_fixtures === true || /fixture|placeholder/i.test(run.stages?.design?.detail ?? '')
  const generation = generated !== null ? `${generated} generated`
    : saved ? 'Saved design results'
    : requested === undefined ? 'Waiting for batch size'
    : `${requested} designs requested`
  const analysis = analysisRequested === undefined ? `${analysed} analysed` : `${analysed} of ${analysisRequested} analysed`
  return { requested, analysisRequested, generated, shortlisted, analysed, saved, generation, analysis, summary: `${generation} · ${analysis}` }
}
