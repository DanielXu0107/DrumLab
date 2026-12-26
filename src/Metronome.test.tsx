import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Metronome } from './Metronome'
import { DEFAULT_SETTINGS } from './audio/metronomeSettings'
import { createPracticeController } from './practice/controller'
import { beginSession, type MidiSource } from './practice/session'

function renderMetronome() {
  return renderToStaticMarkup(
    <Metronome controller={createPracticeController()} source={{ device: null, profile: null }} />,
  )
}

function renderSummary(initial: MidiSource, hits: MidiSource) {
  const controller = createPracticeController()
  vi.spyOn(controller, 'getSession').mockReturnValue({
    ...beginSession(DEFAULT_SETTINGS, initial),
    phase: 'completed', seconds: 2.03 - 0.03, bars: 1, hits: 1,
    instruments: { Kick: { hits: 1, articulations: {} } },
    devices: hits.device ? [hits.device] : [],
    profiles: hits.profile ? [hits.profile] : [],
  })
  return renderToStaticMarkup(<Metronome controller={controller} source={hits} />)
}

describe('practice summary', () => {
  const hits = { device: { id: 'port2', name: 'TD-07' }, profile: { id: 'custom2', name: 'Kit' } }

  it('shows the original lack of input separately from the device on later hits', () => {
    const html = renderSummary({ device: null, profile: hits.profile }, hits)
    expect(html).toContain('Starting input</dt><dd>No active MIDI input')
    expect(html).toContain('Hit sources</dt><dd>TD-07')
    expect(html).not.toContain('Profiles on hits')
    expect(html).toContain('00:02.0')
  })

  it('disambiguates a switch between identically named devices and profiles', () => {
    const html = renderSummary({
      device: { id: 'port1', name: 'TD-07' }, profile: { id: 'custom1', name: 'Kit' },
    }, hits)
    expect(html).toContain('Starting input</dt><dd>TD-07 (#1)')
    expect(html).toContain('Hit sources</dt><dd>TD-07 (#2)')
    expect(html).toContain('Starting profile</dt><dd>Kit (#1)')
    expect(html).toContain('Profiles on hits</dt><dd>Kit (#2)')
  })
})

describe('Metronome controls', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it.each([40, 115, 120, 180, 240])('restores %i BPM in both controls without opening audio', (bpm) => {
    const getItem = () => JSON.stringify({ ...DEFAULT_SETTINGS, bpm })
    const audio = vi.fn()
    vi.stubGlobal('window', { localStorage: { getItem } })
    vi.stubGlobal('AudioContext', audio)

    const markup = renderMetronome()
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
    const getItem = () => JSON.stringify({
      ...DEFAULT_SETTINGS, meter: '6/8', sound: 'Woodblock', subdivision: '1/16', countInBars: 2,
    })
    vi.stubGlobal('window', { localStorage: { getItem } })
    const markup = renderMetronome()
    expect(markup.match(/<li /g)).toHaveLength(6)
    expect(markup).toContain('data-accent="strong">1')
    expect(markup).toContain('data-accent="secondary">4')
    expect(markup).toContain('Quarter-note BPM')
    expect(markup).toMatch(/<input [^>]*checked=""[^>]*value="Woodblock"/)
    expect(markup).toMatch(/<input [^>]*checked=""[^>]*value="1\/16"/)
    expect(markup).toMatch(/<input [^>]*checked=""[^>]*value="2"/)
  })

  it('explains quarter clicks while retaining all six visual positions in 6/8', () => {
    const getItem = () => JSON.stringify({ ...DEFAULT_SETTINGS, meter: '6/8' })
    vi.stubGlobal('window', { localStorage: { getItem } })
    const markup = renderMetronome()
    expect(markup.match(/<li /g)).toHaveLength(6)
    expect(markup.match(/data-accent="silent"/g)).toHaveLength(3)
    expect(markup).toContain('positions 1, 3 and 5')
    expect(markup).toContain('two dotted-quarter beats')
  })
})
