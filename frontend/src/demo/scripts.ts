import type { StepStatus, Variant, WorkflowDefinition, WorkflowEvent } from './workflow'
import { DEFAULT_ANALYSIS_COUNT, DEFAULT_DESIGN_COUNT } from '../designCounts'

/**
 * Sample UI events for demo mode. Each script is the list of events a live backend would
 * push for one workflow, with fixed timestamps (milliseconds from the start of the run).
 * Nothing here calls a service. To go live, emit the same events from real responses.
 */
export type WorkflowId = 'generation' | 'plan' | 'analysis'

const status = (at: number, step: string, value: StepStatus, extra: { detail?: string; error?: string } = {}): WorkflowEvent => ({ at, type: 'step.status', step, status: value, ...extra })
const output = (at: number, step: string, value: unknown): WorkflowEvent => ({ at, type: 'step.output', step, output: value })
const activity = (at: number, message: string): WorkflowEvent => ({ at, type: 'activity', message })
const progress = (at: number, ready: number, total: number): WorkflowEvent => ({ at, type: 'progress', ready, total })
const queueAll = (steps: string[]) => steps.map(step => status(0, step, 'queued'))

/** The failure path is the success path cut short: one step fails and nothing later arrives. */
function finish(steps: string[], events: WorkflowEvent[], variant: Variant, failure: { step: string; at: number; error: string }): WorkflowDefinition {
  const ordered = [...events].sort((a, b) => a.at - b.at)
  if (variant === 'success') return { steps, events: ordered, duration: ordered[ordered.length - 1].at, failAt: failure.at }
  const past = ordered.filter(event => event.at < failure.at)
  const previous = [...past].reverse().find(event => event.type === 'step.status' && event.step === failure.step)
  // Keep the last reported progress in the failure event; checked designs are retained.
  const detail = previous?.type === 'step.status' ? previous.detail : undefined
  return { steps, events: [...past, status(failure.at, failure.step, 'failed', { error: failure.error, detail })], duration: failure.at, failAt: failure.at }
}

/* Generation: Tamarind jobs. `detail` carries the provider's own job status. */
export const generationSteps = [
  { id: 'brief', title: 'Design brief prepared', description: 'Target and constraints confirmed.' },
  { id: 'generate', title: 'Generating candidates', description: 'Binder design batch.' },
  { id: 'structure', title: 'Structure checks', description: 'Complex prediction for each candidate.' },
]
function generation(variant: Variant): WorkflowDefinition {
  const steps = generationSteps.map(step => step.id)
  const events = [
    status(0, 'brief', 'running'), status(0, 'generate', 'queued'), status(0, 'structure', 'queued'), progress(0, 0, DEFAULT_DESIGN_COUNT), activity(0, 'Target confirmed'),
    status(1200, 'brief', 'completed'), status(1200, 'generate', 'queued', { detail: 'In Queue' }), activity(1200, 'Design batch submitted'),
    status(2000, 'generate', 'running', { detail: 'Running' }),
    ...[10, 20, 30, 40, DEFAULT_DESIGN_COUNT].map((ready, index) => progress(2700 + index * 750, ready, DEFAULT_DESIGN_COUNT)), activity(2700, 'First designs returned'),
    status(5700, 'generate', 'completed', { detail: 'Complete' }), status(5700, 'structure', 'running', { detail: `0 of ${DEFAULT_ANALYSIS_COUNT} analysed` }), activity(5700, 'Candidate analysis started'),
    ...[3, 6, 9].map((checked, index) => status(6600 + index * 900, 'structure', 'running', { detail: `${checked} of ${DEFAULT_ANALYSIS_COUNT} analysed` })),
    status(9300, 'structure', 'completed', { detail: `${DEFAULT_ANALYSIS_COUNT} of ${DEFAULT_ANALYSIS_COUNT} analysed` }), activity(9300, 'Preview complete'),
  ]
  return finish(steps, events, variant, { step: 'structure', at: 7700, error: `The structure check stopped after 6 of ${DEFAULT_ANALYSIS_COUNT} candidates. Generated candidates are kept.` })
}

/* Lab plan: the tuned lab model drafts one plan step at a time. */
export const planStepId = (index: number) => `step-${index}`
function plan(variant: Variant): WorkflowDefinition {
  const steps = ['context', ...Array.from({ length: 6 }, (_, index) => planStepId(index))]
  const events = [...queueAll(steps), status(100, 'context', 'running'), status(700, 'context', 'completed')]
  for (let index = 0; index < 6; index++) events.push(status(700 + index * 380, planStepId(index), 'running'), status(1080 + index * 380, planStepId(index), 'completed'))
  return finish(steps, events, variant, { step: planStepId(3), at: 2100, error: 'The draft for this step did not pass validation. Regenerate it to continue.' })
}

/* Analysis: checks and arithmetic in code, then the tuned molecular model writes the interpretation. */
export const analysisSteps = [
  { id: 'quality', title: 'Check data' },
  { id: 'metrics', title: 'Calculate metrics' },
  { id: 'compare', title: 'Match predictions' },
  { id: 'interpret', title: 'Write interpretation' },
]
function analysis(variant: Variant): WorkflowDefinition {
  const steps = analysisSteps.map(step => step.id)
  const times: [number, number][] = [[100, 600], [600, 1300], [1300, 1800], [1800, 2900]]
  const events = [...queueAll(steps), ...steps.flatMap((step, index) => [status(times[index][0], step, 'running'), status(times[index][1], step, 'completed')])]
  return finish(steps, events, variant, { step: 'interpret', at: 2600, error: 'The interpretation timed out. Measured and calculated results are unaffected.' })
}

export const definitions: Record<WorkflowId, (variant: Variant, param: string) => WorkflowDefinition> = { generation, plan, analysis }
