import { exerciseDurationSeconds, ticksToSeconds } from './timing'
import type { Exercise, ExerciseEvent } from './types'

export type PlaybackFrame = Readonly<{
  tick: number
  seconds: number
  hits: readonly ExerciseEvent[]
}>

export type PlaybackTimeline = Readonly<{
  duration: number
  frames: readonly PlaybackFrame[]
}>

// Group only attacks. Empty measures contribute to the duration without allocating silent frames.
export function createPlaybackTimeline(exercise: Exercise, bpm = exercise.recommendedBpm): PlaybackTimeline {
  const duration = exerciseDurationSeconds(exercise, bpm)
  const attacks = new Map<number, ExerciseEvent[]>()
  for (const hit of exercise.events) {
    const group = attacks.get(hit.startTick) ?? []
    group.push(hit)
    attacks.set(hit.startTick, group)
  }

  const frames = [...attacks].sort(([a], [b]) => a - b).map(([tick, hits]) => ({
    tick,
    seconds: ticksToSeconds(tick, bpm),
    hits: hits.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  }))
  return { duration, frames }
}

// The cursor stays on the current step until the next boundary reaches the output.
export function playbackStep(seconds: number, bpm: number, stepTicks: number, stepCount: number) {
  const elapsedSteps = seconds / ticksToSeconds(stepTicks, bpm)
  return Math.max(0, Math.min(stepCount - 1, Math.floor(elapsedSteps + 1e-9)))
}
