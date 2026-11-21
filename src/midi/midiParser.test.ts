import { describe, expect, it } from 'vitest'
import { parseMidiMessage } from './midiParser'

describe('parseMidiMessage', () => {
  it('parses a Note On and preserves its timestamp and original bytes', () => {
    const bytes = Uint8Array.of(0x99, 38, 110)
    const event = parseMidiMessage(bytes, 12.345)
    bytes[1] = 40

    expect(event).toEqual({
      type: 'note-on',
      bytes: [0x99, 38, 110],
      timestamp: 12.345,
      channel: 10,
      note: 38,
      velocity: 110,
    })
  })

  it('parses a Note Off and retains the release velocity', () => {
    expect(parseMidiMessage([0x89, 38, 64], 22)).toEqual({
      type: 'note-off',
      bytes: [0x89, 38, 64],
      timestamp: 22,
      channel: 10,
      note: 38,
      velocity: 64,
    })
  })

  it('treats a velocity-zero Note On as Note Off and keeps the original status byte', () => {
    expect(parseMidiMessage([0x99, 38, 0], 23)).toEqual({
      type: 'note-off',
      bytes: [0x99, 38, 0],
      timestamp: 23,
      channel: 10,
      note: 38,
      velocity: 0,
    })
  })

  it.each([0, 63, 127])('parses a CC4 value of %i', (value) => {
    expect(parseMidiMessage([0xb9, 4, value], 24.5)).toEqual({
      type: 'control-change',
      bytes: [0xb9, 4, value],
      timestamp: 24.5,
      channel: 10,
      controller: 4,
      value,
    })
  })

  it('parses other controllers without changing the controller number', () => {
    expect(parseMidiMessage([0xb0, 7, 65], 0)).toMatchObject({
      type: 'control-change',
      controller: 7,
      value: 65,
    })
  })

  it.each(Array.from({ length: 16 }, (_, index) => index + 1))(
    'decodes channel %i',
    (channel) => {
      expect(parseMidiMessage([0x90 | (channel - 1), 0, 127], 0)).toMatchObject({
        channel,
        note: 0,
        velocity: 127,
      })
    },
  )

  it.each([
    { description: 'polyphonic aftertouch', bytes: [0xa9, 38, 64] },
    { description: 'pitch bend', bytes: [0xe9, 0, 64] },
    { description: 'a MIDI clock tick', bytes: [0xf8] },
    { description: 'an empty message', bytes: [] },
    { description: 'a missing velocity', bytes: [0x90, 36] },
    { description: 'extra bytes', bytes: [0x90, 36, 90, 0] },
    { description: 'a missing status bit', bytes: [0x10, 36, 90] },
    { description: 'an out-of-range status byte', bytes: [0x190, 36, 90] },
    { description: 'a fractional status byte', bytes: [0x90 + 0.5, 36, 90] },
    { description: 'a negative data byte', bytes: [0x90, -1, 90] },
    { description: 'a data byte with the high bit set', bytes: [0x90, 36, 0x80] },
    { description: 'a fractional data byte', bytes: [0x90, 36.5, 90] },
  ])('returns null for $description', ({ bytes }) => {
    expect(parseMidiMessage(bytes, 0)).toBeNull()
  })
})
