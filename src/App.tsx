import { useEffect, useRef, useState } from 'react'
import { mapDrumHit } from './midi/drumMapping'
import { parseMidiMessage } from './midi/midiParser'
import type { NormalizedDrumHit } from './midi/midiTypes'
import { ROLAND_TD07_MAPPING } from './midi/rolandTd07'
import './App.css'

const MAX_EVENTS = 20

type HistoryEntry = NormalizedDrumHit & { id: number }

function formatMidiBytes(bytes: readonly number[]) {
  return bytes.map((byte) => byte.toString(16).padStart(2, '0')).join(' ').toUpperCase()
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
  const [requesting, setRequesting] = useState(false)
  const [accessError, setAccessError] = useState<string | null>(null)
  const [inputError, setInputError] = useState<string | null>(null)
  const nextEventId = useRef(0)

  const activeInput = inputs.find((input) => input.id === selectedInput?.id)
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

    let cancelled = false

    function handleMessage(message: MIDIMessageEvent) {
      const { data, timeStamp } = message
      if (!data) return

      const parsed = parseMidiMessage(data, timeStamp)
      if (parsed?.type !== 'note-on') return

      const event: HistoryEntry = {
        ...mapDrumHit(parsed, ROLAND_TD07_MAPPING),
        id: nextEventId.current++,
      }
      setEvents((previous) => [event, ...previous].slice(0, MAX_EVENTS))
    }

    activeInput.addEventListener('midimessage', handleMessage)
    void activeInput.open().then(
      () => {
        if (!cancelled) setInputError(null)
      },
      () => {
        if (!cancelled) {
          setInputError(
            `Could not open ${getInputName(activeInput)}. Check whether another app is using it, then clear the selection and try again.`,
          )
        }
      },
    )

    return () => {
      cancelled = true
      activeInput.removeEventListener('midimessage', handleMessage)
      // A disconnected input may reject close().
      void activeInput.close().catch(() => {})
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
        <h2 id="input-heading">MIDI input</h2>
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

      <section className="panel" aria-labelledby="events-heading">
        <div className="log-heading">
          <h2 id="events-heading">Recent Note On events</h2>
          <span>{events.length} / {MAX_EVENTS}</span>
        </div>
        <div className="event-table" role="region" tabIndex={0} aria-labelledby="events-heading">
          <table>
            <thead>
              <tr>
                <th scope="col">Note number</th>
                <th scope="col">Instrument</th>
                <th scope="col">Articulation</th>
                <th scope="col">Velocity</th>
                <th scope="col">Channel</th>
                <th scope="col">Timestamp (ms)</th>
                <th scope="col">Raw bytes (hex)</th>
              </tr>
            </thead>
            <tbody>
              {events.length === 0 && (
                <tr><td colSpan={7}>Play a pad on the selected input to see events here.</td></tr>
              )}
              {events.map((event) => (
                <tr key={event.id}>
                  <td>{event.note}</td>
                  <td>{event.instrument}</td>
                  <td>{event.articulation ?? '—'}</td>
                  <td>{event.velocity}</td>
                  <td>{event.channel}</td>
                  <td>{event.timestamp.toFixed(2)}</td>
                  <td><code>{formatMidiBytes(event.bytes)}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  )
}

export default App
