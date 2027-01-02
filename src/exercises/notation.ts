import { buildStepGrid, type StepGridModel } from './stepGrid'
import { ticksForSubdivision, ticksPerMeasure } from './timing'
import type { Exercise, ExerciseEvent } from './types'

const sixteenth = ticksForSubdivision('1/16')
const lengths = [6, 4, 2, 1].map(n => n * sixteenth)
// Low to high so chord modifiers remain attached to their intended noteheads.
const staffOrder = ['d/4', 'f/4', 'a/4', 'c/5', 'd/5', 'e/5', 'f/5', 'g/5', 'a/5', 'b/5']
const pitches: Record<string, string> = {
  Kick: 'f/4', Snare: 'c/5', 'Tom 1': 'e/5', 'Tom 2': 'd/5', 'Tom 3': 'a/4',
  'Hi-Hat': 'g/5', Ride: 'f/5', 'Crash 1': 'a/5', 'Crash 2': 'b/5',
}

export function staffHit(event: ExerciseEvent) {
  const { instrument, articulation } = event
  const pedal = articulation === 'Pedal'
  const upper = !pedal && ['Hi-Hat', 'Ride', 'Crash 1', 'Crash 2'].includes(instrument)
  const mark = { Rim: 'R', 'Cross-stick': 'CS', 'Open Bow': '○', 'Open Edge': '○E',
    'Closed Edge': 'E', Edge: 'E', Bell: 'B' }[articulation ?? ''] ?? ''
  return { event, upper, key: pedal ? 'd/4' : pitches[instrument], cross: upper || pedal, mark }
}

type Hit = ReturnType<typeof staffHit>
export type SymbolGroup = {
  tick: number
  ticks: number
  group: number
  hits: Hit[] // Empty for a rest. Attacks on the same stem share a length.
}
export type StaffVoice = { up: boolean; symbols: SymbolGroup[] }
export type Score = { meter: Exercise['meter']; grid: StepGridModel; measures: StaffVoice[][] }
type Result = { type: 'ready'; score: Score } | { type: 'unsupported' | 'invalid'; message: string }

export function buildNotation(exercise: Exercise): Result {
  const result = buildStepGrid(exercise) // Reuse validation, display limits and exact cursor resolution.
  if (result.type !== 'ready') return result
  const bar = ticksPerMeasure(exercise.meter)
  const compound = exercise.meter === '6/8'
  const pulse = compound ? 6 * sixteenth : 4 * sixteenth
  const layers = [new Map<number, Hit[]>(), new Map<number, Hit[]>()]
  for (const event of exercise.events) {
    const hit = staffHit(event)
    const attacks = layers[hit.upper ? 0 : 1]
    const chord = attacks.get(event.startTick) ?? []
    chord.push(hit)
    attacks.set(event.startTick, chord)
  }

  const singleHands = !layers[0].size && !exercise.events.some(e =>
    e.instrument === 'Kick' || e.articulation === 'Pedal')
  const measures: StaffVoice[][] = []
  for (let start = 0; start < exercise.measureCount * bar; start += bar) {
    const voices: StaffVoice[] = []
    for (const [index, attacks] of layers.entries()) {
      if (!attacks.size) continue
      const symbols: SymbolGroup[] = []
      for (let tick = start; tick < start + bar;) {
        const group = Math.floor((tick - start) / pulse)
        const boundary = start + (group + 1) * pulse
        const hits = (attacks.get(tick) ?? []).toSorted((a, b) => staffOrder.indexOf(a.key) - staffOrder.indexOf(b.key))
        let next = tick + sixteenth
        while (next < start + bar && !attacks.has(next)) next += sixteenth
        const written = hits.find(h => h.event.durationTicks !== undefined)?.event.durationTicks
        // Unspecified attacks and rests fill aligned subdivisions up to the next attack or pulse.
        const available = Math.min(next, boundary) - tick
        const ticks = written ?? lengths.find(length =>
          length <= available && (tick - start - group * pulse) % length === 0) ?? sixteenth
        if (!lengths.includes(ticks) || tick + ticks > next ||
          hits.some(h => h.event.durationTicks !== undefined && h.event.durationTicks !== ticks)) {
          return { type: 'unsupported', message: `Unsupported length or overlapping rhythm at tick ${tick}. Try Step Grid.` }
        }
        symbols.push({ tick, ticks, group, hits })
        tick += ticks
      }
      voices.push({ up: index === 0 || singleHands, symbols })
    }
    measures.push(voices)
  }
  return { type: 'ready', score: { meter: exercise.meter, grid: result.grid, measures } }
}

export function beamGroups(symbols: SymbolGroup[]) {
  const groups: number[][] = []
  let run: number[] = []
  symbols.forEach(({ group, hits, ticks }, i) => {
    if (group !== symbols[i - 1]?.group || !hits.length || ticks > sixteenth * 2) run = []
    if (hits.length && ticks <= sixteenth * 2) {
      if (!run.length) groups.push(run)
      run.push(i)
    }
  })
  return groups.filter(group => group.length > 1)
}
