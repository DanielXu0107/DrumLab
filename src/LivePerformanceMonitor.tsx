import { HiHatMonitor } from './HiHatMonitor'
import type { HiHatPedalPosition, NormalizedDrumHit } from './midi/midiTypes'
import { ROLAND_TD07_PEDAL_DISPLAY_RANGE } from './midi/rolandTd07'

type LivePerformanceMonitorProps = {
  latestHit: NormalizedDrumHit | null
  pedalPosition: HiHatPedalPosition | null
  latestHiHatHit: NormalizedDrumHit | null
}

export function LivePerformanceMonitor({
  latestHit,
  pedalPosition,
  latestHiHatHit,
}: LivePerformanceMonitorProps) {
  return (
    <section className="panel" aria-labelledby="performance-heading">
      <h2 id="performance-heading">Live Performance Monitor</h2>
      <div className="performance-grid">
        <section className="performance-card" aria-labelledby="latest-hit-heading">
          <h3 id="latest-hit-heading">Latest hit</h3>
          <dl className="latest-hit-readings">
            <div className="latest-instrument">
              <dt>Instrument</dt>
              <dd>{latestHit?.instrument ?? '—'}</dd>
            </div>
            <div>
              <dt>Articulation</dt>
              <dd>{latestHit?.articulation ?? '—'}</dd>
            </div>
            <div>
              <dt>Velocity</dt>
              <dd>{latestHit?.velocity ?? '—'}</dd>
            </div>
          </dl>
        </section>
        <HiHatMonitor
          position={pedalPosition}
          latestHit={latestHiHatHit}
          displayRange={ROLAND_TD07_PEDAL_DISPLAY_RANGE}
        />
      </div>
    </section>
  )
}
