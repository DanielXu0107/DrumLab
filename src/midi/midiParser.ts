import type { ParsedMidiEvent } from './midiTypes'

function isDataByte(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= 0x7f
}

export function parseMidiMessage(bytes: ArrayLike<number>, timestamp: number): ParsedMidiEvent | null {
  if (bytes.length !== 3) return null

  const status = bytes[0]
  const data1 = bytes[1]
  const data2 = bytes[2]
  if (!Number.isInteger(status) || status < 0x80 || status > 0xff) return null
  if (!isDataByte(data1) || !isDataByte(data2)) return null

  const event = {
    bytes: [status, data1, data2],
    timestamp,
    channel: (status & 0x0f) + 1,
  }

  // The upper four bits identify the message family.
  switch (status & 0xf0) {
    case 0x80:
      return { ...event, type: 'note-off', note: data1, velocity: data2 }
    case 0x90:
      return { ...event, type: data2 === 0 ? 'note-off' : 'note-on', note: data1, velocity: data2 }
    case 0xb0:
      return { ...event, type: 'control-change', controller: data1, value: data2 }
    default:
      return null
  }
}
