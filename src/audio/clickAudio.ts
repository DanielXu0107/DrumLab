import { drumSamples, velocityGain } from './drumSounds'
import type { ExerciseEvent } from '../exercises/types'
import { clickTones, type Sound } from './clickSounds'
import type { Accent } from './meter'
import type { PreviewReport } from './previewDebug'

export interface ClickAudio {
  readonly currentTime: number
  readonly playbackTime: number
  performanceTimeAt(contextSeconds: number): number
  onInterruption(handler: () => void): void
  resume(): Promise<void>
  scheduleClick(time: number, accent: Accent, sound: Sound): void
  prepareDrums(hits: readonly ExerciseEvent[]): void
  scheduleDrum(time: number, hit: ExerciseEvent): void
  setDemoVolume(volume: number): void
  setVolume(volume: number): void
  inspect?(): void
  close(keepContext?: boolean): void
}

// Only the browser clock survives between previews. Every run owns its nodes and callbacks.
export function createPreviewAudio() {
  let idle: { context: AudioContext; suspended: Promise<void> } | undefined
  return {
    open(trace?: PreviewReport) {
      const previous = idle?.context.state === 'closed' ? undefined : idle
      idle = undefined
      const context = previous?.context ?? new AudioContext()
      return createClickAudio(context, () => {
        const suspended = context.suspend().catch(() => {
          if (trace) trace.error = 'Suspend failed'
          // A rapid replay may already have claimed this context.
          if (idle?.context === context) {
            idle = undefined
            if (context.state !== 'closed') void context.close()
          }
        })
        idle = { context, suspended }
      }, previous?.suspended, trace)
    },
    dispose() {
      const context = idle?.context
      idle = undefined
      if (context && context.state !== 'closed') void context.close()
    },
  }
}

export function createClickAudio(
  context = new AudioContext(), park?: () => void, suspended?: Promise<void>, report?: PreviewReport,
): ClickAudio {
  const trace = import.meta.env.DEV ? report : undefined
  const master = context.createGain()
  master.gain.value = 0
  master.connect(context.destination)
  const sources = new Map<AudioScheduledSourceNode, GainNode>()
  const buffers = new Map<string, AudioBuffer>()
  let demo: GainNode | undefined
  let mix: WaveShaperNode | undefined
  let meter: AnalyserNode | undefined
  let signal: Float32Array<ArrayBuffer> | undefined
  let outputMeter: AnalyserNode | undefined
  if (trace) {
    trace.startTime = context.currentTime
    trace.startState = context.state
    trace.createdNodes++ // click master
  }

  function peak(analyser?: AnalyserNode) {
    if (!analyser || !signal) return 0
    analyser.getFloatTimeDomainData(signal)
    let max = 0
    for (const value of signal) max = Math.max(max, Math.abs(value))
    return max
  }

  function voiceKey(hit: ExerciseEvent) {
    return `${hit.instrument}/${hit.articulation ?? ''}`
  }

  function disconnect(source: AudioScheduledSourceNode) {
    if (!sources.has(source)) return
    if (trace) trace.disconnectedSources++
    source.onended = null
    source.disconnect()
    sources.get(source)?.disconnect()
    sources.delete(source)
  }

  function start(source: AudioScheduledSourceNode, gain: GainNode, destination: GainNode, time: number) {
    source.connect(gain)
    gain.connect(destination)
    if (trace) trace.createdNodes += 2 // source and envelope
    source.onended = () => {
      if (trace && sources.has(source)) trace.endedSources++
      disconnect(source)
    }
    if (trace && time < context.currentTime) trace.late++
    source.start(time)
    if (trace) trace.startedSources++
    sources.set(source, gain)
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
    async resume() {
      if (suspended) await suspended
      await context.resume()
    },
    inspect() {
      if (!trace) return
      trace.state = context.state
      trace.currentTime = context.currentTime
      trace.masterGain = master.gain.value
      trace.demoGain = demo?.gain.value ?? 0
      trace.drumPeak = Math.max(trace.drumPeak, peak(meter))
      trace.outputPeak = Math.max(trace.outputPeak, peak(outputMeter))
    },
    setVolume(volume) {
      master.gain.setTargetAtTime(volume, context.currentTime, 0.005)
    },
    prepareDrums(hits) {
      // Route the two independent gain buses through one soft limiter during preview.
      demo = context.createGain()
      demo.gain.value = 0
      mix = context.createWaveShaper()
      mix.curve = Float32Array.from({ length: 1025 }, (_, i) => 0.94 * Math.tanh(1.2 * (i / 512 - 1)))
      master.disconnect()
      master.connect(mix)
      demo.connect(mix)
      if (trace) {
        meter = context.createAnalyser()
        meter.fftSize = 4096
        signal = new Float32Array(meter.fftSize)
        demo.connect(meter)
        outputMeter = context.createAnalyser()
        outputMeter.fftSize = meter.fftSize
        mix.connect(outputMeter)
        trace.createdNodes += 4 // demo, limiter and two probes
      }
      mix.connect(context.destination)
      if (trace) trace.connected = true
      for (const hit of hits) {
        const key = voiceKey(hit)
        if (buffers.has(key)) continue
        const samples = drumSamples(hit, context.sampleRate)
        if (!samples) throw new Error('Unsupported drum voice.')
        const buffer = context.createBuffer(1, samples.length, context.sampleRate)
        buffer.copyToChannel(samples, 0)
        buffers.set(key, buffer)
      }
    },
    setDemoVolume(volume) {
      demo?.gain.setTargetAtTime(volume, context.currentTime, 0.005)
    },
    scheduleDrum(time, hit) {
      const buffer = buffers.get(voiceKey(hit))
      if (!buffer || !demo) throw new Error('Drum voice was not prepared.')
      const source = context.createBufferSource()
      source.buffer = buffer
      const gain = context.createGain()
      gain.gain.value = velocityGain(hit.velocity)
      start(source, gain, demo, time)
    },
    scheduleClick(time, accent, sound) {
      for (const tone of clickTones(sound, accent)) {
        const source = context.createOscillator()
        const envelope = context.createGain()
        source.frequency.value = tone.hz
        envelope.gain.setValueAtTime(0, time)
        envelope.gain.linearRampToValueAtTime(tone.peak, time + tone.attack)
        envelope.gain.exponentialRampToValueAtTime(0.0001, time + tone.duration)
        start(source, envelope, master, time)
        source.stop(time + tone.duration)
      }
    },
    close(keepContext = false) {
      if (trace) {
        this.inspect?.()
        trace.connectedBeforeCleanup = trace.connected
      }
      context.onstatechange = null
      master.disconnect()
      demo?.disconnect()
      meter?.disconnect()
      outputMeter?.disconnect()
      mix?.disconnect()
      buffers.clear()
      for (const source of sources.keys()) {
        // Stop even sources scheduled in the future.
        source.stop()
        if (trace) {
          trace.stoppedSources++
          if (source instanceof AudioBufferSourceNode) trace.canceledDrums++
        }
        disconnect(source)
      }
      if (trace) {
        trace.connected = false
        trace.cleanedAt = new Date().toISOString()
        if (trace.completedAt) trace.skipped = trace.expected - trace.scheduled
      }
      if (keepContext && park && demo && context.state === 'running') park()
      else if (context.state !== 'closed') void context.close()
    },
  }
}
