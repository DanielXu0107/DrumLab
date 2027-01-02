import { frameTime } from '../exercises/loop'
import type { PlaybackTimeline } from '../exercises/playbackTimeline'
import { beatInterval } from './tempo'
import { createClickAudio, createPreviewAudio, type ClickAudio } from './clickAudio'
import type { PreviewReport } from './previewDebug'
import type { Sound } from './clickSounds'
import type { Meter } from './meter'
import { createRhythm, defaultSubdivision, type BeatPosition, type CountInBars, type Subdivision } from './rhythm'

export { beatInterval, isValidBpm, MAX_BPM, MIN_BPM } from './tempo'

const POLL_MS = 25
const LOOKAHEAD_SECONDS = 0.1
const START_DELAY_SECONDS = 0.03
const TIME_EPSILON = 1e-9
// Treat five missed lookahead windows as an interruption.
const MAX_POLL_GAP_MS = 500

export type MetronomeStatus = 'stopped' | 'starting' | 'countIn' | 'playing' | 'error'

export type PlaybackProgress = {
  seconds: number
  segmentStartMs: number
  stalled: boolean
}

type Preview = {
  repeat?: boolean
  report?: PreviewReport
  timeline: PlaybackTimeline
  volume: number
  withClick: boolean
  playedThroughStart: boolean
}

export function createMetronome(
  onStatus: (status: MetronomeStatus) => void,
  openAudio?: () => ClickAudio,
  onTick?: (final: boolean) => void,
) {
  let audio: ClickAudio | null = null
  const previews = createPreviewAudio()
  let timer: ReturnType<typeof setTimeout> | undefined
  let sound: Sound = 'Sharp'
  let generation = 0
  let demoVolume = 0
  let readPosition: (() => BeatPosition | null) | undefined
  let readProgress: (() => PlaybackProgress | null) | undefined

  function release(keepContext: boolean) {
    generation++
    clearTimeout(timer)
    timer = undefined
    readPosition = undefined
    readProgress = undefined
    const output = audio
    audio = null
    output?.close(keepContext)
  }

  function dispose() {
    release(false)
    previews.dispose()
  }

  function fail() {
    dispose()
    onStatus('error')
  }

  function interrupt() {
    if (!audio) return
    const current = generation
    onTick?.(true)
    if (current === generation) fail()
  }

  function run(output: ClickAudio, rhythm: ReturnType<typeof createRhythm>, offset: number, preview?: Preview) {
    const current = generation
    if (preview) {
      // Prepare voices before choosing the playback origin, even on a cold start.
      output.prepareDrums(preview.timeline.frames.flatMap((frame) => frame.hits))
      output.setDemoVolume(demoVolume)
    }
    let counting = rhythm.countInSeconds > 0
    // Resume partway through the same bar. Never replay a tick at the pause point.
    let tick = offset > 0 || preview?.playedThroughStart
      ? Math.floor(offset / rhythm.tickSeconds + 1e-9) + 1
      : 0
    const lead = rhythm.countInSeconds
    const frames = preview?.timeline.frames ?? []
    const duration = preview?.timeline.duration ?? Infinity
    const end = preview?.repeat ? Infinity : lead + duration
    const clickEnd = preview && !preview.withClick ? lead : end
    let nextFrame = preview?.repeat ? Math.floor(offset / duration) * frames.length : 0
    function nextDrum() {
      if (!frames.length || (!preview?.repeat && nextFrame >= frames.length)) return Infinity
      return lead + frameTime(nextFrame, frames.length, duration, frames[nextFrame % frames.length].seconds)
    }
    if (preview?.playedThroughStart) {
      // Resume after audible hits. Future queued hits were canceled by Pause.
      while (nextDrum() <= offset + TIME_EPSILON) nextFrame++
    }
    const trace = import.meta.env.DEV ? preview?.report : undefined
    if (trace && preview) {
      trace.nextFrame = nextFrame
      trace.expected = preview.repeat ? 0 : frames.slice(nextFrame).reduce((sum, frame) => sum + frame.hits.length, 0)
    }
    output.onInterruption(() => {
      if (current === generation) interrupt()
      else trace?.stale.push('interruption')
    })
    if (current !== generation) return
    onStatus(counting ? 'countIn' : 'playing')
    if (current !== generation) return

    // Registration and synchronous status subscribers can take longer than a window.
    // Choose the origin only after they return and prime a full window from the downbeat.
    const firstFrame = output.currentTime + (preview ? LOOKAHEAD_SECONDS : START_DELAY_SECONDS)
    let origin = firstFrame - offset
    if (trace) trace.origin = origin
    let playbackStart = firstFrame + rhythm.countInSeconds
    let queuedThrough = offset
    let progress: PlaybackProgress | null = null
    // Wall time only detects sleep or throttling, even if the audio clock froze.
    // All click times and active durations still come from Web Audio.
    let lastPoll = Date.now()
    const stalled = () => Date.now() - lastPoll >= MAX_POLL_GAP_MS

    function nextAttack() {
      const drum = nextDrum()
      if (!clickEnd) return drum
      // A silent subdivision isn't a deadline. Include audible clicks during rests.
      let next = tick
      while (!rhythm.accentAt(next)) next++
      const click = next * rhythm.tickSeconds
      return click < clickEnd - TIME_EPSILON ? Math.min(drum, click) : drum
    }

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
      // A recovered preview can have a new origin ahead of the output clock.
      // Retain anything already heard until the output reaches that origin.
      if (now < playbackStart) return preview ? progress : null
      // Pause can arrive before a delayed poll. Never resume past an unqueued attack.
      const elapsed = offset + (now - playbackStart)
      const safe = preview && elapsed + lead >= nextAttack() ? queuedThrough : elapsed
      progress = {
        seconds: Math.max(progress?.seconds ?? offset, safe),
        segmentStartMs: progress?.segmentStartMs ?? output.performanceTimeAt(playbackStart),
        stalled: false,
      }
      return progress
    }

    function queueWindow() {
      const now = output.currentTime
      let until = now + LOOKAHEAD_SECONDS
      if (preview) {
        const pending = nextAttack()
        // Recover a missed deadline as one group, preserving spacing and the cursor's clock.
        // A long stall still takes the normal explicit-interruption path in schedule().
        if (origin + pending < now - TIME_EPSILON) {
          if (trace) trace.recovered++
          if (queuedThrough > offset) readProgress?.()
          origin = now + LOOKAHEAD_SECONDS - pending
          playbackStart = origin + offset + lead
          until = origin + pending + LOOKAHEAD_SECONDS
        } else {
          until = Math.max(now, firstFrame) + LOOKAHEAD_SECONDS
        }
        while (frames.length) {
          const time = origin + nextDrum()
          const frame = frames[nextFrame % frames.length]
          if (time > until + TIME_EPSILON) break
          for (const hit of frame.hits) {
            output.scheduleDrum(time, hit)
            if (trace) {
              trace.firstTime ??= time
              trace.firstTick ??= frame.tick
              trace.lastTime = time
              trace.scheduled++
            }
          }
          nextFrame++
          if (trace) {
            trace.nextFrame = nextFrame
            if (preview.repeat) trace.expected += frame.hits.length
          }
        }
        queuedThrough = Math.max(queuedThrough, until - origin - lead)
        if (!clickEnd) return
      } else {
        // Standalone and practice skip past beats to maintain their original bar phase.
        tick = Math.max(tick, Math.floor((now - origin) / rhythm.tickSeconds))
      }
      let time = origin + tick * rhythm.tickSeconds
      while (preview ? time <= until + TIME_EPSILON : time < until) {
        // The same click grid runs for every owner. A preview ends before the next downbeat.
        if (tick * rhythm.tickSeconds >= clickEnd - TIME_EPSILON) break
        const accent = rhythm.accentAt(tick)
        if ((preview || time >= now) && accent) output.scheduleClick(time, accent, sound)
        tick++
        time = origin + tick * rhythm.tickSeconds
      }
    }

    function schedule() {
      if (current !== generation) {
        trace?.stale.push('scheduler')
        return
      }
      try {
        if (stalled()) return interrupt()
        lastPoll = Date.now()
        queueWindow()
        if (trace) output.inspect?.()
        timer = setTimeout(schedule, POLL_MS)
        if (counting && output.playbackTime >= playbackStart) {
          counting = false
          onStatus('playing')
        }
        onTick?.(false)
      } catch (error) {
        if (trace) trace.error = String(error)
        fail()
      }
    }

    schedule()
  }

  function setVolume(volume: number) {
    if (!Number.isFinite(volume) || volume < 0 || volume > 1) {
      throw new RangeError('Volume must be between 0 and 1.')
    }
    audio?.setVolume(volume)
  }

  function setDemoVolume(volume: number) {
    if (!Number.isFinite(volume) || volume < 0 || volume > 1) {
      throw new RangeError('Demo volume must be between 0 and 1.')
    }
    demoVolume = volume
    audio?.setDemoVolume(volume)
  }

  async function start(
    bpm: number, volume: number, meter: Meter = '4/4', preset: Sound = 'Sharp',
    { subdivision = defaultSubdivision(meter), countInBars = 0, resumeSeconds = 0, preview }: {
      subdivision?: Subdivision
      countInBars?: CountInBars
      resumeSeconds?: number
      preview?: Preview
    } = {},
  ) {
    if (audio) return
    const rhythm = createRhythm(beatInterval(bpm), meter, subdivision, resumeSeconds > 0 ? 0 : countInBars)
    const current = ++generation
    const trace = import.meta.env.DEV ? preview?.report : undefined
    if (trace) Object.assign(trace, { generation: current, effectiveBpm: bpm, offset: resumeSeconds })
    sound = preset
    let output: ClickAudio
    try {
      if (!preview) previews.dispose()
      output = openAudio ? openAudio() : preview ? previews.open(trace) : createClickAudio()
    } catch (error) {
      if (trace) trace.error = String(error)
      fail()
      return
    }
    audio = output
    onStatus('starting')
    try {
      setVolume(volume)
      if (preview) demoVolume = preview.volume
      await output.resume()
      // Stop or a newer Start may have replaced this session during resume.
      if (current === generation) run(output, rhythm, resumeSeconds, preview)
      else trace?.stale.push('resume')
    } catch (error) {
      if (trace) trace.error = String(error)
      if (current === generation) fail()
      else trace?.stale.push('resume rejected')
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
    setDemoVolume,
    endPreview: () => release(true),
    dispose,
  }
}
