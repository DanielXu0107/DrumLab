import type { LoopRange } from '../exercises/loop'
import { beatInterval } from '../audio/metronome'
import type { MetronomeSettings } from '../audio/metronomeSettings'
import { ticksPerBar } from '../audio/rhythm'
import type { NormalizedDrumHit } from '../midi/midiTypes'

export type NamedSource = Readonly<{ id: string; name: string }>
export type MidiSource = Readonly<{
  device: NamedSource | null
  profile: NamedSource | null
}>

type InstrumentCounts = Readonly<{
  hits: number
  articulations: Readonly<Record<string, number>>
}>

export type ExerciseSession = Readonly<{
  title: string
  id: string
  range: LoopRange
  demo: boolean
  withClick: boolean
}>

export type SessionData = Readonly<{
  phase: 'countIn' | 'running' | 'paused' | 'completed'
  config: MetronomeSettings & MidiSource & { exercise?: ExerciseSession }
  seconds: number
  bars: number
  hits: number
  instruments: Readonly<Record<string, InstrumentCounts>>
  devices: readonly NamedSource[]
  profiles: readonly NamedSource[]
}>

export type Session = { readonly phase: 'idle' } | SessionData

function snapshot(source: NamedSource | null) {
  return source && Object.freeze({ id: source.id, name: source.name })
}

export function beginSession(settings: MetronomeSettings, source: MidiSource, exercise?: ExerciseSession): SessionData {
  return {
    phase: settings.countInBars ? 'countIn' : 'running',
    config: Object.freeze({
      ...settings, exercise, device: snapshot(source.device), profile: snapshot(source.profile),
    }),
    seconds: 0, bars: 0, hits: 0, instruments: {}, devices: [], profiles: [],
  }
}

export function completedBars(seconds: number, { meter, bpm }: Pick<MetronomeSettings, 'meter' | 'bpm'>) {
  const barSeconds = ticksPerBar(meter) * beatInterval(bpm) / 4
  // Allow for roundoff at exact boundaries after adding multiple segments.
  return Math.floor(seconds / barSeconds + 1e-10)
}

export function elapsedTenths(seconds: number) {
  // 2.03 - 0.03 can fall just below 2 even at the exact end of a bar.
  return Math.floor(seconds * 10 + 1e-9)
}

function includeSource(previous: readonly NamedSource[], source: NamedSource | null) {
  if (!source || previous.some((item) => item.id === source.id && item.name === source.name)) return previous
  return [...previous, Object.freeze({ id: source.id, name: source.name })]
}

// The original mapping labels are counted immediately. No event log is retained.
export function countHit(session: SessionData, hit: NormalizedDrumHit, source: MidiSource): SessionData {
  if (session.phase !== 'running' || hit.type !== 'note-on' || hit.velocity <= 0) return session
  const { instrument, articulation } = hit
  const previous = session.instruments[instrument] ?? { hits: 0, articulations: {} }
  const counts = previous.articulations
  const articulations = articulation === null ? counts : {
    ...counts, [articulation]: (counts[articulation] ?? 0) + 1,
  }
  return {
    ...session,
    hits: session.hits + 1,
    instruments: {
      ...session.instruments, [instrument]: { hits: previous.hits + 1, articulations },
    },
    devices: includeSource(session.devices, source.device),
    profiles: includeSource(session.profiles, source.profile),
  }
}
