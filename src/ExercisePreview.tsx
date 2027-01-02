import { fullRange, type LoopConfig } from './exercises/loop'
import { loadSettings } from './audio/metronomeSettings'
import { isCountInBars } from './audio/rhythm'
import type { MidiSource } from './practice/session'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { isValidBpm, MAX_BPM, MIN_BPM } from './audio/tempo'
import type { Exercise } from './exercises/types'
import type { PracticeController } from './practice/controller'
import './ExercisePreview.css'

type Props = {
  controller: PracticeController
  exercise: Exercise
  source?: MidiSource
  practice: boolean
  setPractice(value: boolean): void
  loop: LoopConfig
  setLoop(value: LoopConfig): void
}

const labels = {
  idle: 'Idle', starting: 'Starting…', countIn: 'Count-in', playing: 'Playing',
  paused: 'Paused', completed: 'Completed', error: 'Unavailable',
}

export function ExercisePreview({
  controller, exercise, practice, setPractice, loop, setLoop, source = { device: null, profile: null },
}: Props) {
  const { preview, subscribe, getTransport } = controller
  const { owner, status } = useSyncExternalStore(subscribe, getTransport, getTransport)
  const previewState = useSyncExternalStore(subscribe, preview.getState, preview.getState)
  const session = useSyncExternalStore(subscribe, controller.getSession, controller.getSession)
  const iteration = useSyncExternalStore(subscribe,
    () => practice ? controller.exercisePosition()?.iteration ?? 1 : preview.iteration(), () => 1)
  const [demo, setDemo] = useState(true)
  const [countInBars, setCountIn] = useState(() => loadSettings().countInBars)
  const [partial, setPartial] = useState(false)
  const [tempos, setTempos] = useState<Record<string, string>>({})
  const [volume, setVolume] = useState(60)
  const [withClick, setWithClick] = useState(false)
  const tempo = tempos[exercise.id] ?? String(exercise.recommendedBpm)
  const bpm = Number(tempo)
  const valid = isValidBpm(bpm)
  const training = practice && owner === 'practice' && session.phase !== 'idle' &&
    session.config.exercise?.id === exercise.id
  const active = owner === 'preview' || training
  const blocked = owner !== null && !active
  const summary = practice && session.phase === 'completed'
  const sameExercise = summary && session.config.exercise?.id === exercise.id
  const phase = !practice ? previewState.phase : training
    ? status === 'starting' ? 'starting' : session.phase === 'running' ? 'playing' : session.phase
    : sameExercise ? 'completed' : 'idle'
  const action = phase === 'playing' ? 'Pause' : phase === 'paused' ? 'Resume' : practice ? 'Start' : 'Play'
  const measures = Array.from({ length: Math.min(exercise.measureCount, 4096) }, (_, i) => i + 1)

  useEffect(() => preview.stop, [exercise.id, preview])

  function togglePlayback() {
    if (practice) {
      if (phase === 'playing') controller.pause()
      else if (phase === 'paused') void controller.resumeExercise()
      else void controller.startExercise(exercise, { bpm, loop, demo, withClick, volume: volume / 100, countInBars }, source)
    } else if (phase === 'playing') preview.pause()
    else if (phase === 'paused') void preview.resume()
    else void preview.play(exercise, { bpm, volume: volume / 100, withClick, loop })
  }

  return (
    <section id="exercise-preview" aria-label="Exercise preview">
      <div className="exercise-settings">
        <div role="group" aria-label="Exercise mode" className="player-mode">
          {['Preview', 'Practice'].map((label, i) => (
            <button key={label} type="button" aria-pressed={practice === Boolean(i)} disabled={active}
              onClick={() => { preview.stop(); setPractice(Boolean(i)) }}>{label}</button>
          ))}
        </div>
        <label><input type="checkbox" checked={loop.enabled} disabled={active}
          onChange={event => setLoop({ ...loop, enabled: event.target.checked })} /> Loop</label>
        {loop.enabled && <>
          <select aria-label="Loop range" value={partial ? 'range' : 'all'} disabled={active}
            onChange={event => {
              setPartial(event.target.value === 'range')
              setLoop(fullRange(exercise, true))
            }}>
            <option value="all">Entire exercise</option>
            <option value="range">Selected measures</option>
          </select>
          {partial && <>
            <label>Start measure
              <select value={loop.start} disabled={active} onChange={event => {
                const start = Number(event.target.value)
                setLoop({ ...loop, start, end: Math.max(loop.end, start) })
              }}>{measures.map(n => <option key={n}>{n}</option>)}</select>
            </label>
            <label>End measure
              <select value={loop.end} disabled={active} onChange={event =>
                setLoop({ ...loop, end: Number(event.target.value) })}>
                {measures.filter(n => n >= loop.start).map(n => <option key={n}>{n}</option>)}
              </select>
            </label>
          </>}
          <strong>Loop {active ? iteration : 1}</strong>
        </>}
        {practice && <>
          <label>Count-in
            <select disabled={active} value={countInBars} onChange={event => {
              const n = Number(event.target.value)
              if (isCountInBars(n)) setCountIn(n)
            }}>
              <option value="0">Off</option><option value="1">1 bar</option><option value="2">2 bars</option>
            </select>
          </label>
          <label><input type="checkbox" checked={demo} disabled={active}
            onChange={event => setDemo(event.target.checked)} /> Demo drums</label>
        </>}
      </div>
      <div className="preview-controls">
        <div className="preview-actions">
          <button
            type="button" disabled={summary || blocked || !valid || phase === 'starting' || phase === 'countIn'}
            onClick={(event) => { if (event.detail <= 1) togglePlayback() }}
            onKeyDown={(event) => { if (event.repeat && event.key === 'Enter') event.preventDefault() }}
          >
            <svg aria-hidden="true" viewBox="0 0 16 16">
              <path d={phase === 'playing' ? 'M2 2h4v12H2zM10 2h4v12h-4z' : 'M3 1.5v13L14 8z'} />
            </svg>
            {action}
          </button>
          <button type="button" disabled={phase === 'idle' || summary} onClick={training ? controller.finish : preview.stop}>
            <svg aria-hidden="true" viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12" rx="1" /></svg>
            {training ? phase === 'countIn' ? 'Cancel' : 'Finish' : 'Stop'}
          </button>
          <span role="status" data-phase={phase}>{labels[phase]}</span>
        </div>
        <label className="preview-tempo">
          {practice ? 'Practice' : 'Preview'} BPM
          <input
            type="number" min={MIN_BPM} max={MAX_BPM} step="any" value={tempo} disabled={active}
            aria-invalid={!valid} aria-describedby={valid ? undefined : 'preview-tempo-error'}
            onChange={(event) => setTempos({ ...tempos, [exercise.id]: event.currentTarget.value })}
          />
        </label>
        <label className="preview-volume">
          Demo volume
          <input
            type="range" disabled={practice && (!demo || training)} min="0" max="100" value={volume} aria-valuetext={`${volume}%`}
            onChange={(event) => {
              const next = event.currentTarget.valueAsNumber
              setVolume(next)
              preview.setVolume(next / 100)
            }}
          />
          <span aria-hidden="true">{volume}%</span>
        </label>
        <label className="preview-click">
          <input
            type="checkbox" checked={withClick} disabled={active}
            onChange={(event) => setWithClick(event.currentTarget.checked)}
          />
          Play with Metronome
        </label>
      </div>
      {!valid && <p className="error" id="preview-tempo-error">Enter {MIN_BPM} to {MAX_BPM} BPM.</p>}
      {owner === 'standalone' && <p>Stop the metronome to preview this exercise.</p>}
      {summary && <p>
        {!sameExercise && 'Start a new session to practice this exercise. '}
        <a href="#practice">View session summary</a> · <button type="button" onClick={controller.newSession}>New Session</button>
      </p>}
      {owner === 'practice' && !training && <p>Finish practice to preview this exercise.</p>}
      {phase === 'error' && <p role="alert" className="error">Unable to start preview. Check browser audio and retry.</p>}
      {(training ? status === 'error' : previewState.interrupted) && <p role="alert">Audio interrupted. Select Resume to continue from this position.</p>}
    </section>
  )
}
