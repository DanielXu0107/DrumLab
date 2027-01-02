import { loopRange, loopPosition, rangeTimeline, type LoopConfig } from '../exercises/loop'
import type { PlaybackTimeline } from '../exercises/playbackTimeline'
import type { Exercise } from '../exercises/types'
import { validateExercise } from '../exercises/validation'
import { defaultSubdivision, type CountInBars } from '../audio/rhythm'
import { debugSession, type PreviewReport } from '../audio/previewDebug'
import type { ClickAudio } from '../audio/clickAudio'
import { createMetronome, isValidBpm, type MetronomeStatus } from '../audio/metronome'
import type { Sound } from '../audio/clickSounds'
import { DEFAULT_SETTINGS, type MetronomeSettings } from '../audio/metronomeSettings'
import { createExercisePlayback } from '../exercises/playbackController'
import type { NormalizedDrumHit } from '../midi/midiTypes'
import { beginSession, completedBars, countHit, elapsedTenths, type MidiSource, type Session } from './session'

type Transport = {
  owner: 'standalone' | 'practice' | 'preview' | null
  status: MetronomeStatus
}

export type PracticeController = ReturnType<typeof createPracticeController>

export function createPracticeController(openAudio?: () => ClickAudio) {
  const listeners = new Set<() => void>()
  let transport: Transport = { owner: null, status: 'stopped' }
  let session: Session = { phase: 'idle' }
  let report: PreviewReport | undefined
  let demoVolume = 0.6
  let timeline: PlaybackTimeline | undefined
  let heard: number | null = null
  const engine = createMetronome(handleStatus, openAudio, refresh)
  const click = { sound: DEFAULT_SETTINGS.sound, volume: DEFAULT_SETTINGS.volume / 100 }
  // A paused transport keeps its reservation until Stop or Finish.
  const preview = createExercisePlayback(engine, {
    available: () => transport.owner === null,
    clickMix: () => click,
    changed(phase) {
      if (phase === 'starting' || phase === 'playing' || phase === 'paused') {
        transport = { owner: 'preview', status: phase === 'paused' ? 'stopped' : phase }
      } else if (transport.owner === 'preview') {
        transport = { owner: null, status: 'stopped' }
      }
      notify()
    },
  })

  function notify() {
    listeners.forEach((listener) => listener())
  }

  // Sample on commands and MIDI arrival too, so a delayed scheduler poll can't
  // move the count-in boundary or round a pause to the last screen update.
  function sample(exact = true) {
    if (session.phase !== 'running' && session.phase !== 'countIn') return null
    const progress = engine.getProgress()
    if (!progress) return null
    const end = timeline && !session.config.exercise?.range.enabled ? timeline.duration : Infinity
    const complete = progress.seconds + 1e-9 >= end
    const seconds = complete ? end : progress.seconds
    if (timeline) heard = seconds
    const bars = completedBars(seconds, session.config)
    if (complete || exact || session.phase === 'countIn' || bars !== session.bars ||
      elapsedTenths(seconds) !== elapsedTenths(session.seconds)) {
      session = { ...session, phase: 'running', seconds, bars }
    }
    if (complete) {
      finishExercise()
      return null
    }
    return progress
  }

  function finishExercise() {
    if (session.phase === 'idle') return
    // Only a natural end can be compared with the entire planned timeline.
    if (report) report.completedAt = new Date().toISOString()
    session = { ...session, phase: 'completed' }
    halt()
  }

  function clearExercise() {
    report = undefined
    timeline = undefined
    heard = null
  }

  function refresh(final: boolean) {
    if (transport.owner === 'preview') {
      if (!preview.poll()) notify()
      return
    }
    const previous = session
    sample(final)
    if (timeline || session !== previous) notify()
  }

  function handleStatus(status: MetronomeStatus) {
    if (transport.owner === 'preview') {
      preview.audioStatus(status)
      return
    }
    if (report && transport.owner === 'practice') report.phase = status
    const starting = transport.status === 'starting'
    if (status === 'error') {
      if (session.phase === 'countIn' || (session.phase === 'running' && starting)) {
        clearExercise()
        session = { phase: 'idle' }
      } else if (session.phase === 'running') {
        session = { ...session, phase: 'paused' }
      }
      transport = { owner: session.phase === 'paused' ? 'practice' : null, status }
    } else {
      transport = { ...transport, status }
      if (status === 'playing' && (session.phase === 'countIn' || session.phase === 'paused')) {
        session = { ...session, phase: 'running' }
      }
    }
    notify()
  }

  function play(owner: 'standalone' | 'practice', settings: MetronomeSettings, resumeSeconds?: number) {
    transport = { owner, status: 'starting' }
    const { bpm, meter, sound, volume, subdivision, countInBars } = settings
    const meta = owner === 'practice' && session.phase !== 'idle' ? session.config.exercise : undefined
    report = meta ? debugSession?.(meta.id, bpm, demoVolume, meta.withClick) : undefined
    const exercise = meta && timeline ? {
      timeline, repeat: meta.range.enabled, withClick: meta.withClick, volume: demoVolume,
      playedThroughStart: heard !== null,
      report,
    } : undefined
    return engine.start(bpm, volume / 100, meter, sound, {
      preview: exercise, subdivision, countInBars: resumeSeconds === undefined ? countInBars : 0, resumeSeconds,
    })
  }

  function halt() {
    if (timeline && transport.owner === 'practice') {
      if (report) {
        report.phase = session.phase === 'idle' ? 'canceled' : session.phase
        if (session.phase === 'completed' && !report.completedAt) report.phase = 'finished'
      }
      engine.endPreview()
      if (session.phase !== 'paused') clearExercise()
    } else engine.dispose()
    transport = { owner: session.phase === 'paused' ? 'practice' : null, status: 'stopped' }
    notify()
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    getTransport: () => transport,
    getSession: () => session,
    getPosition: engine.getPosition,
    interrupt: engine.interrupt,
    preview: {
      getState: preview.getState,
      position: preview.position,
      iteration: preview.iteration,
      currentStep: preview.currentStep,
      play: preview.play,
      pause: preview.pause,
      resume: preview.resume,
      stop: preview.stop,
      setVolume: preview.setVolume,
    },
    setSound(sound: Sound) {
      click.sound = sound
      engine.setSound(sound)
    },
    setVolume(volume: number) {
      engine.setVolume(volume)
      click.volume = volume
    },

    exercisePosition() {
      if (session.phase === 'idle' || !session.config.exercise || heard === null) return null
      return loopPosition(session.config.exercise.range, heard, session.config.bpm)
    },
    startExercise(exercise: Exercise, options: {
      bpm: number; loop: LoopConfig; demo: boolean; withClick: boolean; volume: number; countInBars: CountInBars
    }, source: MidiSource) {
      if (transport.owner !== null || session.phase !== 'idle') return
      const { bpm, loop, demo, withClick, volume, countInBars } = options
      if (!isValidBpm(bpm) || !Number.isFinite(volume) || volume < 0 || volume > 1 ||
        validateExercise(exercise).type === 'invalid') return
      const range = loopRange(exercise, loop)
      if (!range) return
      preview.stop()
      demoVolume = volume
      heard = null
      timeline = rangeTimeline(exercise, range, bpm, demo)
      const settings = {
        bpm, meter: exercise.meter, subdivision: defaultSubdivision(exercise.meter),
        countInBars, volume: click.volume * 100, sound: click.sound,
      }
      session = beginSession(settings, source, {
        title: exercise.title, id: exercise.id, range, demo, withClick,
      })
      return play('practice', settings)
    },
    resumeExercise() {
      if (!timeline || session.phase !== 'paused' || transport.status === 'starting') return
      return play('practice', { ...session.config, sound: click.sound, volume: click.volume * 100 }, session.seconds)
    },
    startStandalone(settings: MetronomeSettings) {
      if (transport.owner !== null || !isValidBpm(settings.bpm)) return
      return play('standalone', settings)
    },
    stopStandalone() {
      if (transport.owner === 'standalone') halt()
    },
    startPractice(settings: MetronomeSettings, source: MidiSource) {
      if (transport.owner !== null || session.phase !== 'idle' || !isValidBpm(settings.bpm)) return
      session = beginSession(settings, source)
      return play('practice', settings)
    },
    pause() {
      if (transport.owner !== 'practice' || transport.status === 'starting') return
      sample()
      if (session.phase !== 'running') return
      session = { ...session, phase: 'paused' }
      halt()
    },
    resume({ volume, sound }: Pick<MetronomeSettings, 'volume' | 'sound'>) {
      if (session.phase !== 'paused' || transport.status === 'starting') return
      return play('practice', { ...session.config, volume, sound }, session.seconds)
    },
    finish() {
      if (transport.owner !== 'practice') return
      sample()
      if (session.phase === 'completed') return
      if (session.phase === 'countIn' || (session.phase === 'running' && transport.status === 'starting')) {
        session = { phase: 'idle' }
      } else if (session.phase === 'running' || session.phase === 'paused') {
        session = { ...session, phase: 'completed' }
      }
      halt()
    },
    newSession() {
      if (session.phase !== 'completed') return
      clearExercise()
      session = { phase: 'idle' }
      notify()
    },
    recordHit(hit: NormalizedDrumHit, source: MidiSource) {
      if (transport.owner !== 'practice') return
      const previous = session
      const progress = sample(false)
      if (progress && !progress.stalled && session.phase === 'running' && hit.timestamp >= progress.segmentStartMs) {
        session = countHit(session, hit, source)
      }
      if (session !== previous) notify()
    },
    dispose() {
      engine.dispose()
      preview.reset()
      clearExercise()
      session = { phase: 'idle' }
      transport = { owner: null, status: 'stopped' }
    },
  }
}
