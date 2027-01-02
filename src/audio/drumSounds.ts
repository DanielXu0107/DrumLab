import { isSupportedMapping } from '../midi/mappingProfiles'
import type { DrumNoteMapping } from '../midi/midiTypes'

type Voice = {
  frequency: number
  length: number
  tone: number
  noise: number
  sweep?: number
  metal?: boolean
}

function voiceFor({ instrument, articulation }: DrumNoteMapping): Voice | null {
  if (!isSupportedMapping(instrument, articulation)) return null
  switch (instrument) {
    case 'Kick':
      return { frequency: 51, length: 0.32, tone: 0.86, noise: 0.08, sweep: 125 }
    case 'Tom 1':
    case 'Tom 2':
    case 'Tom 3':
      return {
        frequency: instrument === 'Tom 1' ? 175 : instrument === 'Tom 2' ? 132 : 96,
        length: 0.34, tone: 0.66, noise: 0.08, sweep: 65,
      }
    case 'Snare':
      if (articulation === 'Cross-stick') return { frequency: 820, length: 0.07, tone: 0.55, noise: 0.12 }
      if (articulation === 'Rim') return { frequency: 450, length: 0.12, tone: 0.51, noise: 0.36, sweep: 150 }
      return { frequency: 184, length: 0.2, tone: 0.34, noise: 0.62, sweep: 70 }
    case 'Hi-Hat':
      return {
        frequency: articulation?.endsWith('Edge') ? 3480 : 4170,
        length: articulation?.startsWith('Open') ? 0.38 : articulation === 'Pedal' ? 0.045 : 0.075,
        tone: 0.16, noise: 0.35, metal: true,
      }
    case 'Crash 1':
    case 'Crash 2':
      return {
        frequency: instrument === 'Crash 1' ? 2400 : 2020,
        length: articulation === 'Edge' ? 0.85 : 0.65, tone: 0.18, noise: 0.5, metal: true,
      }
    case 'Ride':
      if (articulation === 'Bell') return { frequency: 1140, length: 0.5, tone: 0.49, noise: 0.07, metal: true }
      return {
        frequency: 1640, length: 0.55, tone: 0.34, noise: articulation === 'Edge' ? 0.35 : 0.17, metal: true,
      }
    default:
      return null
  }
}

export function velocityGain(velocity = 96) {
  if (!Number.isFinite(velocity)) return 0
  return Math.min(127, Math.max(0, velocity)) / 127
}

// Render once per voice and context. Only gain and start time vary per strike.
export function drumSamples(target: DrumNoteMapping, sampleRate: number) {
  const voice = voiceFor(target)
  if (!voice) return null
  const { frequency, length, tone, noise, sweep = 0, metal } = voice
  const samples = new Float32Array(Math.ceil(sampleRate * length))
  let seed = 12345
  let previous = 0
  let phase = 0
  for (let i = 0; i < samples.length; i++) {
    const t = i / sampleRate
    const envelope = Math.min(1, t / 0.001, (length - t) / 0.006) * Math.exp(-5 * t / length)
    phase += 2 * Math.PI * (frequency + sweep * Math.exp(-t / 0.021)) / sampleRate
    const body = metal
      ? (Math.sin(phase) + Math.sin(phase * 1.483) + Math.sin(phase * 2.173)) / 3
      : Math.sin(phase)
    // Differencing seeded noise adds high-frequency energy to the cymbals.
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const white = seed / 2147483648 - 1
    const transient = metal ? (white - previous) * 0.5 : white
    previous = white
    samples[i] = envelope * (body * tone + transient * noise)
  }
  return samples
}
