import { describe, expect, it } from 'vitest'
import { beatInterval } from './metronome'
import { createRhythm } from './rhythm'

describe('practice rhythm', () => {
  it.each([
    { bpm: 60, quarter: 1 },
    { bpm: 120, quarter: 0.5 },
    { bpm: 180, quarter: 1 / 3 },
  ])('spaces quarter, eighth and sixteenth clicks at $bpm BPM', ({ bpm, quarter }) => {
    for (const [subdivision, clicks] of [['1/4', 1], ['1/8', 2], ['1/16', 4]] as const) {
      const rhythm = createRhythm(beatInterval(bpm), '4/4', subdivision, 0)
      const times: number[] = []
      for (let tick = 0; tick <= 16; tick++) {
        if (rhythm.accentAt(tick)) times.push(tick * rhythm.tickSeconds)
      }
      expect(times).toHaveLength(4 * clicks + 1)
      times.slice(1).forEach((time, i) => expect(time - times[i]).toBeCloseTo(quarter / clicks, 10))
    }
  })

  it.each([['2/4', 2], ['3/4', 3], ['4/4', 4]] as const)(
    'keeps primary beats distinct in %s across all subdivisions', (meter, beats) => {
      for (const [subdivision, clicks] of [['1/4', 1], ['1/8', 2], ['1/16', 4]] as const) {
        const rhythm = createRhythm(0.5, meter, subdivision, 0)
        const bar = Array.from({ length: beats * 4 }, (_, tick) => rhythm.accentAt(tick)).filter(Boolean)
        expect(bar).toHaveLength(beats * clicks)
        expect(bar[0]).toBe('strong')
        for (let i = 1; i < bar.length; i++) {
          expect(bar[i]).toBe(i % clicks === 0 ? 'normal' : 'subdivision')
        }
        expect(rhythm.accentAt(beats * 4)).toBe('strong')
      }
    },
  )

  it.each([
    { subdivision: '1/4', expected: ['strong', 'normal', 'normal'] },
    { subdivision: '1/8', expected: ['strong', 'normal', 'normal', 'secondary', 'normal', 'normal'] },
    {
      subdivision: '1/16',
      expected: [
        'strong', 'subdivision', 'normal', 'subdivision', 'normal', 'subdivision',
        'secondary', 'subdivision', 'normal', 'subdivision', 'normal', 'subdivision',
      ],
    },
  ] as const)('keeps six positions in a 1.5 second 6/8 bar with $subdivision clicks', ({ subdivision, expected }) => {
    const rhythm = createRhythm(beatInterval(120), '6/8', subdivision, 1)
    expect(rhythm.countInSeconds).toBe(1.5)
    const ticks = Array.from({ length: 24 }, (_, tick) => rhythm.accentAt(tick))
    expect(ticks.slice(0, 12).filter(Boolean)).toEqual([
      'strong', 'normal', 'normal', 'secondary', 'normal', 'normal',
    ])
    expect(ticks.slice(12).filter(Boolean)).toEqual(expected)
    expect(rhythm.accentAt(24)).toBe('strong')
    for (let i = 0; i < 6; i++) {
      expect(rhythm.positionAt(i * 0.25)).toEqual({ index: i, countInBar: 1 })
      expect(rhythm.positionAt(1.5 + i * 0.25)).toEqual({ index: i, countInBar: null })
    }
  })
})
