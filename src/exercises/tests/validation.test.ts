import { describe, expect, it } from 'vitest'
import { basicRockGroove } from '../data/basicRockGroove'
import { quarterNoteFoundation } from '../data/quarterNoteFoundation'
import { validateExercise, validateExerciseLibrary } from '../validation'

const kick = { id: 'kick', startTick: 0, instrument: 'Kick', articulation: null }
const snare = { id: 'snare', startTick: 0, instrument: 'Snare', articulation: 'Head' }

function errorsFor(value: unknown) {
  const result = validateExercise(value)
  expect(result.type).toBe('invalid')
  for (const issue of result.errors) expect(issue.message.trim().length).toBeGreaterThan(0)
  return result.errors.map(({ path }) => path)
}

describe('exercise metadata', () => {
  it('rejects malformed and empty input without throwing', () => {
    for (const value of [undefined, null, 3, 'exercise', [], false]) expect(errorsFor(value)).toEqual(['$'])
    expect(errorsFor({})).toEqual(['version'])
    expect(errorsFor({ version: 1 })).toEqual(expect.arrayContaining(['id', 'meter', 'measureCount', 'events']))
  })

  it.each([
    ['version', 2], ['version', '1'], ['id', ''], ['id', ' padded '],
    ['title', '  '], ['description', null], ['difficulty', 'ungraded'],
    ['meter', '5/4'], ['meter', 'constructor'], ['ticksPerQuarter', 960],
    ['measureCount', 0], ['measureCount', -1], ['measureCount', 1.1], ['measureCount', Number.MAX_SAFE_INTEGER],
    ['recommendedBpm', 39], ['recommendedBpm', 241], ['recommendedBpm', '100'], ['recommendedBpm', NaN],
    ['minBpm', -1], ['maxBpm', Infinity], ['tags', 'rock'], ['events', null], ['events', []],
  ] as const)('rejects invalid %s (%j)', (field, value) => {
    expect(errorsFor({ ...basicRockGroove, [field]: value })).toContain(field)
  })

  it('checks optional bounds separately and together using the supported metronome range', () => {
    expect(validateExercise({ ...quarterNoteFoundation, recommendedBpm: 40, minBpm: 40 }).type).toBe('valid')
    expect(validateExercise({ ...quarterNoteFoundation, recommendedBpm: 240, maxBpm: 240 }).type).toBe('valid')
    expect(errorsFor({ ...basicRockGroove, minBpm: 130 })).toContain('maxBpm')
    expect(errorsFor({ ...basicRockGroove, recommendedBpm: 79 })).toContain('recommendedBpm')
    expect(errorsFor({ ...quarterNoteFoundation, maxBpm: 70 })).toContain('recommendedBpm')
    expect(errorsFor({ ...quarterNoteFoundation, minBpm: 90 })).toContain('recommendedBpm')
  })

  it('returns all relevant field paths, including unsupported fields and malformed array members', () => {
    const errors = errorsFor({
      ...basicRockGroove, title: '', tags: ['pulse', null], swing: true,
      events: [null, { ...kick, note: 36, startTick: -1, velocity: 0 }],
    })
    expect(errors).toEqual(expect.arrayContaining([
      'title', 'tags[1]', 'swing', 'events[0]', 'events[1].note', 'events[1].startTick', 'events[1].velocity',
    ]))
  })
})

describe('exercise drum events', () => {
  it.each([
    ['id', ' '], ['id', 42], ['startTick', -1], ['startTick', 0.5], ['startTick', 3840],
    ['startTick', NaN], ['startTick', Infinity], ['startTick', '0'],
    ['instrument', 'Unknown'], ['instrument', 36], ['instrument', 'Conga'],
    ['articulation', 'Head'], ['articulation', undefined],
    ['durationTicks', -1], ['durationTicks', 0], ['durationTicks', 0.5], ['durationTicks', 3841],
    ['velocity', 0], ['velocity', 128], ['velocity', 63.5],
  ] as const)('rejects invalid %s (%j)', (field, value) => {
    const events = [{ ...kick, [field]: value }]
    expect(errorsFor({ ...basicRockGroove, events })).toContain(`events[0].${field}`)
  })

  it('permits an attack at zero and a duration ending exactly at the exercise boundary', () => {
    const events = [
      { ...kick, velocity: 1 }, { ...snare, startTick: 3839, durationTicks: 1, velocity: 127 },
    ]
    expect(validateExercise({ ...basicRockGroove, events }).type).toBe('valid')
    expect(errorsFor({ ...basicRockGroove, events: [{ ...snare, startTick: 3839, durationTicks: 2 }] }))
      .toEqual(['events[0].durationTicks'])
  })

  it('requires a supported articulation for instruments that have one', () => {
    for (const articulation of [null, 'Open Bow', '']) {
      const events = [{ ...snare, articulation }]
      expect(errorsFor({ ...basicRockGroove, events })).toEqual(['events[0].articulation'])
    }
  })

  it('distinguishes duplicate IDs, duplicate attacks and conflicting articulations', () => {
    expect(validateExercise({ ...basicRockGroove, events: [kick, snare] }).type).toBe('valid')
    const duplicateId = [snare, { ...snare, startTick: 480 }]
    expect(errorsFor({ ...basicRockGroove, events: duplicateId })).toEqual(['events[1].id'])
    for (const articulation of ['Head', 'Rim']) {
      const events = [snare, kick, { ...snare, id: 'other', articulation }]
      expect(errorsFor({ ...basicRockGroove, events })).toEqual(['events[2].instrument'])
    }
  })

  it('preserves frozen inputs and event order on both success and failure', () => {
    const events = Object.freeze([Object.freeze({ ...snare, startTick: 480 }), Object.freeze({ ...kick })])
    const exercise = Object.freeze({ ...basicRockGroove, tags: Object.freeze(['drums']), events })
    const before = structuredClone(exercise)
    const result = validateExercise(exercise)
    expect(result).toEqual({ type: 'valid', data: before, errors: [] })
    expect(errorsFor(Object.freeze({ ...exercise, title: ' ' }))).toEqual(['title'])
    expect(exercise).toEqual(before)
  })
})

describe('exercise collections', () => {
  it('checks unique exercise IDs across the library while scoping event IDs to each exercise', () => {
    const copy = { ...basicRockGroove, id: 'another' }
    expect(validateExerciseLibrary([basicRockGroove, copy]).type).toBe('valid')
    const result = validateExerciseLibrary([basicRockGroove, basicRockGroove, null, { ...copy, events: [null] }])
    expect(result.type).toBe('invalid')
    expect(result.errors.map(({ path }) => path)).toEqual([
      'exercises[1].id', 'exercises[2]', 'exercises[3].events[0]',
    ])
  })

  it('rejects a missing or empty library', () => {
    for (const value of [undefined, null, {}, []]) {
      expect(validateExerciseLibrary(value).type).toBe('invalid')
    }
  })
})
