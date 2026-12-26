import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Metronome } from './Metronome'
import { DEFAULT_SETTINGS } from './audio/metronomeSettings'

describe('Metronome controls', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it.each([40, 115, 120, 180, 240])('restores %i BPM in both controls without opening audio', (bpm) => {
    const getItem = () => JSON.stringify({ ...DEFAULT_SETTINGS, bpm })
    const audio = vi.fn()
    vi.stubGlobal('window', { localStorage: { getItem } })
    vi.stubGlobal('AudioContext', audio)

    const markup = renderToStaticMarkup(<Metronome />)
    const inputs = markup.match(/<input [^>]+>/g) ?? []
    const number = inputs.find((input) => input.includes('type="number"'))
    const slider = inputs.find((input) => input.includes('aria-label="Tempo slider"'))
    expect(number).toContain(`value="${bpm}"`)
    expect(slider).toContain(`value="${bpm}"`)
    expect(markup).toContain('Stopped')
    expect(markup).not.toContain('aria-current')
    expect(audio).not.toHaveBeenCalled()
  })

  it('shows the restored 6/8 positions, accents and quarter-note convention', () => {
    const getItem = () => JSON.stringify({ ...DEFAULT_SETTINGS, meter: '6/8', sound: 'Woodblock' })
    vi.stubGlobal('window', { localStorage: { getItem } })
    const markup = renderToStaticMarkup(<Metronome />)
    expect(markup.match(/<li /g)).toHaveLength(6)
    expect(markup).toContain('data-accent="strong">1')
    expect(markup).toContain('data-accent="secondary">4')
    expect(markup).toContain('Quarter-note BPM')
    expect(markup).toMatch(/<input [^>]*checked=""[^>]*value="Woodblock"/)
  })
})
