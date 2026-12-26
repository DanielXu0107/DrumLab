export type Accent = 'strong' | 'secondary' | 'normal' | 'subdivision'

// One tick is a sixteenth note. Meter positions drive the display and count-in.
export const METERS = {
  '2/4': { ticksPerPosition: 4, accents: ['strong', 'normal'] },
  '3/4': { ticksPerPosition: 4, accents: ['strong', 'normal', 'normal'] },
  '4/4': { ticksPerPosition: 4, accents: ['strong', 'normal', 'normal', 'normal'] },
  '6/8': {
    ticksPerPosition: 2,
    accents: ['strong', 'normal', 'normal', 'secondary', 'normal', 'normal'],
  },
} as const satisfies Record<string, { ticksPerPosition: number; accents: readonly Accent[] }>

export type Meter = keyof typeof METERS

export function isMeter(value: unknown): value is Meter {
  return typeof value === 'string' && Object.hasOwn(METERS, value)
}
