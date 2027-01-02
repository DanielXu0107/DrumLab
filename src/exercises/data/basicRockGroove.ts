import { ticksForSubdivision } from '../timing'
import { EXERCISE_VERSION, TICKS_PER_QUARTER, type Exercise } from '../types'

const eighth = ticksForSubdivision('1/8')
const measureCount = 2

export const basicRockGroove: Exercise = {
  version: EXERCISE_VERSION,
  id: 'exercise-001',
  title: 'Basic Rock Groove',
  description: 'Keep steady closed hi-hat eighths over the kick on 1 and 3 and the snare on 2 and 4.',
  difficulty: 'beginner',
  meter: '4/4',
  recommendedBpm: 100,
  minBpm: 80,
  maxBpm: 120,
  measureCount,
  ticksPerQuarter: TICKS_PER_QUARTER,
  tags: ['rock', 'coordination', 'eighth notes'],
  events: Array.from({ length: measureCount * 8 }, (_, step) => {
    const startTick = step * eighth
    const hat = {
      id: `hat-${step + 1}`, startTick, instrument: 'Hi-Hat', articulation: 'Closed Bow', durationTicks: eighth,
    }
    if (step % 2 === 1) return [hat]

    const kick = step % 4 === 0
    return [hat, {
      id: `beat-${step / 2 + 1}`, startTick, durationTicks: TICKS_PER_QUARTER,
      instrument: kick ? 'Kick' : 'Snare', articulation: kick ? null : 'Head',
    }]
  }).flat(),
}
