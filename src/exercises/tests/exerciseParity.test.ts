import { expect, it } from 'vitest'
import { EXERCISE_LIBRARY } from '../exerciseLibrary'
import { fullRange, loopRange, rangeTimeline } from '../loop'
import { buildNotation } from '../notation'
import type { ExerciseEvent } from '../types'

function ordered(events: readonly ExerciseEvent[]) {
  return events.toSorted((a, b) => a.id.localeCompare(b.id))
}

it.each(EXERCISE_LIBRARY)('keeps $title identical across grid, notation and scheduled frames', exercise => {
  const original = structuredClone(exercise)
  const result = buildNotation(exercise)
  if (result.type !== 'ready') throw new Error(result.message)
  const { measures, grid } = result.score
  const cells = grid.rows.flatMap(row => [...row.hits].map(([tick, event]) =>
    ({ ...event, instrument: row.instrument, articulation: row.articulation, startTick: tick })))
  const written = measures.flat().flatMap(voice => voice.symbols.flatMap(symbol =>
    symbol.hits.map(({ event }) => ({ ...event, startTick: symbol.tick, durationTicks: symbol.ticks }))))
  const range = loopRange(exercise, fullRange(exercise, true))!
  const timeline = rangeTimeline(exercise, range, 140)
  const played = timeline.frames.flatMap(frame => {
    expect(frame.seconds).toBeCloseTo(frame.tick * 60 / (480 * 140), 12)
    return frame.hits.map(event => ({ ...event, startTick: frame.tick }))
  })
  for (const view of [cells, written, played]) expect(ordered(view)).toEqual(ordered(original.events))
  expect(exercise).toEqual(original)
})
