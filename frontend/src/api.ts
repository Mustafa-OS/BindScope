/* The backend this workspace runs on.

   Everything the interface shows about a molecule comes from here, and the
   backend in turn gets it from UniProt, PubChem or the RCSB. Nothing is
   invented on this side. */

const BASE = import.meta.env.VITE_API ?? 'http://127.0.0.1:8000'

export interface ToolCall { tool: string; summary: string; ok: boolean }
export interface IntakeMessage { role: string; text: string; turn_id?: string }
export interface ResearchActivity {
  id: string; turn_id: string
  kind: 'reasoning' | 'response' | 'tool'
  title: string; text: string
  status: 'running' | 'completed' | 'failed'
  started_at: string; finished_at?: string
}
export interface FollowUpQuestion {
  id: string; question: string; context?: string; options: string[]
}
export interface Target {
  name: string; accession?: string | null; uniprot?: string | null
  pdb_id?: string | null; resolution_a?: number | null
  organism?: string | null; length?: number | null
  sample_context?: string | null; why?: string | null
  interferents?: { name: string; why?: string }[]
  verified_against?: string
}
export interface IntakeState {
  conversation_id: string
  busy: boolean
  error?: string | null
  messages: IntakeMessage[]
  tool_calls: ToolCall[]
  target: Target | null
  activity?: ResearchActivity[]
  question?: FollowUpQuestion | null
  turn_id?: string
  busy_at?: string | null
  finished_at?: string | null
}
export interface CandidateStructure {
  url: string
  format: 'pdb' | 'mmcif'
  source: 'tamarind'
  method: 'Boltz-2' | 'BoltzGen'
  kind: 'complex'
  label: string
}
export interface Candidate {
  design_id: string; sequence: string; length: number; modality: string
  target_iptm: number; target_confidence?: number | null
  interferents: { name: string; iptm: number }[]
  selectivity_margin: number; worst_interferent?: string | null
  flags: string[]
  structure?: CandidateStructure | null
  agreement?: { compared: boolean; agree?: boolean; gap?: number
                boltz2_iptm?: number; alphafold_iptm?: number; note?: string }
}
export interface RunResult {
  run_id: string; request: string; state: string
  stage: string | null
  stages: Record<string, { status: string; detail?: string | null; at?: string
                           started_at?: string; finished_at?: string }>
  job_spec?: { target?: Target; modality?: string; n_designs?: number; n_candidates?: number
               validation_assay?: string; interferents?: { name: string }[] }
  identified_target?: Target
  design_counts?: {
    requested: number; analysis_requested: number
    generated: number | null; shortlisted: number; analysed: number
    source: 'live' | 'fixture' | 'placeholder'; job_name?: string
  }
  candidates: Candidate[]
  selectivity?: { interferents: string[]; rows: {
    design_id: string; target_iptm: number
    interferent_iptm: (number | null)[]; selectivity_margin: number
    flags: string[] }[] }
  /** False when the run actually submitted jobs; true when it replayed saved results. */
  use_fixtures?: boolean
  protocol?: Record<string, unknown>
  protocol_problems?: string[]
  plan_source?: string | null
  repairs?: string[]
  identity_summary?: { checked: number; verified: number; corrected: number
                       mismatched: number }
  error?: string | null
}

async function get<T>(path: string): Promise<T> {
  const r = await fetch(BASE + path)
  if (!r.ok) throw new Error(`${path} returned ${r.status}`)
  return r.json() as Promise<T>
}

async function post<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  })
  if (!r.ok) throw new Error(`${path} returned ${r.status}`)
  return r.json() as Promise<T>
}

export interface PlanStepPayload {
  short: string; heading: string; planTitle: string
  handsOn: number; wait: number
  instruction: string; actions: string[]; needs: string[]
  why: string; watch?: string
}

export const api = {
  base: BASE,
  /** The six bench steps for a run, named with its real target and
   *  interferents. buildPlan() can draw a generic session without the backend;
   *  this one knows which molecules are in which channel. */
  benchPlan: (runId: string, readout: string, equipment: string) =>
    get<{ run_id: string; steps: PlanStepPayload[] }>(
      `/run/${runId}/bench-plan?readout=${encodeURIComponent(readout)}`
      + `&equipment=${encodeURIComponent(equipment)}`),
  health: () => get<{ ok: boolean; plan_source?: string; standin_model: string
                      supabase?: { configured: boolean; reachable?: boolean } }>('/health'),
  // Returns at once; subscribe to /events for incremental snapshots.
  intake: (text: string, conversationId?: string | null) =>
    post<IntakeState>('/intake', { text, conversation_id: conversationId ?? null }),
  intakeState: (cid: string) => get<IntakeState>(`/intake/${cid}`),
  intakeEvents: (cid: string) => new EventSource(`${BASE}/intake/${cid}/events`),
  // Omitted means a live design run; true replays the saved results instead.
  start: (cid: string, useFixtures = false) => post<{ run_id: string }>(`/intake/${cid}/start`, { use_fixtures: useFixtures }),
  status: (id: string) => get<RunResult>(`/status/${id}`),
  result: (id: string) => get<RunResult>(`/result/${id}`),
  runs: () => get<{ run_id: string; request: string; state: string }[]>('/runs'),
  structureUrl: (pdb: string) => `${BASE}/structure/${pdb}`,
}
