import { expect, it } from 'vitest'
import { basicRockGroove as rock } from '../data/basicRockGroove'
import { basicSixEight as six } from '../data/basicSixEight'
import { quarterNoteFoundation as foundation } from '../data/quarterNoteFoundation'
import { beamGroups, buildNotation, staffHit } from '../notation'
import type { Exercise } from '../types'
import { ticksPerMeasure } from '../timing'

function bars(exercise: Exercise) {
  const result = buildNotation(exercise)
  if (result.type !== 'ready') throw new Error(result.message)
  return result.score.measures
}

it.each(['2/4','3/4','4/4','6/8'] as const)('fills each voice and empty measure in %s', meter => {
  const measures = bars({ ...rock, meter, events: rock.events.slice(0, 2) })
  expect(measures).toHaveLength(2)
  for (const voice of measures.flat()) {
    expect(voice.symbols.reduce((sum, s) => sum + s.ticks, 0)).toBe(ticksPerMeasure(meter))
  }
  expect(measures[1].flatMap(v => v.symbols.flatMap(s => s.hits))).toEqual([])
})

it.each([rock, six, foundation])('preserves every $title ID, onset, duration and articulation exactly once', exercise => {
  const snapshot = structuredClone(exercise)
  const symbols = bars(exercise).flat().flatMap(v => v.symbols)
  const events = symbols.flatMap(s => s.hits.map(h => ({ ...h.event, startTick: s.tick, durationTicks: s.ticks })))
  const sorted = (items: Exercise['events']) => items.toSorted((a,b) => a.id.localeCompare(b.id))
  expect(sorted(events)).toEqual(sorted(snapshot.events))
  expect(exercise).toEqual(snapshot)
  expect(bars({ ...exercise, events: exercise.events.toReversed() })).toEqual(bars(exercise))
})

it('places simultaneous hi-hat eighths above independent kick and snare quarters', () => {
  const [upper, lower] = bars(rock)[0]
  expect(upper.symbols[0]).toMatchObject({ tick: 0, ticks: 240, hits: [{ key: 'g/5', cross: true }] })
  expect(lower.symbols[0]).toMatchObject({ tick: 0, ticks: 480, hits: [{ key: 'f/4', cross: false }] })
  expect(lower.symbols[1].hits[0].key).toBe('c/5')
  expect(beamGroups(upper.symbols)).toEqual([[0,1],[2,3],[4,5],[6,7]])
})

it('beams 6/8 in 3+3 over dotted quarters', () => {
  const [upper, lower] = bars(six)[1]
  expect(beamGroups(upper.symbols)).toEqual([[0,1,2],[3,4,5]])
  expect(lower.symbols.map(s => s.ticks)).toEqual([720,720])
})

it('decomposes rests on each side of a sixteenth without changing its onset', () => {
  const [voice] = bars({ ...foundation, events: [{ ...foundation.events[0], startTick: 360, durationTicks: 120 }] })[0]
  expect(voice.symbols.map(s => s.ticks)).toEqual([240,120,120,480,480,480])
  expect(voice.symbols.filter(s => s.hits.length).map(s => s.tick)).toEqual([360])
})

it('groups simultaneous drum heads on one stem', () => {
  const hit = foundation.events[0]
  const [voice] = bars({ ...foundation, events: [hit, { ...hit, instrument: 'Tom 1', articulation: null, id: 'tom' }] })[0]
  expect(voice.symbols[0].hits.map(h => h.key)).toEqual(['c/5', 'e/5'])
})

it.each([
  ['Ride','Bell','f/5',true,'B'], ['Crash 1','Edge','a/5',true,'E'],
  ['Crash 2','Bow','b/5',true,''], ['Hi-Hat','Open Edge','g/5',true,'○E'],
  ['Hi-Hat','Pedal','d/4',true,''], ['Snare','Rim','c/5',false,'R'],
  ['Snare','Cross-stick','c/5',false,'CS'], ['Tom 2',null,'d/5',false,''],
  ['Tom 3',null,'a/4',false,''],
] as const)('engraves %s %s', (instrument, articulation, key, cross, mark) => {
  expect(staffHit({ instrument, articulation, id: 'a', startTick: 0 })).toMatchObject({ key, cross, mark })
})

it('rejects invalid inputs, off-grid positions, overlaps and unsupported lengths', () => {
  const hit = foundation.events[0]
  expect(buildNotation({ ...foundation, events: [] }).type).toBe('invalid')
  for (const events of [[{ ...hit, startTick: 1 }], [{ ...hit, durationTicks: 360 }],
    [hit, { ...foundation.events[1], startTick: 240 }]]) {
    expect(buildNotation({ ...foundation, events }).type).toBe('unsupported')
  }
})
