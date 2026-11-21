import { isMidiNote, isSupportedMapping } from './mappingProfiles'
import type { MappingEntry, MappingProfileData } from './mappingProfiles'

type ProfileValidationResult =
  | { type: 'valid'; data: MappingProfileData }
  | { type: 'invalid'; message: string }

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const PROFILE_FIELDS = new Set(['version', 'id', 'name', 'entries'])
const ENTRY_FIELDS = new Set(['note', 'instrument', 'articulation'])

export function validateMappingProfileData(value: unknown, strictFields = false): ProfileValidationResult {
  if (!isRecord(value)) return { type: 'invalid', message: 'The file must contain one profile object.' }
  if (value.version !== 1) {
    return { type: 'invalid', message: 'Unsupported or missing schema version. DrumLab supports version 1.' }
  }
  if (typeof value.name !== 'string' || !value.name.trim()) {
    return { type: 'invalid', message: 'The profile needs a non-empty name.' }
  }
  if (!Array.isArray(value.entries)) {
    return { type: 'invalid', message: 'The profile must contain an entries array.' }
  }
  if (strictFields && Object.keys(value).some((key) => !PROFILE_FIELDS.has(key))) {
    return { type: 'invalid', message: 'The profile contains fields that schema version 1 does not support.' }
  }
  if (strictFields && Object.hasOwn(value, 'id') && (typeof value.id !== 'string' || !value.id.trim())) {
    return { type: 'invalid', message: 'The optional profile ID must be a non-empty string.' }
  }

  const entries: MappingEntry[] = []
  const notes = new Set<number>()
  for (const [index, entry] of value.entries.entries()) {
    const position = index + 1
    if (!isRecord(entry) || !isMidiNote(entry.note)) {
      return { type: 'invalid', message: `Entry ${position} needs an integer MIDI note from 0 to 127.` }
    }
    if (notes.has(entry.note)) {
      return { type: 'invalid', message: `MIDI note ${entry.note} appears more than once. Each note needs one assignment.` }
    }
    if (
      typeof entry.instrument !== 'string' ||
      (typeof entry.articulation !== 'string' && entry.articulation !== null) ||
      !isSupportedMapping(entry.instrument, entry.articulation)
    ) {
      return { type: 'invalid', message: `Entry ${position} (note ${entry.note}) has an unsupported instrument or articulation.` }
    }
    if (strictFields && Object.keys(entry).some((key) => !ENTRY_FIELDS.has(key))) {
      return { type: 'invalid', message: `Entry ${position} contains unsupported fields. Version 1 assignments apply across MIDI channels.` }
    }

    notes.add(entry.note)
    entries.push({ note: entry.note, instrument: entry.instrument, articulation: entry.articulation })
  }
  return { type: 'valid', data: { version: 1, name: value.name, entries } }
}
