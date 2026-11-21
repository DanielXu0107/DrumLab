import {
  DEFAULT_MAPPING_PROFILE,
  DEFAULT_MAPPING_PROFILES,
  isMidiNote,
  isSupportedMapping,
} from './mappingProfiles'
import type { MappingProfile, MappingProfiles } from './mappingProfiles'

export const MAPPING_STORAGE_KEY = 'drumlab:mapping-profiles:v1'

type MappingStorage = Pick<Storage, 'getItem' | 'setItem'>
export type MappingSaveStatus = 'default' | 'saved' | 'invalid' | 'unavailable' | 'unsaved'

export type MappingSettings = {
  profiles: MappingProfiles
  status: MappingSaveStatus
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isMappingProfile(value: unknown): value is MappingProfile {
  if (
    !isRecord(value) || value.version !== 1 ||
    typeof value.id !== 'string' || !value.id.trim() || value.id === DEFAULT_MAPPING_PROFILE.id ||
    typeof value.name !== 'string' || !value.name.trim() || !Array.isArray(value.entries)
  ) return false

  const notes = new Set<number>()
  for (const entry of value.entries) {
    if (
      !isRecord(entry) || !isMidiNote(entry.note) || notes.has(entry.note) ||
      !isSupportedMapping(entry.instrument, entry.articulation)
    ) return false

    notes.add(entry.note)
  }
  return true
}

function isMappingProfiles(value: unknown): value is MappingProfiles {
  if (
    !isRecord(value) || value.version !== 1 ||
    typeof value.activeProfileId !== 'string' || !Array.isArray(value.customProfiles)
  ) return false

  const ids = new Set([DEFAULT_MAPPING_PROFILE.id])
  for (const profile of value.customProfiles) {
    if (!isMappingProfile(profile) || ids.has(profile.id)) return false

    ids.add(profile.id)
  }
  return ids.has(value.activeProfileId)
}

export function loadMappingProfiles(storage?: MappingStorage): MappingSettings {
  let json: string | null
  try {
    json = (storage ?? window.localStorage).getItem(MAPPING_STORAGE_KEY)
  } catch {
    return { profiles: DEFAULT_MAPPING_PROFILES, status: 'unavailable' }
  }
  if (json === null) return { profiles: DEFAULT_MAPPING_PROFILES, status: 'default' }

  try {
    const data: unknown = JSON.parse(json)
    if (isMappingProfiles(data)) return { profiles: data, status: 'saved' }
  } catch {
    // Treat unreadable JSON the same as an invalid profile.
  }
  return { profiles: DEFAULT_MAPPING_PROFILES, status: 'invalid' }
}

export function saveMappingProfiles(profiles: MappingProfiles, storage?: MappingStorage): 'saved' | 'unsaved' {
  if (!isMappingProfiles(profiles)) return 'unsaved'

  try {
    const target = storage ?? window.localStorage
    target.setItem(MAPPING_STORAGE_KEY, JSON.stringify(profiles))
    return 'saved'
  } catch {
    return 'unsaved'
  }
}
