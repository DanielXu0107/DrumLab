import { describe, expect, it } from 'vitest'
import { createDrumInput } from '../../midi/drumInput'
import { parseMidiMessage } from '../../midi/midiParser'
import { ROLAND_TD07_MAPPING } from '../../midi/rolandTd07'
import { basicRockGroove } from '../data/basicRockGroove'
import { basicSixEight } from '../data/basicSixEight'
import { quarterNoteFoundation } from '../data/quarterNoteFoundation'
import { EXERCISE_LIBRARY } from '../exerciseLibrary'
import { eventsInMeasure, eventsInRange } from '../timing'
import type { Exercise } from '../types'
import { validateExercise, validateExerciseLibrary } from '../validation'

function starts(exercise: Exercise, instrument: string, articulation: string | null) {
  return exercise.events.filter((hit) => hit.instrument === instrument && hit.articulation === articulation)
    .map((hit) => hit.startTick)
}

describe('built-in exercises', () => {
  it('has three distinct, stable exercise IDs and survives JSON round-tripping', () => {
    expect(EXERCISE_LIBRARY.map((exercise) => exercise.id)).toEqual(['exercise-001', 'exercise-002', 'exercise-003'])
    const decoded: unknown = JSON.parse(JSON.stringify(EXERCISE_LIBRARY))
    expect(validateExerciseLibrary(decoded)).toEqual({ type: 'valid', data: EXERCISE_LIBRARY, errors: [] })
  })

  it.each(EXERCISE_LIBRARY)('validates $title without hardware-specific fields', (exercise) => {
    expect(validateExercise(exercise).errors).toEqual([])
    expect(exercise).toMatchObject({ version: 1, measureCount: 2, ticksPerQuarter: 480 })
    for (const event of exercise.events) {
      expect(event).not.toHaveProperty('note')
      expect(event).not.toHaveProperty('channel')
      expect(event).not.toHaveProperty('timestamp')
    }
  })

  it('places rock eighths, kick and snare on their intended positions in both measures', () => {
    expect(basicRockGroove).toMatchObject({ meter: '4/4', minBpm: 80, maxBpm: 120 })
    expect(basicRockGroove.events).toHaveLength(24)
    expect(starts(basicRockGroove, 'Hi-Hat', 'Closed Bow')).toEqual(Array.from({ length: 16 }, (_, i) => i * 240))
    expect(starts(basicRockGroove, 'Kick', null)).toEqual([0, 960, 1920, 2880])
    expect(starts(basicRockGroove, 'Snare', 'Head')).toEqual([480, 1440, 2400, 3360])
  })

  it('provides two measures of even quarter-note attacks for a beginner', () => {
    expect(quarterNoteFoundation).toMatchObject({ meter: '4/4', difficulty: 'beginner' })
    expect(quarterNoteFoundation.events.map((hit) => hit.startTick)).toEqual([0, 480, 960, 1440, 1920, 2400, 2880, 3360])
    for (const measure of [1, 2]) {
      const [downbeat, ...rest] = eventsInMeasure(quarterNoteFoundation, measure)
      expect(rest.every(({ velocity }) => (velocity ?? 0) < (downbeat.velocity ?? 0))).toBe(true)
    }
  })

  it('groups the 6/8 pulse into threes with kick on 1 and snare on 4', () => {
    expect(basicSixEight.meter).toBe('6/8')
    expect(basicSixEight.events).toHaveLength(16)
    expect(starts(basicSixEight, 'Hi-Hat', 'Closed Bow')).toEqual(Array.from({ length: 12 }, (_, i) => i * 240))
    expect(starts(basicSixEight, 'Kick', null)).toEqual([0, 1440])
    expect(starts(basicSixEight, 'Snare', 'Head')).toEqual([720, 2160])
  })

  it('uses the same musical target for the TD-07 and a remapped MIDI note', () => {
    const input = createDrumInput(ROLAND_TD07_MAPPING)
    const target = eventsInRange(basicRockGroove, 0, 1).find((hit) => hit.instrument === 'Hi-Hat')
    if (!target) throw new Error('Missing downbeat hi-hat')
    const { instrument, articulation } = target
    const custom = { 60: { instrument, articulation } }
    input.process(parseMidiMessage([0xb9, 4, 70], 1))
    const original = input.process(parseMidiMessage([0x99, 42, 100], 2))
    const remapped = input.process(parseMidiMessage([0x99, 60, 95], 3), custom)
    for (const event of [original, remapped]) {
      expect(event).toMatchObject({ type: 'hit', hit: { instrument, articulation, pedalPosition: { value: 70 } } })
    }
    expect(input.process(parseMidiMessage([0x99, 60, 0], 4), custom)).toBeNull()
    expect(target).not.toHaveProperty('pedalPosition')
  })
})
