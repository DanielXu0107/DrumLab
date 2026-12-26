import { createClickAudio, type ClickAudio } from './clickAudio'
import type { Sound } from './clickSounds'
import { METERS, type Meter } from './meter'

export const MIN_BPM = 40
export const MAX_BPM = 240
const POLL_MS = 25
const LOOKAHEAD_SECONDS = 0.1
const START_DELAY_SECONDS = 0.03

export type MetronomeStatus = 'stopped' | 'starting' | 'running' | 'error'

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
) {
  let audio: ClickAudio | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let sound: Sound = 'Sharp'
  let readPosition: (() => number | null) | undefined

  function dispose() {
    clearTimeout(timer)
    timer = undefined
    readPosition = undefined
    audio?.close()
    audio = null
  }

  function fail() {
    dispose()
    onStatus('error')
  }

  function run(output: ClickAudio, quarter: number, meter: Meter) {
    const { quarterNotesPerClick, accents } = METERS[meter]
    const interval = quarter * quarterNotesPerClick
    const origin = output.currentTime + START_DELAY_SECONDS
    let beat = 0

    // The next queued click can be ahead of the position reaching the speakers.
    readPosition = () => {
      const elapsed = output.playbackTime - origin
      return elapsed < 0 ? null : Math.floor(elapsed / interval) % accents.length
    }

    function queueBeats() {
      const now = output.currentTime
      // Skip missed beats after a long stall, keeping the original bar phase.
      beat = Math.max(beat, Math.ceil((now - origin) / interval))
      let time = origin + beat * interval
      while (time < now + LOOKAHEAD_SECONDS) {
        output.scheduleClick(time, accents[beat % accents.length], sound)
        beat++
        time = origin + beat * interval
      }
    }

    function schedule() {
      if (audio !== output) return
      try {
        queueBeats()
        timer = setTimeout(schedule, POLL_MS)
      } catch {
        fail()
      }
    }

    schedule()
    if (audio === output) onStatus('running')
  }

  function setVolume(volume: number) {
    if (!Number.isFinite(volume) || volume < 0 || volume > 1) {
      throw new RangeError('Volume must be between 0 and 1.')
    }
    audio?.setVolume(volume)
  }

  async function start(bpm: number, volume: number, meter: Meter = '4/4', preset: Sound = 'Sharp') {
    if (audio) return
    const quarter = beatInterval(bpm)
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
      if (audio === output) run(output, quarter, meter)
    } catch {
      if (audio === output) fail()
    }
  }

  return {
    start,
    stop() {
      if (!audio) return
      dispose()
      onStatus('stopped')
    },
    getPosition() {
      return readPosition?.() ?? null
    },
    setSound(preset: Sound) {
      sound = preset
    },
    setVolume,
    dispose,
  }
}
