import { ticksForSubdivision } from '../timing'
import { EXERCISE_VERSION, TICKS_PER_QUARTER, type Exercise } from '../types'

const eighth = ticksForSubdivision('1/8')
const measureCount = 2

export const basicSixEight: Exercise = {
  version: EXERCISE_VERSION,
  id: 'exercise-003',
  title: 'Basic 6/8 Groove',
  description: 'Feel two groups of three eighths. Play kick on 1 and snare on 4 under the hi-hat pulse.',
  difficulty: 'intermediate',
  meter: '6/8',
  recommendedBpm: 90,
  measureCount,
  ticksPerQuarter: TICKS_PER_QUARTER,
  tags: ['compound meter', 'eighth notes'],
  events: Array.from({ length: measureCount * 6 }, (_, step) => {
    const startTick = step * eighth
    const position = step % 6
    const hat = {
      id: `hat-${step + 1}`, startTick, instrument: 'Hi-Hat', articulation: 'Closed Bow',
      durationTicks: eighth, velocity: position === 0 ? 96 : position === 3 ? 84 : 64,
    }
    if (position !== 0 && position !== 3) return [hat]

    return [hat, {
      id: `group-${step / 3 + 1}`, startTick, durationTicks: 3 * eighth,
      instrument: position === 0 ? 'Kick' : 'Snare', articulation: position === 0 ? null : 'Head',
    }]
  }).flat(),
}
