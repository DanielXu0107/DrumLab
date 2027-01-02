import type { Subdivision } from '../audio/rhythm'
import type { DrumNoteMapping } from '../midi/midiTypes'
import { eventPosition, exerciseDurationTicks, ticksForSubdivision, ticksPerBeat, ticksPerMeasure } from './timing'
import type { Exercise, ExerciseEvent } from './types'
import { validateExercise } from './validation'

export type GridStep = Readonly<{
  tick: number
  measure: number
  localTick: number
  beat: number
  label: string
  group: number
  startsGroup: boolean
}>

export type GridRow = DrumNoteMapping & Readonly<{
  key: string
  hits: ReadonlyMap<number, ExerciseEvent>
}>

export type StepGridModel = Readonly<{
  subdivision: Subdivision
  stepTicks: number
  stepsPerMeasure: number
  steps: readonly GridStep[]
  rows: readonly GridRow[]
}>

type GridResult =
  | { type: 'ready'; grid: StepGridModel }
  | { type: 'invalid' | 'unsupported'; message: string }

const instruments = ['Hi-Hat', 'Ride', 'Crash 1', 'Crash 2', 'Snare', 'Tom 1', 'Tom 2', 'Tom 3', 'Kick']
const resolutions: readonly Subdivision[] = ['1/4', '1/8', '1/16']
// A valid but very long, sparse exercise can otherwise allocate millions of table cells.
const MAX_GRID_STEPS = 4096

function rowsFor(events: readonly ExerciseEvent[]): GridRow[] {
  const rows = new Map<string, GridRow & { hits: Map<number, ExerciseEvent> }>()
  for (const event of events.toSorted((a, b) => a.startTick - b.startTick)) {
    const { instrument, articulation } = event
    const key = `${instrument}/${articulation ?? ''}`
    let row = rows.get(key)
    if (!row) {
      row = { key, instrument, articulation, hits: new Map() }
      rows.set(key, row)
    }
    row.hits.set(event.startTick, event)
  }
  return [...rows.values()].sort((a, b) =>
    instruments.indexOf(a.instrument) - instruments.indexOf(b.instrument) || a.key.localeCompare(b.key, 'en'),
  )
}

function fits(event: ExerciseEvent, ticks: number) {
  return event.startTick % ticks === 0 &&
    (event.durationTicks === undefined || event.durationTicks % ticks === 0)
}

function stepsFor(exercise: Exercise, stepTicks: number): GridStep[] {
  const { meter } = exercise
  const measureTicks = ticksPerMeasure(meter)
  const beatTicks = ticksPerBeat(meter)
  const groupTicks = meter === '6/8' ? beatTicks * 3 : beatTicks
  const counts = beatTicks / stepTicks === 4 ? ['', 'e', '&', 'a'] : ['', '&']

  return Array.from({ length: exerciseDurationTicks(exercise) / stepTicks }, (_, index) => {
    const tick = index * stepTicks
    const localTick = tick % measureTicks
    const { measure, beat, tickInBeat } = eventPosition({ startTick: tick }, meter)
    return {
      tick, measure, localTick, beat,
      label: tickInBeat === 0 ? String(beat) : counts[tickInBeat / stepTicks],
      group: Math.floor(localTick / groupTicks) + 1,
      startsGroup: localTick % groupTicks === 0,
    }
  })
}

export function buildStepGrid(value: unknown): GridResult {
  const result = validateExercise(value)
  if (result.type === 'invalid') {
    const { path, message } = result.errors[0]
    return { type: 'invalid', message: `${path} — ${message}` }
  }

  const exercise = result.data
  const beatTicks = ticksPerBeat(exercise.meter)
  // Keep at least one column per displayed beat, including all six positions in 6/8.
  const subdivision = resolutions.find((resolution) => {
    const ticks = ticksForSubdivision(resolution)
    return ticks <= beatTicks && exercise.events.every((event) => fits(event, ticks))
  })
  if (!subdivision) {
    return { type: 'unsupported', message: 'This pattern has positions or durations that do not fit a sixteenth-note grid.' }
  }

  const stepTicks = ticksForSubdivision(subdivision)
  if (exerciseDurationTicks(exercise) / stepTicks > MAX_GRID_STEPS) {
    return { type: 'unsupported', message: `This pattern exceeds the ${MAX_GRID_STEPS}-step display limit.` }
  }
  return {
    type: 'ready',
    grid: {
      subdivision, stepTicks,
      stepsPerMeasure: ticksPerMeasure(exercise.meter) / stepTicks,
      steps: stepsFor(exercise, stepTicks),
      rows: rowsFor(exercise.events),
    },
  }
}
