import {
  DEFAULT_MAPPING_PROFILE,
  getActiveMappingProfile,
  isMidiNote,
  isSupportedMapping,
  replaceMappingProfile,
  updateMappingEntry,
} from './mappingProfiles'
import type { MappingEntry, MappingProfile, MappingProfiles } from './mappingProfiles'
import type { DrumNoteMapping, MidiNoteOnEvent, ParsedMidiEvent } from './midiTypes'

export type MidiLearnDevice = {
  readonly deviceId: string
  readonly connectionId: symbol
}

type LearnSession = {
  readonly device: MidiLearnDevice
  readonly profileId: string
  readonly target: DrumNoteMapping
  readonly startedAt: number
}

export type CapturedMidiLearn = LearnSession & {
  readonly type: 'captured'
  readonly note: Pick<MidiNoteOnEvent, 'note' | 'channel' | 'velocity'>
}

export type MidiLearnState =
  | { readonly type: 'idle' }
  | (LearnSession & { readonly type: 'listening' })
  | CapturedMidiLearn
  | { readonly type: 'error'; readonly message: string }

export const MIDI_LEARN_IDLE: MidiLearnState = { type: 'idle' }

function isSameConnection(source: MidiLearnDevice, current: MidiLearnDevice | null) {
  return current?.deviceId === source.deviceId && current.connectionId === source.connectionId
}

function isMidiChannel(channel: number) {
  return Number.isInteger(channel) && channel >= 1 && channel <= 16
}

export function startMidiLearn(
  device: MidiLearnDevice | null,
  profile: MappingProfile,
  target: DrumNoteMapping,
  startedAt: number,
): MidiLearnState {
  if (!device) return { type: 'error', message: 'Connect and select a MIDI input to learn a pad.' }
  if (profile.id === DEFAULT_MAPPING_PROFILE.id) {
    return { type: 'error', message: 'Copy the TD-07 preset to an editable profile first.' }
  }
  if (!isSupportedMapping(target.instrument, target.articulation)) {
    return { type: 'error', message: 'Choose a supported instrument and articulation.' }
  }
  return { type: 'listening', device, profileId: profile.id, target: { ...target }, startedAt }
}

export function captureMidiLearn(
  state: MidiLearnState,
  device: MidiLearnDevice,
  event: ParsedMidiEvent | null,
): MidiLearnState {
  if (
    state.type !== 'listening' || !isSameConnection(state.device, device) ||
    event?.type !== 'note-on' || event.timestamp < state.startedAt ||
    !isMidiNote(event.note) || !isMidiChannel(event.channel) ||
    !isMidiNote(event.velocity) || event.velocity === 0
  ) return state

  const { note, channel, velocity } = event
  return { ...state, type: 'captured', note: { note, channel, velocity } }
}

export function invalidateMidiLearn(state: MidiLearnState, message: string): MidiLearnState {
  return state.type === 'listening' || state.type === 'captured' ? { type: 'error', message } : state
}

export function retryMidiLearn(
  state: MidiLearnState,
  device: MidiLearnDevice | null,
  profile: MappingProfile,
  startedAt: number,
): MidiLearnState {
  if (state.type !== 'captured') return state
  if (!isSameConnection(state.device, device) || state.profileId !== profile.id) {
    return { type: 'error', message: 'The input or profile changed. Start MIDI Learn again.' }
  }
  return startMidiLearn(device, profile, state.target, startedAt)
}

export function reviewMidiLearnAssignment(
  profile: MappingProfile,
  state: CapturedMidiLearn,
  overwrite = false,
) {
  const { note, channel } = state.note
  if (!isMidiChannel(channel)) {
    return { type: 'invalid' as const, message: 'The captured MIDI channel must be from 1 to 16.' }
  }

  // Learning fills one note slot. Other notes that use this target keep their assignments.
  return updateMappingEntry(profile, note, { ...state.target, note }, overwrite)
}

type MidiLearnConfirmation =
  | { type: 'invalid'; message: string }
  | { type: 'conflict'; assignment: MappingEntry }
  | { type: 'updated'; profiles: MappingProfiles }

export function confirmMidiLearn(
  state: MidiLearnState,
  device: MidiLearnDevice | null,
  profiles: MappingProfiles,
  approvedConflict?: MappingEntry,
): MidiLearnConfirmation {
  if (state.type !== 'captured') return { type: 'invalid', message: 'Capture a note before confirming.' }

  const profile = getActiveMappingProfile(profiles)
  if (!isSameConnection(state.device, device) || state.profileId !== profile.id) {
    return { type: 'invalid', message: 'The input or profile changed. Start MIDI Learn again.' }
  }

  let result = reviewMidiLearnAssignment(profile, state)
  if (result.type === 'conflict' && result.assignment === approvedConflict) {
    result = reviewMidiLearnAssignment(profile, state, true)
  }
  if (result.type !== 'updated') return result
  return {
    type: 'updated',
    profiles: result.profile === profile ? profiles : replaceMappingProfile(profiles, result.profile),
  }
}
