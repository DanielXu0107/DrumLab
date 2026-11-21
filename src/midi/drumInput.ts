import { mapDrumHit } from './drumMapping'
import { createHiHatTracker } from './hiHatTracker'
import type {
  DrumMappingConfig,
  HiHatPedalPosition,
  ParsedMidiEvent,
  TrackedDrumHit,
} from './midiTypes'

type DrumInputEvent =
  | { type: 'pedal'; position: HiHatPedalPosition }
  | { type: 'hit'; hit: TrackedDrumHit }

export function createDrumInput(defaultMapping: DrumMappingConfig) {
  const tracker = createHiHatTracker()

  return {
    process(event: ParsedMidiEvent | null, mapping = defaultMapping): DrumInputEvent | null {
      if (event?.type === 'control-change') {
        const position = tracker.update(event)
        return position ? { type: 'pedal', position } : null
      }
      if (event?.type !== 'note-on') return null

      const hit = mapDrumHit(event, mapping)
      return {
        type: 'hit',
        hit: hit.instrument === 'Hi-Hat'
          ? { ...hit, pedalPosition: tracker.getPosition(hit.channel) }
          : hit,
      }
    },
    reset: tracker.reset,
  }
}
