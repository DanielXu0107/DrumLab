import { describe, expect, it, vi } from 'vitest'
import { createDrumInput } from './drumInput'
import {
  confirmMappingProfileImport,
  mappingProfileFilename,
  MAX_PROFILE_FILE_SIZE,
  previewMappingProfileImport,
  readMappingProfileFile,
  serializeMappingProfile,
} from './mappingProfileFiles'
import {
  DEFAULT_MAPPING_PROFILE,
  DEFAULT_MAPPING_PROFILES,
  getActiveMappingProfile,
  toDrumMapping,
} from './mappingProfiles'
import type { MappingProfile, MappingProfileData, MappingProfiles } from './mappingProfiles'
import { createMappingProfileStore, loadMappingProfiles, MAPPING_STORAGE_KEY } from './mappingStorage'
import { captureMidiLearn, confirmMidiLearn, startMidiLearn } from './midiLearn'
import { parseMidiMessage } from './midiParser'
import { ROLAND_TD07_MAPPING } from './rolandTd07'

const data: MappingProfileData = {
  version: 1,
  name: 'Practice kit',
  entries: [
    { note: 0, instrument: 'Kick', articulation: null },
    { note: 60, instrument: 'Hi-Hat', articulation: 'Open Edge' },
    { note: 127, instrument: 'Hi-Hat', articulation: 'Open Edge' },
  ],
}

const existing: MappingProfile = { ...data, id: 'custom-1' }
const library: MappingProfiles = {
  ...DEFAULT_MAPPING_PROFILES,
  activeProfileId: existing.id,
  customProfiles: [existing],
}

function jsonFile(contents: unknown) {
  return new File([JSON.stringify(contents)], 'profile.json', { type: 'application/json' })
}

function memoryStorage(initial: MappingProfiles = library) {
  const items = new Map([[MAPPING_STORAGE_KEY, JSON.stringify(initial)]])
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => { items.set(key, value) }),
  }
}

describe('mapping profile files', () => {
  it('serializes only the documented fields in a single profile', () => {
    const profile = {
      ...existing,
      activeProfileId: existing.id,
      entries: data.entries.map((entry) => ({ ...entry, deviceId: 'test-device' })),
    }
    expect(JSON.parse(serializeMappingProfile(profile))).toEqual(data)
  })

  it.each([
    ['../CÓN: \\Stage/Kit? ', 'drumlab-con-stage-kit.json'],
    ['...', 'drumlab-profile.json'],
    ['太鼓', 'drumlab-profile.json'],
    ['A'.repeat(200), `drumlab-${'a'.repeat(60)}.json`],
  ])('uses a safe filename for %s', (name, filename) => {
    expect(mappingProfileFilename(name)).toBe(filename)
  })

  it('validates a JSON file and round-trips note boundaries, null articulations, and many-to-one mappings', async () => {
    const file = new File([serializeMappingProfile(existing)], 'PRACTICE.JSON')
    expect(await readMappingProfileFile(file)).toEqual({ type: 'valid', data })
  })

  it('rejects invalid JSON and non-JSON extensions', async () => {
    expect(await readMappingProfileFile(new File(['{bad'], 'profile.json')))
      .toMatchObject({ type: 'invalid', message: expect.stringContaining('valid JSON') })
    expect(await readMappingProfileFile(new File([serializeMappingProfile(data)], 'profile.txt')))
      .toMatchObject({ type: 'invalid', message: expect.stringContaining('.json') })
  })

  it('rejects oversized files before reading them', async () => {
    const text = vi.fn(async () => serializeMappingProfile(data))
    expect(await readMappingProfileFile({ name: 'profile.json', size: MAX_PROFILE_FILE_SIZE + 1, text }))
      .toMatchObject({ type: 'invalid', message: expect.stringContaining('1 MiB') })
    expect(text).not.toHaveBeenCalled()
  })

  it('reports file read errors', async () => {
    const text = async () => { throw new Error('Read failed') }
    expect(await readMappingProfileFile({ name: 'profile.json', size: 5, text }))
      .toMatchObject({ type: 'invalid', message: expect.stringContaining('Could not read') })
  })

  it.each([2, '1', undefined])('rejects unsupported schema version %s', async (version) => {
    expect(await readMappingProfileFile(jsonFile({ ...data, version })))
      .toMatchObject({ type: 'invalid', message: expect.stringContaining('schema version') })
  })

  it.each([-1, 128, 42.5, '36', null])('rejects invalid MIDI note %s without skipping its entry', async (note) => {
    const entries = [...data.entries, { ...data.entries[0], note }]
    expect(await readMappingProfileFile(jsonFile({ ...data, entries })))
      .toMatchObject({ type: 'invalid', message: expect.stringContaining('Entry 4') })
  })

  it.each([
    { instrument: 'Unknown', articulation: null },
    { instrument: 'Kick', articulation: 'Bell' },
    { instrument: 'Hi-Hat', articulation: undefined },
  ])('rejects invalid instruments or articulations in $instrument / $articulation', async (assignment) => {
    expect(await readMappingProfileFile(jsonFile({ ...data, entries: [{ note: 36, ...assignment }] })))
      .toMatchObject({ type: 'invalid', message: expect.stringContaining('unsupported instrument or articulation') })
  })

  it('rejects duplicate notes even when the assignments are identical', async () => {
    expect(await readMappingProfileFile(jsonFile({ ...data, entries: [...data.entries, data.entries[0]] })))
      .toMatchObject({ type: 'invalid', message: expect.stringContaining('MIDI note 0 appears more than once') })
  })

  it('reports channel-specific data as unsupported for the note-only schema', async () => {
    expect(await readMappingProfileFile(jsonFile({ ...data, entries: [{ ...data.entries[0], channel: 10 }] })))
      .toMatchObject({ type: 'invalid', message: expect.stringContaining('across MIDI channels') })
  })
})

describe('mapping profile import confirmation', () => {
  it('previews a case-insensitive name collision and picks the first free suffix', () => {
    const profiles = {
      ...library,
      customProfiles: [existing, { ...existing, id: 'custom-2', name: 'Practice kit (2)' }],
    }
    expect(previewMappingProfileImport({ ...data, name: '  PRACTICE kit ' }, profiles))
      .toEqual({ importName: 'PRACTICE kit (3)', nameConflict: true })
  })

  it('keeps the original library when an import is previewed and canceled instead of confirmed', async () => {
    const storage = memoryStorage()
    const result = await readMappingProfileFile(jsonFile(data))
    if (result.type !== 'valid') throw new Error('Expected a valid file')
    expect(previewMappingProfileImport(result.data, library).nameConflict).toBe(true)

    expect(storage.setItem).not.toHaveBeenCalled()
    expect(loadMappingProfiles(storage).profiles).toEqual(library)
  })

  it('assigns a fresh ID, preserves existing profiles and selection, and saves the imported mapping', async () => {
    const storage = memoryStorage()
    const parsed = await readMappingProfileFile(jsonFile(existing))
    if (parsed.type !== 'valid') throw new Error('Expected a valid file')
    const result = confirmMappingProfileImport(parsed.data, library, createMappingProfileStore(storage).save)
    if (result.type !== 'imported') throw new Error('Expected a successful import')

    expect(result.profiles.activeProfileId).toBe(library.activeProfileId)
    expect(result.profiles.customProfiles[0]).toBe(existing)
    expect(result.profile).toEqual({ ...data, name: 'Practice kit (2)', id: 'custom-2' })
    expect(loadMappingProfiles(storage)).toEqual({ profiles: result.profiles, status: 'saved' })
  })

  it('imports an exported TD-07 preset as a custom copy even if the file supplies the reserved ID', async () => {
    const raw = { ...JSON.parse(serializeMappingProfile(DEFAULT_MAPPING_PROFILE)), id: DEFAULT_MAPPING_PROFILE.id }
    const read = await readMappingProfileFile(jsonFile(raw))
    if (read.type !== 'valid') throw new Error('Expected a valid TD-07 file')
    const store = createMappingProfileStore(memoryStorage(DEFAULT_MAPPING_PROFILES))
    const result = confirmMappingProfileImport(read.data, DEFAULT_MAPPING_PROFILES, store.save)
    if (result.type !== 'imported') throw new Error('Expected a successful import')

    expect(getActiveMappingProfile(result.profiles)).toBe(DEFAULT_MAPPING_PROFILE)
    expect(result.profile.name).toBe('Roland TD-07 Default (2)')
    expect(result.profile.id).not.toBe(DEFAULT_MAPPING_PROFILE.id)
    expect(toDrumMapping(result.profile)).toEqual(ROLAND_TD07_MAPPING)
    expect(DEFAULT_MAPPING_PROFILES.customProfiles).toHaveLength(0)
  })

  it('reports storage errors without publishing an imported profile', () => {
    const storage = memoryStorage()
    storage.setItem.mockImplementation(() => { throw new Error('Quota exceeded') })
    expect(confirmMappingProfileImport(data, library, createMappingProfileStore(storage).save))
      .toMatchObject({ type: 'error', message: expect.stringContaining('Could not save') })
    expect(loadMappingProfiles(storage).profiles).toEqual(library)
    expect(library.customProfiles).toEqual([existing])
  })

  it('does not save a stale preview over another tab’s new profile', () => {
    const storage = memoryStorage()
    const staleTab = createMappingProfileStore(storage)
    const otherTab = createMappingProfileStore(storage)
    const imported = confirmMappingProfileImport({ ...data, name: 'Stage kit' }, library, otherTab.save)
    if (imported.type !== 'imported') throw new Error('Expected a successful import')

    expect(confirmMappingProfileImport(data, library, staleTab.save)).toMatchObject({
      type: 'error', message: expect.stringContaining('changed in another tab'),
    })
    expect(loadMappingProfiles(storage).profiles).toEqual(imported.profiles)
  })

  it('keeps MIDI Learn and recorded CC4 snapshots working after an imported profile is activated', () => {
    const store = createMappingProfileStore(memoryStorage(DEFAULT_MAPPING_PROFILES))
    const imported = confirmMappingProfileImport(data, DEFAULT_MAPPING_PROFILES, store.save)
    if (imported.type !== 'imported') throw new Error('Expected a successful import')
    const profiles = { ...imported.profiles, activeProfileId: imported.profile.id }
    const input = createDrumInput(ROLAND_TD07_MAPPING)
    const parse = (bytes: number[], timestamp: number) => parseMidiMessage(bytes, timestamp)
    input.process(parse([0xb9, 4, 55], 10))
    const historical = input.process(parse([0x99, 60, 80], 11), toDrumMapping(imported.profile))

    const device = { deviceId: 'td-07', connectionId: Symbol() }
    const learning = startMidiLearn(device, getActiveMappingProfile(profiles), { instrument: 'Hi-Hat', articulation: 'Closed Bow' }, 12)
    const pedal = parse([0xb9, 4, 85], 13)
    expect(captureMidiLearn(learning, device, pedal)).toBe(learning)
    expect(input.process(pedal)).toMatchObject({ type: 'pedal', position: { value: 85 } })
    const capture = captureMidiLearn(learning, device, parse([0x99, 61, 100], 14))
    const learned = confirmMidiLearn(capture, device, profiles)
    if (learned.type !== 'updated') throw new Error('Expected a learned assignment')

    const hit = input.process(parse([0x99, 61, 110], 15), toDrumMapping(getActiveMappingProfile(learned.profiles)))
    expect(hit).toMatchObject({ type: 'hit', hit: { articulation: 'Closed Bow', pedalPosition: { value: 85 } } })
    expect(historical).toMatchObject({ type: 'hit', hit: { articulation: 'Open Edge', pedalPosition: { value: 55 } } })
  })
})
