import type { DrumMappingConfig, DrumNoteMapping } from './midiTypes'
import { ROLAND_TD07_MAPPING } from './rolandTd07'

export type MappingEntry = DrumNoteMapping & { readonly note: number }

export type MappingProfile = {
  readonly version: 1
  readonly id: string
  readonly name: string
  readonly entries: readonly MappingEntry[]
}

export type MappingProfileData = Omit<MappingProfile, 'id'>

export type MappingProfiles = {
  readonly version: 1
  readonly activeProfileId: string
  readonly customProfiles: readonly MappingProfile[]
}

export const DEFAULT_MAPPING_PROFILE: MappingProfile = Object.freeze({
  version: 1,
  id: 'roland-td-07',
  name: 'Roland TD-07 Default',
  entries: Object.freeze(Object.entries(ROLAND_TD07_MAPPING).flatMap(([note, assignment]) =>
    assignment ? [Object.freeze({ note: Number(note), ...assignment })] : [],
  )),
})

export const DEFAULT_MAPPING_PROFILES: MappingProfiles = {
  version: 1,
  activeProfileId: DEFAULT_MAPPING_PROFILE.id,
  customProfiles: [],
}

const articulationsByInstrument = new Map<string, (string | null)[]>()
for (const { instrument, articulation } of DEFAULT_MAPPING_PROFILE.entries) {
  const options = articulationsByInstrument.get(instrument) ?? []
  if (!options.includes(articulation)) options.push(articulation)
  articulationsByInstrument.set(instrument, options)
}
export const MAPPING_INSTRUMENTS = [...articulationsByInstrument.keys()].sort()

export function getArticulations(instrument: string): readonly (string | null)[] {
  return articulationsByInstrument.get(instrument) ?? []
}

export function isMidiNote(note: unknown): note is number {
  return typeof note === 'number' && Number.isInteger(note) && note >= 0 && note <= 127
}

export function isSupportedMapping(instrument: unknown, articulation: unknown): boolean {
  return typeof instrument === 'string' &&
    getArticulations(instrument).some((option) => option === articulation)
}

export function getActiveMappingProfile(profiles: MappingProfiles): MappingProfile {
  return profiles.customProfiles.find((profile) => profile.id === profiles.activeProfileId) ??
    DEFAULT_MAPPING_PROFILE
}

export function toDrumMapping(profile: MappingProfile): DrumMappingConfig {
  if (profile === DEFAULT_MAPPING_PROFILE) return ROLAND_TD07_MAPPING

  return Object.fromEntries(profile.entries.map(({ note, instrument, articulation }) => [
    note, { instrument, articulation },
  ]))
}

export function createMappingProfile(profiles: MappingProfiles, name: string): MappingProfiles | null {
  const trimmedName = name.trim()
  if (!trimmedName) return null

  const added = appendMappingProfile(profiles, {
    version: 1,
    name: trimmedName,
    entries: getActiveMappingProfile(profiles).entries,
  })
  return { ...added.profiles, activeProfileId: added.profile.id }
}

export function appendMappingProfile(profiles: MappingProfiles, data: MappingProfileData) {
  const ids = new Set(profiles.customProfiles.map((profile) => profile.id))
  let number = ids.size + 1
  while (ids.has(`custom-${number}`)) number += 1

  const profile: MappingProfile = {
    version: data.version,
    id: `custom-${number}`,
    name: data.name,
    entries: [...data.entries],
  }
  return {
    profile,
    profiles: { ...profiles, customProfiles: [...profiles.customProfiles, profile] },
  }
}

export function replaceMappingProfile(profiles: MappingProfiles, replacement: MappingProfile): MappingProfiles {
  return {
    ...profiles,
    customProfiles: profiles.customProfiles.map((profile) =>
      profile.id === replacement.id ? replacement : profile,
    ),
  }
}

type MappingEditResult =
  | { type: 'invalid'; message: string }
  | { type: 'conflict'; assignment: MappingEntry }
  | { type: 'updated'; profile: MappingProfile }

export function updateMappingEntry(
  profile: MappingProfile,
  originalNote: number | null,
  assignment: MappingEntry,
  overwrite = false,
): MappingEditResult {
  if (profile.id === DEFAULT_MAPPING_PROFILE.id) {
    return { type: 'invalid', message: 'Create a custom profile to edit the TD-07 defaults.' }
  }
  if (!isMidiNote(assignment.note)) {
    return { type: 'invalid', message: 'Enter a whole MIDI note number from 0 to 127.' }
  }
  if (!isSupportedMapping(assignment.instrument, assignment.articulation)) {
    return { type: 'invalid', message: 'Choose a supported instrument and articulation.' }
  }

  const existing = profile.entries.find(({ note }) => note === assignment.note)
  if (
    existing?.note === originalNote &&
    existing.instrument === assignment.instrument &&
    existing.articulation === assignment.articulation
  ) {
    return { type: 'updated', profile }
  }
  if (existing && !overwrite) return { type: 'conflict', assignment: existing }

  const entries = profile.entries.filter(({ note }) => note !== originalNote && note !== assignment.note)
  entries.push({ ...assignment })
  entries.sort((first, second) => first.note - second.note)
  return { type: 'updated', profile: { ...profile, entries } }
}

export function resetMappingProfile(profile: MappingProfile): MappingProfile {
  return { ...profile, entries: [...DEFAULT_MAPPING_PROFILE.entries] }
}
