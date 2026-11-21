import { useCallback, useEffect, useRef, useState } from 'react'
import { DrumMappingEditor } from './DrumMappingEditor'
import { LivePerformanceMonitor } from './LivePerformanceMonitor'
import { RecentDrumHits } from './RecentDrumHits'
import type { HistoryEntry } from './RecentDrumHits'
import { createDrumInput } from './midi/drumInput'
import { getActiveMappingProfile, toDrumMapping } from './midi/mappingProfiles'
import type { MappingProfiles } from './midi/mappingProfiles'
import { loadMappingProfiles, saveMappingProfiles } from './midi/mappingStorage'
import { parseMidiMessage } from './midi/midiParser'
import type { DrumMappingConfig, HiHatPedalPosition, NormalizedDrumHit } from './midi/midiTypes'
import { ROLAND_TD07_MAPPING } from './midi/rolandTd07'
import './App.css'

const MAX_EVENTS = 20

type HiHatReadings = {
  position: HiHatPedalPosition | null
  latestHit: NormalizedDrumHit | null
}

function getConnectedInputs(access: MIDIAccess) {
  return Array.from(access.inputs.values()).filter((input) => input.state === 'connected')
}

function getInputName(input: MIDIInput) {
  return input.name || input.manufacturer || `MIDI input ${input.id}`
}

function App() {
  const [access, setAccess] = useState<MIDIAccess | null>(null)
  const [inputs, setInputs] = useState<MIDIInput[]>([])
  const [selectedInput, setSelectedInput] = useState<MIDIInput | null>(null)
  const [events, setEvents] = useState<HistoryEntry[]>([])
  const [hiHatReadings, setHiHatReadings] = useState<(HiHatReadings & { input: MIDIInput }) | null>(null)
  const [requesting, setRequesting] = useState(false)
  const [accessError, setAccessError] = useState<string | null>(null)
  const [inputError, setInputError] = useState<string | null>(null)
  const [mappingSettings, setMappingSettings] = useState(loadMappingProfiles)
  const activeMapping = useRef<DrumMappingConfig | null>(null)
  const nextEventId = useRef(0)

  if (activeMapping.current === null) {
    activeMapping.current = toDrumMapping(getActiveMappingProfile(mappingSettings.profiles))
  }

  const applyMappingProfiles = useCallback((profiles: MappingProfiles) => {
    // Swap the mapping used by the existing MIDI listener without reopening the input.
    activeMapping.current = toDrumMapping(getActiveMappingProfile(profiles))
    setMappingSettings({ profiles, status: saveMappingProfiles(profiles) })
  }, [])

  const activeInput = inputs.find((input) => input.id === selectedInput?.id)
  const activeHiHat = hiHatReadings?.input === activeInput ? hiHatReadings : null
  const supportsMidi = typeof navigator.requestMIDIAccess === 'function'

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
    let cancelled = false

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

    function handleInputStateChange() {
      if (input.state === 'disconnected') resetHiHat()
    }

    function handleMessage(message: MIDIMessageEvent) {
      const { data, timeStamp } = message
      if (!data || input.state !== 'connected') return

      const event = drumInput.process(parseMidiMessage(data, timeStamp), activeMapping.current ?? undefined)
      if (!event) return

      if (event.type === 'pedal') {
        updateHiHatReadings({ position: event.position })
        return
      }

      const entry: HistoryEntry = { ...event.hit, id: nextEventId.current++ }
      setEvents((previous) => [entry, ...previous].slice(0, MAX_EVENTS))
      if (entry.pedalPosition !== undefined) updateHiHatReadings({ latestHit: entry })
    }

    input.addEventListener('midimessage', handleMessage)
    input.addEventListener('statechange', handleInputStateChange)
    void input.open().then(
      () => {
        if (!cancelled) setInputError(null)
      },
      () => {
        if (!cancelled) {
          setInputError(
            `Could not open ${getInputName(input)}. Check whether another app is using it, then clear the selection and try again.`,
          )
        }
      },
    )

    return () => {
      cancelled = true
      input.removeEventListener('midimessage', handleMessage)
      input.removeEventListener('statechange', handleInputStateChange)
      resetHiHat()
      // A disconnected input may reject close().
      void input.close().catch(() => {})
    }
  }, [activeInput])

  let status = 'Request MIDI access to see available devices.'
  if (!supportsMidi) {
    status = window.isSecureContext
      ? 'Web MIDI is unavailable in this browser. Try Chrome or Edge.'
      : 'Web MIDI requires a secure page. Open the app on localhost or HTTPS.'
  } else if (requesting) {
    status = 'Waiting for MIDI permission…'
  } else if (activeInput) {
    status =
      activeInput.connection === 'open'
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
                setSelectedInput(input ?? null)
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
        onChange={applyMappingProfiles}
      />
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
