import { describe, expect, it } from 'vitest'
import { ROLAND_TD07_MAPPING } from '../midi/rolandTd07'
import { drumSamples, velocityGain } from './drumSounds'

describe('synthesized preview drums', () => {
  it('renders distinct, bounded, short voices for the supported instrument and articulation pairs', () => {
    const voices = Object.values(ROLAND_TD07_MAPPING).filter((entry) => entry !== undefined)
    const signatures = new Set<string>()
    for (const voice of voices) {
      const samples = drumSamples(voice, 48000)!
      expect(Math.abs(samples[0])).toBe(0)
      expect(Math.abs(samples.at(-1)!)).toBeLessThan(0.001)
      expect(samples.length).toBeLessThan(48000)
      expect(samples.every((sample) => Math.abs(sample) < 1)).toBe(true)
      expect(samples.some((sample) => Math.abs(sample) > 0.1)).toBe(true)
      signatures.add(samples.slice(50, 64).join())
    }
    expect(signatures.size).toBe(voices.length)
  })

  it('lets the open hat ring longer and gives snare head, rim and cross-stick distinct decays', () => {
    const length = (note: number) => drumSamples(ROLAND_TD07_MAPPING[note]!, 44100)!.length
    expect(length(46)).toBeGreaterThan(length(42))
    expect(length(26)).toBeGreaterThan(length(22))
    expect(length(38)).toBeGreaterThan(length(40))
    expect(length(40)).toBeGreaterThan(length(37))
  })

  it('does not substitute a different sound for an unknown drum or invalid articulation', () => {
    expect(drumSamples({ instrument: 'Unknown', articulation: null }, 44100)).toBeNull()
    expect(drumSamples({ instrument: 'Snare', articulation: 'Bell' }, 44100)).toBeNull()
  })

  it('bounds velocity gain and gives hits with no specified velocity a consistent level', () => {
    expect(velocityGain()).toBe(96 / 127)
    expect(velocityGain(0)).toBe(0)
    expect(velocityGain(-1)).toBe(0)
    expect(velocityGain(NaN)).toBe(0)
    expect(velocityGain(48)).toBeLessThan(velocityGain(96))
    expect(velocityGain(127)).toBe(1)
    expect(velocityGain(255)).toBe(1)
  })
})
