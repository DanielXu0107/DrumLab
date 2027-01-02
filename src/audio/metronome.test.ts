import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClickAudio } from './clickAudio'
import { beatInterval, createMetronome } from './metronome'

function fakeAudio() {
  return {
    currentTime: 10,
    playbackTime: 10,
    performanceTimeAt: (seconds: number) => seconds * 1000,
    onInterruption: vi.fn(),
    resume: vi.fn(async () => {}),
    scheduleClick: vi.fn<ClickAudio['scheduleClick']>(),
    prepareDrums: vi.fn(),
    scheduleDrum: vi.fn<ClickAudio['scheduleDrum']>(),
    setDemoVolume: vi.fn(),
    setVolume: vi.fn<ClickAudio['setVolume']>(),
    close: vi.fn(),
  } satisfies ClickAudio
}

function setup() {
  const audio = fakeAudio()
  const open = vi.fn(() => audio)
  const status = vi.fn()
  const engine = createMetronome(status, open)
  function pollAt(time: number) {
    audio.currentTime = time
    vi.advanceTimersByTime(25)
  }
  return { audio, open, status, engine, pollAt }
}

describe('metronome', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it.each([[40, 1.5], [60, 1], [120, 0.5], [180, 1 / 3], [240, 0.25]])(
    'converts %i BPM to a beat interval in seconds', (bpm, seconds) => {
      expect(beatInterval(bpm)).toBeCloseTo(seconds, 10)
    },
  )

  it.each([0, 39.9, 241, NaN, Infinity])('rejects %s BPM before opening audio', async (bpm) => {
    const { engine, open } = setup()
    await expect(engine.start(bpm, 0.5)).rejects.toThrow(RangeError)
    expect(open).not.toHaveBeenCalled()
  })

  it('opens on demand and runs only one scheduler until stopped', async () => {
    const { audio, open, engine, status } = setup()
    expect(open).not.toHaveBeenCalled()
    const starting = engine.start(120, 0.5)
    expect(status).toHaveBeenLastCalledWith('starting')
    await engine.start(60, 1)
    await starting
    await engine.start(60, 1)
    expect(open).toHaveBeenCalledTimes(1)
    expect(audio.resume).toHaveBeenCalledTimes(1)
    expect(status).toHaveBeenLastCalledWith('playing')
    expect(vi.getTimerCount()).toBe(1)
    engine.stop()
    engine.stop()
    expect(status).toHaveBeenLastCalledWith('stopped')
    expect(audio.close).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([60, 120, 180])('queues %i BPM on the audio clock with one accent per bar', async (bpm) => {
    const { audio, engine, pollAt } = setup()
    await engine.start(bpm, 0.5)
    const clicks = audio.scheduleClick.mock.calls
    const first = clicks[0][0]
    expect(first).toBeGreaterThan(audio.currentTime)
    vi.advanceTimersByTime(5000) // JavaScript time advances while audio time stands still.
    expect(clicks).toHaveLength(1)
    for (let i = 1; i <= 12; i++) {
      const expected = first + i * 60 / bpm
      pollAt(expected - 0.12)
      expect(clicks).toHaveLength(i)
      pollAt(expected - (i % 2 ? 0.08 : 0.03))
      expect(clicks).toHaveLength(i + 1)
      expect(clicks[i][0]).toBeCloseTo(expected, 10)
    }
    expect(clicks.map(([, accent]) => accent === 'strong')).toEqual([
      true, false, false, false, true, false, false, false, true, false, false, false, true,
    ])
  })

  it('skips past beats after an audio clock jump and preserves the original phase', async () => {
    const { engine, audio, pollAt } = setup()
    await engine.start(120, 0.5)
    pollAt(11.9)
    expect(audio.scheduleClick).toHaveBeenCalledTimes(1)
    pollAt(12)
    expect(audio.scheduleClick).toHaveBeenLastCalledWith(12.03, 'strong', 'Sharp')
    expect(audio.scheduleClick).toHaveBeenCalledTimes(2)
  })

  it('skips missed ticks on a short delay and stops standalone playback at a 500 ms gap', async () => {
    const { engine, audio, status, pollAt } = setup()
    await engine.start(120, 0.5, '4/4', 'Sharp', { subdivision: '1/16' })
    // The next timer itself advances the fake clock by another 25 ms.
    vi.setSystemTime(Date.now() + 474)
    pollAt(10.499)
    expect(audio.scheduleClick.mock.calls).toEqual([
      [10.03, 'strong', 'Sharp'], [10.53, 'normal', 'Sharp'],
    ])
    vi.setSystemTime(Date.now() + 475)
    pollAt(10.999)
    expect(audio.scheduleClick).toHaveBeenCalledTimes(2)
    expect(audio.close).toHaveBeenCalledOnce()
    expect(status).toHaveBeenLastCalledWith('error')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops before scheduling if interruption is already pending on registration', async () => {
    const { engine, audio, status } = setup()
    audio.onInterruption.mockImplementationOnce((interrupt) => interrupt())
    await engine.start(120, 0.5)
    expect(status.mock.calls.flat()).toEqual(['starting', 'error'])
    expect(audio.scheduleClick).not.toHaveBeenCalled()
    expect(audio.close).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps a fractional 110 BPM grid across count-in, sound changes and uneven polling', async () => {
    const { engine, audio, status } = setup()
    await engine.start(110, 0.5, '4/4', 'Sharp', { subdivision: '1/16', countInBars: 1 })
    const clicks = audio.scheduleClick.mock.calls
    const origin = clicks[0][0]
    const quarter = 60 / 110
    let ms = 0
    for (let i = 0; ms < 335_000; i++) {
      const step = [16, 37, 24][i % 3]
      ms += step
      audio.currentTime = audio.playbackTime = 10 + ms / 1000
      vi.advanceTimersByTime(step)
      if (i === 200) {
        engine.setSound('Woodblock')
        engine.setVolume(0.25)
      }
    }
    expect(status.mock.calls.flat()).toEqual(['starting', 'countIn', 'playing'])
    expect(clicks.slice(0, 4).map(([, accent]) => accent)).toEqual(['strong', 'normal', 'normal', 'normal'])
    for (let i = 0; i < 4; i++) expect(clicks[i][0]).toBeCloseTo(origin + i * quarter, 9)
    expect(clicks.length).toBeGreaterThan(2440)
    let maxError = 0
    for (const [i, [time, accent]] of clicks.slice(4).entries()) {
      maxError = Math.max(maxError, Math.abs(time - (origin + 4 * quarter + i * quarter / 4)))
      expect(accent).toBe(i % 16 === 0 ? 'strong' : i % 4 === 0 ? 'normal' : 'subdivision')
    }
    expect(maxError).toBeLessThan(1e-9)
    expect(vi.getTimerCount()).toBe(1)
    engine.stop()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('changes volume and sound without shifting clicks or opening another scheduler', async () => {
    const { engine, audio, pollAt } = setup()
    await engine.start(120, 0.5)
    engine.setSound('Woodblock')
    engine.setVolume(0)
    expect(audio.setVolume.mock.calls).toEqual([[0.5], [0]])
    expect(() => engine.setVolume(1.1)).toThrow(RangeError)
    pollAt(10.5)
    engine.setSound('Soft')
    pollAt(11)
    expect(audio.scheduleClick.mock.calls).toEqual([
      [10.03, 'strong', 'Sharp'], [10.53, 'normal', 'Woodblock'], [11.03, 'normal', 'Soft'],
    ])
    expect(vi.getTimerCount()).toBe(1)
  })

  it('ignores a late resume from a stopped session after a restart', async () => {
    const { engine, audio, open, status } = setup()
    let resume!: () => void
    audio.resume.mockReturnValueOnce(new Promise<void>((resolve) => { resume = resolve }))
    const pending = engine.start(120, 0.5)
    engine.stop()
    const next = fakeAudio()
    open.mockReturnValueOnce(next)
    await engine.start(60, 0.5)
    resume()
    await pending
    expect(audio.scheduleClick).not.toHaveBeenCalled()
    expect(audio.close).toHaveBeenCalledTimes(1)
    expect(next.scheduleClick.mock.calls).toEqual([[10.03, 'strong', 'Sharp']])
    expect(status.mock.calls.flat()).toEqual(['starting', 'stopped', 'starting', 'playing'])
    expect(vi.getTimerCount()).toBe(1)
  })

  it.each([
    { meter: '2/4', accents: ['strong', 'normal'], seconds: 0.5 },
    { meter: '3/4', accents: ['strong', 'normal', 'normal'], seconds: 0.5 },
    { meter: '4/4', accents: ['strong', 'normal', 'normal', 'normal'], seconds: 0.5 },
    { meter: '6/8', accents: ['strong', 'normal', 'normal', 'secondary', 'normal', 'normal'], seconds: 0.25 },
  ] as const)('plays two bars of $meter at quarter-note 120 BPM', async ({ meter, accents, seconds }) => {
    const { engine, audio, pollAt } = setup()
    await engine.start(120, 0.5, meter, 'Woodblock')
    const expected = [...accents, ...accents]
    for (let i = 0; i < expected.length; i++) {
      pollAt(10 + i * seconds)
      audio.playbackTime = 10.04 + i * seconds
      expect(engine.getPosition()).toEqual({ index: i % accents.length, countInBar: null })
    }
    expect(audio.scheduleClick.mock.calls).toEqual(
      expected.map((accent, i) => [10.03 + i * seconds, accent, 'Woodblock']),
    )
  })

  it('uses output time for visuals instead of the future scheduled click', async () => {
    const { engine, audio, pollAt } = setup()
    expect(engine.getPosition()).toBeNull()
    await engine.start(240, 0.5, '6/8')
    expect(engine.getPosition()).toBeNull()
    pollAt(10.1)
    expect(audio.scheduleClick).toHaveBeenCalledTimes(2)
    audio.playbackTime = 10.08
    expect(engine.getPosition()?.index).toBe(0)
    audio.playbackTime = 10.16
    expect(engine.getPosition()?.index).toBe(1)
    engine.stop()
    expect(engine.getPosition()).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([0, 1, 2] as const)('joins %i count-in bars directly to sixteenths', async (countInBars) => {
    const { engine, audio, status, pollAt, open } = setup()
    await engine.start(120, 0.5, '4/4', 'Sharp', { subdivision: '1/16', countInBars })
    const origin = audio.scheduleClick.mock.calls[0][0]
    const boundary = origin + countInBars * 2
    expect(status).toHaveBeenLastCalledWith(countInBars ? 'countIn' : 'playing')
    for (let bar = 1; bar <= countInBars; bar++) {
      for (let i = 0; i < 4; i++) {
        const time = origin + (bar - 1) * 2 + i * 0.5
        pollAt(time - 0.02)
        audio.playbackTime = time + 0.01
        expect(engine.getPosition()).toEqual({ index: i, countInBar: bar })
      }
    }
    // The first practice click is queued before it reaches the output device.
    audio.playbackTime = boundary - 0.05
    pollAt(boundary - 0.025)
    expect(status).toHaveBeenLastCalledWith(countInBars ? 'countIn' : 'playing')
    audio.playbackTime = boundary
    pollAt(boundary)
    expect(status).toHaveBeenLastCalledWith('playing')
    expect(engine.getPosition()).toEqual({ index: 0, countInBar: null })
    for (let i = 1; i <= 4; i++) pollAt(boundary + i * 0.125 - 0.025)
    const clicks = audio.scheduleClick.mock.calls
    expect(clicks.map(([time]) => time)).toEqual([
      ...Array.from({ length: 4 * countInBars }, (_, i) => origin + i * 0.5),
      boundary, boundary + 0.125, boundary + 0.25, boundary + 0.375, boundary + 0.5,
    ])
    expect(clicks.slice(-5).map(([, accent]) => accent)).toEqual([
      'strong', 'subdivision', 'subdivision', 'subdivision', 'normal',
    ])
    expect(open).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(1)
    expect(status.mock.calls.flat()).toEqual(countInBars ? ['starting', 'countIn', 'playing'] : ['starting', 'playing'])
  })

  it('cancels a queued downbeat during count-in and restarts from the first bar', async () => {
    const { engine, audio, status, open, pollAt } = setup()
    const start = () => engine.start(120, 0.5, '6/8', 'Soft', { subdivision: '1/4', countInBars: 2 })
    await start()
    await start()
    expect(open).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(1)
    audio.playbackTime = 12.95
    pollAt(12.98)
    expect(audio.scheduleClick).toHaveBeenLastCalledWith(13.03, 'strong', 'Soft')
    expect(engine.getPosition()).toEqual({ index: 5, countInBar: 2 })
    engine.stop()
    engine.stop()
    expect(audio.close).toHaveBeenCalledTimes(1)
    expect(engine.getPosition()).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
    audio.playbackTime = 14
    pollAt(14)
    expect(status.mock.calls.flat()).toEqual(['starting', 'countIn', 'stopped'])
    const next = fakeAudio()
    open.mockReturnValueOnce(next)
    await start()
    next.playbackTime = 10.05
    expect(engine.getPosition()).toEqual({ index: 0, countInBar: 1 })
    expect(next.scheduleClick.mock.calls).toEqual([[10.03, 'strong', 'Soft']])
    engine.dispose()
    expect(next.close).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('queues multiple fast clicks per window without drift across a 6/8 count-in', async () => {
    const { engine, audio, pollAt } = setup()
    await engine.start(240, 0.5, '6/8', 'Woodblock', { subdivision: '1/16', countInBars: 1 })
    for (let i = 1; i <= 60; i++) {
      audio.playbackTime = 10 + i * 0.025
      pollAt(audio.playbackTime)
    }
    const clicks = audio.scheduleClick.mock.calls
    expect(clicks.slice(0, 6).map(([, accent]) => accent)).toEqual([
      'strong', 'normal', 'normal', 'secondary', 'normal', 'normal',
    ])
    expect(clicks.map(([time]) => time)).toEqual([
      ...Array.from({ length: 6 }, (_, i) => 10.03 + i * 0.125),
      ...Array.from({ length: 14 }, (_, i) => 10.78 + i * 0.0625),
    ])
    expect(clicks[6][1]).toBe('strong')
    expect(clicks[12][1]).toBe('secondary')
    expect(clicks[18][1]).toBe('strong')
  })

  it('disposes on unmount without scheduling more clicks or updating UI state', async () => {
    const { engine, audio, status, pollAt } = setup()
    await engine.start(120, 0.5)
    pollAt(10.48)
    engine.dispose()
    engine.dispose()
    pollAt(11)
    expect(audio.close).toHaveBeenCalledTimes(1)
    expect(audio.scheduleClick).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
    expect(status.mock.calls.flat()).toEqual(['starting', 'playing'])
  })

  it('cleans up failed audio starts and allows another attempt', async () => {
    const { engine, audio, open, status } = setup()
    open.mockImplementationOnce(() => { throw new Error('No Web Audio') })
    await engine.start(120, 0.5)
    expect(status).toHaveBeenLastCalledWith('error')
    audio.resume.mockRejectedValueOnce(new Error('Permission denied'))
    await engine.start(120, 0.5)
    expect(audio.close).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
    await engine.start(120, 0.5)
    expect(status).toHaveBeenLastCalledWith('playing')
  })
})
