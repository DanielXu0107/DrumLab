import { memo, useEffect, useState } from 'react'
import { BeatIndicator } from './BeatIndicator'
import { isSound, SOUNDS } from './audio/clickSounds'
import { isMeter, METERS } from './audio/meter'
import { createMetronome, isValidBpm, MAX_BPM, MIN_BPM, type MetronomeStatus } from './audio/metronome'
import {
  DEFAULT_SETTINGS, loadSettings, saveSettings, stepTempo, type MetronomeSettings,
} from './audio/metronomeSettings'
import './Metronome.css'

const meters = Object.keys(METERS).filter(isMeter)
const sounds = Object.keys(SOUNDS).filter(isSound)

type ChoicesProps<T extends string> = {
  label: string
  options: T[]
  selected: T
  disabled?: boolean
  onSelect: (value: T) => void
}

function Choices<T extends string>({ label, options, selected, disabled, onSelect }: ChoicesProps<T>) {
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
            <span>{option}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export const Metronome = memo(function Metronome() {
  const [settings, setSettings] = useState(loadSettings)
  const { bpm, meter, sound, volume } = settings
  const [draft, setDraft] = useState<string | null>(null)
  const [saved, setSaved] = useState(true)
  const [status, setStatus] = useState<MetronomeStatus>('stopped')
  const [engine] = useState(() => createMetronome(setStatus))
  useEffect(() => engine.dispose, [engine])

  const valid = draft === null || isValidBpm(Number(draft))
  const active = status === 'running' || status === 'starting'

  function update(change: Partial<MetronomeSettings>) {
    const next = { ...settings, ...change }
    setSettings(next)
    setSaved(saveSettings(next))
  }

  function changeTempo(next: number) {
    setDraft(null)
    update({ bpm: next })
  }

  return (
    <section className="panel metronome" aria-labelledby="metronome-heading">
      <header>
        <h2 id="metronome-heading">Metronome</h2>
        <span role="status" data-running={status === 'running'}>
          {status === 'starting' ? 'Starting…' : status === 'running' ? 'Running' : 'Stopped'}
        </span>
        <div className="metro-transport">
          <button
            type="button"
            disabled={active || !valid}
            onClick={() => void engine.start(bpm, volume / 100, meter, sound)}
          >
            <svg aria-hidden="true" viewBox="0 0 16 16"><path d="M3 1.5v13L14 8z" /></svg>
            Start
          </button>
          <button type="button" disabled={!active} onClick={engine.stop}>
            <svg aria-hidden="true" viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12" rx="1" /></svg>
            Stop
          </button>
        </div>
      </header>

      <BeatIndicator
        key={status}
        meter={meter}
        readPosition={status === 'running' ? engine.getPosition : undefined}
      />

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
        </div>

        <div>
          <Choices
            label="Time signature" options={meters} selected={meter} disabled={active}
            onSelect={(meter) => update({ meter })}
          />
          <p>
            {meter === '6/8'
              ? 'Quarter-note BPM. Six eighth-note clicks per bar. Strong accent on 1, lighter accent on 4.'
              : 'One click per quarter note. Beat 1 is accented.'}
          </p>
        </div>

        <div>
          <Choices
            label="Click sound" options={sounds} selected={sound}
            onSelect={(sound) => {
              engine.setSound(sound)
              update({ sound })
            }}
          />
          <label className="metro-range">
            Volume
            <input
              type="range" min="0" max="100" value={volume} aria-valuetext={`${volume}%`}
              onChange={(event) => {
                const volume = event.currentTarget.valueAsNumber
                engine.setVolume(volume / 100)
                update({ volume })
              }}
            />
            <span aria-hidden="true">{volume}%</span>
          </label>
        </div>
      </div>
      {active && <p className="metro-hint">Stop to change tempo or time signature.</p>}
      {!saved && <p className="error" role="status">Settings are available for this session only.</p>}
      {status === 'error' && (
        <p className="error" role="alert">Audio unavailable. Check browser sound permissions and try Start again.</p>
      )}
    </section>
  )
})
