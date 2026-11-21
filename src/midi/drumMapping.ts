import type { DrumMappingConfig, MidiNoteOnEvent, NormalizedDrumHit } from './midiTypes'

export function mapDrumHit(event: MidiNoteOnEvent, mapping: DrumMappingConfig): NormalizedDrumHit {
  const entry = mapping[event.note]
  return {
    ...event,
    instrument: entry?.instrument ?? 'Unknown',
    articulation: entry?.articulation ?? null,
  }
}
