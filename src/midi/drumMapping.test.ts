import { describe, expect, it } from 'vitest'
import { mapDrumHit } from './drumMapping'
import type { DrumMappingConfig, MidiNoteOnEvent } from './midiTypes'
import { ROLAND_TD07_MAPPING } from './rolandTd07'

function noteOn(note: number): MidiNoteOnEvent {
  return {
    type: 'note-on',
    bytes: [0x99, note, 110],
    timestamp: 31.25,
    channel: 10,
    note,
    velocity: 110,
  }
}

describe('mapDrumHit', () => {
  it.each([
    [36, 'Kick', null],
    [38, 'Snare', 'Head'],
    [40, 'Snare', 'Rim'],
    [37, 'Snare', 'Cross-stick'],
    [48, 'Tom 1', null],
    [45, 'Tom 2', null],
    [43, 'Tom 3', null],
    [46, 'Hi-Hat', 'Open Bow'],
    [26, 'Hi-Hat', 'Open Edge'],
    [42, 'Hi-Hat', 'Closed Bow'],
    [22, 'Hi-Hat', 'Closed Edge'],
    [44, 'Hi-Hat', 'Pedal'],
    [49, 'Crash 1', 'Bow'],
    [55, 'Crash 1', 'Edge'],
    [57, 'Crash 2', 'Bow'],
    [52, 'Crash 2', 'Edge'],
    [51, 'Ride', 'Bow'],
    [59, 'Ride', 'Edge'],
    [53, 'Ride', 'Bell'],
  ] as const)('maps TD-07 note %i to %s (%s)', (note, instrument, articulation) => {
    const event = noteOn(note)
    expect(mapDrumHit(event, ROLAND_TD07_MAPPING)).toEqual({
      ...event,
      instrument,
      articulation,
    })
  })

  it('keeps an unmapped note and its original event data visible as Unknown', () => {
    const event = noteOn(50)
    expect(mapDrumHit(event, ROLAND_TD07_MAPPING)).toEqual({
      ...event,
      instrument: 'Unknown',
      articulation: null,
    })
  })

  it('accepts a separate mapping without changing the frozen preset', () => {
    const mapping: DrumMappingConfig = {
      ...ROLAND_TD07_MAPPING,
      38: { instrument: 'Clap', articulation: null },
    }

    expect(mapDrumHit(noteOn(38), mapping).instrument).toBe('Clap')
    expect(mapDrumHit(noteOn(38), ROLAND_TD07_MAPPING).instrument).toBe('Snare')
    expect(Object.isFrozen(ROLAND_TD07_MAPPING)).toBe(true)
    expect(Object.values(ROLAND_TD07_MAPPING).every(Object.isFrozen)).toBe(true)
  })
})
