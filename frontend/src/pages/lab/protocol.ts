/**
 * Illustrative lab plan and the plain analysis code behind the results screen.
 * Volumes, timings and wording are interface fixtures, not a validated procedure.
 */

export type ChannelKey = 'blank' | 'target' | 'interferent' | 'control'
export type Channel = { key: ChannelKey; step: number; well: string; label: string; sample: string; surface: string }

/** One sensor strip, four channels. The strip is the visual thread from plan to results. */
export const channels: Channel[] = [
  { key: 'blank', step: 1, well: 'A', label: 'Blank', sample: 'Assay buffer', surface: 'Candidate surface' },
  { key: 'target', step: 2, well: 'B', label: 'Target', sample: 'Target sample', surface: 'Candidate surface' },
  { key: 'interferent', step: 3, well: 'C', label: 'Interferent', sample: 'Related protein', surface: 'Candidate surface' },
  { key: 'control', step: 4, well: 'D', label: 'Control', sample: 'Target sample', surface: 'Reference surface' },
]
export const channelForStep = (step: number) => channels.find(channel => channel.step === step)

export type ReadoutProfile = { unit: string; verb: string; noun: string }
const readoutProfiles: Record<string, ReadoutProfile> = {
  'Optical signal': { unit: 'a.u.', verb: 'Read absorbance for', noun: 'Optical' },
  'Fluorescence intensity': { unit: 'RFU', verb: 'Read fluorescence for', noun: 'Fluorescence' },
  'Electrochemical signal': { unit: 'µA', verb: 'Record the current for', noun: 'Electrochemical' },
}
export const readoutNames = Object.keys(readoutProfiles)
export const readoutProfile = (readout: string): ReadoutProfile => readoutProfiles[readout] || readoutProfiles['Optical signal']

export type PlanStep = {
  short: string
  heading: string
  planTitle: string
  /** Minutes at the bench, and minutes waiting. */
  handsOn: number
  wait: number
  /** The single sentence shown large in bench mode. */
  instruction: string
  actions: string[]
  needs: string[]
  why: string
  watch?: string
}

export function buildPlan(readout: string, equipment: string): PlanStep[] {
  const { verb } = readoutProfile(readout)
  const measure = (channel: Channel, add: string, wait: number, why: string, watch: string): PlanStep => ({
    short: '', heading: '', planTitle: '', handsOn: 1, wait,
    instruction: `Add 100 µL ${add} to channel ${channel.well}.`,
    actions: [`Add 100 µL ${add} to channel ${channel.well}.`, wait === 2 ? 'Let the signal settle for 2 min.' : `Incubate for ${wait} min at room temperature.`, `${verb} channel ${channel.well} and enter the signal.`],
    needs: [`${channel.sample} · 100 µL`, 'Fresh pipette tip', equipment],
    why, watch,
  })
  return [
    { short: 'Confirm setup', heading: 'Confirm your setup', planTitle: 'Confirm the experiment setup', handsOn: 2, wait: 0,
      instruction: 'Check that the bench matches this plan before you add anything.',
      actions: ['Match the strip label to the sample ID.', `Switch on the ${equipment.toLowerCase()} and select the ${readoutProfile(readout).noun.toLowerCase()} readout.`, 'Lay out buffer, target and interferent in channel order.'],
      needs: ['Sensor strip · 4 channels', equipment, 'Pipette and tips'],
      why: 'A mismatched sample is the one mistake that cannot be corrected after the run.' },
    { ...measure(channels[0], 'assay buffer', 2, 'Every later reading is judged against this blank.', 'Bubbles in the channel raise the background.'), short: 'Record baseline', heading: 'Record baseline', planTitle: 'Capture a baseline' },
    { ...measure(channels[1], 'target sample', 5, 'This is the response the sensor is designed to produce.', 'Start the timer as soon as the sample touches the surface.'), short: 'Target response', heading: 'Record target response', planTitle: 'Capture target response' },
    { ...measure(channels[2], 'interferent at the same concentration', 5, 'A selective sensor stays close to the blank here.', 'Use a fresh tip. Target carry-over inflates this reading.'), short: 'Interferent response', heading: 'Record interferent response', planTitle: 'Capture interferent response' },
    { ...measure(channels[3], 'target sample', 5, 'Shows how much signal comes from the surface rather than the candidate.', 'Channel D carries no candidate. Do not swap it with B.'), short: 'Controls', heading: 'Record control response', planTitle: 'Record your controls' },
    { short: 'Review data', heading: 'Review your measurements', planTitle: 'Review the complete record', handsOn: 2, wait: 0,
      instruction: 'Check every reading and its unit before you close the run.',
      actions: ['Check that all four channels use the same unit.', 'Attach the instrument export if you have one.', 'Add anything the next run should know.'],
      needs: ['Instrument export (optional)'],
      why: 'A completed run is frozen with its protocol version, so it is checked once, here.' },
  ]
}

export const planMinutes = (plan: PlanStep[]) => ({ handsOn: plan.reduce((sum, step) => sum + step.handsOn, 0), wait: plan.reduce((sum, step) => sum + step.wait, 0) })

export type ReadingLike = { value: string; unit: string; samples?: number[] }
export type Analysis = {
  /** Individual observations. Older scalar records remain one observation. */
  samples: Record<ChannelKey, number[]>
  /** Sample standard deviation; unavailable for fewer than two observations. */
  deviations: Record<ChannelKey, number | null>
  /** The mean of the observations in each channel. */
  values: Record<ChannelKey, number | null>
  unit: string
  /** Blank, target and interferent are recorded as numbers in one unit. */
  comparable: boolean
  unitsMatch: boolean
  controlRecorded: boolean
  netTarget: number | null
  netInterferent: number | null
  /** Target ÷ blank. */
  signalToBlank: number | null
  /** Net target ÷ net interferent. Null when the interferent did not rise above the blank. */
  selectivity: number | null
  /** Control − blank: signal the surface produces without the candidate. */
  nonSpecific: number | null
  max: number
}

export function sampleValues(reading?: ReadingLike): number[] {
  if (Array.isArray(reading?.samples)) return reading.samples.filter(value => typeof value === 'number' && Number.isFinite(value))
  return reading?.value?.trim() && Number.isFinite(Number(reading.value)) ? [Number(reading.value)] : []
}

/** Deterministic example observations, used only when the user chooses demo data. */
export function demoReading(step: number, unit = 'a.u.', count = 5): ReadingLike & { samples: number[] } {
  const center = ({ 1: 0.31, 2: 1.24, 3: 0.53, 4: 0.32 } as Record<number, number>)[step] ?? 0
  const spread = ({ 1: 0.01, 2: 0.04, 3: 0.02, 4: 0.01 } as Record<number, number>)[step] ?? 0.01
  const size = Number.isFinite(count) ? Math.max(1, Math.min(100, Math.floor(count))) : 5
  const samples = Array.from({ length: size }, (_, index) => Number((center + (size === 1 ? 0 : (index / (size - 1) - 0.5) * 4 * spread)).toFixed(3)))
  return { value: String(center), unit, samples }
}

/** Ordinary arithmetic on the recorded signals. No thresholds, no scores. */
export function analyse(readings: Record<number, ReadingLike | undefined>): Analysis {
  const samples = Object.fromEntries(channels.map(channel => [channel.key, sampleValues(readings[channel.step])])) as Record<ChannelKey, number[]>
  const values = Object.fromEntries(channels.map(({ key }) => [key, samples[key].length ? samples[key].reduce((sum, value) => sum + value, 0) / samples[key].length : null])) as Record<ChannelKey, number | null>
  const deviations = Object.fromEntries(channels.map(({ key }) => [key, samples[key].length > 1 ? Math.sqrt(samples[key].reduce((sum, value) => sum + (value - values[key]!) ** 2, 0) / (samples[key].length - 1)) : null])) as Record<ChannelKey, number | null>
  const recorded = channels.filter(channel => values[channel.key] !== null)
  const units = new Set(recorded.map(channel => readings[channel.step]?.unit || ''))
  const { blank, target, interferent, control } = values
  // A difference or ratio is only calculated between readings that share a unit with the blank.
  const againstBlank = (value: number | null, step: number) => value !== null && blank !== null && readings[step]?.unit === readings[1]?.unit ? value - blank : null
  const netTarget = againstBlank(target, 2)
  const netInterferent = againstBlank(interferent, 3)
  return {
    samples,
    deviations,
    values,
    unit: readings[recorded[0]?.step ?? 1]?.unit || 'a.u.',
    comparable: netTarget !== null && netInterferent !== null,
    unitsMatch: recorded.length > 0 && units.size === 1,
    controlRecorded: control !== null,
    netTarget,
    netInterferent,
    signalToBlank: netTarget !== null && blank! > 0 ? target! / blank! : null,
    selectivity: netTarget !== null && netInterferent !== null && netTarget > 0 && netInterferent > 0 ? netTarget / netInterferent : null,
    nonSpecific: againstBlank(control, 4),
    max: Math.max(0, ...recorded.flatMap(channel => samples[channel.key].map(value => Math.abs(value)))),
  }
}

export const formatSignal = (value: number) => Math.abs(value) >= 100 ? value.toFixed(0) : Math.abs(value) >= 10 ? value.toFixed(1) : value.toFixed(2)
export const formatRatio = (value: number) => `${value >= 10 ? value.toFixed(0) : value.toFixed(1)}×`
export const formatSigned = (value: number) => `${value >= 0 ? '+' : '−'}${formatSignal(Math.abs(value))}`

/** The headline of a run, written from the arithmetic above and nothing else. */
export function verdict(analysis: Analysis): { headline: string; detail: string } {
  if (!analysis.comparable) return { headline: 'More context needed.', detail: 'Record blank, target and interferent signals in one unit to compare them.' }
  const { netTarget, netInterferent, selectivity } = analysis
  if (netTarget! <= 0) return { headline: 'No target response above the blank.', detail: 'The target channel read at or below the buffer-only channel in this run.' }
  if (netInterferent! <= 0) return { headline: 'The target responded. The interferent stayed at the blank.', detail: 'Only the target channel rose above the buffer-only channel in this run.' }
  if (selectivity! >= 1) return { headline: `Target response is ${formatRatio(selectivity!)} the interferent response.`, detail: 'Both are measured above the blank, in the same unit, in this run.' }
  return { headline: 'The interferent responded more than the target.', detail: `Net interferent response is ${formatRatio(1 / selectivity!)} the net target response in this run.` }
}
