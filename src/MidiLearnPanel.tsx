import { useState } from 'react'
import { MappingTargetFields } from './MappingTargetFields'
import { DEFAULT_MAPPING_PROFILE } from './midi/mappingProfiles'
import type { MappingEntry, MappingProfile } from './midi/mappingProfiles'
import { reviewMidiLearnAssignment } from './midi/midiLearn'
import type { CapturedMidiLearn, MidiLearnState } from './midi/midiLearn'
import type { DrumNoteMapping } from './midi/midiTypes'

export type MidiLearnControls = {
  state: MidiLearnState
  ready: boolean
  onStart: (target: DrumNoteMapping) => void
  onConfirm: (capture: CapturedMidiLearn, conflict?: MappingEntry) => void
  onRetry: () => void
  onCancel: () => void
}

type MidiLearnPanelProps = MidiLearnControls & { profile: MappingProfile }

export function MidiLearnPanel({ profile, state, ready, onStart, onConfirm, onRetry, onCancel }: MidiLearnPanelProps) {
  const [target, setTarget] = useState<DrumNoteMapping>({ instrument: 'Kick', articulation: null })
  const editable = profile.id !== DEFAULT_MAPPING_PROFILE.id
  const inSession = state.type === 'listening' || state.type === 'captured'
  const review = state.type === 'captured' ? reviewMidiLearnAssignment(profile, state) : null
  const conflict = review?.type === 'conflict' ? review.assignment : undefined

  return (
    <section className="mapping-edit performance-card midi-learn" aria-labelledby="midi-learn-heading">
      <h3 id="midi-learn-heading">MIDI Learn</h3>
      {!editable ? (
        <p>Use Copy to New Profile above to learn assignments in an editable profile.</p>
      ) : (
        <>
          <div className="mapping-controls">
            <MappingTargetFields target={inSession ? state.target : target} onChange={setTarget} disabled={inSession} />
            {!inSession && (
              <button type="button" className="mapping-save" disabled={!ready} onClick={() => onStart(target)}>
                Learn
              </button>
            )}
          </div>
          <div role="status">
            {state.type === 'idle' && !ready && <p>Connect and select a MIDI input to learn a pad.</p>}
            {state.type === 'listening' && <p>Listening. Strike the pad you want to assign.</p>}
            {state.type === 'captured' && <p>Pad captured. Review the note before confirming.</p>}
          </div>
          {state.type === 'error' && <p className="error" role="alert">{state.message}</p>}
          {state.type === 'captured' && (
            <>
              <dl className="midi-learn-reading">
                <div><dt>Captured MIDI note</dt><dd>{state.note.note}</dd></div>
                <div><dt>Channel</dt><dd>{state.note.channel}</dd></div>
                <div><dt>Velocity</dt><dd>{state.note.velocity}</dd></div>
              </dl>
              {review?.type === 'invalid' && <p className="error" role="alert">{review.message}</p>}
              {conflict && (
                <p className="mapping-note" id="midi-learn-conflict">
                  Note {conflict.note} is already assigned to {conflict.instrument}
                  {conflict.articulation ? ` · ${conflict.articulation}` : ''} in this profile.
                </p>
              )}
              <p>Assignments apply across MIDI channels in this profile.</p>
            </>
          )}
          {inSession && (
            <div className="mapping-actions">
              {state.type === 'captured' && (
                <>
                  <button
                    type="button"
                    className="mapping-save"
                    disabled={!ready || review?.type === 'invalid'}
                    aria-describedby={conflict ? 'midi-learn-conflict' : undefined}
                    onClick={() => onConfirm(state, conflict)}
                  >
                    {conflict ? 'Confirm Replacement' : 'Confirm Assignment'}
                  </button>
                  <button type="button" onClick={onRetry} disabled={!ready}>Retry</button>
                </>
              )}
              <button type="button" onClick={onCancel}>Cancel</button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
