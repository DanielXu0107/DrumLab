import { METERS, type Accent, type Meter } from './meter'

export const TICKS_PER_CLICK = { '1/4': 4, '1/8': 2, '1/16': 1 } as const
export type Subdivision = keyof typeof TICKS_PER_CLICK
export type CountInBars = 0 | 1 | 2

export function isSubdivision(value: unknown): value is Subdivision {
  return typeof value === 'string' && Object.hasOwn(TICKS_PER_CLICK, value)
}

export function isCountInBars(value: unknown): value is CountInBars {
  return value === 0 || value === 1 || value === 2
}

export function defaultSubdivision(meter: Meter): Subdivision {
  return meter === '6/8' ? '1/8' : '1/4'
}

export type BeatPosition = {
  index: number
  countInBar: number | null
}

export function ticksPerBar(meter: Meter) {
  const { ticksPerPosition, accents } = METERS[meter]
  return ticksPerPosition * accents.length
}

// The six-position display still advances through the silent positions in quarter-note 6/8.
export function positionAccents(meter: Meter, subdivision: Subdivision) {
  const { ticksPerPosition, accents } = METERS[meter]
  return accents.map((accent, i) => i * ticksPerPosition % TICKS_PER_CLICK[subdivision] === 0 ? accent : null)
}

export function createRhythm(
  quarterSeconds: number, meter: Meter, subdivision: Subdivision, countInBars: CountInBars,
) {
  const { ticksPerPosition, accents } = METERS[meter]
  const tickSeconds = quarterSeconds / 4
  const barTicks = ticksPerBar(meter)
  const countInTicks = countInBars * barTicks
  const countInSeconds = countInTicks * tickSeconds
  const practiceAccents = positionAccents(meter, subdivision)

  // A single integer grid spans both phases. Only the spacing of audible ticks changes.
  function accentAt(tick: number): Accent | null {
    if (tick % ticksPerPosition === 0) {
      const pattern = tick < countInTicks ? accents : practiceAccents
      return pattern[(tick % barTicks) / ticksPerPosition]
    }
    return tick >= countInTicks && tick % TICKS_PER_CLICK[subdivision] === 0 ? 'subdivision' : null
  }

  function positionAt(elapsed: number): BeatPosition | null {
    if (elapsed < 0) return null
    // Subtracting the audio origin can put a boundary just below its integer tick.
    const tick = Math.floor(elapsed / tickSeconds + 1e-9)
    const position = Math.floor(tick / ticksPerPosition)
    return {
      index: position % accents.length,
      countInBar: tick < countInTicks ? Math.floor(tick / barTicks) + 1 : null,
    }
  }

  return { tickSeconds, countInSeconds, accentAt, positionAt }
}
