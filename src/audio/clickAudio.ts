import { clickTones, type Sound } from './clickSounds'
import type { Accent } from './meter'

export interface ClickAudio {
  readonly currentTime: number
  readonly playbackTime: number
  performanceTimeAt(contextSeconds: number): number
  onInterruption(handler: () => void): void
  resume(): Promise<void>
  scheduleClick(time: number, accent: Accent, sound: Sound): void
  setVolume(volume: number): void
  close(): void
}

export function createClickAudio(): ClickAudio {
  const context = new AudioContext()
  const master = context.createGain()
  master.gain.value = 0
  master.connect(context.destination)
  const clicks = new Map<OscillatorNode, GainNode>()

  function disconnect(source: OscillatorNode) {
    source.onended = null
    source.disconnect()
    clicks.get(source)?.disconnect()
    clicks.delete(source)
  }

  return {
    get currentTime() {
      return context.currentTime
    },
    get playbackTime() {
      return context.getOutputTimestamp?.().contextTime ?? context.currentTime
    },
    performanceTimeAt(contextSeconds) {
      // MIDI event timestamps share performance.now()'s millisecond origin.
      // The output timestamp pairs that clock with a position in audio seconds.
      const stamp = context.getOutputTimestamp?.()
      if (stamp?.performanceTime && stamp.contextTime !== undefined) {
        return stamp.performanceTime + (contextSeconds - stamp.contextTime) * 1000
      }
      return performance.now() + (contextSeconds - context.currentTime) * 1000
    },
    onInterruption(handler) {
      function checkState() {
        if (context.state !== 'running') handler()
      }
      context.onstatechange = checkState
      // The context may have been interrupted while resume() was settling.
      checkState()
    },
    resume: () => context.resume(),
    setVolume(volume) {
      master.gain.setTargetAtTime(volume, context.currentTime, 0.005)
    },
    scheduleClick(time, accent, sound) {
      for (const tone of clickTones(sound, accent)) {
        const source = context.createOscillator()
        const envelope = context.createGain()
        source.frequency.value = tone.hz
        envelope.gain.setValueAtTime(0, time)
        envelope.gain.linearRampToValueAtTime(tone.peak, time + tone.attack)
        envelope.gain.exponentialRampToValueAtTime(0.0001, time + tone.duration)
        source.connect(envelope)
        envelope.connect(master)
        source.onended = () => disconnect(source)
        source.start(time)
        clicks.set(source, envelope)
        source.stop(time + tone.duration)
      }
    },
    close() {
      context.onstatechange = null
      master.disconnect()
      for (const source of clicks.keys()) {
        // An immediate stop also cancels an oscillator scheduled in the future.
        source.stop()
        disconnect(source)
      }
      if (context.state !== 'closed') void context.close()
    },
  }
}
