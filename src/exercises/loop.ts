import { createPlaybackTimeline } from './playbackTimeline'
import { ticksPerMeasure, ticksToSeconds } from './timing'
import type { Exercise } from './types'

export type LoopConfig = Readonly<{ enabled: boolean; start: number; end: number }>

export function fullRange(exercise: Exercise, enabled = false): LoopConfig {
  return { enabled, start: 1, end: exercise.measureCount }
}

// Measures are inclusive and one-based. Ticks are zero-based and exclude the end.
export function loopRange(exercise: Exercise, config = fullRange(exercise)) {
  const { start, end, enabled } = config
  if (typeof enabled !== 'boolean' || !Number.isInteger(start) || !Number.isInteger(end) ||
    start < 1 || end < start || end > exercise.measureCount) return null
  const bar = ticksPerMeasure(exercise.meter)
  const selection = enabled ? config : fullRange(exercise)
  const first = (selection.start - 1) * bar
  const limit = selection.end * bar
  return { ...selection, first, limit, bar, ticks: limit - first }
}

export type LoopRange = NonNullable<ReturnType<typeof loopRange>>

export function loopPosition(range: LoopRange, seconds: number, bpm: number) {
  const elapsed = Math.floor(seconds / ticksToSeconds(1, bpm) + 1e-7)
  const local = range.enabled ? elapsed % range.ticks : Math.min(elapsed, range.ticks - 1)
  return {
    tick: range.first + local,
    measure: range.start + Math.floor(local / range.bar),
    iteration: range.enabled ? Math.floor(elapsed / range.ticks) + 1 : 1,
  }
}

export function rangeTimeline(exercise: Exercise, range: LoopRange, bpm: number, demo = true) {
  const timeline = createPlaybackTimeline(exercise, bpm)
  const frames = demo ? timeline.frames.filter(({ tick }) => tick >= range.first && tick < range.limit)
    .map(frame => ({ ...frame, seconds: ticksToSeconds(frame.tick - range.first, bpm) })) : []
  return { frames, duration: ticksToSeconds(range.ticks, bpm) }
}

// An absolute frame index addresses a single immutable cycle, even after hours of practice.
export function frameTime(index: number, frameCount: number, duration: number, seconds: number) {
  return Math.floor(index / frameCount) * duration + seconds
}
