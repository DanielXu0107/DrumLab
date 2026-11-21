import { memo } from 'react'
import type { HiHatPedalPosition, NormalizedDrumHit } from './midi/midiTypes'

type HiHatMonitorProps = {
  position: HiHatPedalPosition | null
  latestHit: NormalizedDrumHit | null
  displayRange: Readonly<{ min: number; max: number }>
}

export const HiHatMonitor = memo(function HiHatMonitor({
  position,
  latestHit,
  displayRange,
}: HiHatMonitorProps) {
  const { min, max } = displayRange
  const meterValue = position ? Math.min(max, Math.max(min, position.value)) : null
  const percent = meterValue === null ? null : Math.round(100 * (meterValue - min) / (max - min))

  return (
    <section className="performance-card" aria-labelledby="hi-hat-heading">
      <h3 id="hi-hat-heading">Hi-Hat Pedal Monitor</h3>
      <dl className="hi-hat-readings">
        <div>
          <dt>Raw CC4</dt>
          <dd>{position?.value ?? 'Unknown'}</dd>
        </div>
        <div>
          <dt>MIDI channel</dt>
          <dd>{position?.channel ?? '—'}</dd>
        </div>
        <div>
          <dt>Pedal position</dt>
          <dd>{percent === null ? '—' : `${percent}%`}</dd>
        </div>
        <div>
          <dt>Latest articulation</dt>
          <dd>{latestHit?.articulation ? `${latestHit.articulation} (ch. ${latestHit.channel})` : '—'}</dd>
        </div>
      </dl>
      <div className="pedal-visual">
        {meterValue === null ? (
          <div className="pedal-track" aria-hidden="true" />
        ) : (
          <meter
            className="pedal-meter"
            aria-label="Hi-hat pedal position"
            aria-valuetext={`${percent}% toward closed`}
            min={min}
            max={max}
            value={meterValue}
          />
        )}
        <div className="pedal-scale">
          <span>Open · {min}</span>
          <span>{max} · Closed</span>
        </div>
      </div>
      {meterValue === null && (
        <p className="pedal-status">Pedal data unavailable. Move the hi-hat pedal to send CC4.</p>
      )}
    </section>
  )
})
