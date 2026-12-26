import { createClickAudio, type ClickAudio } from './clickAudio'
import type { Sound } from './clickSounds'
import type { Meter } from './meter'
import { createRhythm, defaultSubdivision, type BeatPosition, type CountInBars, type Subdivision } from './rhythm'

export const MIN_BPM = 40
export const MAX_BPM = 240
const POLL_MS = 25
const LOOKAHEAD_SECONDS = 0.1
const START_DELAY_SECONDS = 0.03
// Treat five missed lookahead windows as an interruption.
const MAX_POLL_GAP_MS = 500

export type MetronomeStatus = 'stopped' | 'starting' | 'countIn' | 'playing' | 'error'

export type PlaybackProgress = {
  seconds: number
  segmentStartMs: number
  stalled: boolean
}

export function isValidBpm(bpm: number) {
  return Number.isFinite(bpm) && bpm >= MIN_BPM && bpm <= MAX_BPM
}

export function beatInterval(bpm: number) {
  if (!isValidBpm(bpm)) throw new RangeError('BPM must be between 40 and 240.')
  return 60 / bpm
}

export function createMetronome(
  onStatus: (status: MetronomeStatus) => void,
  openAudio: () => ClickAudio = createClickAudio,
  onTick?: (final: boolean) => void,
) {
  let audio: ClickAudio | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let sound: Sound = 'Sharp'
  let readPosition: (() => BeatPosition | null) | undefined
  let readProgress: (() => PlaybackProgress | null) | undefined

  function dispose() {
    clearTimeout(timer)
    timer = undefined
    readPosition = undefined
    readProgress = undefined
    const output = audio
    audio = null
    output?.close()
  }

  function fail() {
    dispose()
    onStatus('error')
  }

  function interrupt() {
    if (!audio) return
    onTick?.(true)
    fail()
  }

  function run(output: ClickAudio, rhythm: ReturnType<typeof createRhythm>, offset: number) {
    const firstFrame = output.currentTime + START_DELAY_SECONDS
    const origin = firstFrame - offset
    const playbackStart = firstFrame + rhythm.countInSeconds
    let counting = rhythm.countInSeconds > 0
    // Resume partway through the same bar. Never replay a tick at the pause point.
    let tick = offset > 0 ? Math.floor(offset / rhythm.tickSeconds + 1e-9) + 1 : 0
    let progress: PlaybackProgress | null = null
    // Wall time only detects sleep or throttling, even if the audio clock froze.
    // All click times and active durations still come from Web Audio.
    let lastPoll = Date.now()
    const stalled = () => Date.now() - lastPoll >= MAX_POLL_GAP_MS

    // The next queued click can be ahead of the position reaching the speakers.
    readPosition = () => {
      if (stalled()) return null
      const elapsed = output.playbackTime - origin
      return rhythm.positionAt(offset > 0 ? Math.max(elapsed, offset) : elapsed)
    }
    readProgress = () => {
      // A hit, Finish or Pause can arrive before the first overdue timer.
      if (stalled()) return progress && { ...progress, stalled: true }
      const now = output.playbackTime
      if (now < playbackStart) return null
      // Output estimates can jitter slightly. Practice time never moves backwards.
      progress = {
        seconds: Math.max(progress?.seconds ?? offset, offset + (now - playbackStart)),
        segmentStartMs: progress?.segmentStartMs ?? output.performanceTimeAt(playbackStart),
        stalled: false,
      }
      return progress
    }

    function queueBeats() {
      const now = output.currentTime
      // Skip missed ticks after a short delay, keeping the original bar phase.
      tick = Math.max(tick, Math.floor((now - origin) / rhythm.tickSeconds))
      let time = origin + tick * rhythm.tickSeconds
      while (time < now + LOOKAHEAD_SECONDS) {
        const accent = rhythm.accentAt(tick)
        if (time >= now && accent) output.scheduleClick(time, accent, sound)
        tick++
        time = origin + tick * rhythm.tickSeconds
      }
    }

    function schedule() {
      if (audio !== output) return
      try {
        if (stalled()) return interrupt()
        lastPoll = Date.now()
        queueBeats()
        timer = setTimeout(schedule, POLL_MS)
        if (counting && output.playbackTime >= playbackStart) {
          counting = false
          onStatus('playing')
        }
        onTick?.(false)
      } catch {
        fail()
      }
    }

    output.onInterruption(() => {
      if (audio === output) interrupt()
    })
    if (audio !== output) return
    onStatus(counting ? 'countIn' : 'playing')
    schedule()
  }

  function setVolume(volume: number) {
    if (!Number.isFinite(volume) || volume < 0 || volume > 1) {
      throw new RangeError('Volume must be between 0 and 1.')
    }
    audio?.setVolume(volume)
  }

  async function start(
    bpm: number, volume: number, meter: Meter = '4/4', preset: Sound = 'Sharp',
    { subdivision = defaultSubdivision(meter), countInBars = 0, resumeSeconds = 0 }: {
      subdivision?: Subdivision
      countInBars?: CountInBars
      resumeSeconds?: number
    } = {},
  ) {
    if (audio) return
    const rhythm = createRhythm(beatInterval(bpm), meter, subdivision, resumeSeconds > 0 ? 0 : countInBars)
    sound = preset
    let output: ClickAudio
    try {
      output = openAudio()
    } catch {
      fail()
      return
    }
    audio = output
    onStatus('starting')
    try {
      setVolume(volume)
      await output.resume()
      // Stop or a newer Start may have replaced this session during resume.
      if (audio === output) run(output, rhythm, resumeSeconds)
    } catch {
      if (audio === output) fail()
    }
  }

  return {
    start,
    interrupt,
    stop() {
      if (!audio) return
      dispose()
      onStatus('stopped')
    },
    getPosition() {
      return readPosition?.() ?? null
    },
    getProgress() {
      return readProgress?.() ?? null
    },
    setSound(preset: Sound) {
      sound = preset
    },
    setVolume,
    dispose,
  }
}
