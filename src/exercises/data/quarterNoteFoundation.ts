import { EXERCISE_VERSION, TICKS_PER_QUARTER, type Exercise } from '../types'

const measureCount = 2

export const quarterNoteFoundation: Exercise = {
  version: EXERCISE_VERSION,
  id: 'exercise-002',
  title: 'Quarter Note Foundation',
  description: 'Play four even snare strokes per measure. Give the first stroke a gentle accent.',
  difficulty: 'beginner',
  meter: '4/4',
  recommendedBpm: 80,
  measureCount,
  ticksPerQuarter: TICKS_PER_QUARTER,
  tags: ['pulse', 'quarter notes'],
  events: Array.from({ length: measureCount * 4 }, (_, beat) => ({
    id: `snare-${beat + 1}`,
    startTick: beat * TICKS_PER_QUARTER,
    instrument: 'Snare',
    articulation: 'Head',
    durationTicks: TICKS_PER_QUARTER,
    velocity: beat % 4 === 0 ? 96 : 76,
  })),
}
