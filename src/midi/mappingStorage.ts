import {
  DEFAULT_MAPPING_PROFILE,
  DEFAULT_MAPPING_PROFILES,
} from './mappingProfiles'
import type { MappingProfile, MappingProfiles } from './mappingProfiles'
import { isRecord, validateMappingProfileData } from './mappingProfileValidation'

export const MAPPING_STORAGE_KEY = 'drumlab:mapping-profiles:v1'

export type MappingStorage = Pick<Storage, 'getItem' | 'setItem'>
export type MappingSaveStatus = 'default' | 'saved' | 'invalid' | 'unavailable' | 'unsaved'

export type MappingSettings = {
  profiles: MappingProfiles
  status: MappingSaveStatus
}

function isMappingProfile(value: unknown): value is MappingProfile {
  return isRecord(value) && typeof value.id === 'string' && Boolean(value.id.trim()) &&
    value.id !== DEFAULT_MAPPING_PROFILE.id && validateMappingProfileData(value).type === 'valid'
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
