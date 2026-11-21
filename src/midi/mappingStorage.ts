import {
  DEFAULT_MAPPING_PROFILE,
  DEFAULT_MAPPING_PROFILES,
} from './mappingProfiles'
import type { MappingProfile, MappingProfiles } from './mappingProfiles'
import { isRecord, validateMappingProfileData } from './mappingProfileValidation'

export const MAPPING_STORAGE_KEY = 'drumlab:mapping-profiles:v1'

export type MappingStorage = Pick<Storage, 'getItem' | 'setItem'>
export type MappingWriteStatus = 'saved' | 'unsaved' | 'conflict' | 'unsupported'
export type MappingSaveStatus = 'default' | 'invalid' | 'unavailable' | MappingWriteStatus
export type MappingProfileWriter = (profiles: MappingProfiles) => MappingWriteStatus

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

function hasUnsupportedVersion(value: unknown) {
  return isRecord(value) && typeof value.version === 'number' && value.version !== 1
}

function readSettings(json: string | null | undefined): MappingSettings {
  if (json === undefined) return { profiles: DEFAULT_MAPPING_PROFILES, status: 'unavailable' }
  if (json === null) return { profiles: DEFAULT_MAPPING_PROFILES, status: 'default' }

  try {
    const data: unknown = JSON.parse(json)
    if (isMappingProfiles(data)) return { profiles: data, status: 'saved' }
    if (hasUnsupportedVersion(data) ||
      (isRecord(data) && Array.isArray(data.customProfiles) && data.customProfiles.some(hasUnsupportedVersion))
    ) {
      return { profiles: DEFAULT_MAPPING_PROFILES, status: 'unsupported' }
    }
  } catch {
    // Treat unreadable JSON the same as an invalid profile.
  }
  return { profiles: DEFAULT_MAPPING_PROFILES, status: 'invalid' }
}

function readStorage(storage?: MappingStorage) {
  try {
    return (storage ?? window.localStorage).getItem(MAPPING_STORAGE_KEY)
  } catch {
    return undefined
  }
}

export function loadMappingProfiles(storage?: MappingStorage): MappingSettings {
  return readSettings(readStorage(storage))
}

export function createMappingProfileStore(storage?: MappingStorage) {
  let baseline = readStorage(storage)
  const settings = readSettings(baseline)

  function save(profiles: MappingProfiles): MappingWriteStatus {
    if (settings.status === 'unsupported') return 'unsupported'
    if (!isMappingProfiles(profiles)) return 'unsaved'

    try {
      const target = storage ?? window.localStorage
      // A tab can keep editing after another tab has saved a newer library.
      if (target.getItem(MAPPING_STORAGE_KEY) !== (baseline ?? null)) return 'conflict'

      const json = JSON.stringify(profiles)
      target.setItem(MAPPING_STORAGE_KEY, json)
      baseline = json
      return 'saved'
    } catch {
      return 'unsaved'
    }
  }

  return { settings, save }
}
