import { afterEach, describe, expect, it, vi } from 'vitest'
import { basicSixEight } from '../exercises/data/basicSixEight'
import { createPracticeController } from '../practice/controller'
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
    sampleRate: 48000,
    createBuffer: vi.fn(() => ({ copyToChannel: vi.fn() })),
    createBufferSource: vi.fn(() => ({ ...oscillator(), buffer: null })),
    createWaveShaper: vi.fn(() => ({
      curve: new Float32Array(0), connect: vi.fn(), disconnect: vi.fn(),
    })),
    state: 'running',
    onstatechange: null as (() => void) | null,
    getOutputTimestamp: vi.fn(() => ({ contextTime: 0.95, performanceTime: 12550 })),
    destination: {},
    createGain: vi.fn(gainNode),
    createOscillator: vi.fn(oscillator),
    suspend: vi.fn(async () => {}),
    resume: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  }
  vi.stubGlobal('AudioContext', class { constructor() { return context } })
  const audio = createClickAudio()
  const master = context.createGain.mock.results[0].value
  return { audio, context, master }
}

describe('Web Audio preview startup', () => {
  const options = { bpm: 90, volume: 0.6, withClick: false }
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('reuses a suspended clock after Stop with fresh nodes, a new origin and the final requested BPM', async () => {
    vi.useFakeTimers()
    const { context } = setup()
    const open = vi.fn()
    vi.stubGlobal('AudioContext', class { constructor() { open(); return context } })
    const controller = createPracticeController()
    const { preview } = controller
    let finishSuspend!: () => void
    context.suspend.mockReturnValueOnce(new Promise<void>((resolve) => { finishSuspend = resolve }))
    const settings = { ...options, bpm: 60 }
    await preview.play(basicSixEight, settings)
    const sources = context.createBufferSource.mock.results
    expect(sources).toHaveLength(2)
    preview.stop()
    expect(context.suspend).toHaveBeenCalledOnce()
    for (const { value } of sources) expect(value.stop).toHaveBeenCalledOnce()
    for (const bpm of [80, 120, 95, 140]) settings.bpm = bpm
    const replay = preview.play(basicSixEight, settings)
    expect(context.resume).toHaveBeenCalledOnce()
    expect(sources).toHaveLength(2)
    context.currentTime = 12
    finishSuspend()
    await replay
    expect(open).toHaveBeenCalledOnce()
    expect(context.resume).toHaveBeenCalledTimes(2)
    expect(sources).toHaveLength(4)
    for (const { value } of sources.slice(2)) expect(value.start).toHaveBeenCalledWith(12.1)
    context.currentTime = 12.3
    vi.advanceTimersByTime(25)
    expect(sources[4].value.start).toHaveBeenCalledWith(12.1 + 30 / 140)
    preview.stop()
    controller.dispose()
    expect(context.close).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('never closes the replay when the prior suspension rejects after Play', async () => {
    vi.useFakeTimers()
    const { context } = setup()
    const controller = createPracticeController()
    await controller.preview.play(basicSixEight, options)
    context.suspend.mockRejectedValueOnce(new Error('Device busy'))
    controller.preview.stop()
    await controller.preview.play(basicSixEight, { ...options, bpm: 140 })
    expect(context.close).not.toHaveBeenCalled()
    expect(controller.preview.getState().phase).toBe('playing')
    expect(context.createBufferSource).toHaveBeenCalledTimes(4)
    controller.dispose()
    expect(context.close).toHaveBeenCalledOnce()
  })

  it('waits for a suspended context and cold buffer preparation before taking the start time', async () => {
    vi.useFakeTimers()
    const { audio, context } = setup()
    context.state = 'suspended'
    let resume!: () => void
    context.resume.mockReturnValueOnce(new Promise<void>((resolve) => { resume = resolve }))
    context.createBuffer.mockImplementationOnce(() => {
      context.currentTime = 6
      return { copyToChannel: vi.fn() }
    })
    const controller = createPracticeController(() => audio)
    const pending = controller.preview.play(basicSixEight, options)
    vi.advanceTimersByTime(2000)
    expect(context.createBuffer).not.toHaveBeenCalled()
    expect(context.createBufferSource).not.toHaveBeenCalled()
    expect(controller.preview.position()).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
    context.state = 'running'
    context.currentTime = 5
    resume()
    await pending
    const sources = context.createBufferSource.mock.results
    expect(sources).toHaveLength(2)
    for (const { value: source } of sources) expect(source.start).toHaveBeenCalledWith(6.1)
    expect(vi.getTimerCount()).toBe(1)
    controller.dispose()
    for (const { value: source } of sources) expect(source.stop).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('rejects a context that is still suspended after resume without scheduling the cursor or drums', async () => {
    vi.useFakeTimers()
    const { audio, context } = setup()
    context.state = 'suspended'
    const { preview } = createPracticeController(() => audio)
    await preview.play(basicSixEight, options)
    expect(context.createBufferSource).not.toHaveBeenCalled()
    expect(preview.getState().phase).toBe('error')
    expect(preview.currentStep(240, 12)).toBe(-1)
    expect(context.close).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops only the previous downbeat when old callbacks arrive during replay', async () => {
    vi.useFakeTimers()
    const first = setup()
    const next = setup()
    const open = vi.fn(() => next.audio).mockReturnValueOnce(first.audio)
    const { preview } = createPracticeController(open)
    await preview.play(basicSixEight, options)
    const interrupted = first.context.onstatechange
    const previous = first.context.createBufferSource.mock.results
    const ended = previous[0].value.onended
    preview.stop()
    await preview.play(basicSixEight, options)
    first.context.state = 'closed'
    interrupted?.()
    ended?.()
    expect(previous).toHaveLength(2)
    for (const { value: source } of previous) expect(source.stop).toHaveBeenCalledOnce()
    const playing = next.context.createBufferSource.mock.results
    expect(playing).toHaveLength(2)
    for (const { value: source } of playing) {
      expect(source.stop).not.toHaveBeenCalled()
      expect(source.disconnect).not.toHaveBeenCalled()
    }
    expect(next.context.close).not.toHaveBeenCalled()
    expect(preview.getState().phase).toBe('playing')
    preview.stop()
    expect(vi.getTimerCount()).toBe(0)
  })
})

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

  it('reuses synthesized buffers with separate hit velocity, drum and click gains', () => {
    const { audio, context, master } = setup()
    const kick = { id: 'first', startTick: 0, instrument: 'Kick', articulation: null, velocity: 54 }
    const second = { ...kick, id: 'second', startTick: 480, velocity: 127 }
    audio.prepareDrums([kick, second])
    audio.setDemoVolume(0.65)
    audio.setVolume(0.2)
    audio.scheduleDrum(1.5, kick)
    audio.scheduleDrum(2, second)
    expect(context.createBuffer).toHaveBeenCalledOnce()
    const [a, b] = context.createBufferSource.mock.results.map(({ value }) => value)
    expect(a.buffer).toBe(b.buffer)
    expect(a.start).toHaveBeenCalledWith(1.5)
    expect(b.start).toHaveBeenCalledWith(2)
    const [, demo, firstHit, secondHit] = context.createGain.mock.results.map(({ value }) => value)
    expect(firstHit.gain.value).toBe(54 / 127)
    expect(secondHit.gain.value).toBe(1)
    expect(firstHit.connect).toHaveBeenCalledWith(demo)
    expect(demo.gain.setTargetAtTime).toHaveBeenCalledWith(0.65, 1, expect.any(Number))
    expect(master.gain.setTargetAtTime).toHaveBeenCalledWith(0.2, 1, expect.any(Number))
    const mix = context.createWaveShaper.mock.results[0].value
    expect(master.connect).toHaveBeenCalledWith(mix)
    expect(demo.connect).toHaveBeenCalledWith(mix)
    expect(mix.curve.every((sample: number) => Math.abs(sample) < 1)).toBe(true)
    a.onended?.()
    audio.close()
    expect(a.disconnect).toHaveBeenCalledOnce()
    expect(a.stop).not.toHaveBeenCalled()
    expect(b.stop).toHaveBeenCalledOnce()
    expect(b.disconnect).toHaveBeenCalledOnce()
    expect(b.onended).toBeNull()
    expect(demo.disconnect).toHaveBeenCalledOnce()
    expect(mix.disconnect).toHaveBeenCalledOnce()
    expect(context.close).toHaveBeenCalledOnce()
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
