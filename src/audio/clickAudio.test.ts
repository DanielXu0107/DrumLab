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
    expect(strong.reduce((sum, tone) => sum + tone.peak, 0)).toBeLessThan(0.65)
    for (const [i, tone] of strong.entries()) {
      expect(tone.hz).toBeGreaterThan(secondary[i].hz)
      expect(secondary[i].hz).toBeGreaterThan(normal[i].hz)
      expect(tone.peak).toBeGreaterThan(secondary[i].peak)
      expect(secondary[i].peak).toBeGreaterThan(normal[i].peak)
      expect(tone.attack).toBeGreaterThan(0)
      expect(tone.attack).toBeLessThan(tone.duration)
      expect(tone.duration).toBeLessThan(0.125) // Shortest interval at 240 BPM in 6/8.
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
