// @vitest-environment jsdom
import { StrictMode, act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ExerciseLibrary } from './ExerciseLibrary'
import { createPracticeController } from './practice/controller'
import { basicRockGroove } from './exercises/data/basicRockGroove'

const host = document.createElement('div')
let root: ReturnType<typeof createRoot>
const audio = {
  currentTime: 10, playbackTime: 10, performanceTimeAt: (t: number) => t * 1000,
  resume: vi.fn(async () => {}), onInterruption: vi.fn(), prepareDrums: vi.fn(),
  scheduleDrum: vi.fn(), scheduleClick: vi.fn(), setDemoVolume: vi.fn(), setVolume: vi.fn(), close: vi.fn(),
}
let controller: ReturnType<typeof createPracticeController>

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  // Supply metrics only. VexFlow still constructs strict voices and draws the real SVG.
  Object.defineProperty(document, 'fonts', { configurable: true, value: Object.assign(
    [{ family: 'Bravura', status: 'loaded' }], { addEventListener: vi.fn(), removeEventListener: vi.fn(), ready: Promise.resolve() }) })
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { configurable: true, value: () => ({
    measureText: () => ({ width: 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2,
      actualBoundingBoxLeft: 0, actualBoundingBoxRight: 10 }),
  }) })
  await import('./exercises/engrave')
  window.localStorage.clear()
  document.body.append(host)
  root = createRoot(host)
  audio.currentTime = audio.playbackTime = 10
  audio.resume.mockClear()
  controller = createPracticeController(() => audio)
  await act(async () => root.render(<StrictMode><ExerciseLibrary controller={controller} /></StrictMode>))
})

afterEach(() => {
  act(() => root.unmount())
  controller.dispose()
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function click(label: string) {
  const button = [...host.querySelectorAll('button')].find(b => b.textContent === label)!
  await act(async () => button.click())
}

it('replaces the SVG on selection and clears it on switching back under Strict Mode', async () => {
  await click('Standard Notation')
  const first = host.querySelector('.score svg')
  expect(host.querySelectorAll('.score svg')).toHaveLength(2)
  expect(host.querySelectorAll('[data-event-ids]')).toHaveLength(24)
  await act(async () => host.querySelectorAll<HTMLInputElement>('.exercise-options input')[2].click())
  expect(first?.isConnected).toBe(false)
  expect(host.querySelectorAll('.score svg')).toHaveLength(2)
  expect(host.querySelectorAll('[data-event-ids]')).toHaveLength(16)
  await click('Step Grid')
  expect(host.querySelector('.score svg')).toBeNull()
})

it('keeps the same transport and SVG across steps, pause and loop wrap', async () => {
  vi.useFakeTimers()
  await act(async () => {
    await controller.preview.play(basicRockGroove, { bpm: 120, volume: .5, withClick: false,
      loop: { enabled: true, start: 1, end: 1 } })
  })
  const advance = () => act(() => {
    audio.currentTime += .25
    audio.playbackTime += .25
    vi.advanceTimersByTime(250)
  })
  advance()
  await click('Standard Notation')
  const score = host.querySelector('.score svg')
  const active = () => [...host.querySelectorAll('[data-active]')].map(n => n.getAttribute('data-event-ids'))
  expect(active()).toContain('["hat-1"]')
  advance()
  expect(active()).toContain('["hat-2"]')
  for (let i = 0; i < 7; i++) advance()
  expect(active()).toContain('["hat-1"]')
  expect(controller.preview.iteration()).toBe(2)
  expect(host.querySelector('.score svg')).toBe(score)
  await click('Pause')
  await click('Step Grid')
  expect(host.querySelector('th[aria-current]')?.getAttribute('data-tick')).toBe('0')
  await click('Standard Notation')
  expect(active()).toContain('["hat-1"]')
  expect(audio.resume).toHaveBeenCalledTimes(1)
  await click('Stop')
  expect(active()).toEqual([])
})

it('engraves a sparse 3/4 measure with rests, chord IDs and articulation labels', async () => {
  const exercise = { ...basicRockGroove, meter: '3/4' as const, measureCount: 1, events: [
    { id: 'ride', startTick: 120, durationTicks: 120, instrument: 'Ride', articulation: 'Bell' },
    { id: 'hat', startTick: 120, durationTicks: 120, instrument: 'Hi-Hat', articulation: 'Open Bow' },
    { id: 'snare', startTick: 480, durationTicks: 480, instrument: 'Snare', articulation: 'Cross-stick' },
  ] }
  await act(async () => root.render(<ExerciseLibrary exercises={[exercise]} />))
  await click('Standard Notation')
  expect(host.querySelectorAll('.score svg')).toHaveLength(1)
  expect(host.querySelector('[data-tick="120"]')?.getAttribute('data-event-ids')).toBe('["ride","hat"]')
  expect(host.querySelector('[data-tick="0"]')?.getAttribute('data-event-ids')).toBe('[]')
  for (const mark of ['B','○','CS']) expect(host.querySelector('.score')?.textContent).toContain(mark)
})

it('keeps the grid usable for unsupported written lengths', async () => {
  const exercise = { ...basicRockGroove, events: [{ ...basicRockGroove.events[0], durationTicks: 360 }] }
  await act(async () => root.render(<ExerciseLibrary exercises={[exercise]} />))
  await click('Standard Notation')
  expect(host.querySelector('[role=alert]')?.textContent).toContain('Unsupported length')
  expect(host.querySelector('[data-event-id="hat-1"]')).toBeTruthy()
  expect(host.querySelector('.score')).toBeNull()
})

it('keeps one practice session across views and associates completion only with its exercise', async () => {
  vi.useFakeTimers()
  await click('Practice')
  await click('Start')
  await act(async () => {
    audio.currentTime = audio.playbackTime = 10.3
    vi.advanceTimersByTime(200)
  })
  const running = controller.getSession()
  expect(running.phase).toBe('running')
  await click('Standard Notation')
  expect(host.querySelectorAll('.score [data-active]')).toHaveLength(2)
  await click('Step Grid')
  expect(controller.getSession()).toBe(running)
  expect(audio.resume).toHaveBeenCalledOnce()
  await click('Finish')
  const summary = controller.getSession()
  expect(host.querySelector('[data-phase]')?.textContent).toBe('Completed')
  await act(async () => host.querySelectorAll<HTMLInputElement>('.exercise-options input')[1].click())
  expect(host.querySelector('[data-phase]')?.textContent).toBe('Idle')
  expect(controller.getSession()).toBe(summary)
  expect(host.textContent).toContain('Start a new session')
  await click('New Session')
  expect(controller.getSession().phase).toBe('idle')
})

it('discards a pending font load when the user returns to the grid', async () => {
  let finishLoading!: () => void
  const ready = new Promise<void>(resolve => { finishLoading = resolve })
  Object.assign(document.fonts, { ready })
  await click('Standard Notation')
  const old = host.querySelector('.score')!
  expect(old.childElementCount).toBe(0)
  await click('Step Grid')
  await act(async () => finishLoading())
  expect(old.childElementCount).toBe(0)
  expect(host.querySelector('table')).toBeTruthy()
})
