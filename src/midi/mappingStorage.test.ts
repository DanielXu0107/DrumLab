import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_MAPPING_PROFILES, getActiveMappingProfile } from './mappingProfiles'
import type { MappingProfile, MappingProfiles } from './mappingProfiles'
import { createMappingProfileStore, loadMappingProfiles, MAPPING_STORAGE_KEY } from './mappingStorage'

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
    expect(createMappingProfileStore(storage).save(savedProfiles)).toBe('saved')
    expect(storage.setItem).toHaveBeenCalledWith(MAPPING_STORAGE_KEY, JSON.stringify(savedProfiles))
    const restored = loadMappingProfiles(storage)
    expect(restored).toEqual({ profiles: savedProfiles, status: 'saved' })
    expect(getActiveMappingProfile(restored.profiles)).toEqual(custom)
  })

  it('retains custom profiles when the built-in profile is selected', () => {
    const storage = memoryStorage()
    const profiles = { ...savedProfiles, activeProfileId: DEFAULT_MAPPING_PROFILES.activeProfileId }
    expect(createMappingProfileStore(storage).save(profiles)).toBe('saved')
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
    expect(createMappingProfileStore(blockedStorage).save(savedProfiles)).toBe('unsaved')
  })

  it('refuses to replace saved data with an invalid profile library', () => {
    const storage = memoryStorage(JSON.stringify(savedProfiles))
    expect(createMappingProfileStore(storage).save({ ...savedProfiles, activeProfileId: 'missing' })).toBe('unsaved')
    expect(loadMappingProfiles(storage).profiles).toEqual(savedProfiles)
  })

  it.each([
    { ...savedProfiles, version: 2 },
    { ...savedProfiles, customProfiles: [{ ...custom, version: 2 }] },
  ])('protects unsupported saved schema versions from overwrite', (unsupported) => {
    const json = JSON.stringify(unsupported)
    const storage = memoryStorage(json)
    const store = createMappingProfileStore(storage)

    expect(store.settings).toEqual({ profiles: DEFAULT_MAPPING_PROFILES, status: 'unsupported' })
    expect(store.save(savedProfiles)).toBe('unsupported')
    expect(storage.getItem(MAPPING_STORAGE_KEY)).toBe(json)
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it('blocks a stale tab from replacing a newly saved profile just by switching profiles', () => {
    const storage = memoryStorage(JSON.stringify(savedProfiles))
    const firstTab = createMappingProfileStore(storage)
    const secondTab = createMappingProfileStore(storage)
    const additional = { ...custom, id: 'custom-2', name: 'Stage kit' }
    const newer = { ...savedProfiles, customProfiles: [custom, additional] }

    expect(firstTab.save(newer)).toBe('saved')
    expect(secondTab.save({ ...savedProfiles, activeProfileId: DEFAULT_MAPPING_PROFILES.activeProfileId }))
      .toBe('conflict')
    expect(storage.setItem).toHaveBeenCalledTimes(1)
    expect(loadMappingProfiles(storage).profiles).toEqual(newer)
  })

  it('protects previously saved data when browser storage becomes accessible after load', () => {
    const storage = memoryStorage(JSON.stringify(savedProfiles))
    const getItem = vi.fn(storage.getItem).mockImplementationOnce(() => {
      throw new Error('Storage temporarily blocked')
    })
    const store = createMappingProfileStore({ ...storage, getItem })

    expect(store.settings.status).toBe('unavailable')
    expect(store.save(DEFAULT_MAPPING_PROFILES)).toBe('conflict')
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it('allows retry after a failed write and updates the baseline after each successful save', () => {
    const storage = memoryStorage()
    const store = createMappingProfileStore(storage)
    storage.setItem.mockImplementationOnce(() => { throw new Error('Quota exceeded') })

    expect(store.save(savedProfiles)).toBe('unsaved')
    expect(store.save(savedProfiles)).toBe('saved')
    expect(store.save({ ...savedProfiles, activeProfileId: DEFAULT_MAPPING_PROFILES.activeProfileId }))
      .toBe('saved')
    expect(loadMappingProfiles(storage).profiles.customProfiles).toEqual([custom])
  })
})
