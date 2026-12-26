import type { Accent } from './meter'

type Tone = {
  hz: number
  peak: number
  attack: number
  duration: number
}

// Times are in seconds. Even with all layers in phase the peak stays below 0.65.
export const SOUNDS = {
  Sharp: [
    { hz: 1950, peak: 0.39, attack: 0.0006, duration: 0.038 },
    { hz: 3900, peak: 0.23, attack: 0.0004, duration: 0.016 },
  ],
  Soft: [
    { hz: 940, peak: 0.43, attack: 0.003, duration: 0.065 },
  ],
  Woodblock: [
    { hz: 740, peak: 0.32, attack: 0.0009, duration: 0.085 },
    { hz: 1570, peak: 0.2, attack: 0.0007, duration: 0.048 },
    { hz: 2850, peak: 0.11, attack: 0.0004, duration: 0.012 },
  ],
} as const satisfies Record<string, readonly Tone[]>

export type Sound = keyof typeof SOUNDS

export function isSound(value: unknown): value is Sound {
  return typeof value === 'string' && Object.hasOwn(SOUNDS, value)
}

const accents = {
  strong: { pitch: 1.4, gain: 1 },
  secondary: { pitch: 1.18, gain: 0.86 },
  normal: { pitch: 1, gain: 0.72 },
  subdivision: { pitch: 0.9, gain: 0.42 },
}

export function clickTones(sound: Sound, accent: Accent): Tone[] {
  const { pitch, gain } = accents[accent]
  return SOUNDS[sound].map((tone) => ({
    ...tone,
    hz: tone.hz * pitch,
    peak: tone.peak * gain,
  }))
}
