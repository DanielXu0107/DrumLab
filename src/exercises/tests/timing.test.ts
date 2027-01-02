import { describe, expect, it } from 'vitest'
import { beatInterval } from '../../audio/metronome'
import { createRhythm } from '../../audio/rhythm'
import { completedBars } from '../../practice/session'
import { basicRockGroove } from '../data/basicRockGroove'
import { basicSixEight } from '../data/basicSixEight'
import {
  eventPosition, eventsInMeasure, eventsInRange, exerciseDurationSeconds, exerciseDurationTicks,
  secondsToTicks, ticksForSubdivision, ticksPerBeat, ticksPerMeasure, ticksToSeconds,
} from '../timing'

describe('exercise timing', () => {
  it.each([
    ['2/4', 480, 960], ['3/4', 480, 1440], ['4/4', 480, 1920], ['6/8', 240, 1440],
  ] as const)('agrees with the metronome and practice bar counter in %s', (meter, beat, measure) => {
    expect(ticksPerBeat(meter)).toBe(beat)
    expect(ticksPerMeasure(meter)).toBe(measure)
    const bpm = 110
    const rhythm = createRhythm(beatInterval(bpm), meter, '1/16', 1)
    const seconds = ticksToSeconds(measure, bpm)
    expect(seconds).toBeCloseTo(rhythm.countInSeconds, 12)
    expect(completedBars(seconds, { meter, bpm })).toBe(1)
    expect(completedBars(ticksToSeconds(measure - 1, bpm), { meter, bpm })).toBe(0)
  })

  it('uses 480, 240 and 120 ticks for quarters, eighths and sixteenths', () => {
    expect(ticksForSubdivision('1/4')).toBe(480)
    expect(ticksForSubdivision('1/8')).toBe(240)
    expect(ticksForSubdivision('1/16')).toBe(120)
  })

  it.each([[60, 1], [120, 0.5], [180, 1 / 3]])('converts absolute ticks at %i quarter BPM', (bpm, quarter) => {
    expect(ticksToSeconds(0, bpm)).toBe(0)
    expect(ticksToSeconds(480, bpm)).toBeCloseTo(quarter, 12)
    expect(ticksToSeconds(720, bpm)).toBeCloseTo(1.5 * quarter, 12)
    for (const tick of [0, 1, 120, 239, 480, 1440, 3839, 1_000_001]) {
      expect(secondsToTicks(ticksToSeconds(tick, bpm), bpm)).toBe(tick)
    }
  })

  it('rounds fractional ticks to the nearest whole position', () => {
    expect(secondsToTicks(1.49 / 480, 60)).toBe(1)
    expect(secondsToTicks(1.5 / 480, 60)).toBe(2)
  })

  it('uses the whole measure count including trailing silence at any chosen tempo', () => {
    const exercise = { ...basicRockGroove, events: basicRockGroove.events.slice(0, 1) }
    expect(exerciseDurationTicks(exercise)).toBe(3840)
    expect(exerciseDurationSeconds(exercise)).toBeCloseTo(4.8)
    expect(exerciseDurationSeconds(exercise, 120)).toBe(4)
    expect(exerciseDurationSeconds(basicSixEight, 120)).toBe(3)
    expect(exerciseDurationTicks(basicSixEight)).toBe(2880)
    expect(exercise.recommendedBpm).toBe(100)
  })

  it('distinguishes a partial beat from the next measure downbeat', () => {
    expect(eventPosition({ startTick: 0 }, '4/4')).toEqual({ measure: 1, beat: 1, tickInBeat: 0 })
    expect(eventPosition({ startTick: 1919 }, '4/4')).toEqual({ measure: 1, beat: 4, tickInBeat: 479 })
    expect(eventPosition({ startTick: 1920 }, '4/4')).toEqual({ measure: 2, beat: 1, tickInBeat: 0 })
    expect(eventPosition({ startTick: 2040 }, '3/4')).toEqual({ measure: 2, beat: 2, tickInBeat: 120 })
  })

  it('numbers the six eighth-note positions in each 6/8 measure', () => {
    for (let step = 0; step < 12; step++) {
      expect(eventPosition({ startTick: step * 240 }, '6/8')).toEqual({
        measure: Math.floor(step / 6) + 1, beat: step % 6 + 1, tickInBeat: 0,
      })
    }
  })

  it('keeps simultaneous attacks together and partitions adjacent measures exactly once', () => {
    const first = eventsInMeasure(basicRockGroove, 1)
    const second = eventsInMeasure(basicRockGroove, 2)
    expect(first).toHaveLength(12)
    expect(second).toHaveLength(12)
    expect([...first, ...second]).toEqual(basicRockGroove.events)
    const downbeat = eventsInRange(basicRockGroove, 1920, 2160)
    expect(downbeat.map((hit) => hit.instrument)).toEqual(['Hi-Hat', 'Kick'])
    expect(eventsInRange(basicRockGroove, 1920, 1920)).toEqual([])
    expect(eventsInRange(basicRockGroove, 1921, 2160)).toEqual([])
  })

  it('rejects invalid conversions and out-of-bounds queries', () => {
    for (const bpm of [0, 39, 241, NaN]) {
      expect(() => ticksToSeconds(480, bpm)).toThrow(RangeError)
      expect(() => secondsToTicks(1, bpm)).toThrow(RangeError)
    }
    for (const position of [-1, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => ticksToSeconds(position, 120)).toThrow(RangeError)
      expect(() => secondsToTicks(position, 120)).toThrow(RangeError)
    }
    expect(() => ticksToSeconds(0.5, 120)).toThrow(RangeError)
    expect(() => eventsInRange(basicSixEight, 200, 100)).toThrow(RangeError)
    expect(() => eventsInRange(basicSixEight, 0, 2881)).toThrow(RangeError)
    expect(() => eventsInMeasure(basicSixEight, 0)).toThrow(RangeError)
    expect(() => eventsInMeasure(basicSixEight, 3)).toThrow(RangeError)
  })
})
