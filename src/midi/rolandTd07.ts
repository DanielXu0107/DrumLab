import type { DrumMappingConfig, DrumNoteMapping } from './midiTypes'

export const ROLAND_TD07_PEDAL_DISPLAY_RANGE = Object.freeze({ min: 0, max: 90 })

function entry(instrument: string, articulation: string | null = null): DrumNoteMapping {
  return Object.freeze({ instrument, articulation })
}

// https://support.roland.com/hc/en-us/articles/24553430488091-TD-07-Default-MIDI-Note-Map
export const ROLAND_TD07_MAPPING: DrumMappingConfig = Object.freeze({
  36: entry('Kick'),
  38: entry('Snare', 'Head'),
  40: entry('Snare', 'Rim'),
  37: entry('Snare', 'Cross-stick'),
  48: entry('Tom 1'),
  45: entry('Tom 2'),
  43: entry('Tom 3'),
  46: entry('Hi-Hat', 'Open Bow'),
  26: entry('Hi-Hat', 'Open Edge'),
  42: entry('Hi-Hat', 'Closed Bow'),
  22: entry('Hi-Hat', 'Closed Edge'),
  44: entry('Hi-Hat', 'Pedal'),
  49: entry('Crash 1', 'Bow'),
  55: entry('Crash 1', 'Edge'),
  57: entry('Crash 2', 'Bow'),
  52: entry('Crash 2', 'Edge'),
  51: entry('Ride', 'Bow'),
  59: entry('Ride', 'Edge'),
  53: entry('Ride', 'Bell'),
})
