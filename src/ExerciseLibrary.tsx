import { fullRange, type LoopConfig } from './exercises/loop'
import type { MidiSource } from './practice/session'
import { memo, useId, useMemo, useState, useSyncExternalStore } from 'react'
import { EXERCISE_LIBRARY } from './exercises/exerciseLibrary'
import type { Exercise } from './exercises/types'
import { validateExerciseLibrary } from './exercises/validation'
import type { PracticeController } from './practice/controller'
import { ExercisePreview } from './ExercisePreview'
import { StandardNotation } from './StandardNotation'
import { StepGrid } from './StepGrid'
import './ExerciseLibrary.css'

const noSubscription = () => () => {}

type ExerciseLibraryProps = {
  source?: MidiSource
  controller?: PracticeController
  exercises?: readonly Exercise[]
  initialExerciseId?: string
}

function ExerciseDetails({ exercise }: { exercise: Exercise }) {
  return (
    <div className="exercise-details">
      <p>{exercise.description}</p>
      {!!exercise.tags?.length && (
        <ul aria-label="Exercise tags">
          {[...new Set(exercise.tags)].map((tag) => <li key={tag}>{tag}</li>)}
        </ul>
      )}
    </div>
  )
}

export const ExerciseLibrary = memo(function ExerciseLibrary({
  exercises = EXERCISE_LIBRARY, initialExerciseId, controller, source,
}: ExerciseLibraryProps) {
  const preference = 'drumlab:exercise-view:v1'
  const [notation, setNotation] = useState(() => {
    try { return window.localStorage.getItem(preference) === 'notation' } catch { return false }
  })
  const View = notation ? StandardNotation : StepGrid
  const name = useId()
  const [practice, setPractice] = useState(false)
  const [selection, setSelection] = useState<LoopConfig>()
  const locked = useSyncExternalStore(controller?.subscribe ?? noSubscription,
    () => controller?.getTransport().owner === 'practice', () => false)
  const library = useMemo(() => validateExerciseLibrary(exercises), [exercises])
  const [selectedId, setSelectedId] = useState(initialExerciseId)
  if (library.type === 'invalid') {
    const { path, message } = library.errors[0]
    return (
      <section className="panel">
        <h2>Exercise Library</h2>
        <p className="error" role="alert">{path} — {message}</p>
      </section>
    )
  }

  const selected = library.data.find(({ id }) => id === selectedId) ?? library.data[0]
  const loop = selection ?? fullRange(selected)
  return (
    <details className="panel exercise-library" open>
      <summary>
        <h2>Exercise Library</h2>
        <span>{exercises.length} {exercises.length === 1 ? 'exercise' : 'exercises'}</span>
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
          <path d="m4 7 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </summary>

      <fieldset className="exercise-options" disabled={locked}>
        <legend className="visually-hidden">Select an exercise</legend>
        {library.data.map((exercise) => (
          <label key={exercise.id}>
            <input
              className="visually-hidden"
              type="radio"
              name={name}
              value={exercise.id}
              checked={exercise.id === selected.id}
              onChange={() => {
                controller?.preview.stop()
                setSelection(undefined)
                setSelectedId(exercise.id)
              }}
            />
            <span className="exercise-option">
              <strong>{exercise.title}</strong>
              <span className="exercise-meta">
                <span>{exercise.difficulty}</span>
                <span>{exercise.meter}</span>
                <span><span className="visually-hidden">Recommended </span>{exercise.recommendedBpm} BPM</span>
              </span>
            </span>
          </label>
        ))}
      </fieldset>

      <ExerciseDetails exercise={selected} />
      {controller && (
        <ExercisePreview controller={controller} exercise={selected} source={source}
          practice={practice} setPractice={setPractice} loop={loop} setLoop={setSelection} />
      )}
      <div className="exercise-view" role="group" aria-label="Exercise view">
        {['Step Grid', 'Standard Notation'].map((label, index) =>
          <button type="button" key={label} aria-pressed={notation === Boolean(index)}
            onClick={() => {
              setNotation(Boolean(index))
              try { window.localStorage.setItem(preference, index ? 'notation' : 'grid') } catch { /* Optional preference. */ }
            }}>{label}</button>)}
      </div>
      <View key={selected.id} exercise={selected} controller={controller} loop={loop} practice={practice} />
    </details>
  )
})
