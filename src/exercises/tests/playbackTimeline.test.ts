import { describe, expect, it } from 'vitest'
import { basicRockGroove } from '../data/basicRockGroove'
import { basicSixEight } from '../data/basicSixEight'
import { quarterNoteFoundation } from '../data/quarterNoteFoundation'
import { createPlaybackTimeline, playbackStep } from '../playbackTimeline'

describe('exercise playback timeline', () => {
  it.each([60, 120, 180])('converts absolute 480 PPQ ticks at %i BPM', (bpm) => {
    const { frames, duration } = createPlaybackTimeline(basicRockGroove, bpm)
    expect(duration).toBeCloseTo(8 * 60 / bpm, 12)
    expect(frames).toHaveLength(16)
    frames.forEach((frame, i) => {
      expect(frame.tick).toBe(240 * i)
      expect(frame.seconds).toBeCloseTo(i * 30 / bpm, 12)
    })
  })

  it('groups simultaneous hits by tick and orders by ID without mutating the source', () => {
    const events = Object.freeze(basicSixEight.events.toReversed().map((hit) => Object.freeze({ ...hit })))
    const reversed = Object.freeze({ ...basicSixEight, events })
    const result = createPlaybackTimeline(reversed)
    expect(result).toEqual(createPlaybackTimeline(basicSixEight))
    expect(result.frames[0].hits.map(({ id }) => id)).toEqual(['group-1', 'hat-1'])
    expect(result.frames[0].hits[1]).toMatchObject({ instrument: 'Hi-Hat', articulation: 'Closed Bow', velocity: 96 })
    expect(result.frames.flatMap(({ hits }) => hits)).toHaveLength(events.length)
  })

  it('keeps the full duration across empty measures and leading and trailing rests', () => {
    const exercise = { ...quarterNoteFoundation, measureCount: 3, events: [quarterNoteFoundation.events[5]] }
    expect(createPlaybackTimeline(exercise, 120)).toEqual({
      duration: 6, frames: [{ tick: 2400, seconds: 2.5, hits: exercise.events }],
    })
    const longRest = createPlaybackTimeline({ ...exercise, measureCount: 100000 }, 120)
    expect(longRest.frames).toHaveLength(1)
    expect(longRest.duration).toBe(200000)
  })

  it('uses six eighths per 6/8 measure at quarter-note BPM', () => {
    const { frames, duration } = createPlaybackTimeline(basicSixEight, 120)
    expect(duration).toBe(3)
    expect(frames).toHaveLength(12)
    frames.forEach(({ seconds }, i) => expect(seconds).toBe(i / 4))
  })

  it('tracks sixteenth-note steps across bars, clamping completion to the last column', () => {
    expect(playbackStep(0.12499, 120, 120, 32)).toBe(0)
    expect(playbackStep(0.125, 120, 120, 32)).toBe(1)
    expect(playbackStep(2, 120, 120, 32)).toBe(16)
    expect(playbackStep(4, 120, 120, 32)).toBe(31)
  })
})
