import { memo, useEffect, useState, useSyncExternalStore } from 'react'
import { BeatIndicator } from './BeatIndicator'
import { PracticeSessionPanel } from './PracticeSessionPanel'
import type { PracticeController } from './practice/controller'
import type { MidiSource } from './practice/session'
import { isSound, SOUNDS } from './audio/clickSounds'
import { isMeter, METERS } from './audio/meter'
import { isValidBpm, MAX_BPM, MIN_BPM, type MetronomeStatus } from './audio/metronome'
import {
  DEFAULT_SETTINGS, loadSettings, saveSettings, stepTempo, type MetronomeSettings,
} from './audio/metronomeSettings'
import { isSubdivision, TICKS_PER_CLICK } from './audio/rhythm'
import './Metronome.css'

const meters = Object.keys(METERS).filter(isMeter)
const sounds = Object.keys(SOUNDS).filter(isSound)
const subdivisions = Object.keys(TICKS_PER_CLICK).filter(isSubdivision)
const statusText: Record<MetronomeStatus, string> = {
  stopped: 'Stopped', starting: 'Starting…', countIn: 'Count-in', playing: 'Playing', error: 'Stopped',
}

type ChoicesProps<T extends string | number> = {
  label: string
  options: readonly T[]
  labels?: Record<T, string>
  selected: T
  disabled?: boolean
  onSelect: (value: T) => void
}

function Choices<T extends string | number>({
  label, options, labels, selected, disabled, onSelect,
}: ChoicesProps<T>) {
  return (
    <fieldset disabled={disabled} className="metro-choices">
      <legend>{label}</legend>
      <div>
        {options.map((option) => (
          <label key={option}>
            <input
              type="radio"
              className="visually-hidden"
              name={label}
              value={option}
              checked={selected === option}
              onChange={() => onSelect(option)}
            />
            <span>{labels?.[option] ?? option}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

type MetronomeProps = {
  controller: PracticeController
  source: MidiSource
}

export const Metronome = memo(function Metronome({ controller, source }: MetronomeProps) {
  const [settings, setSettings] = useState(loadSettings)
  const { bpm, meter, sound, volume, subdivision, countInBars } = settings
  const [draft, setDraft] = useState<string | null>(null)
  const [saved, setSaved] = useState(true)
  const { owner, status } = useSyncExternalStore(
    controller.subscribe, controller.getTransport, controller.getTransport,
  )

  const valid = draft === null || isValidBpm(Number(draft))
  const running = status === 'playing' || status === 'countIn'
  const active = owner !== null
  const practicing = owner === 'practice'
  const previewing = owner === 'preview'

  useEffect(() => {
    controller.setSound(sound)
    controller.setVolume(volume / 100)
  }, [controller, sound, volume])

  function update(change: Partial<MetronomeSettings>) {
    const next = { ...settings, ...change }
    setSettings(next)
    setSaved(saveSettings(next))
  }

  function changeTempo(next: number) {
    setDraft(null)
    update({ bpm: next })
  }

  const controls = (
    <section className="panel metronome" aria-labelledby="metronome-heading">
      <header>
        <h2 id="metronome-heading">Metronome</h2>
        <span role="status" data-phase={status}>
          {previewing ? 'Exercise preview' : practicing ? 'Practice mode' : statusText[status]}
        </span>
        {previewing ? (
          <a className="metro-link" href="#exercise-preview">Preview controls ↑</a>
        ) : practicing ? <a className="metro-link" href="#practice">Practice controls ↓</a> : (
          <div className="metro-transport">
            <button
              type="button"
              disabled={active || !valid}
              onClick={() => void controller.startStandalone(settings)}
            >
              <svg aria-hidden="true" viewBox="0 0 16 16"><path d="M3 1.5v13L14 8z" /></svg>
              Start
            </button>
            <button type="button" disabled={!active} onClick={controller.stopStandalone}>
              <svg aria-hidden="true" viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12" rx="1" /></svg>
              Stop
            </button>
          </div>
        )}
      </header>

      {previewing ? (
        <p className="metro-lock">The preview uses the exercise tempo and meter. Stop it to use the standalone metronome.</p>
      ) : practicing ? (
        <p className="metro-lock">Sound and volume stay adjustable. Finish practice to change the rhythm.</p>
      ) : (
        <BeatIndicator
          key={running ? 'running' : 'idle'}
          meter={meter}
          subdivision={subdivision}
          countingBars={status === 'countIn' ? countInBars : 0}
          readPosition={running ? controller.getPosition : undefined}
        />
      )}

      <div className="metro-controls">
        <div>
          <div className="metro-label">
            <label htmlFor="tempo">Tempo (BPM)</label>
            <button type="button" disabled={active} onClick={() => changeTempo(DEFAULT_SETTINGS.bpm)}>
              Reset to 120
            </button>
          </div>
          <div className="metro-stepper">
            <button
              type="button" aria-label="Decrease by 5 BPM" disabled={active || bpm <= MIN_BPM}
              onClick={() => changeTempo(stepTempo(bpm, -5))}
            >−5</button>
            <input
              id="tempo" type="number" min={MIN_BPM} max={MAX_BPM} step="any"
              value={draft ?? bpm} disabled={active}
              aria-invalid={!valid} aria-describedby={valid ? undefined : 'tempo-error'}
              onChange={(event) => {
                const { value, valueAsNumber } = event.currentTarget
                setDraft(value)
                if (isValidBpm(valueAsNumber)) update({ bpm: valueAsNumber })
              }}
              onBlur={() => { if (valid) setDraft(null) }}
            />
            <button
              type="button" aria-label="Increase by 5 BPM" disabled={active || bpm >= MAX_BPM}
              onClick={() => changeTempo(stepTempo(bpm, 5))}
            >+5</button>
          </div>
          <div className="metro-range">
            <span>{MIN_BPM}</span>
            <input
              type="range" aria-label="Tempo slider" aria-valuetext={`${bpm} BPM`}
              min={MIN_BPM} max={MAX_BPM} step="any" value={bpm} disabled={active}
              onChange={(event) => changeTempo(Math.round(event.currentTarget.valueAsNumber))}
            />
            <span>{MAX_BPM}</span>
          </div>
          {!valid && <p className="error" id="tempo-error">Enter a tempo from {MIN_BPM} to {MAX_BPM} BPM.</p>}
          <label className="metro-range">
            Volume
            <input
              type="range" min="0" max="100" value={volume} aria-valuetext={`${volume}%`}
              onChange={(event) => update({ volume: event.currentTarget.valueAsNumber })}
            />
            <span aria-hidden="true">{volume}%</span>
          </label>
        </div>

        <div>
          <Choices
            label="Time signature" options={meters} selected={meter} disabled={active}
            onSelect={(meter) => update({ meter })}
          />
          <Choices
            label="Subdivision" options={subdivisions} selected={subdivision} disabled={active}
            labels={{ '1/4': 'Quarter', '1/8': 'Eighth', '1/16': 'Sixteenth' }}
            onSelect={(subdivision) => update({ subdivision })}
          />
        </div>

        <div>
          <Choices
            label="Click sound" options={sounds} selected={sound}
            onSelect={(sound) => update({ sound })}
          />
          <Choices
            label="Count-in" options={[0, 1, 2] as const} selected={countInBars} disabled={active}
            labels={{ 0: 'Off', 1: '1 Bar', 2: '2 Bars' }}
            onSelect={(countInBars) => update({ countInBars })}
          />
        </div>
      </div>
      {!previewing && meter === '6/8' && (
        <p>
          Quarter-note BPM. {subdivision === '1/4'
            ? 'Three clicks on positions 1, 3 and 5 per bar, distinct from the usual two dotted-quarter beats.'
            : 'Six eighth-note positions per bar. Strong accent on 1, lighter accent on 4.'}
          {countInBars > 0 && ' Count-in always sounds all six positions.'}
        </p>
      )}
      {owner === 'standalone' && <p>Stop to change tempo, time signature, subdivision or count-in.</p>}
      {!saved && <p className="error" role="status">Settings are available for this session only.</p>}
      {status === 'error' && !practicing && (
        <p className="error" role="alert">Audio interrupted or unavailable. Check browser sound permissions and try again.</p>
      )}
    </section>
  )

  return (
    <>
      {controls}
      <PracticeSessionPanel controller={controller} source={source} settings={settings} validTempo={valid} />
    </>
  )
})
