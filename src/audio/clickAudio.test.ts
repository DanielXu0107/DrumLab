import { afterEach, describe, expect, it, vi } from 'vitest'
import { createClickAudio } from './clickAudio'
import { clickTones } from './clickSounds'

function gainNode() {
  return {
    gain: {
      value: 1,
      setTargetAtTime: vi.fn(),
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    },
    connect: vi.fn(),
    disconnect: vi.fn(),
  }
}

function oscillator() {
  return {
    frequency: { value: 0 },
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    onended: null as (() => void) | null,
  }
}

function setup() {
  const context = {
    currentTime: 1,
    state: 'running',
    onstatechange: null as (() => void) | null,
    getOutputTimestamp: vi.fn(() => ({ contextTime: 0.95, performanceTime: 12550 })),
    destination: {},
    createGain: vi.fn(gainNode),
    createOscillator: vi.fn(oscillator),
    resume: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  }
  vi.stubGlobal('AudioContext', class { constructor() { return context } })
  const audio = createClickAudio()
  const master = context.createGain.mock.results[0].value
  return { audio, context, master }
}

describe('Web Audio clicks', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('uses a paired output timestamp to convert audio seconds to MIDI milliseconds', () => {
    const { audio } = setup()
    expect(audio.playbackTime).toBe(0.95)
    expect(audio.performanceTimeAt(0.7)).toBeCloseTo(12300)
    expect(audio.performanceTimeAt(1.45)).toBeCloseTo(13050)
  })

  it('removes the suspension handler when closing audio', () => {
    const { audio, context } = setup()
    const interrupt = vi.fn()
    audio.onInterruption(interrupt)
    context.onstatechange?.()
    expect(interrupt).not.toHaveBeenCalled()
    context.state = 'suspended'
    context.onstatechange?.()
    expect(interrupt).toHaveBeenCalledTimes(1)
    audio.close()
    expect(context.onstatechange).toBeNull()
  })

  it('detects an interruption that already occurred during resume', async () => {
    const { audio, context } = setup()
    await audio.resume()
    context.state = 'interrupted'
    const interrupt = vi.fn()
    audio.onInterruption(interrupt)
    expect(interrupt).toHaveBeenCalledTimes(1)
    audio.close()
    expect(context.onstatechange).toBeNull()
  })

  it('schedules a higher accent and a normal click through one volume control', () => {
    const { audio, context, master } = setup()
    audio.setVolume(0.4)
    audio.scheduleClick(1.5, 'strong', 'Soft')
    audio.scheduleClick(2, 'normal', 'Soft')
    const [accent, normal] = context.createOscillator.mock.results.map((result) => result.value)
    expect(accent.frequency.value).toBeGreaterThan(normal.frequency.value)
    expect(accent.start).toHaveBeenCalledWith(1.5)
    expect(accent.stop).toHaveBeenCalledWith(1.565)
    expect(normal.start).toHaveBeenCalledWith(2)
    expect(master.gain.setTargetAtTime).toHaveBeenCalledWith(0.4, 1, expect.any(Number))
    expect(master.connect).toHaveBeenCalledWith(context.destination)
  })

  it('releases finished clicks and cancels pending clicks before closing the context', () => {
    const { audio, context, master } = setup()
    audio.scheduleClick(1, 'strong', 'Soft')
    const finished = context.createOscillator.mock.results[0].value
    finished.onended?.()
    expect(finished.disconnect).toHaveBeenCalledTimes(1)
    audio.scheduleClick(1.5, 'normal', 'Woodblock')
    audio.close()
    expect(finished.stop).toHaveBeenCalledTimes(1)
    expect(context.createOscillator).toHaveBeenCalledTimes(4)
    for (const { value: pending } of context.createOscillator.mock.results.slice(1)) {
      expect(pending.stop).toHaveBeenLastCalledWith()
      expect(pending.disconnect).toHaveBeenCalledTimes(1)
      expect(pending.onended).toBeNull()
    }
    for (const { value: gain } of context.createGain.mock.results) {
      expect(gain.disconnect).toHaveBeenCalledTimes(1)
    }
    expect(master.disconnect).toHaveBeenCalledTimes(1)
    expect(context.close).toHaveBeenCalledTimes(1)
  })

  it.each(['Sharp', 'Soft', 'Woodblock'] as const)('keeps %s accents distinct with headroom', (sound) => {
    const strong = clickTones(sound, 'strong')
    const secondary = clickTones(sound, 'secondary')
    const normal = clickTones(sound, 'normal')
    const subdivision = clickTones(sound, 'subdivision')
    expect(strong.reduce((sum, tone) => sum + tone.peak, 0)).toBeLessThan(0.65)
    for (const [i, tone] of strong.entries()) {
      expect(tone.hz).toBeGreaterThan(secondary[i].hz)
      expect(secondary[i].hz).toBeGreaterThan(normal[i].hz)
      expect(tone.peak).toBeGreaterThan(secondary[i].peak)
      expect(secondary[i].peak).toBeGreaterThan(normal[i].peak)
      expect(subdivision[i].peak).toBeGreaterThan(0)
      expect(subdivision[i].peak).toBeLessThan(normal[i].peak)
      expect(tone.attack).toBeGreaterThan(0)
      expect(tone.attack).toBeLessThan(tone.duration)
      // Even at 240 BPM a tone can overlap at most one more sixteenth.
      expect(tone.duration).toBeLessThan(2 * 0.0625)
    }
  })

  it('uses a shorter, brighter attack for Sharp and several resonances for Woodblock', () => {
    const sharp = clickTones('Sharp', 'normal')
    const soft = clickTones('Soft', 'normal')
    expect(sharp[0].attack).toBeLessThan(soft[0].attack)
    expect(sharp[0].hz).toBeGreaterThan(soft[0].hz)
    expect(sharp[1].hz).toBeGreaterThan(3000)
    expect(clickTones('Woodblock', 'normal')).toHaveLength(3)
  })
})
