import { getArticulations, MAPPING_INSTRUMENTS } from './midi/mappingProfiles'
import type { DrumNoteMapping } from './midi/midiTypes'

type MappingTargetFieldsProps = {
  target: DrumNoteMapping
  onChange: (target: DrumNoteMapping) => void
  disabled?: boolean
}

export function MappingTargetFields({ target, onChange, disabled }: MappingTargetFieldsProps) {
  return (
    <>
      <label>
        Instrument
        <select
          disabled={disabled}
          value={target.instrument}
          onChange={(event) => {
            const instrument = event.target.value
            onChange({ instrument, articulation: getArticulations(instrument)[0] ?? null })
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
          disabled={disabled}
          value={target.articulation ?? ''}
          onChange={(event) => onChange({ ...target, articulation: event.target.value || null })}
        >
          {getArticulations(target.instrument).map((articulation) => (
            <option key={articulation ?? 'none'} value={articulation ?? ''}>
              {articulation ?? 'None'}
            </option>
          ))}
        </select>
      </label>
    </>
  )
}
