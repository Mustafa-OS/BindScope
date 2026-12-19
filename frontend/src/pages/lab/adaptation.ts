import type { RunResult } from '../../api'

export type AdaptationStage = {
  id: string
  title: string
  summary: string
  actions: string[]
  equipment: string[]
  consumables: string[]
  checkpoint: string
  modelParameters: { label: string; value: string }[]
  durationHours?: number
  waitDays?: number
}

export type LabAdaptation = {
  candidateId: string
  targetName: string
  proteinSequence: string
  proteinSource: 'run' | 'demo' | 'missing'
  dna: {
    sequence: string
    source: 'reverse-translation' | 'demo' | 'missing'
    label: string
    note: string
    exportable: boolean
  }
  plan: {
    source: 'model' | 'demo'
    sourceLabel: string
    goal: string
    stages: AdaptationStage[]
    controls: string[]
    notes: string[]
    issue?: string
    /** The run is still writing this candidate's plan. Distinct from a run
     *  that finished without one: the screen is waiting, not falling back. */
    pending?: boolean
  }
}

// Existing placeholder D07 from data/fixtures/c-reactive-protein.json. This is
// an interface example, never a replacement for a missing run sequence.
const DEMO_PROTEIN = 'QVQLVESGGGLVQPGGSLRLSCAASSKDSWYLMWVRQAPGKGLEWVSYCCEPFCITSPRFTISRDNSKNTLYLQMNSLRAEDTAVYYCQNTMKDFECMVDWHCIWGQGTLVTVSS'

// One representative standard-code codon per residue, NOT codon optimisation.
// https://www.ncbi.nlm.nih.gov/Taxonomy/Utils/wprintgc.cgi
const CODONS: Record<string, string> = {
  A: 'GCT', C: 'TGT', D: 'GAT', E: 'GAA', F: 'TTT', G: 'GGT', H: 'CAT',
  I: 'ATT', K: 'AAA', L: 'CTG', M: 'ATG', N: 'AAT', P: 'CCT', Q: 'CAG',
  R: 'CGT', S: 'TCT', T: 'ACT', V: 'GTT', W: 'TGG', Y: 'TAT',
}

const text = (value: unknown): string => typeof value === 'string' ? value.trim() : ''
const strings = (value: unknown): string[] => Array.isArray(value) ? value.map(text).filter(Boolean) : []
const record = (value: unknown): Record<string, unknown> | null => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
const nonnegativeNumber = (value: unknown): number | undefined => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined

/** A deterministic encoding of the supplied residues, with no invented vector,
 * tag, start or stop sequence. A protein does not determine a unique DNA sequence. */
function reverseTranslate(sequence: string): string {
  if (!sequence || !/^[ACDEFGHIKLMNPQRSTVWY]+$/.test(sequence)) return ''
  return [...sequence].map(residue => CODONS[residue]).join('')
}

function demoStages(candidateId: string, targetName: string, interferents: string[]): AdaptationStage[] {
  const panel = interferents.length ? interferents.join(', ') : 'the project’s interferent panel'
  return [
    {
      id: 'setup', title: 'Experimental setup',
      summary: 'Choose how the selected protein will be made and how its binding will be measured.',
      actions: [
        `Review the gene construct for ${candidateId}, including the expression vector and any purification tag.`,
        'Match the expression host and available equipment to the protein’s folding and processing needs.',
        `Prepare an assay design for ${targetName}, ${panel}, and the controls.`,
      ],
      equipment: ['Expression and assay equipment selected for this protein'],
      consumables: ['Reviewed gene construct', 'Expression host', 'Target and interferent reference materials'],
      checkpoint: 'The construct, host, materials and assay layout have been reviewed together.',
      modelParameters: [
        { label: 'Host & vector', value: 'Chosen by the custom Adaption model' },
        { label: 'Expression strategy', value: 'Tailored to the selected protein' },
      ],
    },
    {
      id: 'grow', title: 'Grow & express',
      summary: 'For the bacterial demo route, the cells carry the gene and produce the selected protein.',
      actions: [
        'Establish and verify the expression culture using the reviewed construct and local procedure.',
        `Grow the culture and express ${candidateId} under the protein-specific conditions in the final plan.`,
        'Record growth observations and check whether the protein is produced in a recoverable form.',
      ],
      equipment: ['Culture equipment', 'Growth measurement equipment'],
      consumables: ['Verified expression culture', 'Culture materials specified by the final plan'],
      checkpoint: 'The expression check supports moving to protein recovery.',
      modelParameters: [
        { label: 'Growth conditions', value: 'Supplied by the custom Adaption model' },
        { label: 'Expression conditions', value: 'Supplied by the custom Adaption model' },
      ],
    },
    {
      id: 'harvest', title: 'Harvest & purify',
      summary: 'Recover the protein from the cells or culture medium and check its quality before testing.',
      actions: [
        'Collect the fraction containing the expressed protein, as specified for the chosen expression system.',
        'Recover and purify the protein using a method compatible with its properties and any purification tag.',
        'Check protein identity, purity and concentration; record the recovered batch and its assay compatibility.',
      ],
      equipment: ['Recovery and purification equipment', 'Protein quality measurement equipment'],
      consumables: ['Protein recovery materials', 'Purification materials', 'Assay-compatible storage materials'],
      checkpoint: 'A characterised protein batch is available for the binding assay.',
      modelParameters: [
        { label: 'Recovery & purification', value: 'Tailored to the protein and expression system' },
        { label: 'Quality checks', value: 'Acceptance criteria supplied by the final plan' },
      ],
    },
    {
      id: 'test', title: 'Test & compare',
      summary: `Measure whether ${candidateId} binds ${targetName} and compare its response to possible interferents.`,
      actions: [
        `Test the purified protein against ${targetName} with the assay format chosen for this project.`,
        `Measure ${panel} alongside the target and assay controls using comparable conditions.`,
        'Record replicate measurements and instrument exports, then compare target response, background and cross-reactivity.',
      ],
      equipment: ['Readout equipment matched to the chosen assay'],
      consumables: ['Characterised protein batch', 'Target and interferent reference materials', 'Assay controls'],
      checkpoint: 'Recorded measurements support a decision to repeat, refine or advance this candidate.',
      modelParameters: [
        { label: 'Assay & readout', value: 'Chosen by the custom Adaption model' },
        { label: 'Controls & replicates', value: 'Specified in the protein-specific plan' },
      ],
    },
  ]
}

/** Render actual model content only. No demo actions, equipment or parameters
 * are grafted onto a stage labelled as model output. */
function modelStages(value: unknown): AdaptationStage[] {
  if (!Array.isArray(value) || !value.length) return []
  const stages: AdaptationStage[] = []
  for (const [index, raw] of value.entries()) {
    const stage = record(raw)
    if (!stage || !text(stage.name) || !text(stage.checkpoint)) return []
    const parameters: AdaptationStage['modelParameters'] = []
    const durationHours = nonnegativeNumber(stage.duration_hours)
    const waitDays = nonnegativeNumber(stage.wait_days)
    if (durationHours !== undefined) parameters.push({ label: 'Planned work', value: `${durationHours} hours` })
    if (waitDays !== undefined) parameters.push({ label: 'Planned wait', value: `${waitDays} days` })
    stages.push({
      id: `model-${index + 1}`, title: text(stage.name),
      summary: text(stage.description) || text(stage.checkpoint),
      actions: strings(stage.actions),
      equipment: strings(stage.equipment), consumables: strings(stage.consumables),
      checkpoint: text(stage.checkpoint), modelParameters: parameters,
      durationHours, waitDays,
    })
  }
  return stages
}

/** View model shared by DNA review and the lab-plan preview. A model response
 * is usable only for its own design_id; selecting another candidate cannot
 * silently reuse the top-ranked candidate's protocol. */
export function buildLabAdaptation(candidateId: string, run?: RunResult | null): LabAdaptation {
  const candidate = run?.candidates?.find(item => item.design_id === candidateId)
  const targetName = text(run?.identified_target?.name) || text(run?.job_spec?.target?.name) || 'the selected target'
  const proteinSource: LabAdaptation['proteinSource'] = !run ? 'demo' : candidate?.sequence ? 'run' : 'missing'
  const proteinSequence = (proteinSource === 'demo' ? DEMO_PROTEIN : text(candidate?.sequence)).replace(/\s/g, '').toUpperCase()
  const dnaSequence = reverseTranslate(proteinSequence)
  const missingNote = proteinSequence
    ? 'This protein sequence contains residues that cannot be converted by the demo encoder. A reviewed DNA sequence is needed before export.'
    : 'The selected candidate’s protein sequence is not available. Select a candidate with a sequence to prepare its DNA export.'
  const dna: LabAdaptation['dna'] = {
    sequence: dnaSequence,
    source: !dnaSequence ? 'missing' : proteinSource === 'demo' ? 'demo' : 'reverse-translation',
    label: !dnaSequence ? 'DNA unavailable' : proteinSource === 'demo' ? 'Illustrative demo DNA' : 'Draft reverse translation',
    note: !dnaSequence ? missingNote : proteinSource === 'demo'
      ? 'Illustrative sequence from the saved demo, not this candidate’s verified gene. The FASTA export demonstrates the ordering handoff; it is not synthesis-ready.'
      : 'One possible DNA encoding of this candidate’s amino-acid sequence. It is not codon-optimised or synthesis-ready; vector, tags and expression boundaries still need review.',
    exportable: Boolean(dnaSequence),
  }
  const interferents = candidate?.interferents?.map(item => item.name).filter(Boolean) ?? run?.job_spec?.interferents?.map(item => item.name).filter(Boolean) ?? []
  const protocol = record(run?.protocol)
  const selectedPlan = text(protocol?.design_id) === candidateId
  const stages = selectedPlan ? modelStages(protocol?.stages) : []
  // The plan is written after ranking, so a run that is still going has no
  // protocol yet. That is a wait, not a fallback, and it must not be reported
  // as though the model had failed to produce anything.
  const pending = Boolean(run) && !protocol && run?.state !== 'done' && run?.state !== 'error'
  let issue: string | undefined
  if (pending) issue = 'The fine-tuned model is writing this candidate’s lab plan. The stages below are an example until it lands.'
  else if (protocol && !selectedPlan) issue = `The available model plan is for ${text(protocol.design_id) || 'another candidate'}. This selection shows the demo preview until its own plan is available.`
  else if (protocol && !stages.length) issue = 'The available model plan is incomplete. Showing the demo preview until a complete plan is available.'
  else if (run && !protocol) issue = 'A model plan is not available for this candidate yet. Showing the demo preview.'

  return {
    candidateId, targetName, proteinSequence, proteinSource, dna,
    plan: stages.length ? {
      source: 'model', sourceLabel: text(run?.plan_source) || 'Model output · source not supplied',
      goal: text(protocol?.goal), stages, controls: strings(protocol?.controls),
      notes: [...strings(protocol?.safety_notes), ...(run?.protocol_problems ?? [])],
      issue: run?.protocol_problems?.length ? 'The returned model plan has consistency checks to review.' : undefined,
    } : {
      source: 'demo', pending,
      sourceLabel: pending ? 'Writing on the fine-tuned model, locally'
        : 'Demo preview · custom Adaption model',
      goal: `Produce ${candidateId}, check the recovered protein, then measure binding to ${targetName} and the interferent panel.`,
      stages: demoStages(candidateId, targetName, interferents),
      controls: ['Assay blank', 'Suitable positive control', 'Non-binding reference', 'Each selected interferent'],
      notes: [
        'This is an illustrative workflow, not a validated experimental protocol. No experiment has been performed.',
        'The custom Adaption model will supply protein-specific conditions, materials, checkpoints and assay details. Some proteins need an expression system other than bacteria.',
      ], issue,
    },
  }
}

/** A sequence-only review artifact, explicitly distinct from a vendor order. */
export function dnaFasta(adaptation: LabAdaptation): string {
  if (!adaptation.dna.exportable || !adaptation.dna.sequence) return ''
  const id = adaptation.candidateId.replace(/[^A-Za-z0-9_.-]/g, '_')
  const provenance = adaptation.dna.source === 'demo' ? 'ILLUSTRATIVE_DEMO_NOT_CANDIDATE_GENE' : 'DRAFT_REVERSE_TRANSLATION'
  return `>${id} ${provenance} NOT_SYNTHESIS_READY fragment_only_no_vector_no_added_tags_or_start_stop\n${adaptation.dna.sequence.match(/.{1,60}/g)!.join('\n')}\n`
}

export function planText(adaptation: LabAdaptation): string {
  const { plan } = adaptation
  return [
    `Lab plan · ${adaptation.candidateId}`, `Target: ${adaptation.targetName}`,
    `Source: ${plan.sourceLabel}`, plan.goal,
    ...(plan.issue ? [plan.issue] : []), '',
    ...plan.stages.flatMap((stage, index) => [
      `${index + 1}. ${stage.title}`, stage.summary,
      ...stage.actions.map(action => `- ${action}`),
      ...(stage.equipment.length ? [`Equipment: ${stage.equipment.join('; ')}`] : []),
      ...(stage.consumables.length ? [`Materials: ${stage.consumables.join('; ')}`] : []),
      ...stage.modelParameters.map(parameter => `${parameter.label}: ${parameter.value}`),
      `Checkpoint: ${stage.checkpoint}`, '',
    ]),
    'Controls', ...plan.controls.map(control => `- ${control}`), '',
    'Notes', ...plan.notes.map(note => `- ${note}`), '',
  ].join('\n')
}
