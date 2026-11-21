import { useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import {
  confirmMappingProfileImport,
  mappingProfileFilename,
  previewMappingProfileImport,
  readMappingProfileFile,
  serializeMappingProfile,
} from './midi/mappingProfileFiles'
import type { MappingProfile, MappingProfileData, MappingProfiles } from './midi/mappingProfiles'
import type { MappingProfileWriter } from './midi/mappingStorage'

type ImportState =
  | { type: 'idle' }
  | { type: 'reading' }
  | { type: 'preview'; data: MappingProfileData; saveError?: string }
  | { type: 'invalid'; message: string }
  | { type: 'imported'; name: string }

type MappingProfileTransferProps = {
  profile: MappingProfile
  profiles: MappingProfiles
  save: MappingProfileWriter
  onImported: (profiles: MappingProfiles) => void
}

export function MappingProfileTransfer({ profile, profiles, save, onImported }: MappingProfileTransferProps) {
  const [importState, setImportState] = useState<ImportState>({ type: 'idle' })
  const [exportError, setExportError] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const readId = useRef(0)

  const preview = importState.type === 'preview' ? previewMappingProfileImport(importState.data, profiles) : null

  function exportProfile() {
    setExportError('')
    try {
      const link = document.createElement('a')
      const file = new Blob([serializeMappingProfile(profile)], { type: 'application/json' })
      const url = URL.createObjectURL(file)
      try {
        link.href = url
        link.download = mappingProfileFilename(profile.name)
        link.hidden = true
        document.body.append(link)
        link.click()
      } finally {
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 0)
      }
    } catch {
      setExportError('Could not download the mapping profile. Try exporting again.')
    }
  }

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    const id = ++readId.current
    setImportState({ type: 'reading' })
    const result = await readMappingProfileFile(file)
    if (id !== readId.current) return

    setImportState(result.type === 'valid' ? { type: 'preview', data: result.data } : result)
  }

  function cancelImport() {
    readId.current += 1
    setImportState({ type: 'idle' })
  }

  function confirmImport() {
    if (importState.type !== 'preview') return

    const result = confirmMappingProfileImport(importState.data, profiles, save)
    if (result.type === 'error') {
      setImportState({ ...importState, saveError: result.message })
      return
    }
    onImported(result.profiles)
    setImportState({ type: 'imported', name: result.profile.name })
  }

  return (
    <div className="profile-transfer">
      <div className="mapping-actions">
        <button type="button" onClick={() => fileInput.current?.click()}>Import Profile</button>
        <button type="button" onClick={exportProfile}>Export Profile</button>
        <input type="file" ref={fileInput} accept=".json,application/json" onChange={chooseFile} hidden />
      </div>
      {exportError && <p className="error" role="alert">{exportError}</p>}
      {importState.type === 'reading' && (
        <>
          <p role="status">Reading the mapping profile…</p>
          <div className="mapping-actions">
            <button type="button" onClick={cancelImport}>Cancel Import</button>
          </div>
        </>
      )}
      {importState.type === 'invalid' && <p className="error" role="alert">{importState.message}</p>}
      {importState.type === 'imported' && (
        <p role="status">Imported “{importState.name}”. Select it from Active profile to use it.</p>
      )}
      {importState.type === 'preview' && preview && (
        <section className="mapping-edit performance-card" aria-labelledby="profile-import-heading">
          <h3 id="profile-import-heading">Import Preview</h3>
          <dl className="profile-import-details">
            <div><dt>Profile name</dt><dd>{importState.data.name}</dd></div>
            <div><dt>Schema version</dt><dd>{importState.data.version}</dd></div>
            <div><dt>Mapping entries</dt><dd>{importState.data.entries.length}</dd></div>
          </dl>
          {preview.nameConflict ? (
            <p className="mapping-note">A profile already has this name. This file will be imported as “{preview.importName}”.</p>
          ) : (
            <p>No existing profile has this name.</p>
          )}
          {importState.saveError && <p className="error" role="alert">{importState.saveError}</p>}
          <div className="mapping-actions">
            <button type="button" className="mapping-save" onClick={confirmImport}>Confirm Import</button>
            <button type="button" onClick={cancelImport}>Cancel Import</button>
          </div>
        </section>
      )}
    </div>
  )
}
