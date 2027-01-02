import type { Sound } from '../audio/clickSounds'
import type { createMetronome, MetronomeStatus } from '../audio/metronome'
import { isValidBpm } from '../audio/tempo'
import { debugSession, type PreviewReport } from '../audio/previewDebug'
import { loopRange, loopPosition, rangeTimeline, type LoopConfig, type LoopRange } from './loop'
import type { PlaybackTimeline } from './playbackTimeline'
import type { Exercise } from './types'
import { validateExercise } from './validation'

export type PreviewPhase = 'idle' | 'starting' | 'playing' | 'paused' | 'completed' | 'error'
type PreviewState = Readonly<{
  phase: PreviewPhase
  exerciseId: string | null
  interrupted: boolean
}>

type PreviewOptions = { bpm: number; volume: number; withClick: boolean; loop?: LoopConfig }
type PreviewHost = {
  available(): boolean
  clickMix(): { sound: Sound; volume: number }
  changed(phase: PreviewPhase): void
}
type Track = PreviewOptions & {
  range: LoopRange
  id: string
  timeline: PlaybackTimeline
  meter: Exercise['meter']
}

const idle: PreviewState = { phase: 'idle', exerciseId: null, interrupted: false }

export function createExercisePlayback(engine: ReturnType<typeof createMetronome>, host: PreviewHost) {
  let report: PreviewReport | undefined
  let state = idle
  let track: Track | null = null
  // null means output hasn't started. At zero the first downbeat has already played.
  let heard: number | null = null
  let resuming = false

  function change(phase: PreviewPhase, interrupted = false) {
    if (report) {
      report.phase = interrupted ? 'interrupted' : phase
    }
    state = { phase, exerciseId: track?.id ?? null, interrupted }
    host.changed(phase)
  }

  function begin(resume: boolean) {
    if (!track) return
    const starting = track
    report = debugSession?.(track.id, track.bpm, track.volume, track.withClick)
    resuming = resume
    change('starting')
    if (track !== starting || state.phase !== 'starting') return
    const click = host.clickMix()
    return engine.start(track.bpm, click.volume, track.meter, click.sound, {
      resumeSeconds: heard ?? 0,
      preview: {
        repeat: track.range.enabled, report, timeline: track.timeline, volume: track.volume, withClick: track.withClick,
        playedThroughStart: heard !== null,
      },
    })
  }

  function poll() {
    if (state.phase !== 'playing' || !track) return
    const progress = engine.getProgress()
    if (progress) heard = progress.seconds
    if (!track.range.enabled && heard !== null && heard + 1e-9 >= track.timeline.duration) {
      heard = track.timeline.duration
      if (report) report.completedAt = new Date().toISOString()
      engine.endPreview()
      change('completed')
      return true
    }
  }

  function reset() {
    report = undefined
    state = idle
    track = null
    heard = null
    resuming = false
  }

  return {
    getState: () => state,
    position: () => heard,
    iteration: () => track && heard !== null ? loopPosition(track.range, heard, track.bpm).iteration : 1,
    currentStep(stepTicks: number, stepCount: number) {
      if (!track || heard === null) return -1
      return Math.min(stepCount - 1, Math.floor(loopPosition(track.range, heard, track.bpm).tick / stepTicks))
    },
    poll,
    reset,
    audioStatus(status: MetronomeStatus) {
      if (status === 'playing') change('playing')
      if (status === 'error') {
        if (state.phase === 'playing' || resuming) change('paused', true)
        else change('error')
      }
    },
    play(exercise: Exercise, { bpm, volume, withClick, loop }: PreviewOptions) {
      if (!host.available()) return
      reset()
      if (!isValidBpm(bpm) || !Number.isFinite(volume) || volume < 0 || volume > 1 ||
        validateExercise(exercise).type === 'invalid') {
        change('error')
        return
      }
      const range = loopRange(exercise, loop)
      if (!range) {
        change('error')
        return
      }
      track = {
        range,
        id: exercise.id, meter: exercise.meter, bpm, volume, withClick,
        timeline: rangeTimeline(exercise, range, bpm),
      }
      return begin(false)
    },
    pause() {
      if (state.phase !== 'playing' || poll()) return
      engine.endPreview()
      change('paused')
    },
    resume() {
      if (state.phase === 'paused') return begin(true)
    },
    stop() {
      if (state.phase === 'idle') return
      if (state.phase === 'playing' || state.phase === 'starting') engine.endPreview()
      if (report && !report.completedAt) report.phase = 'stopped'
      reset()
      host.changed('idle')
    },
    setVolume(volume: number) {
      if (!track || !Number.isFinite(volume) || volume < 0 || volume > 1) return
      track.volume = volume
      if (state.phase === 'playing' || state.phase === 'starting') engine.setDemoVolume(volume)
    },
  }
}
