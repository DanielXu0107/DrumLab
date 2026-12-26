import type { ClickAudio } from '../audio/clickAudio'
import { createMetronome, isValidBpm, type MetronomeStatus } from '../audio/metronome'
import type { MetronomeSettings } from '../audio/metronomeSettings'
import type { NormalizedDrumHit } from '../midi/midiTypes'
import { beginSession, completedBars, countHit, elapsedTenths, type MidiSource, type Session } from './session'

type Transport = {
  owner: 'standalone' | 'practice' | null
  status: MetronomeStatus
}

export type PracticeController = ReturnType<typeof createPracticeController>

export function createPracticeController(openAudio?: () => ClickAudio) {
  const listeners = new Set<() => void>()
  let transport: Transport = { owner: null, status: 'stopped' }
  let session: Session = { phase: 'idle' }
  const engine = createMetronome(handleStatus, openAudio, refresh)

  function notify() {
    listeners.forEach((listener) => listener())
  }

  // Sample on commands and MIDI arrival too, so a delayed scheduler poll can't
  // move the count-in boundary or round a pause to the last screen update.
  function sample(exact = true) {
    if (session.phase !== 'running' && session.phase !== 'countIn') return null
    const progress = engine.getProgress()
    if (!progress) return null
    const { seconds } = progress
    const bars = completedBars(seconds, session.config)
    if (exact || session.phase === 'countIn' || bars !== session.bars ||
      elapsedTenths(seconds) !== elapsedTenths(session.seconds)) {
      session = { ...session, phase: 'running', seconds, bars }
    }
    return progress
  }

  function refresh(final: boolean) {
    const previous = session
    sample(final)
    if (session !== previous) notify()
  }

  function handleStatus(status: MetronomeStatus) {
    const starting = transport.status === 'starting'
    if (status === 'error') {
      if (session.phase === 'countIn' || (session.phase === 'running' && starting)) {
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
    return engine.start(bpm, volume / 100, meter, sound, {
      subdivision, countInBars: resumeSeconds === undefined ? countInBars : 0, resumeSeconds,
    })
  }

  function halt() {
    engine.dispose()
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
    setSound: engine.setSound,
    setVolume: engine.setVolume,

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
      if (session.phase === 'countIn' || (session.phase === 'running' && transport.status === 'starting')) {
        session = { phase: 'idle' }
      } else if (session.phase === 'running' || session.phase === 'paused') {
        session = { ...session, phase: 'completed' }
      }
      halt()
    },
    newSession() {
      if (session.phase !== 'completed') return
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
      session = { phase: 'idle' }
      transport = { owner: null, status: 'stopped' }
    },
  }
}
