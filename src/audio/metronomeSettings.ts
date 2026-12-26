import { isSound, type Sound } from './clickSounds'
import { isMeter, type Meter } from './meter'
import { isValidBpm, MAX_BPM, MIN_BPM } from './metronome'
import { defaultSubdivision, isCountInBars, isSubdivision, type CountInBars, type Subdivision } from './rhythm'

export const METRONOME_KEY = 'drumlab:metronome:v1'

type BaseSettings = Readonly<{
  bpm: number
  meter: Meter
  sound: Sound
  volume: number // Percent, as shown on the slider.
}>

export type MetronomeSettings = BaseSettings & Readonly<{
  subdivision: Subdivision
  countInBars: CountInBars
}>

export const DEFAULT_SETTINGS: MetronomeSettings = {
  bpm: 120, meter: '4/4', sound: 'Sharp', volume: 50, subdivision: '1/4', countInBars: 0,
}

function isBaseSettings(data: unknown): data is BaseSettings {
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
    if (isBaseSettings(data)) {
      const { bpm, meter, sound, volume } = data
      // Phase 2 saved only the four base fields under this key.
      const subdivision = 'subdivision' in data && isSubdivision(data.subdivision)
        ? data.subdivision : defaultSubdivision(meter)
      const countInBars = 'countInBars' in data && isCountInBars(data.countInBars)
        ? data.countInBars : 0
      return { bpm, meter, sound, volume, subdivision, countInBars }
    }
  } catch {
    // Missing storage permission or malformed JSON should never block playback.
  }
  return DEFAULT_SETTINGS
}

export function saveSettings(settings: MetronomeSettings, storage?: Pick<Storage, 'setItem'>) {
  if (!isBaseSettings(settings) || !isSubdivision(settings.subdivision) || !isCountInBars(settings.countInBars)) {
    return false
  }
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
