export type RawMidiEvent = {
  readonly bytes: readonly number[]
  readonly timestamp: number
}

type MidiChannelEvent = RawMidiEvent & {
  readonly channel: number
}

export type MidiNoteOnEvent = MidiChannelEvent & {
  readonly type: 'note-on'
  readonly note: number
  readonly velocity: number
}

export type MidiNoteOffEvent = MidiChannelEvent & {
  readonly type: 'note-off'
  readonly note: number
  readonly velocity: number
}

export type MidiControlChangeEvent = MidiChannelEvent & {
  readonly type: 'control-change'
  readonly controller: number
  readonly value: number
}

export type ParsedMidiEvent = MidiNoteOnEvent | MidiNoteOffEvent | MidiControlChangeEvent

export type DrumNoteMapping = {
  readonly instrument: string
  readonly articulation: string | null
}

export type DrumMappingConfig = Readonly<Partial<Record<number, DrumNoteMapping>>>

export type NormalizedDrumHit = MidiNoteOnEvent & DrumNoteMapping

export type HiHatPedalPosition = {
  readonly value: number
  readonly channel: number
  readonly timestamp: number
}

export type TrackedDrumHit = NormalizedDrumHit & {
  readonly pedalPosition?: HiHatPedalPosition | null
}
