import { describe, it, expect } from 'vitest'
import { basicRockGroove as rock } from '../data/basicRockGroove'
import { basicSixEight } from '../data/basicSixEight'
import { fullRange, loopPosition, loopRange, rangeTimeline } from '../loop'

describe('measure loops', () => {
  it.each([['2/4', 960], ['3/4', 1440], ['4/4', 1920], ['6/8', 1440]] as const)(
    'converts complete %s measures into half-open ranges', (meter, bar) => {
      const exercise = { ...rock, meter }
      expect(loopRange(exercise, fullRange(exercise, true))).toMatchObject({ first: 0, limit: 2 * bar, ticks: 2 * bar })
      expect(loopRange(exercise, { enabled: true, start: 2, end: 2 }))
        .toMatchObject({ first: bar, limit: bar * 2, ticks: bar })
    })
  it.each([[0, 1], [2, 1], [1, 3], [1.5, 2], [1, NaN]])('rejects %i to %i', (start, end) => {
    expect(loopRange(rock, { enabled: true, start, end })).toBeNull()
  })
  it('rejects a previous range on a shorter exercise and resets to the full score', () => {
    const shorter = { ...rock, measureCount: 1 }
    expect(loopRange(shorter, fullRange(rock, true))).toBeNull()
    expect(fullRange(shorter)).toEqual({ start: 1, end: 1, enabled: false })
    expect(loopRange(rock, { start: 2, end: 2, enabled: false })?.ticks).toBe(3840)
  })
  it('wraps position at the boundary without changing the score', () => {
    const snapshot = structuredClone(basicSixEight)
    const range = loopRange(basicSixEight, { enabled: true, start: 2, end: 2 })!
    const timeline = rangeTimeline(basicSixEight, range, 120)
    expect(timeline.duration).toBe(1.5)
    expect(timeline.frames[0]).toMatchObject({ tick: 1440, seconds: 0 })
    expect(loopPosition(range, 1.4999, 120).iteration).toBe(1)
    expect(loopPosition(range, 1500, 120)).toEqual({ tick: 1440, measure: 2, iteration: 1001 })
    expect(basicSixEight).toEqual(snapshot)
  })
})
