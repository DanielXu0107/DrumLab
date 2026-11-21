import { describe, expect, it } from 'vitest'
import { mapDrumHit } from './drumMapping'
import { createDrumInput } from './drumInput'
import {
  createMappingProfile,
  DEFAULT_MAPPING_PROFILE,
  DEFAULT_MAPPING_PROFILES,
  getActiveMappingProfile,
  replaceMappingProfile,
  resetMappingProfile,
  toDrumMapping,
  updateMappingEntry,
} from './mappingProfiles'
import { parseMidiMessage } from './midiParser'
import { ROLAND_TD07_MAPPING } from './rolandTd07'

function customProfiles(name = 'Practice kit') {
  const profiles = createMappingProfile(DEFAULT_MAPPING_PROFILES, name)
  if (!profiles) throw new Error('Could not create test profile')
  return profiles
}

function noteOn(note: number) {
  const event = parseMidiMessage([0x99, note, 100], 12)
  if (event?.type !== 'note-on') throw new Error('Expected a Note On')
  return event
}

describe('mapping profiles', () => {
  it('uses an immutable representation of the official TD-07 mapping', () => {
    const profile = getActiveMappingProfile(DEFAULT_MAPPING_PROFILES)
    expect(profile).toBe(DEFAULT_MAPPING_PROFILE)
    expect(toDrumMapping(profile)).toBe(ROLAND_TD07_MAPPING)
    expect(Object.fromEntries(profile.entries.map(({ note, ...assignment }) => [note, assignment])))
      .toEqual(ROLAND_TD07_MAPPING)
    expect(Object.isFrozen(profile)).toBe(true)
    expect(Object.isFrozen(profile.entries)).toBe(true)
    expect(updateMappingEntry(profile, 38, { note: 38, instrument: 'Kick', articulation: null }).type)
      .toBe('invalid')
  })

  it('creates independently editable profiles with distinct stable IDs', () => {
    const first = customProfiles('  Practice kit  ')
    const second = createMappingProfile(first, 'Stage kit')
    expect(second?.customProfiles).toHaveLength(2)
    expect(second?.customProfiles[0]).toBe(first.customProfiles[0])
    expect(second?.customProfiles[0].name).toBe('Practice kit')
    expect(second?.activeProfileId).toBe(second?.customProfiles[1].id)
    expect(second?.activeProfileId).not.toBe(first.activeProfileId)
    expect(createMappingProfile(first, '   ')).toBeNull()
  })

  it.each([0, 127])('adds and looks up an assignment at MIDI note %i', (note) => {
    const profile = getActiveMappingProfile(customProfiles())
    const result = updateMappingEntry(profile, null, { note, instrument: 'Ride', articulation: 'Bell' })
    if (result.type !== 'updated') throw new Error('Expected a valid update')

    const hit = mapDrumHit(noteOn(note), toDrumMapping(result.profile))
    expect(hit).toMatchObject({ note, instrument: 'Ride', articulation: 'Bell', bytes: [0x99, note, 100] })
    expect(mapDrumHit(noteOn(note), toDrumMapping(profile)).instrument).toBe('Unknown')
    expect(result.profile.id).toBe(profile.id)
  })

  it('moves an assignment to an unused note without changing the default', () => {
    const profile = getActiveMappingProfile(customProfiles())
    const result = updateMappingEntry(profile, 38, { note: 60, instrument: 'Snare', articulation: 'Head' })
    if (result.type !== 'updated') throw new Error('Expected a valid update')

    const mapping = toDrumMapping(result.profile)
    expect(mapping[60]).toEqual({ instrument: 'Snare', articulation: 'Head' })
    expect(mapDrumHit(noteOn(38), mapping).instrument).toBe('Unknown')
    expect(ROLAND_TD07_MAPPING[38]).toEqual({ instrument: 'Snare', articulation: 'Head' })
  })

  it('requires an explicit overwrite when the destination note is already assigned', () => {
    const profile = getActiveMappingProfile(customProfiles())
    const assignment = { note: 36, instrument: 'Snare', articulation: 'Head' }

    expect(updateMappingEntry(profile, 38, assignment)).toEqual({
      type: 'conflict',
      assignment: { note: 36, instrument: 'Kick', articulation: null },
    })
    const confirmed = updateMappingEntry(profile, 38, assignment, true)
    if (confirmed.type !== 'updated') throw new Error('Expected a confirmed update')
    expect(confirmed.profile.entries.filter((entry) => entry.note === 36)).toEqual([assignment])
    expect(toDrumMapping(confirmed.profile)[38]).toBeUndefined()
    expect(toDrumMapping(profile)[36]?.instrument).toBe('Kick')
  })

  it('requires confirmation to replace an assignment in place', () => {
    const profile = getActiveMappingProfile(customProfiles())

    expect(updateMappingEntry(profile, 38, { note: 38, instrument: 'Snare', articulation: 'Rim' }).type)
      .toBe('conflict')
    expect(updateMappingEntry(profile, 38, { note: 38, instrument: 'Snare', articulation: 'Head' }))
      .toEqual({ type: 'updated', profile })
  })

  it.each([-1, 128, 42.5, Number.NaN, Number.POSITIVE_INFINITY])('rejects invalid MIDI note %s', (note) => {
    const profile = getActiveMappingProfile(customProfiles())
    expect(updateMappingEntry(profile, null, { note, instrument: 'Kick', articulation: null }).type)
      .toBe('invalid')
  })

  it.each([
    ['Snare', 'Bow'],
    ['Hi-Hat', null],
    ['Kick', 'Rim'],
    ['Unknown instrument', null],
  ] as const)('rejects an unsupported %s / %s assignment', (instrument, articulation) => {
    const profile = getActiveMappingProfile(customProfiles())
    expect(updateMappingEntry(profile, null, { note: 62, instrument, articulation }).type)
      .toBe('invalid')
  })

  it('resets the selected profile to the default assignments while keeping its ID and name', () => {
    const first = customProfiles()
    const library = createMappingProfile(first, 'Second kit')
    if (!library) throw new Error('Could not create test profile')
    const activeProfile = getActiveMappingProfile(library)
    const edited = updateMappingEntry(activeProfile, 38, { note: 60, instrument: 'Snare', articulation: 'Head' })
    if (edited.type !== 'updated') throw new Error('Expected a valid update')

    const reset = replaceMappingProfile(library, resetMappingProfile(edited.profile))
    expect(getActiveMappingProfile(reset)).toEqual(activeProfile)
    expect(toDrumMapping(getActiveMappingProfile(reset))).toEqual(ROLAND_TD07_MAPPING)
    expect(reset.customProfiles[0]).toBe(first.customProfiles[0])
    expect(toDrumMapping(edited.profile)[60]?.instrument).toBe('Snare')
  })
})

describe('live mapping changes', () => {
  it('uses the new mapping for future hits while retaining existing hits and CC4 snapshots', () => {
    const input = createDrumInput(ROLAND_TD07_MAPPING)
    input.process(parseMidiMessage([0xb9, 4, 35], 9))
    const historical = input.process(noteOn(46))
    const profile = getActiveMappingProfile(customProfiles())
    const result = updateMappingEntry(profile, 46, { note: 46, instrument: 'Hi-Hat', articulation: 'Open Edge' }, true)
    if (result.type !== 'updated') throw new Error('Expected a confirmed update')
    const mapping = toDrumMapping(result.profile)

    expect(input.process(noteOn(46), mapping)).toMatchObject({
      type: 'hit',
      hit: {
        note: 46, bytes: [0x99, 46, 100], articulation: 'Open Edge',
        pedalPosition: { value: 35, timestamp: 9, channel: 10 },
      },
    })
    expect(input.process(parseMidiMessage([0xb9, 4, 90], 13), mapping)).toMatchObject({ type: 'pedal' })
    expect(input.process(parseMidiMessage([0x99, 46, 102], 14), mapping)).toMatchObject({
      type: 'hit',
      hit: { articulation: 'Open Edge', pedalPosition: { value: 90, timestamp: 13 } },
    })
    expect(historical).toMatchObject({
      type: 'hit',
      hit: { articulation: 'Open Bow', pedalPosition: { value: 35, timestamp: 9 } },
    })
    expect(input.process(parseMidiMessage([0x99, 46, 0], 15), mapping)).toBeNull()
    expect(input.process(parseMidiMessage([0x89, 46, 64], 16), mapping)).toBeNull()
  })
})
