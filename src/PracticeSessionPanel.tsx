import { useSyncExternalStore } from 'react'
import { BeatIndicator } from './BeatIndicator'
import type { MetronomeSettings } from './audio/metronomeSettings'
import type { PracticeController } from './practice/controller'
import { elapsedTenths, type MidiSource, type NamedSource, type Session, type SessionData } from './practice/session'
import './PracticeSessionPanel.css'

type PracticePanelProps = {
  controller: PracticeController
  source: MidiSource
  settings: MetronomeSettings
  validTempo: boolean
}

const labels: Record<Session['phase'], string> = {
  idle: 'Idle', countIn: 'Count-in', running: 'Running', paused: 'Paused', completed: 'Completed',
}

function formatTime(seconds: number) {
  const tenths = elapsedTenths(seconds)
  const minutes = Math.floor(tenths / 600)
  const remainder = Math.floor(tenths / 10) % 60
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}.${tenths % 10}`
}

function describeSources(start: NamedSource | null, used: readonly NamedSource[]) {
  // Use stable IDs for comparison. Number namesakes locally to avoid exposing port IDs.
  const all = start ? [start, ...used] : used
  function label({ name, id }: NamedSource) {
    const ids = [...new Set(all.filter((item) => item.name === name).map((item) => item.id))]
    return ids.length > 1 ? `${name} (#${ids.indexOf(id) + 1})` : name
  }
  const changed = used.some(({ id, name }) => start?.id !== id || start.name !== name)
  return {
    initial: start && label(start),
    onHits: changed ? used.map(label).join(', ') : null,
  }
}

function Summary({ session }: { session: SessionData }) {
  const { config, instruments, devices, profiles } = session
  const rows = Object.entries(instruments).sort(([, a], [, b]) => b.hits - a.hits)
  const sources = describeSources(config.device, devices)
  const mappings = describeSources(config.profile, profiles)

  return (
    <section className="session-summary" aria-labelledby="summary-heading">
      <h3 id="summary-heading">Session summary</h3>
      <div className="summary-grid">
        <dl>
          {config.exercise && <>
            <div><dt>Exercise</dt><dd>{config.exercise.title} ({config.exercise.id})</dd></div>
            <div><dt>Measures</dt><dd>{config.exercise.range.start}–{config.exercise.range.end}</dd></div>
            <div><dt>Completed loops</dt><dd>{config.exercise.range.enabled
              ? Math.floor(session.bars / (config.exercise.range.end - config.exercise.range.start + 1)) : 0}</dd></div>
            <div><dt>Demo drums</dt><dd>{config.exercise.demo ? 'On' : 'Off'}</dd></div>
            <div><dt>Metronome</dt><dd>{config.exercise.withClick ? 'On' : 'Off'}</dd></div>
          </>}
          <div><dt>Subdivision</dt><dd>{config.subdivision}</dd></div>
          <div><dt>Count-in</dt><dd>{['Off', '1 bar', '2 bars'][config.countInBars]}</dd></div>
          <div><dt>Starting sound</dt><dd>{config.sound} · {config.volume}%</dd></div>
          <div><dt>Starting input</dt><dd>{sources.initial ?? 'No active MIDI input'}</dd></div>
          <div><dt>Starting profile</dt><dd>{mappings.initial ?? 'None'}</dd></div>
          {sources.onHits && (
            <div><dt>Hit sources</dt><dd>{sources.onHits}</dd></div>
          )}
          {mappings.onHits && (
            <div><dt>Profiles on hits</dt><dd>{mappings.onHits}</dd></div>
          )}
          <div><dt>Unmapped hits</dt><dd>{instruments.Unknown?.hits ?? 0}</dd></div>
        </dl>
        {rows.length === 0 ? (
          <p>No MIDI hits recorded during active practice.</p>
        ) : (
          <table>
            <caption className="visually-hidden">Session hits by instrument and articulation</caption>
            <thead><tr><th scope="col">Instrument</th><th scope="col">Articulations</th><th scope="col">Hits</th></tr></thead>
            <tbody>
              {rows.map(([instrument, { hits, articulations }]) => (
                <tr key={instrument}>
                  <th scope="row">{instrument}</th>
                  <td>{Object.entries(articulations).map(([name, count]) => `${name} × ${count}`).join(' · ') || '—'}</td>
                  <td>{hits}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}

export function PracticeSessionPanel({ controller, source, settings, validTempo }: PracticePanelProps) {
  const { subscribe, getTransport, getSession } = controller
  const { owner, status } = useSyncExternalStore(subscribe, getTransport, getTransport)
  const session = useSyncExternalStore(subscribe, getSession, getSession)
  const { phase } = session
  const data = phase === 'idle' ? null : session
  const config = data?.config ?? settings
  const pending = owner === 'practice' && status === 'starting'
  const starting = pending && phase !== 'paused'
  const label = pending ? (starting ? 'Starting…' : 'Resuming…') : labels[phase]

  return (
    <section className="panel practice" id="practice" aria-labelledby="practice-heading">
      <header>
        <h2 id="practice-heading">Practice Session</h2>
        <span role="status" data-phase={phase}>{label}</span>
        <div
          className="practice-actions"
          // A double-click can land on the next action, e.g. Finish then New Session.
          onClickCapture={(event) => {
            if (event.detail > 1) event.stopPropagation()
          }}
          onKeyDownCapture={(event) => {
            if (event.repeat && event.key === 'Enter') event.preventDefault()
          }}
        >
          {phase === 'idle' ? (
            <button type="button" className="primary" disabled={owner !== null || !validTempo}
              onClick={() => void controller.startPractice(settings, source)}>
              Start Practice
            </button>
          ) : phase === 'completed' ? (
            <button type="button" className="primary" onClick={controller.newSession}>New Session</button>
          ) : (
            <>
              {phase === 'paused' ? (
                <button type="button" className="primary" disabled={pending}
                  onClick={() => void controller.resume(settings)}>Resume</button>
              ) : (
                <button type="button" disabled={pending || phase !== 'running'} onClick={controller.pause}>Pause</button>
              )}
              <button type="button" onClick={controller.finish}>
                {phase === 'countIn' || starting ? 'Cancel' : 'Finish'}
              </button>
            </>
          )}
        </div>
      </header>

      {owner === 'practice' && (
        <BeatIndicator
          key={phase}
          meter={config.meter}
          subdivision={config.subdivision}
          countingBars={phase === 'countIn' && !pending ? config.countInBars : 0}
          readPosition={pending || phase === 'paused' ? undefined : controller.getPosition}
        />
      )}

      <dl className="session-stats">
        <div><dt>Active time</dt><dd>{formatTime(data?.seconds ?? 0)}</dd></div>
        <div><dt>MIDI hits</dt><dd>{data?.hits ?? 0}</dd></div>
        <div><dt>Completed bars</dt><dd>{data?.bars ?? 0}</dd></div>
        <div><dt>BPM</dt><dd>{config.bpm}</dd></div>
        <div><dt>Time signature</dt><dd>{config.meter}</dd></div>
      </dl>

      {phase === 'completed' ? <Summary session={session} /> : (
        <>
          {owner === 'standalone' && <p>Stop the standalone metronome to start practice.</p>}
          {owner === 'preview' && <p>Stop the exercise preview to start practice.</p>}
          {owner === 'practice' && status === 'error' && (
            <p role="alert" className="error">Audio interrupted. Your progress is saved here. Select Resume to retry.</p>
          )}
          {source.device ? (
            <p>Input · {source.device.name}{source.profile && ` · ${source.profile.name}`}</p>
          ) : (
            <p>No active MIDI input. You can practice with the click. Select a connected input to count hits.</p>
          )}
        </>
      )}
    </section>
  )
}
