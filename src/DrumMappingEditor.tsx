import { memo, useState } from 'react'
import type { FormEvent } from 'react'
import {
  createMappingProfile,
  DEFAULT_MAPPING_PROFILE,
  getActiveMappingProfile,
  getArticulations,
  MAPPING_INSTRUMENTS,
  replaceMappingProfile,
  resetMappingProfile,
  updateMappingEntry,
} from './midi/mappingProfiles'
import type { MappingEntry, MappingProfiles } from './midi/mappingProfiles'
import type { MappingSaveStatus } from './midi/mappingStorage'

type MappingDraft = {
  originalNote: number | null
  note: string
  instrument: string
  articulation: string | null
}

type DrumMappingEditorProps = {
  profiles: MappingProfiles
  saveStatus: MappingSaveStatus
  onChange: (profiles: MappingProfiles) => void
}

const SAVE_MESSAGES: Record<MappingSaveStatus, string> = {
  default: 'Using the built-in TD-07 preset.',
  saved: 'Profile settings saved in this browser.',
  invalid: 'Saved mapping data is invalid or unsupported. Using the TD-07 default.',
  unavailable: 'Browser storage is unavailable. Using the TD-07 default.',
  unsaved: 'Changes are active for this session. Browser storage could not save them.',
}

function describeAssignment({ instrument, articulation }: MappingEntry) {
  return articulation ? `${instrument} · ${articulation}` : instrument
}

export const DrumMappingEditor = memo(function DrumMappingEditor({
  profiles,
  saveStatus,
  onChange,
}: DrumMappingEditorProps) {
  const [profileName, setProfileName] = useState('')
  const [profileError, setProfileError] = useState('')
  const [draft, setDraft] = useState<MappingDraft | null>(null)
  const [editError, setEditError] = useState('')

  const activeProfile = getActiveMappingProfile(profiles)
  const editable = activeProfile.id !== DEFAULT_MAPPING_PROFILE.id
  const note = draft?.note.trim() ? Number(draft.note) : Number.NaN
  const assigned = activeProfile.entries.find((entry) => entry.note === note)

  function startEdit(entry?: MappingEntry) {
    setEditError('')
    setDraft({
      originalNote: entry?.note ?? null,
      note: entry ? String(entry.note) : '',
      instrument: entry?.instrument ?? 'Kick',
      articulation: entry?.articulation ?? null,
    })
  }

  function createProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next = createMappingProfile(profiles, profileName)
    if (!next) {
      setProfileError('Enter a name for the custom profile.')
      return
    }
    setProfileName('')
    setProfileError('')
    setDraft(null)
    onChange(next)
  }

  function saveAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft) return

    const assignment = { note, instrument: draft.instrument, articulation: draft.articulation }
    let result = updateMappingEntry(activeProfile, draft.originalNote, assignment)
    if (result.type === 'conflict') {
      const existing = describeAssignment(result.assignment)
      if (!window.confirm(
        `Replace the assignment for MIDI note ${note} in “${activeProfile.name}” from ${existing} to ${describeAssignment(assignment)}?`,
      )) return

      result = updateMappingEntry(activeProfile, draft.originalNote, assignment, true)
    }
    if (result.type === 'invalid') {
      setEditError(result.message)
    } else if (result.type === 'updated') {
      onChange(replaceMappingProfile(profiles, result.profile))
      setDraft(null)
    }
  }

  function resetProfile() {
    if (!window.confirm(`Replace all assignments in “${activeProfile.name}” with the Roland TD-07 defaults?`)) return

    onChange(replaceMappingProfile(profiles, resetMappingProfile(activeProfile)))
    setDraft(null)
  }

  return (
    <details className="panel mapping-panel">
      <summary>
        <h2>Drum Mapping</h2>
        <span>{activeProfile.name}</span>
      </summary>

      <div className="mapping-settings">
        <div className="mapping-controls">
          <label>
            Active profile
            <select
              value={activeProfile.id}
              onChange={(event) => {
                setDraft(null)
                onChange({ ...profiles, activeProfileId: event.target.value })
              }}
            >
              {[DEFAULT_MAPPING_PROFILE, ...profiles.customProfiles].map((profile) => (
                <option key={profile.id} value={profile.id}>{profile.name}</option>
              ))}
            </select>
          </label>
          <form className="mapping-controls" onSubmit={createProfile}>
            <label>
              New profile name
              <input
                value={profileName}
                onChange={(event) => {
                  setProfileName(event.target.value)
                  setProfileError('')
                }}
                aria-describedby={profileError ? 'mapping-profile-error' : undefined}
                aria-invalid={profileError ? true : undefined}
              />
            </label>
            <button type="submit">Copy to New Profile</button>
          </form>
        </div>
        {profileError && <p id="mapping-profile-error" className="error" role="alert">{profileError}</p>}
        <p role="status">{SAVE_MESSAGES[saveStatus]}</p>

        {editable && (
          <div className="mapping-actions">
            <button type="button" onClick={() => startEdit()}>Add Assignment</button>
            <button type="button" onClick={resetProfile}>Reset to Default</button>
          </div>
        )}
        {editable && draft && (
          <form
            className="mapping-edit performance-card"
            aria-labelledby="mapping-edit-heading"
            onSubmit={saveAssignment}
            noValidate
          >
            <h3 id="mapping-edit-heading">
              {draft.originalNote === null ? 'New assignment' : `Edit note ${draft.originalNote}`}
            </h3>
            <div className="mapping-controls">
              <label>
                MIDI note
                <input
                  key={draft.originalNote ?? 'new'}
                  autoFocus
                  type="number"
                  min={0}
                  max={127}
                  step={1}
                  value={draft.note}
                  onChange={(event) => {
                    setDraft({ ...draft, note: event.target.value })
                    setEditError('')
                  }}
                  aria-describedby={assigned ? 'mapping-note-assignment' : undefined}
                />
              </label>
              <label>
                Instrument
                <select
                  value={draft.instrument}
                  onChange={(event) => {
                    const instrument = event.target.value
                    setDraft({ ...draft, instrument, articulation: getArticulations(instrument)[0] ?? null })
                    setEditError('')
                  }}
                >
                  {MAPPING_INSTRUMENTS.map((instrument) => (
                    <option key={instrument} value={instrument}>{instrument}</option>
                  ))}
                </select>
              </label>
              <label>
                Articulation
                <select
                  value={draft.articulation ?? ''}
                  onChange={(event) => {
                    setDraft({ ...draft, articulation: event.target.value || null })
                    setEditError('')
                  }}
                >
                  {getArticulations(draft.instrument).map((articulation) => (
                    <option key={articulation ?? 'none'} value={articulation ?? ''}>
                      {articulation ?? 'None'}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {assigned && (
              <p id="mapping-note-assignment" className="mapping-note">
                Note {note} is assigned to {describeAssignment(assigned)}.
              </p>
            )}
            {editError && <p className="error" role="alert">{editError}</p>}
            <div className="mapping-actions">
              <button type="submit" className="mapping-save">Save Assignment</button>
              <button type="button" onClick={() => setDraft(null)}>Cancel</button>
            </div>
          </form>
        )}

        <div className="event-table mapping-table" role="region" aria-label="Drum assignments" tabIndex={0}>
          <table>
            <caption className="visually-hidden">Assignments for {activeProfile.name}</caption>
            <thead>
              <tr>
                <th scope="col">MIDI note</th>
                <th scope="col">Instrument</th>
                <th scope="col">Articulation</th>
                {editable && <th scope="col">Action</th>}
              </tr>
            </thead>
            <tbody>
              {activeProfile.entries.length === 0 && (
                <tr><td colSpan={editable ? 4 : 3}>This profile has no assignments.</td></tr>
              )}
              {activeProfile.entries.map((entry) => (
                <tr key={entry.note}>
                  <th scope="row">{entry.note}</th>
                  <td>{entry.instrument}</td>
                  <td>{entry.articulation ?? '—'}</td>
                  {editable && (
                    <td>
                      <button type="button" aria-label={`Edit note ${entry.note}`} onClick={() => startEdit(entry)}>
                        Edit
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </details>
  )
})
