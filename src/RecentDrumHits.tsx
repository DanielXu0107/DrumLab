import { memo, useState } from 'react'
import type { TrackedDrumHit } from './midi/midiTypes'

export type HistoryEntry = TrackedDrumHit & { id: number }

type RecentDrumHitsProps = {
  events: readonly HistoryEntry[]
  limit: number
}

function formatMidiBytes(bytes: readonly number[]) {
  return bytes.map((byte) => byte.toString(16).padStart(2, '0')).join(' ').toUpperCase()
}

export const RecentDrumHits = memo(function RecentDrumHits({ events, limit }: RecentDrumHitsProps) {
  const [debug, setDebug] = useState(false)

  return (
    <section className="panel" aria-labelledby="events-heading">
      <div className="log-heading">
        <div className="log-title">
          <h2 id="events-heading">Recent Drum Hits</h2>
          <span>{events.length} / {limit}</span>
        </div>
        <fieldset className="history-view">
          <legend className="visually-hidden">History view</legend>
          <label>
            <input
              className="visually-hidden"
              type="radio"
              name="history-view"
              checked={!debug}
              onChange={() => setDebug(false)}
            />
            <span>Basic View</span>
          </label>
          <label>
            <input
              className="visually-hidden"
              type="radio"
              name="history-view"
              checked={debug}
              onChange={() => setDebug(true)}
            />
            <span>Debug View</span>
          </label>
        </fieldset>
      </div>
      <div
        className={debug ? 'event-table event-table--debug' : 'event-table event-table--basic'}
        role={debug ? 'region' : undefined}
        tabIndex={debug ? 0 : undefined}
        aria-label={debug ? 'Debug hit history' : undefined}
      >
        <table>
          <caption className="visually-hidden">Recent Note On events</caption>
          <thead>
            <tr>
              {debug && <th scope="col">MIDI Note</th>}
              <th scope="col">Instrument</th>
              <th scope="col">Articulation</th>
              <th scope="col">Velocity</th>
              {debug && (
                <>
                  <th scope="col">Channel</th>
                  <th scope="col">Timestamp (ms)</th>
                  <th scope="col">Raw MIDI Bytes (hex)</th>
                </>
              )}
              <th scope="col">Pedal CC4</th>
            </tr>
          </thead>
          <tbody>
            {events.length === 0 && (
              <tr>
                <td colSpan={debug ? 8 : 4}>Play a pad on the selected input to see hits here.</td>
              </tr>
            )}
            {events.map((event) => (
              <tr key={event.id}>
                {debug && <td>{event.note}</td>}
                <td className="hit-instrument">{event.instrument}</td>
                <td>{event.articulation ?? '—'}</td>
                <td>{event.velocity}</td>
                {debug && (
                  <>
                    <td>{event.channel}</td>
                    <td>{event.timestamp.toFixed(2)}</td>
                    <td><code>{formatMidiBytes(event.bytes)}</code></td>
                  </>
                )}
                <td>
                  {event.pedalPosition === null ? 'Unknown' : event.pedalPosition?.value ?? '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
})
