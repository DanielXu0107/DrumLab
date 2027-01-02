import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClickAudio } from '../../audio/clickAudio'
import { DEFAULT_SETTINGS } from '../../audio/metronomeSettings'
import { createPracticeController } from '../../practice/controller'
import { basicRockGroove } from '../data/basicRockGroove'
import { basicSixEight } from '../data/basicSixEight'
import { quarterNoteFoundation } from '../data/quarterNoteFoundation'

function fakeOutput() {
  let interrupt = () => {}
  return {
    currentTime: 10,
    playbackTime: 10,
    performanceTimeAt: (t: number) => t * 1000,
    onInterruption(listener: () => void) { interrupt = listener },
    interrupt: () => interrupt(),
    resume: vi.fn(async () => {}),
    prepareDrums: vi.fn(),
    scheduleDrum: vi.fn<ClickAudio['scheduleDrum']>(),
    scheduleClick: vi.fn<ClickAudio['scheduleClick']>(),
    setDemoVolume: vi.fn(),
    setVolume: vi.fn(),
    close: vi.fn(),
  } satisfies ClickAudio & { interrupt: () => void }
}

const options = { bpm: 120, withClick: true, volume: 0.6 }
const noDevice = { device: null, profile: null }
const origin = 10.1

function setup() {
  const outputs: ReturnType<typeof fakeOutput>[] = []
  const controller = createPracticeController(() => {
    const output = fakeOutput()
    outputs.push(output)
    return output
  })
  const latest = () => outputs[outputs.length - 1]
  const sample = (current: number, audible = current) => {
    latest().currentTime = origin + current
    latest().playbackTime = origin + audible
    vi.advanceTimersByTime(25)
  }
  return { controller, preview: controller.preview, latest, outputs, sample }
}

describe('exercise preview transport', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('schedules every position exactly once across 30 high-tempo completions and replays', async () => {
    const { preview, latest, sample } = setup()
    const tempos = [120, 180, 190, 220, 240, 240, 240, 180, 180, 180]
    for (let index = 0; index < 30; index++) {
      const bpm = tempos[index % tempos.length]
      const withClick = index % 2 === 0
      await preview.play(basicSixEight, { ...options, bpm, withClick })
      for (let i = 1; i <= Math.ceil(360 / bpm * 40); i++) sample(i / 40)
      const audio = latest()
      expect(preview.getState().phase).toBe('completed')
      expect(audio.scheduleDrum).toHaveBeenCalledTimes(16)
      expect(audio.scheduleClick).toHaveBeenCalledTimes(withClick ? 12 : 0)
      const ids = new Set<string>()
      for (const [time, hit] of audio.scheduleDrum.mock.calls) {
        ids.add(hit.id)
        expect(time).toBeCloseTo(origin + hit.startTick / 480 * 60 / bpm, 9)
      }
      expect(ids.size).toBe(16)
      expect(audio.close).toHaveBeenCalledOnce()
      expect(vi.getTimerCount()).toBe(0)
    }
  })

  it('attributes a stale resume to the original report and isolates copied snapshots', async () => {
    vi.resetModules()
    const browser = { location: { search: '?debugAudio=1' } }
    vi.stubGlobal('window', browser)
    try {
      const { createPracticeController } = await import('../../practice/controller')
      const first = fakeOutput()
      let settle!: () => void
      first.resume.mockReturnValueOnce(new Promise<void>((resolve) => { settle = resolve }))
      const { preview } = createPracticeController(vi.fn(fakeOutput).mockReturnValueOnce(first))
      const pending = preview.play(basicSixEight, options)
      preview.stop()
      await preview.play(basicSixEight, { ...options, bpm: 240 })
      settle()
      await pending
      const snapshot = () => Reflect.get(browser, 'drumLabAudio')
      const { history, latest } = snapshot()
      expect(history[0]).toMatchObject({ phase: 'stopped', scheduled: 0, stale: ['resume'] })
      expect(latest).toMatchObject({ requestedBpm: 240, effectiveBpm: 240, firstTick: 0, scheduled: 2, stale: [] })
      expect(latest.session).not.toBe(history[0].session)
      latest.scheduled = 999
      expect(snapshot().latest.scheduled).toBe(2)
      preview.stop()
    } finally {
      vi.unstubAllGlobals()
      vi.resetModules()
    }
  })

  it.each([
    [60, 140, 'stop'], [80, 120, 'complete'], [140, 60, 'complete'], [80, 120, 'stop'],
  ] as const)('starts the first preview at the new tempo after %i → %i BPM and %s', async (from, to, end) => {
    const { preview, latest, outputs, sample } = setup()
    await preview.play(basicSixEight, { ...options, bpm: from })
    const old = latest()
    if (end === 'complete') {
      const duration = 360 / from
      for (let i = 1; i <= Math.ceil(duration * 20); i++) sample(i / 20)
      expect(preview.getState().phase).toBe('completed')
      expect(old.scheduleDrum).toHaveBeenCalledTimes(16)
    } else preview.stop()
    expect(vi.getTimerCount()).toBe(0)
    await preview.play(basicSixEight, { ...options, bpm: to })
    old.interrupt()
    expect(outputs).toHaveLength(2)
    expect(preview.currentStep(240, 12)).toBe(-1)
    const eighth = 30 / to
    for (let step = 0; step < 12; step++) {
      sample(step * eighth - 0.025)
      sample(step * eighth)
      expect(preview.currentStep(240, 12)).toBe(step)
    }
    const hits = latest().scheduleDrum.mock.calls
    expect(hits).toHaveLength(16)
    for (const [time, hit] of hits) expect(time).toBeCloseTo(origin + hit.startTick / 240 * eighth, 9)
    expect(latest().scheduleClick).toHaveBeenCalledTimes(12)
    sample(360 / to)
    expect(preview.getState().phase).toBe('completed')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('retains the new 4/4 tempo through pause and resume after a tempo change', async () => {
    const { preview, latest, sample } = setup()
    await preview.play(basicRockGroove, { ...options, bpm: 60 })
    preview.stop()
    await preview.play(basicRockGroove, { ...options, bpm: 140 })
    sample(0.16)
    preview.pause()
    await preview.resume()
    const [[time, hit]] = latest().scheduleDrum.mock.calls
    expect(hit.id).toBe('hat-2')
    expect(time).toBeCloseTo(origin + 30 / 140 - 0.16, 9)
    sample(30 / 140 - 0.16)
    expect(preview.currentStep(240, 16)).toBe(1)
    expect(vi.getTimerCount()).toBe(1)
  })

  it('does not start an obsolete session if Stop runs during startup notification', () => {
    const { controller, preview, outputs } = setup()
    controller.subscribe(() => {
      if (preview.getState().phase === 'starting') preview.stop()
    })
    preview.play(basicSixEight, options)
    expect(outputs).toHaveLength(0)
    expect(preview.getState().phase).toBe('idle')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps the first three 90 BPM 6/8 positions when startup and the first poll are delayed', async () => {
    const { controller, preview, latest } = setup()
    // Advance both clocks during setup, then delay the first timer. Both gaps
    // are below the transport's 500 ms interruption threshold.
    const unsubscribe = controller.subscribe(() => {
      if (preview.getState().phase !== 'playing') return
      unsubscribe()
      vi.setSystemTime(Date.now() + 400)
      latest().currentTime = latest().playbackTime = 10.4
    })
    await preview.play(basicSixEight, { ...options, bpm: 90 })
    const audio = latest()
    expect(preview.currentStep(240, 12)).toBe(-1)
    expect(audio.scheduleDrum).toHaveBeenCalledTimes(2)
    vi.setSystemTime(Date.now() + 315)
    audio.currentTime = audio.playbackTime = 10.74
    vi.advanceTimersByTime(25)
    expect(preview.currentStep(240, 12)).toBe(0)
    const drums = audio.scheduleDrum.mock.calls
    const first = drums[0][0]
    expect(first).toBeGreaterThan(10.4)
    audio.currentTime = first + 2 / 3 - 0.05
    vi.advanceTimersByTime(25)
    expect(drums.map(([, hit]) => hit.startTick)).toEqual([0, 0, 240, 480])
    expect(drums.map(([time]) => time)).toEqual([first, first, first + 1 / 3, first + 2 / 3])
    expect(audio.scheduleClick.mock.calls.map(([time]) => time)).toEqual([first, first + 1 / 3, first + 2 / 3])
  })

  it('primes the inclusive lookahead boundary exactly once, even across repeated polls', async () => {
    const { preview, latest, sample } = setup()
    const sixteenth = { id: 'offbeat', startTick: 120, instrument: 'Snare', articulation: 'Rim' }
    const exercise = { ...basicSixEight, events: [...basicSixEight.events, sixteenth] }
    await preview.play(exercise, { ...options, bpm: 150 })
    const hits = latest().scheduleDrum.mock.calls
    expect(hits.map(([at]) => at)).toEqual([origin, origin, origin + 0.1])
    expect(hits.map(([, hit]) => hit.id)).toEqual(['group-1', 'hat-1', 'offbeat'])
    sample(0.099)
    expect(hits).toHaveLength(3)
    sample(0.1)
    vi.advanceTimersByTime(200)
    expect(hits.map(([, hit]) => hit.startTick)).toEqual([0, 0, 120, 240])
    expect(latest().scheduleClick.mock.calls.map(([at]) => at)).toEqual([origin, origin + 0.2])
    expect(vi.getTimerCount()).toBe(1)
  })

  it.each([false, true])('recovers an overdue attack without a burst or cursor jump (click %s)', async (withClick) => {
    const { preview, latest, sample } = setup()
    await preview.play(basicSixEight, { ...options, withClick })
    const hits = latest().scheduleDrum.mock.calls
    // The second position was due at 0.25. No poll arrived until 0.35.
    sample(0.35, 0.32)
    expect(preview.currentStep(240, 12)).toBe(0)
    expect(hits[2][0]).toBeCloseTo(origin + 0.45, 9)
    sample(0.44)
    expect(preview.currentStep(240, 12)).toBe(0)
    sample(0.45)
    expect(preview.currentStep(240, 12)).toBe(1)
    sample(0.65)
    expect(hits.map(([, hit]) => hit.startTick)).toEqual([0, 0, 240, 480])
    expect(hits[3][0] - hits[2][0]).toBeCloseTo(0.25, 9)
    expect(latest().scheduleClick.mock.calls.map(([at]) => at)).toEqual(
      withClick ? [origin, hits[2][0], hits[3][0]] : [],
    )
  })

  it('keeps an overdue but unqueued attack pending across Pause and Resume', async () => {
    const { preview, latest, sample } = setup()
    await preview.play(basicSixEight, options)
    latest().currentTime = latest().playbackTime = origin + 0.32
    preview.pause()
    expect(preview.currentStep(240, 12)).toBe(0)
    const held = preview.position()!
    await preview.resume()
    sample(0.25 - held - 0.01)
    expect(latest().scheduleDrum.mock.calls.map(([, hit]) => hit.id)).toEqual(['hat-2'])
    expect(latest().scheduleDrum.mock.calls[0][0]).toBeCloseTo(origin + 0.25 - held, 9)
  })

  it('retains the heard downbeat if Pause follows recovery with output latency', async () => {
    const { preview, latest, sample } = setup()
    await preview.play(basicSixEight, { ...options, bpm: 240 })
    // The downbeat sounded. The next eighth was late and has been moved into the future.
    sample(0.2, 0.15)
    preview.pause()
    expect(preview.currentStep(240, 12)).toBe(0)
    await preview.resume()
    expect(latest().scheduleDrum.mock.calls.map(([, hit]) => hit.id)).toEqual(['hat-2'])
  })

  it('uses a pending click during a rest as the recovery point for both tracks', async () => {
    const { preview, latest, sample } = setup()
    const exercise = { ...basicSixEight, events: basicSixEight.events.filter((hit) => hit.startTick !== 240) }
    await preview.play(exercise, options)
    sample(0.35)
    const clicks = latest().scheduleClick.mock.calls
    expect(clicks[1][0]).toBeCloseTo(origin + 0.45)
    sample(0.65)
    const [time, hit] = latest().scheduleDrum.mock.calls[2]
    expect(hit.startTick).toBe(480)
    expect(time).toBe(clicks[2][0])
    expect(time - clicks[1][0]).toBeCloseTo(0.25)
  })

  it('cancels a pending Play and isolates rapid replay from a late resume rejection', async () => {
    const old = fakeOutput()
    let reject!: (error: Error) => void
    old.resume.mockReturnValueOnce(new Promise<void>((_, fail) => { reject = fail }))
    const next = fakeOutput()
    const open = vi.fn(() => next).mockReturnValueOnce(old)
    const { preview } = createPracticeController(open)
    const pending = preview.play(basicSixEight, options)
    preview.stop()
    expect(old.close).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
    await preview.play(basicSixEight, options)
    reject(new Error('Previous context closed'))
    await pending
    expect(old.prepareDrums).not.toHaveBeenCalled()
    expect(old.scheduleDrum).not.toHaveBeenCalled()
    expect(next.close).not.toHaveBeenCalled()
    expect(next.scheduleDrum.mock.calls.map(([, hit]) => hit.startTick)).toEqual([0, 0])
    expect(preview.getState().phase).toBe('playing')
    expect(vi.getTimerCount()).toBe(1)
  })

  it('starts simultaneous drum and click sources on one timeline, independent of JavaScript time', async () => {
    const { controller, preview, latest, sample } = setup()
    controller.setSound('Woodblock')
    controller.setVolume(0.32)
    await preview.play(basicRockGroove, options)
    const audio = latest()
    expect(audio.scheduleDrum.mock.calls.map(([time]) => time)).toEqual([origin, origin])
    expect(audio.scheduleClick.mock.calls).toEqual([[origin, 'strong', 'Woodblock']])
    expect(audio.setVolume).toHaveBeenCalledWith(0.32)
    expect(audio.setDemoVolume).toHaveBeenCalledWith(0.6)
    vi.advanceTimersByTime(1000)
    expect(audio.scheduleDrum).toHaveBeenCalledTimes(2)
    expect(preview.currentStep(240, 16)).toBe(-1)
    sample(0.18, 0.1)
    expect(audio.scheduleDrum).toHaveBeenLastCalledWith(origin + 0.25, expect.objectContaining({ id: 'hat-2' }))
    expect(preview.currentStep(240, 16)).toBe(0)
    sample(0.3, 0.25)
    expect(preview.currentStep(240, 16)).toBe(1)
    preview.setVolume(0)
    preview.setVolume(1.1)
    expect(audio.setDemoVolume.mock.calls).toEqual([[0.6], [0]])
    expect(audio.setVolume).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(1)
  })

  it.each([
    ['2/4', 2], ['3/4', 3], ['4/4', 4],
  ] as const)('uses the shared click grid through rests in %s without a final downbeat', async (meter, beats) => {
    const { preview, latest, sample } = setup()
    const exercise = { ...basicRockGroove, meter, events: basicRockGroove.events.slice(0, 3) }
    await preview.play(exercise, options)
    for (let i = 1; i <= beats * 20; i++) sample(i / 20)
    const clicks = latest().scheduleClick.mock.calls
    expect(clicks).toHaveLength(beats * 2)
    clicks.forEach(([time, accent], i) => {
      expect(time).toBe(origin + i / 2)
      expect(accent).toBe(i % beats ? 'normal' : 'strong')
    })
    expect(latest().scheduleDrum).toHaveBeenCalledTimes(3)
    expect(preview.getState().phase).toBe('completed')
  })

  it('plays the full 6/8 exercise, with no extra click at the final boundary', async () => {
    const { controller, preview, sample, latest } = setup()
    await preview.play(basicSixEight, options)
    for (let i = 1; i <= 30; i++) sample(i * 0.1, i * 0.1 - 0.01)
    const audio = latest()
    expect(audio.scheduleDrum).toHaveBeenCalledTimes(16)
    expect(audio.scheduleClick).toHaveBeenCalledTimes(12)
    for (const [i, [time, accent]] of audio.scheduleClick.mock.calls.entries()) {
      expect(time).toBeCloseTo(origin + i / 4, 10)
      expect(accent).toBe(i % 6 === 0 ? 'strong' : i % 3 === 0 ? 'secondary' : 'normal')
      expect(audio.scheduleDrum.mock.calls.some(([instant]) => instant === time)).toBe(true)
    }
    expect(preview.getState().phase).toBe('playing')
    sample(3.1, 3)
    expect(preview.getState().phase).toBe('completed')
    expect(preview.currentStep(240, 12)).toBe(11)
    expect(controller.getTransport().owner).toBeNull()
    expect(audio.close).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
    await preview.play(basicSixEight, options)
    expect(latest().scheduleDrum.mock.calls[0][0]).toBe(origin)
    expect(preview.currentStep(240, 12)).toBe(-1)
  })

  it('keeps a silent last measure running and stops cleanly on disposal', async () => {
    const { controller, preview, sample, latest } = setup()
    const exercise = { ...quarterNoteFoundation, events: [quarterNoteFoundation.events[0]] }
    await preview.play(exercise, { ...options, withClick: false })
    sample(3.999)
    expect(preview.getState().phase).toBe('playing')
    expect(latest().scheduleDrum).toHaveBeenCalledOnce()
    expect(latest().scheduleClick).not.toHaveBeenCalled()
    sample(4)
    expect(preview.getState().phase).toBe('completed')
    await preview.play(exercise, options)
    controller.dispose()
    expect(latest().close).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
    expect(preview.getState().phase).toBe('idle')
  })

  it('requeues lookahead hits beyond the audible pause point, skipping a hit exactly at pause', async () => {
    const { preview, latest, outputs, sample } = setup()
    await preview.play(basicRockGroove, options)
    sample(0.18)
    sample(0.45, 0.44)
    expect(latest().scheduleDrum.mock.calls.at(-1)?.[0]).toBeCloseTo(origin + 0.5)
    latest().playbackTime = origin + 0.499
    preview.pause()
    preview.pause()
    expect(preview.position()).toBeCloseTo(0.499, 9)
    expect(preview.currentStep(240, 16)).toBe(1)
    expect(latest().close).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(60_000)
    await Promise.all([preview.resume(), preview.resume()])
    expect(outputs).toHaveLength(2)
    expect(latest().scheduleDrum).toHaveBeenCalledTimes(2)
    expect(latest().scheduleClick.mock.calls[0][0]).toBeCloseTo(origin + 0.001, 9)
    sample(0.001)
    preview.pause()
    expect(preview.position()).toBeCloseTo(0.5, 9)
    await preview.resume()
    expect(latest().scheduleDrum).not.toHaveBeenCalled()
    sample(0.2)
    expect(latest().scheduleDrum).toHaveBeenCalledOnce()
    expect(latest().scheduleDrum.mock.calls[0][0]).toBeCloseTo(origin + 0.25, 9)
    expect(latest().scheduleClick).not.toHaveBeenCalled()
    preview.stop()
    expect(preview.position()).toBeNull()
    expect(preview.currentStep(240, 16)).toBe(-1)
  })

  it('distinguishes pausing before first output from pausing at tick zero', async () => {
    const { preview, latest, sample } = setup()
    await preview.play(basicRockGroove, options)
    preview.pause()
    await preview.resume()
    expect(latest().scheduleDrum).toHaveBeenCalledTimes(2)
    sample(0)
    preview.pause()
    await preview.resume()
    expect(latest().scheduleDrum).not.toHaveBeenCalled()
    expect(latest().scheduleClick).not.toHaveBeenCalled()
  })

  it('prevents overlapping play, pause, stop and switch commands', async () => {
    const { controller, preview, latest, outputs, sample } = setup()
    preview.stop()
    await preview.resume()
    const first = preview.play(basicRockGroove, options)
    const duplicate = preview.play(basicSixEight, options)
    preview.pause()
    expect(preview.getState().phase).toBe('starting')
    await Promise.all([first, duplicate])
    await preview.play(quarterNoteFoundation, options)
    expect(outputs).toHaveLength(1)
    expect(vi.getTimerCount()).toBe(1)
    sample(0.2)
    preview.stop()
    preview.stop()
    expect(outputs[0].close).toHaveBeenCalledOnce()
    expect(controller.getTransport().owner).toBeNull()
    await preview.play(basicSixEight, options)
    outputs[0].interrupt()
    expect(preview.getState()).toMatchObject({ phase: 'playing', exerciseId: basicSixEight.id })
    expect(latest().close).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(1)
  })

  it('rejects stale async starts even if an adapter reuses the same output', async () => {
    const audio = fakeOutput()
    let finish!: () => void
    audio.resume.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve }))
    const { preview } = createPracticeController(() => audio)
    const obsolete = preview.play(basicRockGroove, options)
    preview.stop()
    await preview.play(quarterNoteFoundation, options)
    finish()
    await obsolete
    expect(audio.scheduleDrum).toHaveBeenCalledOnce()
    expect(audio.scheduleDrum.mock.calls[0][1].id).toBe('snare-1')
    expect(vi.getTimerCount()).toBe(1)
  })

  it('protects standalone and practice ownership in both directions including paused sessions', async () => {
    const { controller: c, preview, outputs, sample } = setup()
    await c.startStandalone(DEFAULT_SETTINGS)
    await preview.play(basicRockGroove, options)
    preview.stop()
    expect(c.getTransport().owner).toBe('standalone')
    c.stopStandalone()
    await c.startPractice(DEFAULT_SETTINGS, noDevice)
    sample(1.3)
    c.pause()
    const paused = c.getSession()
    await preview.play(basicRockGroove, options)
    expect(c.getSession()).toBe(paused)
    expect(outputs).toHaveLength(2)
    c.finish()
    const summary = c.getSession()
    await preview.play(basicRockGroove, options)
    c.stopStandalone()
    preview.pause()
    await c.startStandalone(DEFAULT_SETTINGS)
    expect(c.getTransport().owner).toBe('preview')
    expect(c.getSession()).toBe(summary)
    c.newSession()
    await c.startPractice(DEFAULT_SETTINGS, noDevice)
    expect(c.getSession().phase).toBe('idle')
    expect(outputs).toHaveLength(3)
    preview.stop()
    await c.startPractice(DEFAULT_SETTINGS, noDevice)
    expect(c.getSession().phase).toBe('running')
  })

  it('pauses on interruption, preserves the last output position, and requires explicit resume', async () => {
    const { preview, latest, sample } = setup()
    await preview.play(basicSixEight, options)
    sample(0.2) // Queue the second position before advancing past it.
    sample(0.49, 0.44)
    const old = latest()
    old.interrupt()
    expect(preview.getState()).toMatchObject({ phase: 'paused', interrupted: true })
    expect(preview.position()).toBeCloseTo(0.44)
    expect(vi.getTimerCount()).toBe(0)
    await preview.resume()
    old.interrupt()
    expect(latest().scheduleDrum.mock.calls[0][0]).toBeCloseTo(origin + 0.06)
    sample(0.2)
    vi.setSystemTime(Date.now() + 20_000)
    sample(20)
    expect(preview.getState().phase).toBe('paused')
    expect(preview.position()).toBeCloseTo(0.64)
  })

  it('keeps the paused offset and mix through a rejected resume and a successful retry', async () => {
    const first = fakeOutput()
    const blocked = fakeOutput()
    const retry = fakeOutput()
    blocked.resume.mockRejectedValueOnce(new Error('Suspended'))
    const outputs = [first, blocked, retry]
    const controller = createPracticeController(() => outputs.shift()!)
    const { preview } = controller
    await preview.play(quarterNoteFoundation, options)
    first.playbackTime = origin + 0.47
    preview.pause()
    preview.setVolume(0.3)
    controller.setVolume(0.25)
    await preview.resume()
    expect(preview.getState()).toMatchObject({ phase: 'paused', interrupted: true })
    expect(controller.getTransport().owner).toBe('preview')
    expect(preview.position()).toBeCloseTo(0.47, 9)
    expect(blocked.close).toHaveBeenCalledOnce()
    await preview.resume()
    expect(retry.setDemoVolume).toHaveBeenCalledWith(0.3)
    expect(retry.setVolume).toHaveBeenCalledWith(0.25)
    expect(retry.scheduleDrum.mock.calls[0][0]).toBeCloseTo(origin + 0.03, 9)
    expect(retry.scheduleClick.mock.calls[0][0]).toBe(retry.scheduleDrum.mock.calls[0][0])
    expect(preview.getState()).toMatchObject({ phase: 'playing', interrupted: false })
  })

  it('does not turn an interruption at the end boundary into a stale pause', async () => {
    const { preview, latest, controller, sample } = setup()
    await preview.play(basicRockGroove, options)
    for (let i = 1; i < 80; i++) sample(i / 20)
    expect(latest().scheduleDrum).toHaveBeenCalledTimes(24)
    latest().playbackTime = origin + 4
    latest().interrupt()
    expect(preview.getState().phase).toBe('completed')
    expect(controller.getTransport().owner).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('releases ownership after invalid input or a failed start and allows retry', async () => {
    const audio = fakeOutput()
    const c = createPracticeController(() => audio)
    const invalid = { ...basicRockGroove, events: [{ ...basicRockGroove.events[0], articulation: 'Unknown' }] }
    await c.preview.play(invalid, options)
    await c.preview.play(basicRockGroove, { ...options, bpm: 300 })
    expect(c.preview.getState().phase).toBe('error')
    expect(audio.resume).not.toHaveBeenCalled()
    audio.resume.mockRejectedValueOnce(new Error('Audio unavailable'))
    await c.preview.play(basicRockGroove, options)
    expect(c.preview.getState().phase).toBe('error')
    expect(c.getTransport().owner).toBeNull()
    expect(audio.close).toHaveBeenCalledOnce()
    await c.preview.play(basicRockGroove, options)
    expect(c.preview.getState().phase).toBe('playing')
  })
})
