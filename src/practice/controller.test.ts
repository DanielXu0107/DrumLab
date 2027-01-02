import { basicSixEight } from '../exercises/data/basicSixEight'
import { basicRockGroove } from '../exercises/data/basicRockGroove'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClickAudio } from '../audio/clickAudio'
import { DEFAULT_SETTINGS, type MetronomeSettings } from '../audio/metronomeSettings'
import { createDrumInput } from '../midi/drumInput'
import { parseMidiMessage } from '../midi/midiParser'
import { createMidiInputOpener, listenToMidiInput } from '../midi/midiPortLifecycle'
import { ROLAND_TD07_MAPPING } from '../midi/rolandTd07'
import { createPracticeController } from './controller'
import { completedBars, elapsedTenths, type MidiSource } from './session'

const source = {
  device: { id: 'port-1', name: 'TD-07' },
  profile: { id: 'roland-td-07', name: 'Roland TD-07 Default' },
}

function output(baseMs: number) {
  let interrupt = () => {}
  return {
    currentTime: 0,
    playbackTime: 0,
    performanceTimeAt: (seconds: number) => baseMs + seconds * 1000,
    onInterruption(handler: () => void) { interrupt = handler },
    interrupt: () => interrupt(),
    resume: vi.fn(async () => {}),
    scheduleClick: vi.fn<ClickAudio['scheduleClick']>(),
    prepareDrums: vi.fn(),
    scheduleDrum: vi.fn<ClickAudio['scheduleDrum']>(),
    setDemoVolume: vi.fn(),
    setVolume: vi.fn(),
    close: vi.fn(),
  } satisfies ClickAudio & { interrupt: () => void }
}

function setup() {
  const outputs: ReturnType<typeof output>[] = []
  const controller = createPracticeController(() => {
    const next = output((outputs.length + 1) * 100_000)
    outputs.push(next)
    return next
  })
  const latest = () => outputs[outputs.length - 1]
  const input = createDrumInput(ROLAND_TD07_MAPPING)
  function receive(bytes: number[], device: MidiSource = source, timestamp?: number) {
    const time = timestamp ?? latest().performanceTimeAt(latest().playbackTime)
    const event = input.process(parseMidiMessage(bytes, time))
    if (event?.type === 'hit') controller.recordHit(event.hit, device)
    return event
  }
  function advance(seconds: number, poll = true) {
    latest().currentTime = latest().playbackTime = 0.03 + seconds
    if (poll) vi.advanceTimersByTime(25)
  }
  return {
    controller, outputs, latest, advance, receive, resetInput: input.reset,
    start: (changes: Partial<MetronomeSettings> = {}) =>
      controller.startPractice({ ...DEFAULT_SETTINGS, ...changes }, source),
  }
}

describe('practice transport', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('ignores invalid commands and requires New Session before restarting', async () => {
    const { controller: c, start, outputs, advance, receive } = setup()
    c.finish()
    c.pause()
    c.newSession()
    await c.resume(DEFAULT_SETTINGS)
    expect(c.getSession()).toEqual({ phase: 'idle' })
    expect(outputs).toHaveLength(0)
    await start()
    expect(c.getSession()).toMatchObject({ phase: 'running' })
    advance(2)
    receive([0x99, 36, 90])
    c.newSession()
    c.finish()
    const result = c.getSession()
    expect(result).toMatchObject({ phase: 'completed', hits: 1, bars: 1, seconds: expect.closeTo(2) })
    c.finish()
    c.pause()
    await c.resume(DEFAULT_SETTINGS)
    await start()
    expect(c.getSession()).toBe(result)
    c.newSession()
    expect(c.getSession()).toEqual({ phase: 'idle' })
    await start()
    expect(c.getSession()).toMatchObject({ hits: 0, bars: 0, seconds: 0, instruments: {} })
  })

  it('gives one owner exclusive access, including during pause and startup', async () => {
    const { controller: c, start, outputs } = setup()
    const pending = c.startStandalone(DEFAULT_SETTINGS)
    await start()
    await pending
    c.finish()
    expect(c.getTransport().owner).toBe('standalone')
    expect(c.getSession().phase).toBe('idle')
    c.stopStandalone()
    const practice = start()
    await start()
    await practice
    c.stopStandalone()
    await c.startStandalone(DEFAULT_SETTINGS)
    expect(vi.getTimerCount()).toBe(1)
    c.pause()
    await c.startStandalone(DEFAULT_SETTINGS)
    expect(outputs).toHaveLength(2)
    expect(c.getSession().phase).toBe('paused')
    c.finish()
    await c.startStandalone(DEFAULT_SETTINGS)
    expect(outputs).toHaveLength(3)
    expect(c.getSession().phase).toBe('completed')
    c.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cancels the count-in and starts again with no residual clicks or counters', async () => {
    const { controller: c, start, advance, receive, latest } = setup()
    await start({ countInBars: 2 })
    advance(3.99)
    receive([0x99, 38, 90])
    c.pause()
    expect(c.getSession()).toMatchObject({ phase: 'countIn', hits: 0, seconds: 0, bars: 0 })
    c.finish()
    expect(c.getSession()).toEqual({ phase: 'idle' })
    expect(latest().close).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
    await start({ countInBars: 1 })
    expect(c.getSession().phase).toBe('countIn')
    advance(2.25)
    expect(c.getSession()).toMatchObject({ phase: 'running', hits: 0, seconds: expect.closeTo(0.25) })
  })

  it('rejects late count-in hits but accepts the downbeat before the next scheduler poll', async () => {
    const { controller: c, start, advance, receive } = setup()
    await start({ countInBars: 1, meter: '6/8' })
    advance(1.49, false)
    receive([0x99, 36, 100])
    advance(1.5, false)
    receive([0x99, 38, 100], source, 101529)
    receive([0x99, 44, 100], source, 101530)
    expect(c.getSession()).toMatchObject({
      phase: 'running', seconds: 0, bars: 0, hits: 1, instruments: { 'Hi-Hat': { hits: 1 } },
    })
  })

  it('preserves partial bars and timing through repeated pauses without another count-in', async () => {
    const { controller: c, start, advance, receive, latest } = setup()
    await start({ countInBars: 1, subdivision: '1/8' })
    advance(3.99, false)
    receive([0x99, 38, 100])
    c.pause()
    const paused = c.getSession()
    expect(paused).toMatchObject({ phase: 'paused', hits: 1, seconds: expect.closeTo(1.99), bars: 0 })
    vi.advanceTimersByTime(60_000)
    receive([0x99, 38, 100])
    c.pause()
    expect(c.getSession()).toBe(paused)
    await c.resume(DEFAULT_SETTINGS)
    expect(latest().scheduleClick.mock.calls[0][0]).toBeCloseTo(0.04, 9)
    expect(latest().scheduleClick.mock.calls[0][1]).toBe('strong')
    advance(0.01)
    receive([0x99, 38, 100], source, 199999)
    expect(c.getSession()).toMatchObject({ hits: 1, bars: 1, seconds: expect.closeTo(2) })
    c.pause()
    await c.resume(DEFAULT_SETTINGS)
    // Pausing exactly on beat one must not schedule that downbeat again.
    expect(latest().scheduleClick).not.toHaveBeenCalled()
    advance(0.21)
    expect(latest().scheduleClick.mock.calls[0][0]).toBeCloseTo(0.28, 9)
    advance(2.5, false)
    c.pause()
    c.finish()
    const summary = c.getSession()
    expect(summary).toMatchObject({ phase: 'completed', seconds: expect.closeTo(4.5), bars: 2, hits: 1 })
    advance(60)
    receive([0x99, 38, 100])
    expect(c.getSession()).toBe(summary)
  })

  it('cancels starts and finishes pending resumes without reviving obsolete audio', async () => {
    const { controller: c, start, outputs, advance } = setup()
    const first = start()
    c.finish()
    expect(c.getSession().phase).toBe('idle')
    await start()
    await first
    expect(outputs[0].scheduleClick).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(1)
    advance(1)
    c.pause()
    const resume = c.resume(DEFAULT_SETTINGS)
    const duplicate = c.resume(DEFAULT_SETTINGS)
    c.finish()
    await Promise.all([resume, duplicate])
    expect(outputs).toHaveLength(3)
    expect(outputs[2].scheduleClick).not.toHaveBeenCalled()
    expect(c.getSession()).toMatchObject({ phase: 'completed', seconds: 1 })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('pauses on audio interruption, ignores old callbacks and releases audio on unmount', async () => {
    const { controller: c, start, outputs, advance, latest, receive } = setup()
    await start()
    advance(1.2)
    receive([0x99, 36, 90])
    advance(1.259, false)
    latest().interrupt()
    expect(c.getSession()).toMatchObject({ phase: 'paused', hits: 1, seconds: expect.closeTo(1.259) })
    expect(c.getTransport().status).toBe('error')
    expect(vi.getTimerCount()).toBe(0)
    await c.resume(DEFAULT_SETTINGS)
    outputs[0].interrupt()
    advance(1)
    expect(c.getSession()).toMatchObject({ phase: 'running', seconds: expect.closeTo(2.259), bars: 1 })
    c.dispose()
    expect(latest().close).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cancels interrupted count-ins and allows a fresh start', async () => {
    const { controller: c, start, latest } = setup()
    await start({ countInBars: 1 })
    latest().interrupt()
    expect(c.getSession().phase).toBe('idle')
    expect(c.getTransport().owner).toBeNull()
    await start()
    expect(c.getSession().phase).toBe('running')
  })

  it('freezes at the last audio sample if a MIDI hit beats an overdue poll', async () => {
    const { controller: c, start, advance, receive, latest } = setup()
    await start()
    advance(1.91)
    receive([0x99, 38, 90])
    advance(1.999)
    vi.setSystemTime(Date.now() + 60_000)
    advance(61.999, false)
    receive([0x99, 44, 80])
    expect(c.getPosition()).toBeNull()
    vi.advanceTimersByTime(25)
    expect(c.getSession()).toMatchObject({ phase: 'paused', seconds: expect.closeTo(1.999, 8), bars: 0, hits: 1 })
    expect(vi.getTimerCount()).toBe(0)
    expect(latest().close).toHaveBeenCalledTimes(1)
    await c.resume(DEFAULT_SETTINGS)
    expect(latest().scheduleClick.mock.calls[0][0]).toBeCloseTo(0.031, 9)
    advance(0.001)
    c.finish()
    expect(c.getSession()).toMatchObject({ phase: 'completed', seconds: expect.closeTo(2), bars: 1, hits: 1 })
  })

  it('does not convert a stalled count-in into practice or let Finish credit the gap', async () => {
    const { controller: c, start, advance, receive, latest } = setup()
    await start({ countInBars: 1 })
    advance(1.98)
    vi.setSystemTime(Date.now() + 1500)
    advance(3.48, false)
    receive([0x99, 44, 90])
    vi.advanceTimersByTime(25)
    expect(c.getSession()).toEqual({ phase: 'idle' })
    expect(latest().close).toHaveBeenCalledTimes(1)
    await start()
    advance(0.95)
    vi.setSystemTime(Date.now() + 1500)
    advance(2.45, false)
    c.finish()
    expect(c.getSession()).toMatchObject({ phase: 'completed', seconds: expect.closeTo(0.95), bars: 0 })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cancels pending starts and resumes on page freeze without losing earlier progress', async () => {
    const { controller: c, start, outputs, advance, latest } = setup()
    const pendingStart = start()
    c.interrupt()
    c.interrupt()
    await pendingStart
    expect(c.getSession()).toEqual({ phase: 'idle' })
    expect(latest().scheduleClick).not.toHaveBeenCalled()
    await start()
    advance(2.25)
    c.interrupt()
    const pendingResume = c.resume(DEFAULT_SETTINGS)
    c.interrupt()
    await c.startStandalone(DEFAULT_SETTINGS)
    await pendingResume
    expect(c.getSession()).toMatchObject({ phase: 'paused', seconds: 2.25, bars: 1 })
    expect(latest().scheduleClick).not.toHaveBeenCalled()
    expect(outputs).toHaveLength(3)
    c.finish()
    const summary = c.getSession()
    await c.startStandalone(DEFAULT_SETTINGS)
    c.interrupt()
    expect(c.getSession()).toBe(summary)
    expect(c.getTransport().owner).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
    for (const audio of outputs) expect(audio.close).toHaveBeenCalledTimes(1)
  })

  it('handles cancel, pause and resume repeatedly across a 6/8 count-in and bar boundary', async () => {
    const { controller: c, start, advance, latest, receive } = setup()
    const settings = { bpm: 110, meter: '6/8', countInBars: 2, subdivision: '1/16' } as const
    const bar = 180 / settings.bpm
    await start(settings)
    advance(2 * bar - 0.01)
    expect(latest().scheduleClick).toHaveBeenLastCalledWith(expect.closeTo(0.03 + 2 * bar, 10), 'strong', 'Sharp')
    c.finish()
    c.finish()
    expect(c.getSession().phase).toBe('idle')
    expect(latest().close).toHaveBeenCalledTimes(1)
    await start(settings)
    advance(2 * bar)
    receive([0x99, 44, 90])
    expect(c.getSession()).toMatchObject({ phase: 'running', seconds: expect.closeTo(0, 10), bars: 0, hits: 1 })
    advance(3 * bar - 1e-7, false)
    c.pause()
    expect(c.getSession()).toMatchObject({ bars: 0 })
    for (let i = 1; i <= 12; i++) {
      await Promise.all([c.resume(DEFAULT_SETTINGS), c.resume(DEFAULT_SETTINGS)])
      expect(vi.getTimerCount()).toBe(1)
      if (i === 1) {
        expect(latest().scheduleClick.mock.calls[0][1]).toBe('strong')
      } else {
        // Exactly on the downbeat. The next sixteenth is outside the lookahead.
        expect(latest().scheduleClick).not.toHaveBeenCalled()
      }
      advance(i === 1 ? 1e-7 : bar, false)
      c.pause()
      c.pause()
      expect(c.getSession()).toMatchObject({ bars: i, seconds: expect.closeTo(i * bar, 9) })
      expect(vi.getTimerCount()).toBe(0)
    }
  })

  it('counts mapped notes, pedal note 44 and unknown hits independently of the monitor limit', async () => {
    const { controller: c, receive, start, advance } = setup()
    await start()
    advance(0.1)
    receive([0x89, 38, 100])
    receive([0x99, 38, 0])
    receive([0xb9, 4, 90])
    receive([0x99, 38])
    for (let i = 0; i < 40; i++) receive([0x99, 36, 100])
    for (const note of [38, 40, 38, 44, 46, 127]) receive([0x99, note, 80])
    c.finish()
    expect(c.getSession()).toMatchObject({
      hits: 46,
      instruments: {
        Kick: { hits: 40, articulations: {} },
        Snare: { hits: 3, articulations: { Head: 2, Rim: 1 } },
        'Hi-Hat': { hits: 2, articulations: { Pedal: 1, 'Open Bow': 1 } },
        Unknown: { hits: 1, articulations: {} },
      },
    })
  })

  it('reconciles the reported 110 BPM session length and hit total with a synthetic MIDI stream', async () => {
    const { controller: c, start, advance, receive } = setup()
    await start({ bpm: 110, meter: '4/4' })
    const notes = [36, 38, 40, 37, 44, 46, 42, 127]
    for (let i = 0; i < 1447; i++) {
      advance(334.8 * (i + 1) / 1447)
      const note = notes[i % notes.length]
      receive([0xb9, 4, i % 128])
      receive([0x99, note, 96])
      receive([0x99, note, 0])
      receive([0x89, note, 64])
    }
    c.finish()
    const summary = c.getSession()
    if (summary.phase !== 'completed') throw new Error('Expected a summary')
    expect(elapsedTenths(summary.seconds)).toBe(3348)
    expect(summary.bars).toBe(153)
    expect(summary.hits).toBe(1447)
    const categories = Object.values(summary.instruments)
    expect(categories.reduce((total, category) => total + category.hits, 0)).toBe(summary.hits)
    for (const { hits, articulations } of categories) {
      const counts = Object.values(articulations)
      if (counts.length) expect(counts.reduce((total, count) => total + count, 0)).toBe(hits)
    }
    expect(summary.instruments['Hi-Hat'].articulations.Pedal).toBe(181)
    expect(summary.instruments.Unknown.hits).toBe(180)
    const saved = structuredClone(summary)
    c.newSession()
    await start({ bpm: 240 })
    advance(10)
    receive([0x99, 44, 99])
    expect(summary).toEqual(saved)
  })

  it('snapshots the original configuration and preserves counts across input and mapping changes', async () => {
    const { controller: c, receive, advance } = setup()
    const settings = { ...DEFAULT_SETTINGS }
    const input = { device: { ...source.device }, profile: { ...source.profile } }
    await c.startPractice(settings, input)
    advance(0.2)
    receive([0x99, 38, 100], input)
    settings.bpm = 240
    input.device.name = 'Edited'
    input.profile.name = 'Edited'
    c.setVolume(0.8)
    c.setSound('Woodblock')
    const other = { device: { id: '2', name: 'Pad' }, profile: { id: 'custom', name: 'Kit' } }
    const newInput = createDrumInput({ 38: { instrument: 'Kick', articulation: null } })
    const hit = newInput.process(parseMidiMessage([0x99, 38, 100], 100250))
    advance(0.3)
    if (hit?.type === 'hit') c.recordHit(hit.hit, other)
    receive([0x99, 38, 100])
    c.finish()
    const summary = c.getSession()
    expect(summary).toMatchObject({
      config: { ...DEFAULT_SETTINGS, ...source },
      hits: 3, instruments: { Snare: { hits: 2, articulations: { Head: 2 } }, Kick: { hits: 1 } },
      devices: [source.device, other.device], profiles: [source.profile, other.profile],
    })
    expect(summary.phase !== 'idle' && Object.isFrozen(summary.config)).toBe(true)
    await c.startStandalone(settings)
    advance(10)
    receive([0x99, 36, 100])
    expect(c.getSession()).toBe(summary)
    c.stopStandalone()
  })

  it('practices without MIDI, then retains counts when the same input reconnects', async () => {
    const { controller: c, receive, advance } = setup()
    await c.startPractice(DEFAULT_SETTINGS, { device: null, profile: null })
    advance(2)
    expect(c.getSession()).toMatchObject({ hits: 0, bars: 1 })
    receive([0x99, 44, 60])
    advance(4)
    receive([0x99, 44, 64])
    expect(c.getSession()).toMatchObject({
      hits: 2, bars: 2, config: { device: null, profile: null }, devices: [source.device],
    })
  })

  it('keeps one listener and clears CC4 across rapid reconnects on a reused MIDI port', async () => {
    const { controller: c, advance, receive, resetInput } = setup()
    await c.startPractice(DEFAULT_SETTINGS, { device: null, profile: source.profile })
    advance(0.2)
    const openInput = createMidiInputOpener()
    const port = Object.assign(new EventTarget(), {
      id: source.device.id,
      state: 'connected' as MIDIPortDeviceState,
      connection: 'closed' as MIDIPortConnectionState,
      open: vi.fn(async () => { port.connection = 'open' }),
      close: vi.fn(async () => { port.connection = 'closed' }),
    })
    const send = (...bytes: number[]) => port.dispatchEvent(
      Object.assign(new Event('midimessage'), { data: Uint8Array.from(bytes) }),
    )
    const readings: (number | undefined)[] = []
    for (let i = 0; i < 4; i++) {
      await new Promise<void>((resolve, reject) => {
        listenToMidiInput(port, openInput, {
          opened: resolve, failed: reject, disconnected: resetInput,
          message({ data }) {
            if (!data) return
            const event = receive(Array.from(data))
            if (event?.type === 'hit') readings.push(event.hit.pedalPosition?.value)
          },
        })
      })
      send(0x99, 46, 80)
      send(0xb9, 4, 72)
      send(0x99, 44, 90)
      port.state = 'disconnected'
      port.connection = 'pending'
      port.dispatchEvent(new Event('statechange'))
      port.state = 'connected'
      port.connection = 'closed'
      port.dispatchEvent(new Event('statechange'))
      send(0x99, 44, 100)
      advance(i + 1)
    }
    c.finish()
    expect(readings).toEqual([undefined, 72, undefined, 72, undefined, 72, undefined, 72])
    expect(port.open).toHaveBeenCalledTimes(4)
    expect(c.getSession()).toMatchObject({
      hits: 8, bars: 2, config: { device: null }, devices: [source.device],
      instruments: { 'Hi-Hat': { hits: 8, articulations: { Pedal: 4, 'Open Bow': 4 } } },
    })
  })

  it('keeps progress frozen after a rejected resume and allows a retry', async () => {
    const first = output(0)
    const rejected = output(10000)
    rejected.resume.mockRejectedValueOnce(new Error('Unavailable'))
    const retry = output(20000)
    const c = createPracticeController(vi.fn().mockReturnValueOnce(first)
      .mockReturnValueOnce(rejected).mockReturnValueOnce(retry))
    await c.startPractice(DEFAULT_SETTINGS, source)
    first.playbackTime = 2.13
    c.pause()
    await c.resume(DEFAULT_SETTINGS)
    expect(rejected.close).toHaveBeenCalledTimes(1)
    expect(c.getSession()).toMatchObject({ phase: 'paused', seconds: expect.closeTo(2.1), bars: 1 })
    await c.resume(DEFAULT_SETTINGS)
    retry.playbackTime = 0.53
    c.finish()
    expect(c.getSession()).toMatchObject({ phase: 'completed', seconds: expect.closeTo(2.6), bars: 1 })
  })
})

describe('completed bars', () => {
  it('displays the exact bar boundary without rounding real partial tenths up', () => {
    expect(elapsedTenths(2.03 - 0.03)).toBe(20)
    expect(elapsedTenths(2 - 1e-8)).toBe(19)
  })

  it.each([
    ['2/4', 1], ['3/4', 1.5], ['4/4', 2], ['6/8', 1.5],
  ] as const)('counts complete bars in %s at quarter-note 120 BPM', (meter, duration) => {
    const settings = { bpm: 120, meter }
    expect(completedBars(duration - 0.00001, settings)).toBe(0)
    expect(completedBars(duration, settings)).toBe(1)
    expect(completedBars(duration * 8, settings)).toBe(8)
    expect(completedBars(duration * 8 + 0.01, settings)).toBe(8)
  })
})

describe('exercise transport', () => {
  const config = {
    bpm: 120, volume: 0.6, demo: true, withClick: true, countInBars: 0,
    loop: { enabled: true, start: 2, end: 2 },
  } as const

  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  function clock(audio: ReturnType<typeof output>) {
    return (seconds: number) => {
      const target = 0.1 + seconds
      while (audio.currentTime < target - 1e-9) {
        audio.currentTime = audio.playbackTime = Math.min(target, audio.currentTime + 0.025)
        vi.advanceTimersByTime(25)
      }
    }
  }

  it.each([[basicRockGroove, 2, 12], [basicSixEight, 1.5, 8]] as const)(
    'plays $0.title across ten boundaries on a single scheduler', async (exercise, duration, hits) => {
      const { controller, latest, receive, outputs } = setup()
      const { preview } = controller
      await preview.play(exercise, config)
      const audio = latest()
      const advance = clock(audio)
      advance(duration * 10)
      receive([153, 36, 100])
      expect(controller.getSession().phase).toBe('idle')
      expect(audio.scheduleDrum).toHaveBeenCalledTimes(hits * 10 + 2)
      for (let i = 0; i <= 10; i++) {
        const time = 0.1 + duration * i
        expect(audio.scheduleDrum.mock.calls.filter(([t]) => t === time)).toHaveLength(2)
        expect(audio.scheduleClick.mock.calls.filter(([t]) => t === time)).toHaveLength(1)
      }
      expect(preview.iteration()).toBe(11)
      expect(outputs).toHaveLength(1)
      expect(vi.getTimerCount()).toBe(1)
      preview.stop()
      expect(audio.close).toHaveBeenCalledOnce()
      expect(vi.getTimerCount()).toBe(0)
    })

  it.each([['2/4', 1], ['3/4', 1.5]] as const)('loops %s rests with no phantom attacks', async (meter, duration) => {
    const { controller, latest } = setup()
    const exercise = { ...basicRockGroove, meter, events: basicRockGroove.events.slice(0, 2) }
    await controller.preview.play(exercise, config)
    clock(latest())(duration * 3)
    expect(controller.preview.iteration()).toBe(4)
    expect(latest().scheduleDrum).not.toHaveBeenCalled()
    expect(latest().scheduleClick).toHaveBeenCalledTimes(6 * duration + 1)
    controller.preview.stop()
  })

  it('plays through both measures, reusing the context and starting the next full pass at tick zero', async () => {
    const { controller: c, outputs, latest } = setup()
    await c.preview.play(basicRockGroove, { ...config, loop: { ...config.loop, start: 1 } })
    const advance = clock(latest())
    advance(3.99)
    expect(c.preview.iteration()).toBe(1)
    expect(c.preview.currentStep(240, 16)).toBe(15)
    advance(4)
    expect(c.preview.iteration()).toBe(2)
    expect(c.preview.currentStep(240, 16)).toBe(0)
    expect(outputs).toHaveLength(1)
    expect(latest().scheduleDrum).toHaveBeenCalledTimes(26)
    c.dispose()
  })

  it('counts in once, tracks physical hits across loops, and excludes paused time', async () => {
    const { controller: c, latest, receive, resetInput } = setup()
    await c.startExercise(basicSixEight, { ...config, countInBars: 1, withClick: false }, source)
    const advance = clock(latest())
    advance(1.2)
    receive([153, 36, 100])
    expect(latest().scheduleDrum).not.toHaveBeenCalled()
    expect(c.getSession()).toMatchObject({ phase: 'countIn', hits: 0, seconds: 0 })
    advance(1.55)
    receive([185, 4, 64])
    receive([153, 38, 0])
    receive([153, 38, 88])
    advance(3.1)
    resetInput()
    receive([153, 36, 100], { ...source, device: { id: '2', name: 'Reconnected' } })
    expect(c.exercisePosition()?.iteration).toBe(2)
    expect(latest().scheduleClick).toHaveBeenCalledTimes(6)
    expect(latest().scheduleDrum.mock.calls[0][0]).toBeCloseTo(1.6)
    c.pause()
    receive([153, 36, 100])
    vi.advanceTimersByTime(5000)
    await c.resumeExercise()
    clock(latest())(1.5)
    expect(latest().scheduleClick).not.toHaveBeenCalled()
    c.finish()
    const result = c.getSession()
    expect(result).toMatchObject({ phase: 'completed', hits: 2, bars: 2,
      instruments: { Snare: { articulations: { Head: 1 } }, Kick: { hits: 1 } } })
    if (result.phase === 'completed') expect(result.seconds).toBeCloseTo(3.1)
  })

  it('cancels count-in, ignores stale callbacks and enforces ownership', async () => {
    const { controller: c, latest, outputs } = setup()
    await c.startExercise(basicSixEight, { ...config, countInBars: 2 }, source)
    const old = latest()
    await c.startStandalone(DEFAULT_SETTINGS)
    await c.preview.play(basicSixEight, config)
    expect(outputs).toHaveLength(1)
    c.finish()
    expect(c.getSession().phase).toBe('idle')
    expect(old.close).toHaveBeenCalledOnce()
    await c.startExercise(basicSixEight, config, source)
    old.interrupt()
    expect(c.getSession().phase).toBe('running')
    c.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('resumes before and exactly on a boundary without duplicating the downbeat', async () => {
    const { controller: c, latest } = setup()
    await c.startExercise(basicSixEight, config, source)
    clock(latest())(1.49)
    c.pause()
    expect(c.exercisePosition()?.iteration).toBe(1)
    await c.resumeExercise()
    expect(latest().scheduleDrum).toHaveBeenCalledTimes(2)
    clock(latest())(0.01)
    latest().interrupt()
    expect(c.getSession().phase).toBe('paused')
    expect(c.exercisePosition()?.iteration).toBe(2)
    await c.resumeExercise()
    expect(latest().scheduleDrum).not.toHaveBeenCalled()
    clock(latest())(0.2)
    expect(latest().scheduleDrum).toHaveBeenCalledOnce()
  })

  it('finishes a silent one-shot without MIDI and leaves the summary intact', async () => {
    const { controller: c, latest } = setup()
    await c.startExercise(basicRockGroove, { ...config, demo: false, withClick: false,
      loop: { ...config.loop, enabled: false } }, { device: null, profile: null })
    clock(latest())(4.1)
    expect(latest().scheduleDrum).not.toHaveBeenCalled()
    expect(latest().scheduleClick).not.toHaveBeenCalled()
    expect(c.getSession()).toMatchObject({ phase: 'completed', seconds: 4, hits: 0, bars: 2 })
    expect(c.getTransport().owner).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps pedal strikes across full 6/8 loops and freezes the finished summary', async () => {
    const { controller: c, latest, receive, resetInput } = setup()
    await c.startExercise(basicSixEight, { ...config, bpm: 190, loop: { ...config.loop, start: 1 } }, source)
    const audio = latest()
    const advance = clock(audio)
    const duration = 360 / 190
    advance(0.1)
    receive([185, 4, 127])
    receive([153, 44, 88])
    resetInput()
    advance(25 * duration)
    expect(c.exercisePosition()).toMatchObject({ tick: 0, measure: 1, iteration: 26 })
    expect(audio.scheduleDrum).toHaveBeenCalledTimes(25 * 16 + 2)
    for (let i = 0; i <= 25; i++) {
      const downbeat = audio.scheduleDrum.mock.calls.slice(i * 16, i * 16 + 2)
      expect(downbeat.map(([, event]) => event.id)).toEqual(['group-1', 'hat-1'])
      for (const [time] of downbeat) expect(time).toBeCloseTo(.1 + duration * i, 10)
    }
    receive([185, 4, 0])
    receive([153, 44, 99])
    c.finish()
    const summary = structuredClone(c.getSession())
    expect(summary).toMatchObject({ phase: 'completed', bars: 50, hits: 2,
      instruments: { 'Hi-Hat': { articulations: { Pedal: 2 } } } })
    await c.preview.play(basicRockGroove, config)
    receive([153, 36, 90])
    audio.interrupt()
    c.preview.stop()
    expect(c.getSession()).toEqual(summary)
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([true, false])('only marks natural playback completion in audio diagnostics (early Finish %s)', async early => {
    vi.resetModules()
    const browser = { location: { search: '?debugAudio=1' } }
    vi.stubGlobal('window', browser)
    try {
      const { createPracticeController } = await import('./controller')
      const audio = output(0)
      const c = createPracticeController(() => audio)
      await c.startExercise(basicRockGroove, { ...config, loop: { ...config.loop, enabled: false } }, source)
      clock(audio)(early ? .15 : 4.1)
      c.finish()
      const trace = Reflect.get(browser, 'drumLabAudio').latest
      expect(trace.phase).toBe(early ? 'finished' : 'completed')
      expect(Boolean(trace.completedAt)).toBe(!early)
      // Inclusive lookahead reaches the lone offbeat hi-hat after the opening pair.
      expect(trace.scheduled).toBe(early ? 3 : 24)
      expect(c.getSession().phase).toBe('completed')
      expect(audio.close).toHaveBeenCalledOnce()
    } finally {
      vi.unstubAllGlobals()
      vi.resetModules()
    }
  })
})
