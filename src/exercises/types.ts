import type { Meter } from '../audio/meter'
import type { DrumNoteMapping } from '../midi/midiTypes'

export const EXERCISE_VERSION = 1
export const TICKS_PER_QUARTER = 480
export const DIFFICULTIES = ['beginner', 'intermediate', 'advanced'] as const

// Share the musical target with normalized hits. No port, channel or MIDI note is needed.
export type ExerciseEvent = DrumNoteMapping & Readonly<{
  id: string
  startTick: number // Absolute, starting at zero on the first downbeat.
  durationTicks?: number // Optional written length for a percussive attack.
  velocity?: number
}>

export type Exercise = Readonly<{
  version: typeof EXERCISE_VERSION
  id: string
  title: string
  description: string
  difficulty: typeof DIFFICULTIES[number]
  meter: Meter
  recommendedBpm: number
  minBpm?: number
  maxBpm?: number
  measureCount: number
  ticksPerQuarter: typeof TICKS_PER_QUARTER
  events: readonly ExerciseEvent[]
  tags?: readonly string[]
}>
