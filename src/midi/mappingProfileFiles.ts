import { appendMappingProfile, DEFAULT_MAPPING_PROFILE } from './mappingProfiles'
import type { MappingProfileData, MappingProfiles } from './mappingProfiles'
import { validateMappingProfileData } from './mappingProfileValidation'
import type { MappingProfileWriter } from './mappingStorage'

export const MAX_PROFILE_FILE_SIZE = 1024 * 1024

export function serializeMappingProfile({ version, name, entries }: MappingProfileData): string {
  return JSON.stringify({
    version,
    name,
    entries: entries.map(({ note, instrument, articulation }) => ({ note, instrument, articulation })),
  }, null, 2) + '\n'
}

export function mappingProfileFilename(name: string): string {
  const slug = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/g, '')
  return `drumlab-${slug || 'profile'}.json`
}

export async function readMappingProfileFile(file: Pick<File, 'name' | 'size' | 'text'>) {
  if (!/\.json$/i.test(file.name)) {
    return { type: 'invalid' as const, message: 'Choose a .json mapping profile file.' }
  }
  if (file.size > MAX_PROFILE_FILE_SIZE) {
    return { type: 'invalid' as const, message: 'Mapping profile files must be 1 MiB or smaller.' }
  }

  let contents: string
  try {
    contents = await file.text()
  } catch {
    return { type: 'invalid' as const, message: 'Could not read this profile file. Choose it again to retry.' }
  }

  let data: unknown
  try {
    data = JSON.parse(contents)
  } catch {
    return { type: 'invalid' as const, message: 'The selected file does not contain valid JSON.' }
  }
  return validateMappingProfileData(data, true)
}

function profileNameKey(name: string) {
  return name.trim().normalize('NFC').toLowerCase()
}

export function previewMappingProfileImport(data: MappingProfileData, profiles: MappingProfiles) {
  const names = new Set([DEFAULT_MAPPING_PROFILE, ...profiles.customProfiles].map(({ name }) => profileNameKey(name)))
  const originalName = data.name.trim()
  let importName = originalName
  let suffix = 2
  while (names.has(profileNameKey(importName))) {
    importName = `${originalName} (${suffix})`
    suffix += 1
  }
  return { importName, nameConflict: importName !== originalName }
}

export function confirmMappingProfileImport(
  data: MappingProfileData,
  profiles: MappingProfiles,
  save: MappingProfileWriter,
) {
  const { importName } = previewMappingProfileImport(data, profiles)
  const next = appendMappingProfile(profiles, { ...data, name: importName })
  const status = save(next.profiles)
  if (status === 'conflict') return {
    type: 'error' as const,
    message: 'Saved profiles changed in another tab. Reload, then select the file again.',
  }
  if (status === 'unsupported') return {
    type: 'error' as const,
    message: 'Saved profiles use an unsupported format. Open them in a compatible version of DrumLab before importing.',
  }
  if (status !== 'saved') return {
    type: 'error' as const,
    message: 'Could not save the imported profile. Browser storage may be full or unavailable.',
  }
  return { type: 'imported' as const, ...next }
}
