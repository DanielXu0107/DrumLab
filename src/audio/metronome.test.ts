import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClickAudio } from './clickAudio'
import { beatInterval, createMetronome } from './metronome'

function fakeAudio() {
  return {
    currentTime: 10,
    playbackTime: 10,
    resume: vi.fn(async () => {}),
    scheduleClick: vi.fn<ClickAudio['scheduleClick']>(),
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
    expect(status).toHaveBeenLastCalledWith('running')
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

  it('skips missed beats after a stall and preserves the original phase', async () => {
    const { engine, audio, pollAt } = setup()
    await engine.start(120, 0.5)
    pollAt(11.9)
    expect(audio.scheduleClick).toHaveBeenCalledTimes(1)
    pollAt(12)
    expect(audio.scheduleClick).toHaveBeenLastCalledWith(12.03, 'strong', 'Sharp')
    expect(audio.scheduleClick).toHaveBeenCalledTimes(2)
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
    expect(status.mock.calls.flat()).toEqual(['starting', 'stopped', 'starting', 'running'])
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
      expect(engine.getPosition()).toBe(i % accents.length)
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
    expect(engine.getPosition()).toBe(0)
    audio.playbackTime = 10.16
    expect(engine.getPosition()).toBe(1)
    engine.stop()
    expect(engine.getPosition()).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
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
    expect(status.mock.calls.flat()).toEqual(['starting', 'running'])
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
    expect(status).toHaveBeenLastCalledWith('running')
  })
})
