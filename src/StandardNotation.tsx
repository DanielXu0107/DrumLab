import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { buildNotation } from './exercises/notation'
import type { LoopConfig } from './exercises/loop'
import type { Exercise } from './exercises/types'
import type { PracticeController } from './practice/controller'
import { useExerciseStep } from './useExerciseStep'
import { StepGrid } from './StepGrid'
import './StandardNotation.css'

type Props = { exercise: Exercise; controller?: PracticeController; practice: boolean; loop: LoopConfig }

export function StandardNotation(props: Props) {
  const { exercise, controller, practice, loop } = props
  const result = useMemo(() => buildNotation(exercise), [exercise])
  const grid = result.type === 'ready' ? result.score.grid : undefined
  const index = useExerciseStep(controller, exercise, practice, grid)
  const current = grid?.steps[index]
  const position = current ?? grid?.steps[loop.enabled ? (loop.start - 1) * grid.stepsPerMeasure : 0]
  const host = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')

  useEffect(() => {
    const node = host.current
    if (!node || result.type !== 'ready') return
    let canceled = false
    async function draw() {
      const { engrave } = await import('./exercises/engrave')
      await document.fonts.ready
      if (canceled || !node || result.type !== 'ready') return
      if (!Array.from(document.fonts).some(f => f.family === 'Bravura' && f.status === 'loaded')) {
        throw new Error('Music font unavailable')
      }
      engrave(node, result.score)
      setState('ready')
    }
    draw().catch(error => {
      if (canceled) return
      console.error('Drum notation unavailable', error)
      node.replaceChildren()
      setState('failed')
    })
    return () => {
      canceled = true
      node.replaceChildren()
    }
  }, [result])

  useLayoutEffect(() => {
    const node = host.current
    if (!node || state !== 'ready') return
    for (const bar of node.querySelectorAll<HTMLElement>('[data-measure]')) {
      const n = Number(bar.dataset.measure)
      bar.toggleAttribute('data-loop', loop.enabled && n >= loop.start && n <= loop.end)
      bar.toggleAttribute('data-current', current?.measure === n)
    }
    let focus: SVGElement | undefined
    for (const group of node.querySelectorAll<SVGElement>('[data-tick]')) {
      const tick = Number(group.dataset.tick)
      const active = !!current && tick <= current.tick && current.tick < Number(group.dataset.end)
      group.toggleAttribute('data-active', active)
      if (active && (!focus || tick > Number(focus.dataset.tick))) focus = group
    }
    const target = focus ?? node.querySelector(`[data-measure="${loop.enabled ? loop.start : 1}"]`)
    if (!target) return
    const bounds = node.getBoundingClientRect()
    const box = target.getBoundingClientRect()
    if (!focus || box.left < bounds.left + 10 || box.right > bounds.right - 10) {
      node.scrollLeft += box.left - bounds.left - (focus ? 40 : 0)
    }
  }, [current, loop.enabled, loop.start, loop.end, state])

  if (result.type !== 'ready' || state === 'failed') return <>
    <p role="alert">{result.type !== 'ready' ? result.message : 'Unable to load notation. Showing Step Grid.'}</p>
    <StepGrid {...props} />
  </>
  return <section className="exercise-pattern" aria-label={exercise.title + ' notation'}>
    <header>
      <h3>Standard Notation</h3>
      <span>{exercise.meter}{exercise.meter === '6/8' && ' · 3 + 3 · Quarter-note BPM'}</span>
      {position && <span className="preview-position" role="timer">
        Measure {position.measure} · Beat {position.beat}{position.label !== String(position.beat) && ' ' + position.label}
      </span>}
    </header>
    {state === 'loading' && <p role="status">Loading notation…</p>}
    <div className="score" role="region" aria-label="Percussion staff" tabIndex={0} ref={host} />
    <details className="staff-key">
      <summary>DrumLab notation legend</summary>
      <p>Count from the bottom. Round heads show Kick (space 1), Snare (space 3) and Toms 1–3
        (space 4, line 4, space 2). Snare defaults to head. R means rim and CS means cross-stick.</p>
      <p>× marks Ride (top line), Hi-Hat (above), Crash 1 (ledger line), Crash 2 (above ledger)
        or Hi-Hat pedal (below staff). Unmarked cymbals use bow, E means edge and B means bell.
        Hi-Hat defaults to closed. ○ means open. These are DrumLab conventions.</p>
    </details>
  </section>
}
