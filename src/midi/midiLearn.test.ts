import { describe, expect, it } from 'vitest'
import { createDrumInput } from './drumInput'
import {
  createMappingProfile,
  DEFAULT_MAPPING_PROFILES,
  getActiveMappingProfile,
  toDrumMapping,
} from './mappingProfiles'
import { createMappingProfileStore, loadMappingProfiles } from './mappingStorage'
import {
  captureMidiLearn,
  confirmMidiLearn,
  invalidateMidiLearn,
  MIDI_LEARN_IDLE,
  retryMidiLearn,
  startMidiLearn,
} from './midiLearn'
import type { MidiLearnState } from './midiLearn'
import { parseMidiMessage } from './midiParser'
import { ROLAND_TD07_MAPPING } from './rolandTd07'

const device = { deviceId: 'td-07', connectionId: Symbol() }
const kick = { instrument: 'Kick', articulation: null }

function setup() {
  const profiles = createMappingProfile(DEFAULT_MAPPING_PROFILES, 'Practice')
  if (!profiles) throw new Error('Could not create test profile')

  const profile = getActiveMappingProfile(profiles)
  return { profiles, profile, listening: startMidiLearn(device, profile, kick, 0) }
}

function send(state: MidiLearnState, bytes: readonly number[], input = device) {
  return captureMidiLearn(state, input, parseMidiMessage(bytes, 10))
}

describe('MIDI Learn capture', () => {
  it('transitions from idle to listening for the chosen device, profile, and target', () => {
    const { listening, profile } = setup()
    expect(send(MIDI_LEARN_IDLE, [0x99, 60, 80])).toBe(MIDI_LEARN_IDLE)
    expect(listening).toEqual({ type: 'listening', device, profileId: profile.id, target: kick, startedAt: 0 })
    expect(startMidiLearn(null, profile, kick, 0)).toMatchObject({ type: 'error' })
    expect(startMidiLearn(device, profile, { instrument: 'Kick', articulation: 'Bow' }, 0))
      .toMatchObject({ type: 'error' })
  })

  it('captures the first valid Note On and keeps the original note, velocity, channel, and device ID', () => {
    const { listening } = setup()
    const captured = send(listening, [0x99, 60, 80])
    expect(captured).toMatchObject({
      type: 'captured', device: { deviceId: 'td-07' }, note: { note: 60, channel: 10, velocity: 80 },
    })
    expect(send(captured, [0x90, 61, 110])).toBe(captured)
    expect(listening.type).toBe('listening')
  })

  it.each([
    { name: 'Note Off', bytes: [0x89, 60, 80] },
    { name: 'zero-velocity Note On', bytes: [0x99, 60, 0] },
    { name: 'CC4', bytes: [0xb9, 4, 90] },
    { name: 'other Control Change', bytes: [0xb9, 7, 90] },
    { name: 'unsupported aftertouch', bytes: [0xa9, 60, 90] },
    { name: 'incomplete Note On', bytes: [0x99, 60] },
  ])('ignores $name', ({ bytes }) => {
    const { listening } = setup()
    expect(send(listening, bytes)).toBe(listening)
  })

  it('cancels without applying or persisting a mapping', () => {
    const { listening, profiles, profile } = setup()
    expect(send(listening, [0x99, 60, 100]).type).toBe('captured')

    const canceled = MIDI_LEARN_IDLE
    expect(confirmMidiLearn(canceled, device, profiles).type).toBe('invalid')
    expect(send(canceled, [0x99, 60, 100])).toBe(canceled)
    expect(toDrumMapping(profile)[60]).toBeUndefined()
  })

  it('retries with the same target and captures a different pad', () => {
    const { listening, profile } = setup()
    const captured = send(listening, [0x99, 60, 100])
    const retry = retryMidiLearn(captured, device, profile, 9)
    expect(retry).toEqual({ ...listening, startedAt: 9 })
    expect(send(retry, [0x9f, 61, 120])).toMatchObject({
      type: 'captured', note: { note: 61, channel: 16, velocity: 120 },
    })
  })

  it('ignores queued strikes timestamped before Learn or Retry', () => {
    const { profile } = setup()
    const listening = startMidiLearn(device, profile, kick, 9)
    const queued = parseMidiMessage([0x99, 60, 80], 8)
    expect(captureMidiLearn(listening, device, queued)).toBe(listening)

    const captured = send(listening, [0x99, 61, 100])
    const retry = retryMidiLearn(captured, device, profile, 11)
    expect(send(retry, [0x99, 62, 100])).toBe(retry)
    expect(captureMidiLearn(retry, device, parseMidiMessage([0x99, 63, 120], 12)).type).toBe('captured')
  })

  it('invalidates listening and captured states on disconnect', () => {
    const { listening, profiles } = setup()
    for (const state of [listening, send(listening, [0x99, 60, 80])]) {
      const disconnected = invalidateMidiLearn(state, 'Input disconnected.')
      expect(disconnected).toEqual({ type: 'error', message: 'Input disconnected.' })
      expect(send(disconnected, [0x99, 60, 80])).toBe(disconnected)
      expect(confirmMidiLearn(disconnected, null, profiles).type).toBe('invalid')
    }
  })

  it.each([
    { deviceId: 'other-input', connectionId: Symbol() },
    { deviceId: device.deviceId, connectionId: Symbol() },
  ])('rejects stale capture and notes from another connection ($deviceId)', (newDevice) => {
    const { listening, profiles, profile } = setup()
    expect(send(listening, [0x99, 60, 80], newDevice)).toBe(listening)

    const captured = send(listening, [0x99, 60, 120])
    expect(confirmMidiLearn(captured, newDevice, profiles).type).toBe('invalid')
    expect(retryMidiLearn(captured, newDevice, profile, 0).type).toBe('error')

    const restarted = startMidiLearn(newDevice, profile, kick, 0)
    expect(send(restarted, [0x99, 61, 80])).toBe(restarted)
    expect(send(restarted, [0x99, 61, 80], newDevice).type).toBe('captured')
  })
})

describe('MIDI Learn assignments', () => {
  it('confirms a new assignment in the active profile and preserves other notes for the target', () => {
    const { profiles, listening } = setup()
    const capture = send(listening, [0x99, 60, 80])
    expect(toDrumMapping(getActiveMappingProfile(profiles))[60]).toBeUndefined()

    const result = confirmMidiLearn(capture, device, profiles)
    if (result.type !== 'updated') throw new Error('Expected the learned assignment')
    const learned = toDrumMapping(getActiveMappingProfile(result.profiles))
    expect(learned[60]).toEqual(kick)
    expect(learned[36]).toEqual(kick)
    expect(ROLAND_TD07_MAPPING[60]).toBeUndefined()
  })

  it('requires approval of the exact conflict and replaces only that note slot', () => {
    const { profiles, listening } = setup()
    const capture = send(listening, [0x90, 38, 80])
    const result = confirmMidiLearn(capture, device, profiles)
    if (result.type !== 'conflict') throw new Error('Expected an occupied note')
    expect(result.assignment).toEqual({ note: 38, instrument: 'Snare', articulation: 'Head' })
    expect(confirmMidiLearn(capture, device, profiles, { ...result.assignment }).type).toBe('conflict')

    const confirmed = confirmMidiLearn(capture, device, profiles, result.assignment)
    if (confirmed.type !== 'updated') throw new Error('Expected an approved replacement')
    const entries = getActiveMappingProfile(confirmed.profiles).entries
    expect(entries.filter((entry) => entry.note === 38)).toEqual([{ note: 38, ...kick }])
    expect(entries.find((entry) => entry.note === 36)).toEqual({ note: 36, ...kick })
    expect(toDrumMapping(getActiveMappingProfile(profiles))[38]?.instrument).toBe('Snare')
  })

  it('treats an identical existing assignment as a no-op', () => {
    const { profiles, listening } = setup()
    const captured = send(listening, [0x99, 36, 80])
    expect(confirmMidiLearn(captured, device, profiles)).toEqual({ type: 'updated', profiles })
  })

  it('protects the default preset even if a capture bypasses the editor', () => {
    const defaultProfile = getActiveMappingProfile(DEFAULT_MAPPING_PROFILES)
    expect(startMidiLearn(device, defaultProfile, kick, 0).type).toBe('error')
    const { listening } = setup()
    const capture = send(listening, [0x99, 60, 80])
    if (capture.type !== 'captured') throw new Error('Expected a captured note')
    expect(confirmMidiLearn({ ...capture, profileId: defaultProfile.id }, device, DEFAULT_MAPPING_PROFILES))
      .toMatchObject({ type: 'invalid', message: expect.stringContaining('custom profile') })
  })

  it('validates the captured channel again at confirmation', () => {
    const { listening, profiles } = setup()
    const capture = send(listening, [0x99, 60, 80])
    if (capture.type !== 'captured') throw new Error('Expected a captured note')
    expect(confirmMidiLearn({ ...capture, note: { ...capture.note, channel: 17 } }, device, profiles))
      .toMatchObject({ type: 'invalid', message: expect.stringContaining('channel') })
  })

  it('rejects a capture after the active profile changes and persists confirmed edits through the existing store', () => {
    const { profiles, listening } = setup()
    const other = createMappingProfile(profiles, 'Stage')
    if (!other) throw new Error('Could not create the second profile')

    const capture = send(listening, [0x99, 60, 80])
    expect(confirmMidiLearn(capture, device, other).type).toBe('invalid')
    const result = confirmMidiLearn(capture, device, { ...other, activeProfileId: profiles.activeProfileId })
    if (result.type !== 'updated') throw new Error('Expected the learned assignment')
    expect(result.profiles.customProfiles[1]).toBe(other.customProfiles[1])
    const items = new Map<string, string>()
    const storage = { getItem: (key: string) => items.get(key) ?? null, setItem: (k: string, v: string) => { items.set(k, v) } }
    expect(createMappingProfileStore(storage).save(result.profiles)).toBe('saved')
    expect(loadMappingProfiles(storage).profiles).toEqual(result.profiles)
  })

  it('leaves live hits and CC4 processing intact while learning and after confirmation', () => {
    const { profiles, profile } = setup()
    const input = createDrumInput(ROLAND_TD07_MAPPING)
    const listening = startMidiLearn(device, profile, { instrument: 'Hi-Hat', articulation: 'Open Edge' }, 0)
    const pedal = parseMidiMessage([0xb9, 4, 45], 9)
    expect(captureMidiLearn(listening, device, pedal)).toBe(listening)
    expect(input.process(pedal)).toMatchObject({ type: 'pedal', position: { value: 45 } })

    const strike = parseMidiMessage([0x99, 60, 100], 10)
    const oldHit = input.process(strike)
    const result = confirmMidiLearn(captureMidiLearn(listening, device, strike), device, profiles)
    if (result.type !== 'updated') throw new Error('Expected the learned assignment')
    const mapping = toDrumMapping(getActiveMappingProfile(result.profiles))

    expect(input.process(strike, mapping)).toMatchObject({
      type: 'hit',
      hit: {
        note: 60, bytes: [0x99, 60, 100], instrument: 'Hi-Hat', articulation: 'Open Edge',
        pedalPosition: { value: 45, channel: 10, timestamp: 9 },
      },
    })
    expect(oldHit).toMatchObject({ type: 'hit', hit: { note: 60, instrument: 'Unknown' } })
  })
})
