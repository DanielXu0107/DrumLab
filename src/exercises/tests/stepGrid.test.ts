import { describe, expect, it } from 'vitest'
import { basicRockGroove } from '../data/basicRockGroove'
import { basicSixEight } from '../data/basicSixEight'
import { quarterNoteFoundation } from '../data/quarterNoteFoundation'
import { buildStepGrid } from '../stepGrid'
import type { Exercise, ExerciseEvent } from '../types'

function gridFor(exercise: Exercise) {
  const result = buildStepGrid(exercise)
  if (result.type !== 'ready') throw new Error(result.message)
  return result.grid
}

function kick(startTick: number): ExerciseEvent {
  return { id: `kick-${startTick}`, startTick, instrument: 'Kick', articulation: null }
}

describe('step grid timing', () => {
  it('aligns both 4/4 measures, with separate hits in the same column', () => {
    const { steps, rows, stepsPerMeasure, stepTicks } = gridFor(basicRockGroove)
    expect(stepTicks).toBe(240)
    expect(stepsPerMeasure).toBe(8)
    expect(steps).toHaveLength(16)
    expect(steps.slice(0, 8).map((step) => step.label)).toEqual(['1', '&', '2', '&', '3', '&', '4', '&'])
    expect(steps[7]).toMatchObject({ measure: 1, tick: 1680, beat: 4, localTick: 1680 })
    expect(steps[8]).toMatchObject({ measure: 2, tick: 1920, beat: 1, localTick: 0, group: 1 })
    expect(rows.map((row) => row.instrument)).toEqual(['Hi-Hat', 'Snare', 'Kick'])
    expect([...rows[0].hits.keys()]).toEqual(steps.map((step) => step.tick))
    expect([...rows[1].hits.keys()]).toEqual([480, 1440, 2400, 3360])
    expect([...rows[2].hits.keys()]).toEqual([0, 960, 1920, 2880])
    expect(rows[0].hits.get(1920)?.id).toBe('hat-9')
    expect(rows[2].hits.get(1920)?.id).toBe('beat-5')
  })

  it('uses only four columns and a single row for quarter notes in 4/4', () => {
    const grid = gridFor(quarterNoteFoundation)
    expect(grid.subdivision).toBe('1/4')
    expect(grid.stepsPerMeasure).toBe(4)
    expect(grid.rows).toHaveLength(1)
    expect(grid.rows[0]).toMatchObject({ instrument: 'Snare', articulation: 'Head' })
  })

  it.each([['2/4', 4, 960], ['3/4', 6, 1440]] as const)(
    'resets eighth-note grouping in %s and retains an empty middle measure', (meter, count, barTicks) => {
      const grid = gridFor({ ...basicRockGroove, meter, measureCount: 3, events: [kick(240), kick(2 * barTicks)] })
      expect(grid.stepsPerMeasure).toBe(count)
      expect(grid.steps).toHaveLength(3 * count)
      expect(grid.steps[count]).toMatchObject({ tick: barTicks, measure: 2, group: 1, startsGroup: true })
      expect(grid.steps[2 * count]).toMatchObject({ tick: 2 * barTicks, measure: 3, localTick: 0 })
      expect(grid.rows[0].hits.get(2 * barTicks)).toEqual(kick(2 * barTicks))
    },
  )

  it('counts six eighths in groups of three, even with only downbeats in 6/8', () => {
    for (const events of [basicSixEight.events, [kick(0), kick(1440)]]) {
      const { steps, stepsPerMeasure } = gridFor({ ...basicSixEight, events })
      expect(stepsPerMeasure).toBe(6)
      expect(steps.map((step) => step.group)).toEqual([1, 1, 1, 2, 2, 2, 1, 1, 1, 2, 2, 2])
      expect(steps.filter((step) => step.startsGroup).map((step) => step.tick)).toEqual([0, 720, 1440, 2160])
      expect(steps.slice(6).map((step) => step.label)).toEqual(['1', '2', '3', '4', '5', '6'])
    }
    const { rows } = gridFor(basicSixEight)
    expect([...rows[1].hits.keys()]).toEqual([720, 2160])
    expect([...rows[2].hits.keys()]).toEqual([0, 1440])
  })

  it('uses sixteenths across the whole grid when a later measure needs them', () => {
    const grid = gridFor({ ...basicRockGroove, events: [kick(0), kick(2040)] })
    expect(grid.subdivision).toBe('1/16')
    expect(grid.stepsPerMeasure).toBe(16)
    expect(grid.steps.slice(0, 5).map((step) => step.label)).toEqual(['1', 'e', '&', 'a', '2'])
    expect(grid.steps[17]).toMatchObject({ measure: 2, localTick: 120, tick: 2040, label: 'e' })
    expect(grid.rows[0].hits.has(2040)).toBe(true)
  })

  it('retains the 3 + 3 grouping when sixteenths subdivide the six eighths', () => {
    const grid = gridFor({ ...basicSixEight, events: [{ ...kick(0), durationTicks: 120 }] })
    expect(grid.stepsPerMeasure).toBe(12)
    expect(grid.steps.slice(0, 8).map((step) => step.label)).toEqual(['1', '&', '2', '&', '3', '&', '4', '&'])
    expect(grid.steps.filter((step) => step.startsGroup).map((step) => step.tick)).toEqual([0, 720, 1440, 2160])
  })
})

describe('step grid rows and input safety', () => {
  it('separates all supported snare and hi-hat articulations and orders instruments consistently', () => {
    const voices = [
      ['Kick', null], ['Tom 3', null], ['Snare', 'Head'], ['Snare', 'Rim'], ['Snare', 'Cross-stick'],
      ['Crash 1', 'Edge'], ['Ride', 'Bell'], ['Hi-Hat', 'Open Edge'], ['Hi-Hat', 'Open Bow'],
      ['Hi-Hat', 'Closed Edge'], ['Hi-Hat', 'Closed Bow'], ['Hi-Hat', 'Pedal'], ['Tom 1', null],
    ] as const
    const events = voices.map(([instrument, articulation], i) => ({
      instrument, articulation, id: `hit-${i}`, startTick: i * 120,
    }))
    const { rows } = gridFor({ ...basicRockGroove, events })
    expect(rows.map(({ instrument, articulation }) => [instrument, articulation])).toEqual([
      ['Hi-Hat', 'Closed Bow'], ['Hi-Hat', 'Closed Edge'], ['Hi-Hat', 'Open Bow'], ['Hi-Hat', 'Open Edge'],
      ['Hi-Hat', 'Pedal'], ['Ride', 'Bell'], ['Crash 1', 'Edge'], ['Snare', 'Cross-stick'],
      ['Snare', 'Head'], ['Snare', 'Rim'], ['Tom 1', null], ['Tom 3', null], ['Kick', null],
    ])
    for (const row of rows) {
      const event = events.find((hit) => hit.instrument === row.instrument && hit.articulation === row.articulation)
      expect([...row.hits.values()]).toEqual([event])
    }
  })

  it('preserves frozen inputs and gives the same layout regardless of tempo or source order', () => {
    const events = Object.freeze(basicRockGroove.events.toReversed().map((event) => Object.freeze({ ...event })))
    const exercise = Object.freeze({ ...basicRockGroove, recommendedBpm: 120, events })
    const before = structuredClone(exercise)
    const grid = gridFor(exercise)
    expect(grid).toEqual(gridFor(basicRockGroove))
    expect([...grid.rows[2].hits.keys()]).toEqual([0, 960, 1920, 2880])
    expect(exercise).toEqual(before)
  })

  it('reports unrepresentable onsets and note lengths instead of rounding them', () => {
    for (const event of [kick(60), kick(119), { ...kick(0), durationTicks: 160 }]) {
      const result = buildStepGrid({ ...basicRockGroove, events: [event] })
      expect(result).toMatchObject({ type: 'unsupported', message: expect.stringContaining('sixteenth') })
    }
  })

  it('guards against allocating an unbounded table for a sparse exercise', () => {
    expect(buildStepGrid({ ...basicRockGroove, measureCount: 1_000_000 }).type).toBe('unsupported')
  })

  it('reports malformed, empty, ambiguous and out-of-range data without partial grids', () => {
    for (const value of [null, [], {}, 'rock', { ...basicRockGroove, meter: '5/4' }]) {
      expect(buildStepGrid(value).type).toBe('invalid')
    }
    for (const events of [[], [null], [kick(-1)], [kick(1.5)], [kick(3840)], [kick(0), kick(0)]]) {
      expect(buildStepGrid({ ...basicRockGroove, events })).toMatchObject({
        type: 'invalid', message: expect.stringContaining('events'),
      })
    }
  })
})
