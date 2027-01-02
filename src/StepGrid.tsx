import { useExerciseStep } from './useExerciseStep'
import type { LoopConfig } from './exercises/loop'
import { useLayoutEffect, useMemo, useRef } from 'react'
import type { PracticeController } from './practice/controller'
import { buildStepGrid, type GridRow, type GridStep, type StepGridModel } from './exercises/stepGrid'
import type { Exercise } from './exercises/types'

const resolutionNames = { '1/4': 'Quarter notes', '1/8': 'Eighth notes', '1/16': 'Sixteenth notes' }

function practiceRange({ minBpm, maxBpm }: Exercise) {
  if (minBpm !== undefined && maxBpm !== undefined) return `${minBpm}–${maxBpm} BPM`
  if (minBpm !== undefined) return `From ${minBpm} BPM`
  if (maxBpm !== undefined) return `Up to ${maxBpm} BPM`
}

function columnClass(step: GridStep) {
  if (step.localTick === 0) return 'measure-start'
  if (step.startsGroup) return 'group-start'
}

function GridLane({ row, steps, tick }: { row: GridRow; steps: readonly GridStep[]; tick?: number }) {
  const label = [row.instrument, row.articulation].filter(Boolean).join(' ')
  return (
    <tr data-instrument={row.instrument}>
      <th scope="row">
        {row.instrument}
        {row.articulation && <span>{row.articulation}</span>}
      </th>
      {steps.map((step) => {
        const hit = row.hits.get(step.tick)
        const count = step.label === '&' ? 'and' : step.label
        const position = count === String(step.beat) ? count : `${step.beat} ${count}`
        return (
          <td
            key={step.tick} className={columnClass(step)} data-tick={step.tick} data-event-id={hit?.id}
            data-current={step.tick === tick || undefined}
          >
            {hit && (
              <span className="visually-hidden">{label} hit, measure {step.measure}, beat {position}</span>
            )}
          </td>
        )
      })}
    </tr>
  )
}

function GridTable({ title, grid, current, loop }: { loop?: LoopConfig; title: string; grid: StepGridModel; current?: GridStep }) {
  const region = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const scroller = region.current
    if (!scroller) return
    if (!current) {
      scroller.scrollLeft = 0
      return
    }
    const column = scroller.querySelector('th[aria-current="step"]')
    const label = scroller.querySelector('th[rowspan]')
    if (!column || !label) return
    // Keep the playhead clear of the sticky instrument labels without scrolling the page.
    const follow = () => {
      const cell = column.getBoundingClientRect()
      const left = label.getBoundingClientRect().right
      if (cell.left < left || cell.right > scroller.getBoundingClientRect().right) {
        scroller.scrollLeft += cell.left - left
      }
    }
    follow()
    const observer = new ResizeObserver(follow)
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [current])

  const measures = grid.steps.filter((step) => step.localTick === 0)
  return (
    <div ref={region} className="step-grid-scroll" role="region" aria-label={`${title} step grid`} tabIndex={0}>
      <table className="step-grid" style={{ minWidth: `calc(var(--row-label) + ${grid.steps.length} * var(--step-width))` }}>
        <caption className="visually-hidden">
          {title}. Each mark is one hit. Play marks in the same column together.
        </caption>
        <colgroup><col className="instrument-column" /></colgroup>
        {measures.map(({ measure }) => <colgroup key={measure} span={grid.stepsPerMeasure} />)}
        <thead>
          <tr>
            <th scope="col" rowSpan={2}>Instrument</th>
            {measures.map(({ measure }) => (
              <th
                key={measure} scope="colgroup" colSpan={grid.stepsPerMeasure} data-measure={measure}
                data-loop={loop?.enabled && measure >= loop.start && measure <= loop.end || undefined}
                data-current={current?.measure === measure || undefined}
              >
                <span>Measure {measure}</span>
              </th>
            ))}
          </tr>
          <tr>
            {grid.steps.map((step) => (
              <th
                key={step.tick} scope="col" className={columnClass(step)} data-tick={step.tick}
                aria-current={current?.tick === step.tick ? 'step' : undefined}
              >
                {step.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.rows.map((row) => <GridLane key={row.key} row={row} steps={grid.steps} tick={current?.tick} />)}
        </tbody>
      </table>
    </div>
  )
}

export function StepGrid({ exercise, controller, loop, practice }: {
  exercise: Exercise; controller?: PracticeController; loop?: LoopConfig; practice?: boolean
}) {
  const result = useMemo(() => buildStepGrid(exercise), [exercise])
  const index = useExerciseStep(controller, exercise, practice, result.type === 'ready' ? result.grid : undefined)
  if (result.type !== 'ready') return <p className="error" role="alert">{result.message}</p>

  const { grid } = result
  const current = grid.steps[index]
  const position = current ?? grid.steps[loop?.enabled ? (loop.start - 1) * grid.stepsPerMeasure : 0]
  const range = practiceRange(exercise)
  return (
    <section className="exercise-pattern" data-meter={exercise.meter} aria-label={`${exercise.title} pattern`}>
      <header>
        <h3>Step Grid</h3>
        <span>{exercise.measureCount} {exercise.measureCount === 1 ? 'measure' : 'measures'}</span>
        <span>{resolutionNames[grid.subdivision]}</span>
        {exercise.meter === '6/8' && <span>3 + 3</span>}
        {controller && exercise.meter === '6/8' && <span>Quarter-note BPM</span>}
        {range && <span className="exercise-range">Practice range <strong>{range}</strong></span>}
        {controller && (
          <span className="preview-position" role="timer" aria-label="Preview position">
            Measure {position.measure} · Beat {position.beat}{position.label !== String(position.beat) && ` ${position.label}`}
          </span>
        )}
      </header>
      <GridTable title={exercise.title} grid={grid} current={current} loop={loop} />
    </section>
  )
}
