import { METERS, type Meter } from '../audio/meter'
import { beatInterval } from '../audio/tempo'
import { TICKS_PER_CLICK, ticksPerBar, type Subdivision } from '../audio/rhythm'
import { TICKS_PER_QUARTER, type Exercise, type ExerciseEvent } from './types'

// The metronome grid counts sixteenths. Exercise positions use 480 PPQ.
const TICKS_PER_SIXTEENTH = TICKS_PER_QUARTER / TICKS_PER_CLICK['1/4']

export function ticksForSubdivision(subdivision: Subdivision) {
  return TICKS_PER_CLICK[subdivision] * TICKS_PER_SIXTEENTH
}

// "Beat" here is a displayed meter position, so 6/8 has six eighths at quarter-note BPM.
export function ticksPerBeat(meter: Meter) {
  return METERS[meter].ticksPerPosition * TICKS_PER_SIXTEENTH
}

export function ticksPerMeasure(meter: Meter) {
  return ticksPerBar(meter) * TICKS_PER_SIXTEENTH
}

function checkTick(tick: number) {
  if (!Number.isSafeInteger(tick) || tick < 0) throw new RangeError('Expected a non-negative whole tick.')
}

export function ticksToSeconds(ticks: number, bpm: number) {
  checkTick(ticks)
  return ticks / TICKS_PER_QUARTER * beatInterval(bpm)
}

// Round once at the boundary between continuous time and discrete positions.
export function secondsToTicks(seconds: number, bpm: number) {
  if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError('Expected non-negative finite seconds.')
  const ticks = Math.round(seconds / beatInterval(bpm) * TICKS_PER_QUARTER)
  checkTick(ticks)
  return ticks
}

export function exerciseDurationTicks({ meter, measureCount }: Pick<Exercise, 'meter' | 'measureCount'>) {
  return measureCount * ticksPerMeasure(meter)
}

export function exerciseDurationSeconds(exercise: Exercise, bpm = exercise.recommendedBpm) {
  return ticksToSeconds(exerciseDurationTicks(exercise), bpm)
}

// Musical measure and beat numbers start at one. The offset inside a beat starts at zero.
export function eventPosition({ startTick }: Pick<ExerciseEvent, 'startTick'>, meter: Meter) {
  checkTick(startTick)
  const measureLength = ticksPerMeasure(meter)
  const beatLength = ticksPerBeat(meter)
  const tickInMeasure = startTick % measureLength
  return {
    measure: Math.floor(startTick / measureLength) + 1,
    beat: Math.floor(tickInMeasure / beatLength) + 1,
    tickInBeat: tickInMeasure % beatLength,
  }
}

// Select attacks in [startTick, endTick) so adjacent ranges never share a downbeat.
export function eventsInRange(exercise: Exercise, startTick: number, endTick: number) {
  checkTick(startTick)
  checkTick(endTick)
  if (endTick < startTick || endTick > exerciseDurationTicks(exercise)) {
    throw new RangeError('Expected an ordered tick range inside the exercise.')
  }
  return exercise.events.filter((event) => event.startTick >= startTick && event.startTick < endTick)
}

export function eventsInMeasure(exercise: Exercise, measure: number) {
  if (!Number.isSafeInteger(measure) || measure < 1 || measure > exercise.measureCount) {
    throw new RangeError('Expected a measure number starting at 1 within the exercise.')
  }
  const length = ticksPerMeasure(exercise.meter)
  return eventsInRange(exercise, (measure - 1) * length, measure * length)
}
