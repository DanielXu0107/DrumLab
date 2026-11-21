import { describe, expect, it } from 'vitest'
import { createDrumInput } from './drumInput'
import { parseMidiMessage } from './midiParser'
import { ROLAND_TD07_MAPPING } from './rolandTd07'

function openInput() {
  const input = createDrumInput(ROLAND_TD07_MAPPING)
  return {
    receive(bytes: readonly number[], timestamp: number) {
      return input.process(parseMidiMessage(bytes, timestamp))
    },
    reset: input.reset,
  }
}

describe('drum input', () => {
  it.each([0, 42, 90, 127])('preserves raw CC4 value %i as a pedal update', (value) => {
    const input = openInput()

    expect(input.receive([0xb9, 4, value], 12.25)).toEqual({
      type: 'pedal',
      position: { value, channel: 10, timestamp: 12.25 },
    })
    expect(input.receive([0x99, 46, 100], 13)).toMatchObject({
      type: 'hit',
      hit: { pedalPosition: { value, channel: 10, timestamp: 12.25 } },
    })
  })

  it('ignores unrelated Control Change messages', () => {
    const input = openInput()
    input.receive([0xb9, 4, 42], 10)

    expect(input.receive([0xb9, 7, 127], 11)).toBeNull()
    expect(input.receive([0x99, 42, 100], 12)).toMatchObject({
      type: 'hit',
      hit: { pedalPosition: { value: 42, channel: 10, timestamp: 10 } },
    })
  })

  it('uses the pedal position for the MIDI channel of each hit', () => {
    const input = openInput()
    input.receive([0xb0, 4, 15], 10)
    input.receive([0xb9, 4, 75], 11)

    expect(input.receive([0x90, 42, 100], 12)).toMatchObject({
      hit: { pedalPosition: { value: 15, channel: 1 } },
    })
    expect(input.receive([0x99, 42, 100], 13)).toMatchObject({
      hit: { pedalPosition: { value: 75, channel: 10 } },
    })
    expect(input.receive([0x9f, 42, 100], 14)).toMatchObject({ hit: { pedalPosition: null } })
  })

  it('starts a new device session without readings from the previous device', () => {
    const firstInput = openInput()
    firstInput.receive([0xb9, 4, 90], 10)

    const secondInput = openInput()
    expect(secondInput.receive([0x99, 42, 100], 11)).toMatchObject({
      type: 'hit',
      hit: { pedalPosition: null },
    })
  })

  it('clears every channel on reset and accepts new readings after reconnect', () => {
    const input = openInput()
    input.receive([0xb0, 4, 90], 10)
    input.receive([0xb9, 4, 30], 11)
    input.reset()

    expect(input.receive([0x90, 42, 100], 12)).toMatchObject({ hit: { pedalPosition: null } })
    expect(input.receive([0x99, 42, 100], 13)).toMatchObject({ hit: { pedalPosition: null } })
    input.receive([0xb9, 4, 0], 14)
    expect(input.receive([0x99, 46, 100], 15)).toMatchObject({ hit: { pedalPosition: { value: 0 } } })
  })

  it('uses the latest CC4 on the channel and keeps the articulation from the note map', () => {
    const input = openInput()
    input.receive([0xb9, 4, 20], 10)
    input.receive([0xb9, 4, 90], 11.5)

    expect(input.receive([0x99, 26, 100], 12)).toEqual({
      type: 'hit',
      hit: {
        type: 'note-on',
        bytes: [0x99, 26, 100],
        note: 26,
        velocity: 100,
        channel: 10,
        timestamp: 12,
        instrument: 'Hi-Hat',
        articulation: 'Open Edge',
        pedalPosition: { value: 90, channel: 10, timestamp: 11.5 },
      },
    })
  })

  it('records a hit with an unknown position before any CC4', () => {
    const input = openInput()
    const hit = input.receive([0x99, 44, 100], 10)
    input.receive([0xb9, 4, 90], 11)

    expect(hit).toMatchObject({
      type: 'hit',
      hit: { instrument: 'Hi-Hat', articulation: 'Pedal', pedalPosition: null },
    })
  })

  it('keeps the pedal snapshot on a historical hit after further updates and reset', () => {
    const input = openInput()
    input.receive([0xb9, 4, 33], 10)
    const first = input.receive([0x99, 46, 100], 11)
    input.receive([0xb9, 4, 88], 12)
    const second = input.receive([0x99, 42, 100], 13)
    input.reset()

    expect(first).toMatchObject({ hit: { pedalPosition: { value: 33, timestamp: 10 } } })
    expect(second).toMatchObject({ hit: { pedalPosition: { value: 88, timestamp: 12 } } })
    expect(first?.type === 'hit' && Object.isFrozen(first.hit.pedalPosition)).toBe(true)
  })

  it('does not produce a hit for a velocity-zero Note On', () => {
    const input = openInput()
    input.receive([0xb9, 4, 90], 10)

    expect(input.receive([0x99, 46, 0], 11)).toBeNull()
  })

  it.each([
    [36, 'Kick', null],
    [38, 'Snare', 'Head'],
  ] as const)('keeps note %i (%s) unchanged', (note, instrument, articulation) => {
    const input = openInput()
    input.receive([0xb9, 4, 90], 10)

    expect(input.receive([0x99, note, 80], 11)).toStrictEqual({
      type: 'hit',
      hit: {
        type: 'note-on',
        bytes: [0x99, note, 80],
        note,
        velocity: 80,
        channel: 10,
        timestamp: 11,
        instrument,
        articulation,
      },
    })
  })
})
