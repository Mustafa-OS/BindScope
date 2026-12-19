import type { AdaptationStage } from './adaptation'

export type PreparationTimelineSegment = {
  kind: 'work' | 'wait' | 'stage'
  start: number
  end: number
}

export type PreparationTimelineRow = {
  stageId: string
  stageIndex: number
  start: number
  end: number
  workHours?: number
  waitHours?: number
  segments: PreparationTimelineSegment[]
  rangeLabel: string
}

export type PreparationTimeline = {
  mode: 'time' | 'order'
  axisLabel: 'Planned time' | 'Stage order'
  extent: number
  totalHours?: number
  ticks: { value: number; label: string }[]
  rows: PreparationTimelineRow[]
}

type TimelineOptions = { axisWidth?: number; labelWidth?: number }

const nonnegativeNumber = (value: unknown): number | undefined => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
const compactNumber = (value: number): string => value.toLocaleString('en-GB', { maximumFractionDigits: 2 })

/** Duration only: the model supplies no calendar dates or start time. */
export function formatPlanDuration(hours: number): string {
  if (nonnegativeNumber(hours) === undefined) return '—'
  if (hours === 0) return '0h'
  if (hours < 1) return hours * 60 < .01 ? '<0.01m' : `${compactNumber(hours * 60)}m`
  if (hours < 24) return `${compactNumber(hours)}h`
  const days = Math.floor(hours / 24)
  const remainder = hours % 24
  return remainder < .005 ? `${compactNumber(days)}d` : `${compactNumber(days)}d ${compactNumber(remainder)}h`
}

export function formatPlanRange(startHours: number, endHours: number): string {
  return `${formatPlanDuration(startHours)}–${formatPlanDuration(endHours)}`
}

function ticksFit(ticks: PreparationTimeline['ticks'], extent: number, options: TimelineOptions): boolean {
  if (ticks.length < 2) return true
  const width = options.axisWidth && options.axisWidth > 0 ? options.axisWidth : 480
  const labelWidth = Math.max(options.labelWidth ?? 0, ...ticks.map(tick => tick.label.length * 7))
  let previousRight = -Infinity
  for (const tick of ticks) {
    const left = Math.max(0, Math.min(width - labelWidth, tick.value / extent * width - labelWidth / 2))
    if (left < previousRight + 16) return false
    previousRight = left + labelWidth
  }
  return true
}

function niceStep(target: number, wholeDays: boolean): number {
  const value = wholeDays ? Math.max(1, target) : target
  const magnitude = 10 ** Math.floor(Math.log10(value))
  return ([1, 2, wholeDays ? 3 : 2.5, 5, 10].find(factor => factor * magnitude >= value) ?? 10) * magnitude
}

function timeTicks(totalHours: number, options: TimelineOptions): PreparationTimeline['ticks'] {
  const unit = totalHours >= 48 ? 24 : totalHours < 1 ? 1 / 60 : 1
  const span = totalHours / unit
  let step = niceStep(span / 4, unit === 24)
  const label = (value: number) => unit === 24 ? `Day ${compactNumber(value)}` : `${compactNumber(value)} ${unit === 1 ? 'h' : 'min'}`
  // A regular elapsed-time scale; the exact total belongs in the summary.
  for (let attempt = 0; attempt < 20 && Number.isFinite(step) && step > 0; attempt++) {
    const ticks = Array.from({ length: Math.min(5, Math.floor(span / step + 1e-10) + 1) }, (_, index) => ({
      value: index * step * unit,
      label: label(index * step),
    }))
    if (ticksFit(ticks, totalHours, options)) return ticks
    step = niceStep(step * 1.01, unit === 24)
  }
  return [{ value: 0, label: label(0) }]
}

function orderTicks(count: number, options: TimelineOptions): PreparationTimeline['ticks'] {
  for (let tickCount = Math.min(count, 5); tickCount > 0; tickCount--) {
    const ticks = Array.from({ length: tickCount }, (_, index) => {
      const stageIndex = tickCount <= 1 ? 0 : Math.round(index * (count - 1) / (tickCount - 1))
      return { value: stageIndex + .5, label: String(stageIndex + 1).padStart(2, '0') }
    })
    if (ticksFit(ticks, count, options)) return ticks
  }
  return []
}

/** A sequential view of the model's stage order, not a dependency schedule.
 * An incomplete time estimate switches the whole chart to ordinal positions;
 * known durations are retained for details but never become guessed bars. */
export function buildPreparationTimeline(stages: readonly AdaptationStage[], options: TimelineOptions = {}): PreparationTimeline {
  const timing = stages.map(stage => {
    const waitDays = nonnegativeNumber(stage.waitDays)
    return {
      workHours: nonnegativeNumber(stage.durationHours),
      waitHours: waitDays === undefined ? undefined : nonnegativeNumber(waitDays * 24),
    }
  })
  const totalHours = timing.reduce((sum, item) => sum + (item.workHours ?? 0) + (item.waitHours ?? 0), 0)
  const timed = timing.length > 0 && timing.every(item => item.workHours !== undefined && item.waitHours !== undefined) && Number.isFinite(totalHours) && totalHours > 0
  let cursor = 0
  const rows = stages.map((stage, stageIndex): PreparationTimelineRow => {
    const { workHours, waitHours } = timing[stageIndex]
    if (!timed) return {
      stageId: stage.id, stageIndex, start: stageIndex, end: stageIndex + 1,
      workHours, waitHours,
      segments: [{ kind: 'stage', start: stageIndex, end: stageIndex + 1 }],
      rangeLabel: `Stage ${stageIndex + 1}`,
    }
    const start = cursor
    const workEnd = start + workHours!
    const end = workEnd + waitHours!
    const segments: PreparationTimelineSegment[] = []
    if (workHours! > 0) segments.push({ kind: 'work', start, end: workEnd })
    if (waitHours! > 0) segments.push({ kind: 'wait', start: workEnd, end })
    cursor = end
    return { stageId: stage.id, stageIndex, start, end, workHours, waitHours, segments, rangeLabel: formatPlanRange(start, end) }
  })
  return {
    mode: timed ? 'time' : 'order',
    axisLabel: timed ? 'Planned time' : 'Stage order',
    extent: timed ? totalHours : Math.max(stages.length, 1),
    totalHours: timed ? totalHours : undefined,
    ticks: timed ? timeTicks(totalHours, options) : orderTicks(stages.length, options),
    rows,
  }
}
