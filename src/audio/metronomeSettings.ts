import { isSound, type Sound } from './clickSounds'
import { isMeter, type Meter } from './meter'
import { isValidBpm, MAX_BPM, MIN_BPM } from './metronome'

export const METRONOME_KEY = 'drumlab:metronome:v1'

export type MetronomeSettings = Readonly<{
  bpm: number
  meter: Meter
  sound: Sound
  volume: number // Percent, as shown on the slider.
}>

export const DEFAULT_SETTINGS: MetronomeSettings = {
  bpm: 120, meter: '4/4', sound: 'Sharp', volume: 50,
}

function isSettings(data: unknown): data is MetronomeSettings {
  return typeof data === 'object' && data !== null &&
    'bpm' in data && typeof data.bpm === 'number' && isValidBpm(data.bpm) &&
    'meter' in data && isMeter(data.meter) &&
    'sound' in data && isSound(data.sound) &&
    'volume' in data && typeof data.volume === 'number' &&
    Number.isInteger(data.volume) && data.volume >= 0 && data.volume <= 100
}

export function loadSettings(storage?: Pick<Storage, 'getItem'>): MetronomeSettings {
  try {
    const json = (storage ?? window.localStorage).getItem(METRONOME_KEY)
    const data: unknown = json && JSON.parse(json)
    if (isSettings(data)) {
      const { bpm, meter, sound, volume } = data
      return { bpm, meter, sound, volume }
    }
  } catch {
    // Missing storage permission or malformed JSON should never block playback.
  }
  return DEFAULT_SETTINGS
}

export function saveSettings(settings: MetronomeSettings, storage?: Pick<Storage, 'setItem'>) {
  if (!isSettings(settings)) return false
  try {
    const target = storage ?? window.localStorage
    target.setItem(METRONOME_KEY, JSON.stringify(settings))
    return true
  } catch {
    return false
  }
}

export function stepTempo(bpm: number, step: -5 | 5) {
  return Math.min(MAX_BPM, Math.max(MIN_BPM, bpm + step))
}
