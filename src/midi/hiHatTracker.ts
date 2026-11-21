import type { HiHatPedalPosition, MidiControlChangeEvent } from './midiTypes'

const HI_HAT_CONTROLLER = 4

export function createHiHatTracker() {
  const positions = new Map<number, HiHatPedalPosition>()

  return {
    update(event: MidiControlChangeEvent): HiHatPedalPosition | null {
      if (event.controller !== HI_HAT_CONTROLLER) return null

      const position = Object.freeze({
        value: event.value,
        channel: event.channel,
        timestamp: event.timestamp,
      })
      positions.set(event.channel, position)
      return position
    },
    getPosition(channel: number): HiHatPedalPosition | null {
      return positions.get(channel) ?? null
    },
    reset() {
      positions.clear()
    },
  }
}
