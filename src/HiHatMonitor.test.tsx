import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { HiHatMonitor } from './HiHatMonitor'
import { ROLAND_TD07_PEDAL_DISPLAY_RANGE } from './midi/rolandTd07'

describe('HiHatMonitor', () => {
  it('shows an unavailable reading without rendering a meter at zero', () => {
    const markup = renderToStaticMarkup(
      <HiHatMonitor position={null} latestHit={null} displayRange={ROLAND_TD07_PEDAL_DISPLAY_RANGE} />,
    )

    expect(markup).toContain('Pedal data unavailable')
    expect(markup).not.toContain('<meter')
  })

  it('clamps the meter to the TD-07 display range and shows the original raw value', () => {
    const markup = renderToStaticMarkup(
      <HiHatMonitor
        position={{ value: 127, channel: 10, timestamp: 10 }}
        latestHit={null}
        displayRange={ROLAND_TD07_PEDAL_DISPLAY_RANGE}
      />,
    )

    expect(markup).toContain('<dd>127</dd>')
    expect(markup).toContain('<dd>10</dd>')
    expect(markup).toContain('<dd>100%</dd>')
    expect(markup).toContain('min="0" max="90" value="90"')
  })

  it('scales the position to a configured display range', () => {
    const markup = renderToStaticMarkup(
      <HiHatMonitor
        position={{ value: 60, channel: 10, timestamp: 10 }}
        latestHit={null}
        displayRange={{ min: 20, max: 100 }}
      />,
    )

    expect(markup).toContain('<dd>50%</dd>')
    expect(markup).toContain('min="20" max="100" value="60"')
  })
})
