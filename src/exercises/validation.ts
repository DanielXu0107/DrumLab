import { isMeter } from '../audio/meter'
import { isValidBpm, MAX_BPM, MIN_BPM } from '../audio/tempo'
import { isRecord } from '../midi/mappingProfileValidation'
import { isSupportedMapping, MAPPING_INSTRUMENTS } from '../midi/mappingProfiles'
import { exerciseDurationTicks } from './timing'
import { DIFFICULTIES, EXERCISE_VERSION, TICKS_PER_QUARTER, type Exercise } from './types'

export type ValidationError = Readonly<{ path: string; message: string }>

export type ValidationResult<T> =
  | { type: 'valid'; data: T; errors: readonly [] }
  | { type: 'invalid'; errors: readonly ValidationError[] }

const exerciseFields = new Set([
  'version', 'id', 'title', 'description', 'difficulty', 'meter', 'recommendedBpm',
  'minBpm', 'maxBpm', 'measureCount', 'ticksPerQuarter', 'events', 'tags',
])
const eventFields = new Set(['id', 'startTick', 'instrument', 'articulation', 'durationTicks', 'velocity'])

function checkFields(record: Record<string, unknown>, allowed: Set<string>, prefix: string, errors: ValidationError[]) {
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) errors.push({ path: prefix + key, message: 'Unsupported field in exercise version 1.' })
  }
}

function hasText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isId(value: unknown): value is string {
  return hasText(value) && value === value.trim()
}

function isWhole(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

function isTempo(value: unknown): value is number {
  return typeof value === 'number' && isValidBpm(value)
}

function checkTempo(value: Record<string, unknown>, errors: ValidationError[]) {
  for (const field of ['recommendedBpm', 'minBpm', 'maxBpm']) {
    if (field !== 'recommendedBpm' && value[field] === undefined) continue
    if (!isTempo(value[field])) {
      errors.push({ path: field, message: `Choose a tempo from ${MIN_BPM} to ${MAX_BPM} BPM.` })
    }
  }
  const { minBpm, maxBpm, recommendedBpm } = value
  if (isTempo(minBpm) && isTempo(maxBpm) && minBpm > maxBpm) {
    errors.push({ path: 'maxBpm', message: 'Maximum BPM must be at least the minimum BPM.' })
  } else if (isTempo(recommendedBpm) && (
    (isTempo(minBpm) && recommendedBpm < minBpm) || (isTempo(maxBpm) && recommendedBpm > maxBpm)
  )) {
    errors.push({ path: 'recommendedBpm', message: 'Recommended BPM must be inside the practice range.' })
  }
}

function checkEvents(events: unknown, length: number | undefined, errors: ValidationError[]) {
  if (!Array.isArray(events) || events.length === 0) {
    errors.push({ path: 'events', message: 'Provide an array with at least one drum event.' })
    return
  }

  const ids = new Set<string>()
  const attacks = new Set<string>()
  for (const [index, event] of events.entries()) {
    const path = `events[${index}]`
    if (!isRecord(event)) {
      errors.push({ path, message: 'Expected a drum event object.' })
      continue
    }
    checkFields(event, eventFields, path + '.', errors)
    const { id, instrument, articulation, startTick, durationTicks, velocity } = event
    if (!isId(id)) {
      errors.push({ path: path + '.id', message: 'Provide an event ID without surrounding whitespace.' })
    } else if (ids.has(id)) {
      errors.push({ path: path + '.id', message: `Duplicate event ID "${id}".` })
    } else {
      ids.add(id)
    }

    const validStart = isWhole(startTick) && startTick >= 0 && (length === undefined || startTick < length)
    if (!validStart) {
      errors.push({ path: path + '.startTick', message: 'Use a whole tick from zero up to the last tick of the exercise.' })
    }
    if (durationTicks !== undefined) {
      if (!isWhole(durationTicks) || durationTicks <= 0) {
        errors.push({ path: path + '.durationTicks', message: 'Duration must be a positive whole number of ticks.' })
      } else if (validStart && length !== undefined && durationTicks > length - startTick) {
        errors.push({ path: path + '.durationTicks', message: 'This note extends beyond the end of the exercise.' })
      }
    }
    if (velocity !== undefined && (!isWhole(velocity) || velocity < 1 || velocity > 127)) {
      errors.push({ path: path + '.velocity', message: 'Demonstration velocity must be an integer from 1 to 127.' })
    }

    if (typeof instrument !== 'string' || !MAPPING_INSTRUMENTS.includes(instrument)) {
      errors.push({ path: path + '.instrument', message: 'Choose a supported drum instrument.' })
    } else if (!isSupportedMapping(instrument, articulation)) {
      errors.push({ path: path + '.articulation', message: `Unsupported articulation for ${instrument}.` })
    } else if (validStart) {
      // A single voice cannot have two attacks or competing articulations on one tick.
      const key = `${startTick}:${instrument}`
      if (attacks.has(key)) {
        errors.push({ path: path + '.instrument', message: `${instrument} already has a hit at tick ${startTick}.` })
      }
      attacks.add(key)
    }
  }
}

function isExercise(value: unknown, errors: ValidationError[]): value is Exercise {
  if (!isRecord(value)) {
    errors.push({ path: '$', message: 'Expected an exercise object.' })
    return false
  }
  if (value.version !== EXERCISE_VERSION) {
    errors.push({ path: 'version', message: `Expected exercise schema version ${EXERCISE_VERSION}.` })
    return false
  }
  checkFields(value, exerciseFields, '', errors)
  if (!isId(value.id)) errors.push({ path: 'id', message: 'Provide an exercise ID without surrounding whitespace.' })
  for (const field of ['title', 'description']) {
    if (!hasText(value[field])) errors.push({ path: field, message: 'Expected non-empty text.' })
  }
  if (!DIFFICULTIES.some((level) => level === value.difficulty)) {
    errors.push({ path: 'difficulty', message: `Choose a difficulty from ${DIFFICULTIES.join(', ')}.` })
  }
  if (value.tags !== undefined) {
    if (!Array.isArray(value.tags)) {
      errors.push({ path: 'tags', message: 'Expected an array of educational tags.' })
    } else {
      for (const [index, tag] of value.tags.entries()) {
        if (!hasText(tag)) errors.push({ path: `tags[${index}]`, message: 'Expected a non-empty tag.' })
      }
    }
  }
  checkTempo(value, errors)
  if (value.ticksPerQuarter !== TICKS_PER_QUARTER) {
    errors.push({ path: 'ticksPerQuarter', message: `Use ${TICKS_PER_QUARTER} ticks per quarter note.` })
  }

  const { meter, measureCount } = value
  let length: number | undefined
  if (!isMeter(meter)) errors.push({ path: 'meter', message: 'Choose a supported time signature.' })
  if (!isWhole(measureCount) || measureCount <= 0) {
    errors.push({ path: 'measureCount', message: 'Measure count must be a positive integer.' })
  } else if (isMeter(meter)) {
    const ticks = exerciseDurationTicks({ meter, measureCount })
    if (Number.isSafeInteger(ticks)) length = ticks
    else errors.push({ path: 'measureCount', message: 'Exercise length exceeds the safe integer tick range.' })
  }
  checkEvents(value.events, length, errors)
  return errors.length === 0
}

export function validateExercise(value: unknown): ValidationResult<Exercise> {
  const errors: ValidationError[] = []
  return isExercise(value, errors) ? { type: 'valid', data: value, errors: [] } : { type: 'invalid', errors }
}

// Exercise IDs are unique within a library. Event IDs are local to their exercise.
export function validateExerciseLibrary(value: unknown): ValidationResult<readonly Exercise[]> {
  if (!Array.isArray(value) || value.length === 0) {
    return { type: 'invalid', errors: [{ path: 'exercises', message: 'Expected a non-empty exercise array.' }] }
  }
  const errors: ValidationError[] = []
  const exercises: Exercise[] = []
  const ids = new Set<string>()
  for (const [index, candidate] of value.entries()) {
    const path = `exercises[${index}]`
    if (isRecord(candidate) && isId(candidate.id)) {
      if (ids.has(candidate.id)) errors.push({ path: path + '.id', message: `Duplicate exercise ID "${candidate.id}".` })
      ids.add(candidate.id)
    }
    const result = validateExercise(candidate)
    if (result.type === 'valid') exercises.push(result.data)
    for (const issue of result.errors) {
      errors.push({ ...issue, path: issue.path === '$' ? path : `${path}.${issue.path}` })
    }
  }
  return errors.length ? { type: 'invalid', errors } : { type: 'valid', data: exercises, errors: [] }
}
