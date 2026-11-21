import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_MAPPING_PROFILES, getActiveMappingProfile } from './mappingProfiles'
import type { MappingProfile, MappingProfiles } from './mappingProfiles'
import { loadMappingProfiles, MAPPING_STORAGE_KEY, saveMappingProfiles } from './mappingStorage'

const custom: MappingProfile = {
  version: 1,
  id: 'custom-1',
  name: 'Practice kit',
  entries: [
    { note: 0, instrument: 'Kick', articulation: null },
    { note: 127, instrument: 'Hi-Hat', articulation: 'Open Edge' },
  ],
}

const savedProfiles: MappingProfiles = {
  version: 1,
  activeProfileId: custom.id,
  customProfiles: [custom],
}

function memoryStorage(initial: string | null = null) {
  const items = new Map<string, string>()
  if (initial !== null) items.set(MAPPING_STORAGE_KEY, initial)

  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: vi.fn((key: string, data: string) => { items.set(key, data) }),
  }
}

describe('mapping persistence', () => {
  it('uses defaults when no saved profile exists', () => {
    const storage = memoryStorage()
    expect(loadMappingProfiles(storage)).toEqual({ profiles: DEFAULT_MAPPING_PROFILES, status: 'default' })
  })

  it('serializes a custom profile and restores the active profile ID and entries', () => {
    const storage = memoryStorage()
    expect(saveMappingProfiles(savedProfiles, storage)).toBe('saved')
    expect(storage.setItem).toHaveBeenCalledWith(MAPPING_STORAGE_KEY, JSON.stringify(savedProfiles))
    const restored = loadMappingProfiles(storage)
    expect(restored).toEqual({ profiles: savedProfiles, status: 'saved' })
    expect(getActiveMappingProfile(restored.profiles)).toEqual(custom)
  })

  it('retains custom profiles when the built-in profile is selected', () => {
    const storage = memoryStorage()
    const profiles = { ...savedProfiles, activeProfileId: DEFAULT_MAPPING_PROFILES.activeProfileId }
    expect(saveMappingProfiles(profiles, storage)).toBe('saved')
    expect(loadMappingProfiles(storage).profiles).toEqual(profiles)
  })

  it('falls back on corrupted JSON without rewriting storage', () => {
    const storage = memoryStorage('{invalid')
    expect(loadMappingProfiles(storage)).toEqual({ profiles: DEFAULT_MAPPING_PROFILES, status: 'invalid' })
    expect(storage.getItem(MAPPING_STORAGE_KEY)).toBe('{invalid')
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it.each([
    { name: 'missing profile fields', profiles: { ...savedProfiles, customProfiles: [{ id: custom.id }] } },
    { name: 'unsupported library version', profiles: { ...savedProfiles, version: 2 } },
    { name: 'unsupported profile version', profiles: { ...savedProfiles, customProfiles: [{ ...custom, version: 2 }] } },
    { name: 'missing active profile', profiles: { ...savedProfiles, activeProfileId: 'missing' } },
    { name: 'duplicate profile ID', profiles: { ...savedProfiles, customProfiles: [custom, custom] } },
    { name: 'reserved preset ID', profiles: {
      ...savedProfiles,
      activeProfileId: DEFAULT_MAPPING_PROFILES.activeProfileId,
      customProfiles: [{ ...custom, id: DEFAULT_MAPPING_PROFILES.activeProfileId }],
    } },
  ])('falls back for $name', ({ profiles }) => {
    expect(loadMappingProfiles(memoryStorage(JSON.stringify(profiles))))
      .toEqual({ profiles: DEFAULT_MAPPING_PROFILES, status: 'invalid' })
  })

  it.each([
    [{ note: '0', instrument: 'Kick', articulation: null }],
    [{ note: 128, instrument: 'Kick', articulation: null }],
    [{ note: 0, instrument: 'Kick' }],
    [{ note: 0, instrument: 'Kick', articulation: 'Bell' }],
    [{ note: 0, instrument: 'Unknown', articulation: null }],
    [custom.entries[0], custom.entries[0]],
  ].map((entries) => ({ entries })))('rejects invalid or duplicate entries $entries', ({ entries }) => {
    const storage = memoryStorage(JSON.stringify({ ...savedProfiles, customProfiles: [{ ...custom, entries }] }))
    expect(loadMappingProfiles(storage)).toEqual({ profiles: DEFAULT_MAPPING_PROFILES, status: 'invalid' })
  })

  it('reports unavailable storage and failed writes without throwing', () => {
    const blockedStorage = {
      getItem() { throw new Error('Storage disabled') },
      setItem() { throw new Error('Storage disabled') },
    }

    expect(loadMappingProfiles(blockedStorage))
      .toEqual({ profiles: DEFAULT_MAPPING_PROFILES, status: 'unavailable' })
    expect(saveMappingProfiles(savedProfiles, blockedStorage)).toBe('unsaved')
  })

  it('refuses to replace saved data with an invalid profile library', () => {
    const storage = memoryStorage(JSON.stringify(savedProfiles))
    expect(saveMappingProfiles({ ...savedProfiles, activeProfileId: 'missing' }, storage)).toBe('unsaved')
    expect(loadMappingProfiles(storage).profiles).toEqual(savedProfiles)
  })
})
