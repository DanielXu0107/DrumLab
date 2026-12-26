export type Accent = 'strong' | 'secondary' | 'normal'

// BPM always counts quarter notes. Each entry describes one audible position.
export const METERS = {
  '2/4': { quarterNotesPerClick: 1, accents: ['strong', 'normal'] },
  '3/4': { quarterNotesPerClick: 1, accents: ['strong', 'normal', 'normal'] },
  '4/4': { quarterNotesPerClick: 1, accents: ['strong', 'normal', 'normal', 'normal'] },
  '6/8': {
    quarterNotesPerClick: 0.5,
    accents: ['strong', 'normal', 'normal', 'secondary', 'normal', 'normal'],
  },
} as const satisfies Record<string, { quarterNotesPerClick: number; accents: readonly Accent[] }>

export type Meter = keyof typeof METERS

export function isMeter(value: unknown): value is Meter {
  return typeof value === 'string' && Object.hasOwn(METERS, value)
}
