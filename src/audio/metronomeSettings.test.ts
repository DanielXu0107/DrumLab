import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, loadSettings, METRONOME_KEY, saveSettings, stepTempo } from './metronomeSettings'

describe('metronome settings', () => {
  it('starts at 120 BPM in 4/4 with Sharp and 50% volume', () => {
    expect(loadSettings({ getItem: () => null })).toEqual({
      bpm: 120, meter: '4/4', sound: 'Sharp', volume: 50, subdivision: '1/4', countInBars: 0,
    })
  })

  it('round trips all settings in a separate versioned key, including muted volume', () => {
    const data = new Map([['drumlab:mapping-profiles:v1', 'untouched']])
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, json: string) => data.set(key, json),
    }
    const settings = {
      bpm: 180, meter: '6/8', sound: 'Woodblock', volume: 0, subdivision: '1/16', countInBars: 2,
    } as const
    expect(saveSettings(settings, storage)).toBe(true)
    expect(data.get(METRONOME_KEY)).toBe(JSON.stringify(settings))
    expect(loadSettings(storage)).toEqual(settings)
    expect(data.get('drumlab:mapping-profiles:v1')).toBe('untouched')
  })

  it.each(['2/4', '3/4', '4/4', '6/8'])('keeps the Phase 2 rhythm and settings for %s', (meter) => {
    const previous = { bpm: 163, meter, sound: 'Woodblock', volume: 27 }
    expect(loadSettings({ getItem: () => JSON.stringify(previous) })).toEqual({
      ...previous, subdivision: meter === '6/8' ? '1/8' : '1/4', countInBars: 0,
    })
  })

  it.each(['1/32', 'constructor', 4, null])('defaults invalid subdivision %s independently', (subdivision) => {
    const settings = { ...DEFAULT_SETTINGS, bpm: 65, meter: '6/8', countInBars: 1, subdivision }
    expect(loadSettings({ getItem: () => JSON.stringify(settings) })).toEqual({
      ...settings, subdivision: '1/8',
    })
  })

  it.each([-1, 3, 0.5, '2', null])('defaults invalid count-in %s to Off', (countInBars) => {
    const settings = { ...DEFAULT_SETTINGS, volume: 0, subdivision: '1/16', countInBars }
    expect(loadSettings({ getItem: () => JSON.stringify(settings) })).toEqual({
      ...settings, countInBars: 0,
    })
  })

  it.each([
    '{broken', 'null', '{}', '[]',
    ...[
      { bpm: '120' }, { bpm: 39 }, { bpm: 241 }, { sound: 'constructor' },
      { sound: 'Other' }, { meter: '7/8' }, { meter: '__proto__' },
      { volume: -1 }, { volume: 101 }, { volume: '50' }, { volume: 10.5 },
    ].map((invalid) => JSON.stringify({ ...DEFAULT_SETTINGS, sound: 'Soft', ...invalid })),
  ])('falls back safely for %s', (json) => {
    expect(loadSettings({ getItem: () => json })).toEqual(DEFAULT_SETTINGS)
  })

  it('handles denied storage and failed writes without throwing', () => {
    const denied = () => { throw new Error('Unavailable') }
    expect(loadSettings({ getItem: denied })).toEqual(DEFAULT_SETTINGS)
    expect(saveSettings(DEFAULT_SETTINGS, { setItem: denied })).toBe(false)
    const setItem = vi.fn()
    expect(saveSettings({ ...DEFAULT_SETTINGS, bpm: NaN }, { setItem })).toBe(false)
    expect(setItem).not.toHaveBeenCalled()
  })

  it('steps tempo by five and clamps at both limits', () => {
    expect(stepTempo(120, 5)).toBe(125)
    expect(stepTempo(120, -5)).toBe(115)
    expect(stepTempo(238, 5)).toBe(240)
    expect(stepTempo(42, -5)).toBe(40)
  })
})
