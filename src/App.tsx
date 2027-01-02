import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DrumMappingEditor } from './DrumMappingEditor'
import { ExerciseLibrary } from './ExerciseLibrary'
import { LivePerformanceMonitor } from './LivePerformanceMonitor'
import { Metronome } from './Metronome'
import type { MidiLearnControls } from './MidiLearnPanel'
import { RecentDrumHits } from './RecentDrumHits'
import type { HistoryEntry } from './RecentDrumHits'
import { createDrumInput } from './midi/drumInput'
import { getActiveMappingProfile, toDrumMapping } from './midi/mappingProfiles'
import type { MappingProfiles } from './midi/mappingProfiles'
import { createMappingProfileStore } from './midi/mappingStorage'
import {
  captureMidiLearn,
  confirmMidiLearn,
  invalidateMidiLearn,
  MIDI_LEARN_IDLE,
  retryMidiLearn,
  startMidiLearn,
} from './midi/midiLearn'
import type { MidiLearnDevice, MidiLearnState } from './midi/midiLearn'
import { createMidiInputOpener, listenToMidiInput } from './midi/midiPortLifecycle'
import { parseMidiMessage } from './midi/midiParser'
import type { HiHatPedalPosition, NormalizedDrumHit } from './midi/midiTypes'
import { ROLAND_TD07_MAPPING } from './midi/rolandTd07'
import { createPracticeController } from './practice/controller'
import './App.css'

const MAX_EVENTS = 20

type HiHatReadings = {
  position: HiHatPedalPosition | null
  latestHit: NormalizedDrumHit | null
}

type InputSession = MidiLearnDevice & { input: MIDIInput }

function getConnectedInputs(access: MIDIAccess) {
  return Array.from(access.inputs.values()).filter((input) => input.state === 'connected')
}

function getInputName(input: MIDIInput) {
  return input.name || input.manufacturer || `MIDI input ${input.id}`
}

function describeInput(input: MIDIInput) {
  return { id: input.id, name: getInputName(input) }
}

function getMapping(profiles: MappingProfiles) {
  const profile = getActiveMappingProfile(profiles)
  return { profile, mapping: toDrumMapping(profile) }
}

function App() {
  const [access, setAccess] = useState<MIDIAccess | null>(null)
  const [inputs, setInputs] = useState<MIDIInput[]>([])
  const [selectedInput, setSelectedInput] = useState<MIDIInput | null>(null)
  const [listeningInput, setListeningInput] = useState<MIDIInput | null>(null)
  const [inputGeneration, setInputGeneration] = useState(0)
  const [events, setEvents] = useState<HistoryEntry[]>([])
  const [hiHatReadings, setHiHatReadings] = useState<(HiHatReadings & { input: MIDIInput }) | null>(null)
  const [requesting, setRequesting] = useState(false)
  const [accessError, setAccessError] = useState<string | null>(null)
  const [inputError, setInputError] = useState<string | null>(null)
  const [openInput] = useState(createMidiInputOpener)
  const [mappingStore] = useState(createMappingProfileStore)
  const [mappingSettings, setMappingSettings] = useState(mappingStore.settings)
  const [practice] = useState(() => createPracticeController())
  useEffect(() => {
    document.addEventListener('freeze', practice.interrupt)
    window.addEventListener('pagehide', practice.interrupt)
    return () => {
      document.removeEventListener('freeze', practice.interrupt)
      window.removeEventListener('pagehide', practice.interrupt)
      practice.dispose()
    }
  }, [practice])
  const activeMapping = useRef<ReturnType<typeof getMapping> | null>(null)
  const nextEventId = useRef(0)
  const [learnState, setLearnState] = useState<MidiLearnState>(MIDI_LEARN_IDLE)
  const currentLearnState = useRef(learnState)
  const activeInputSession = useRef<InputSession | null>(null)

  if (activeMapping.current === null) {
    activeMapping.current = getMapping(mappingSettings.profiles)
  }

  const transitionLearn = useCallback((next: MidiLearnState) => {
    if (currentLearnState.current === next) return
    // MIDI events can arrive before React renders the previous capture.
    currentLearnState.current = next
    setLearnState(next)
  }, [])

  const applyMappingProfiles = useCallback((profiles: MappingProfiles) => {
    transitionLearn(invalidateMidiLearn(currentLearnState.current, 'Mapping settings changed. Start MIDI Learn again.'))
    // Swap the mapping used by the existing MIDI listener without reopening the input.
    activeMapping.current = getMapping(profiles)
    setMappingSettings({ profiles, status: mappingStore.save(profiles) })
  }, [mappingStore, transitionLearn])

  const showImportedProfiles = useCallback((profiles: MappingProfiles) => {
    // Import has already saved the library and kept its active profile.
    setMappingSettings({ profiles, status: 'saved' })
  }, [])

  const activeInput = inputs.find((input) => input.id === selectedInput?.id && input.state === 'connected')
  const activeHiHat = hiHatReadings?.input === activeInput ? hiHatReadings : null
  const supportsMidi = typeof navigator.requestMIDIAccess === 'function'
  const inputReady = activeInput === listeningInput &&
    activeInput?.state === 'connected' && activeInput.connection === 'open'
  const profiles = mappingSettings.profiles
  const practiceSource = useMemo(() => ({
    device: inputReady && activeInput ? describeInput(activeInput) : null,
    profile: getActiveMappingProfile(profiles),
  }), [activeInput, inputReady, profiles])

  const midiLearn = useMemo<MidiLearnControls>(() => {
    const profile = getActiveMappingProfile(profiles)

    function currentDevice() {
      const source = activeInputSession.current
      return inputReady && source && source.input === activeInput &&
        source.input.state === 'connected' && source.input.connection === 'open' ? source : null
    }

    return {
      state: learnState,
      ready: inputReady,
      onStart(target) {
        const { type } = currentLearnState.current
        if (type === 'listening' || type === 'captured') return
        transitionLearn(startMidiLearn(currentDevice(), profile, target, performance.now()))
      },
      onRetry() {
        transitionLearn(retryMidiLearn(currentLearnState.current, currentDevice(), profile, performance.now()))
      },
      onCancel() {
        transitionLearn(MIDI_LEARN_IDLE)
      },
      onConfirm(capture, conflict) {
        if (currentLearnState.current !== capture) return

        const result = confirmMidiLearn(capture, currentDevice(), profiles, conflict)
        if (result.type === 'updated') {
          transitionLearn(MIDI_LEARN_IDLE)
          if (result.profiles !== profiles) applyMappingProfiles(result.profiles)
        } else {
          const message = result.type === 'invalid'
            ? result.message
            : 'The existing assignment changed. Start MIDI Learn again.'
          transitionLearn({ type: 'error', message })
        }
      },
    }
  }, [activeInput, applyMappingProfiles, inputReady, learnState, profiles, transitionLearn])

  async function requestMidiAccess() {
    setRequesting(true)
    setAccessError(null)

    try {
      const midiAccess = await navigator.requestMIDIAccess({ sysex: false })
      setInputs(getConnectedInputs(midiAccess))
      setAccess(midiAccess)
    } catch (error) {
      if (
        error instanceof DOMException &&
        ['NotAllowedError', 'SecurityError'].includes(error.name)
      ) {
        setAccessError(
          'MIDI access was denied. Allow MIDI in your browser’s site settings and try again.',
        )
      } else {
        setAccessError(
          'Could not get MIDI access. Check that your device is connected and try again.',
        )
      }
    } finally {
      setRequesting(false)
    }
  }

  useEffect(() => {
    if (!access) return

    const refreshInputs = () => setInputs(getConnectedInputs(access))

    access.addEventListener('statechange', refreshInputs)
    refreshInputs()

    return () => access.removeEventListener('statechange', refreshInputs)
  }, [access])

  useEffect(() => {
    if (!activeInput) return
    const input = activeInput

    const drumInput = createDrumInput(ROLAND_TD07_MAPPING)
    const device = describeInput(input)
    const source: InputSession = { input, deviceId: input.id, connectionId: Symbol() }
    activeInputSession.current = source

    function updateHiHatReadings(update: Partial<HiHatReadings>) {
      setHiHatReadings((previous) => {
        const readings = previous?.input === input
          ? previous
          : { input, position: null, latestHit: null }
        return { ...readings, ...update }
      })
    }

    function resetHiHat() {
      drumInput.reset()
      setHiHatReadings((previous) => previous?.input === input ? null : previous)
    }

    function handleMessage(message: MIDIMessageEvent) {
      const { data, timeStamp } = message
      if (!data || activeInputSession.current !== source ||
        input.state !== 'connected' || input.connection !== 'open') return

      const parsed = parseMidiMessage(data, timeStamp)
      if (currentLearnState.current.type === 'listening') {
        transitionLearn(captureMidiLearn(currentLearnState.current, source, parsed))
      }
      const current = activeMapping.current
      const event = drumInput.process(parsed, current?.mapping)
      if (!event) return

      if (event.type === 'pedal') {
        updateHiHatReadings({ position: event.position })
        return
      }

      practice.recordHit(event.hit, { device, profile: current?.profile ?? null })
      const entry: HistoryEntry = { ...event.hit, id: nextEventId.current++ }
      setEvents((previous) => [entry, ...previous].slice(0, MAX_EVENTS))
      if (entry.pedalPosition !== undefined) updateHiHatReadings({ latestHit: entry })
    }

    const release = listenToMidiInput(input, openInput, {
      message: handleMessage,
      opened() {
        if (activeInputSession.current !== source) return
        setListeningInput(input)
        setInputError(null)
      },
      failed() {
        if (activeInputSession.current === source) {
          setInputError(
            `Could not open ${getInputName(input)}. Check whether another app is using it, then clear the selection and try again.`,
          )
        }
      },
      disconnected() {
        if (activeInputSession.current !== source) return
        activeInputSession.current = null
        transitionLearn(invalidateMidiLearn(currentLearnState.current, 'MIDI input disconnected. Reconnect to learn again.'))
        resetHiHat()
        setListeningInput(null)
        // React can batch disconnect + reconnect with the same MIDIInput object.
        setInputGeneration((previous) => previous + 1)
      },
    })

    return () => {
      release()
      setListeningInput((current) => current === input ? null : current)
      resetHiHat()
      if (activeInputSession.current === source) {
        activeInputSession.current = null
        transitionLearn(invalidateMidiLearn(currentLearnState.current, 'MIDI input changed. Start MIDI Learn again.'))
      }
    }
  }, [activeInput, inputGeneration, openInput, practice, transitionLearn])

  let status = 'Request MIDI access to see available devices.'
  if (!supportsMidi) {
    status = window.isSecureContext
      ? 'Web MIDI is unavailable in this browser. Try Chrome or Edge.'
      : 'Web MIDI requires a secure page. Open the app on localhost or HTTPS.'
  } else if (requesting) {
    status = 'Waiting for MIDI permission…'
  } else if (activeInput) {
    status =
      inputReady
        ? `Listening to ${getInputName(activeInput)}.`
        : `Opening ${getInputName(activeInput)}…`
  } else if (selectedInput) {
    status = `${getInputName(selectedInput)} disconnected. Reconnect it or choose another input.`
  } else if (access) {
    status = inputs.length
      ? 'Choose an available MIDI input.'
      : 'No MIDI inputs found. Connect and turn on your device.'
  }

  const error = accessError ?? (activeInput ? inputError : null)

  return (
    <main className="monitor">
      <header>
        <h1>DrumLab</h1>
        <p>Web MIDI input monitor</p>
      </header>

      <section className="panel" aria-labelledby="input-heading">
        <h2 id="input-heading">MIDI Device Connection</h2>
        <div className="input-controls">
          <button
            type="button"
            onClick={requestMidiAccess}
            disabled={!supportsMidi || requesting || access !== null}
          >
            {access ? 'MIDI access granted' : 'Request MIDI access'}
          </button>
          <label>
            Device
            <select
              value={selectedInput?.id ?? ''}
              disabled={inputs.length === 0}
              onChange={(event) => {
                const input = inputs.find((input) => input.id === event.target.value)
                if ((input?.id ?? '') === (selectedInput?.id ?? '')) return

                activeInputSession.current = null
                transitionLearn(invalidateMidiLearn(currentLearnState.current, 'MIDI input changed. Start MIDI Learn again.'))
                setSelectedInput(input ?? null)
                setListeningInput(null)
                setInputError(null)
                setEvents([])
                setHiHatReadings(null)
              }}
            >
              <option value="">Choose an input</option>
              {selectedInput && !activeInput && (
                <option value={selectedInput.id} disabled>
                  {getInputName(selectedInput)} (disconnected)
                </option>
              )}
              {inputs.map((input) => (
                <option key={input.id} value={input.id}>
                  {getInputName(input)}
                </option>
              ))}
            </select>
          </label>
        </div>
        {error ? (
          <p className="error" role="alert">{error}</p>
        ) : (
          <p role="status">{status}</p>
        )}
      </section>

      <DrumMappingEditor
        profiles={mappingSettings.profiles}
        saveStatus={mappingSettings.status}
        save={mappingStore.save}
        onChange={applyMappingProfiles}
        onImported={showImportedProfiles}
        midiLearn={midiLearn}
      />
      <ExerciseLibrary controller={practice} source={practiceSource} />
      <Metronome controller={practice} source={practiceSource} />
      <LivePerformanceMonitor
        latestHit={events[0] ?? null}
        pedalPosition={activeHiHat?.position ?? null}
        latestHiHatHit={activeHiHat?.latestHit ?? null}
      />
      <RecentDrumHits events={events} limit={MAX_EVENTS} />
    </main>
  )
}

export default App
