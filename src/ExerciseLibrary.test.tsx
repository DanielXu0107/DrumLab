import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ExerciseLibrary } from './ExerciseLibrary'
import { StepGrid } from './StepGrid'
import { createPracticeController } from './practice/controller'
import { basicRockGroove } from './exercises/data/basicRockGroove'
import { basicSixEight } from './exercises/data/basicSixEight'
import { quarterNoteFoundation } from './exercises/data/quarterNoteFoundation'
import { EXERCISE_LIBRARY } from './exercises/exerciseLibrary'

describe('exercise library presentation', () => {
  it('offers each built-in once and defaults to the first pattern', () => {
    const html = renderToStaticMarkup(<ExerciseLibrary />)
    expect(html).toContain('Select an exercise')
    expect(html.match(/type="radio"/g)).toHaveLength(3)
    for (const exercise of EXERCISE_LIBRARY) {
      expect(html).toContain(exercise.title)
      expect(html).toContain(`value="${exercise.id}"`)
      expect(html).toContain(`${exercise.recommendedBpm} BPM`)
    }
    expect(html).toContain(basicRockGroove.description)
    expect(html).toContain('80–120 BPM')
    expect(html).toContain('coordination')
    expect(html.match(/<table/g)).toHaveLength(1)
    expect(html.match(/data-event-id=/g)).toHaveLength(24)
  })

  it.each(EXERCISE_LIBRARY)('selects $title by stable ID regardless of library order', (exercise) => {
    const library = Object.freeze(EXERCISE_LIBRARY.toReversed())
    const snapshot = structuredClone(library)
    const html = renderToStaticMarkup(<ExerciseLibrary exercises={library} initialExerciseId={exercise.id} />)
    const checked = html.match(/<input [^>]*checked=""[^>]*>/g)
    expect(checked).toHaveLength(1)
    expect(checked?.[0]).toContain(`value="${exercise.id}"`)
    expect(html).toContain(exercise.description)
    expect(html).toContain(exercise.difficulty)
    expect(html).toContain(exercise.meter)
    expect(html).toContain('2 measures')
    expect(html).toContain(`aria-label="${exercise.title} step grid"`)
    expect(html.match(/data-event-id=/g)).toHaveLength(exercise.events.length)
    expect(library).toEqual(snapshot)
  })

  it('offers preview controls at the selected tempo and downbeat without opening audio', () => {
    const controller = createPracticeController()
    const html = renderToStaticMarkup(
      <ExerciseLibrary controller={controller} initialExerciseId={basicSixEight.id} />,
    )
    expect(html).toContain('aria-label="Exercise preview"')
    expect(html).toMatch(/type="number"[^>]+value="90"/)
    expect(html).toContain('Play with Metronome')
    expect(html).toContain('Demo volume')
    expect(html).toContain('Quarter-note BPM')
    expect(html).toContain('Measure 1 · Beat 1')
    expect(html).not.toContain('aria-current="step"')
    expect(controller.getTransport().owner).toBeNull()
  })

  it('falls back to the first available exercise for an unknown ID and omits absent metadata', () => {
    const exercise = { ...quarterNoteFoundation, tags: undefined }
    const html = renderToStaticMarkup(<ExerciseLibrary exercises={[exercise]} initialExerciseId="missing" />)
    expect(html).toContain(exercise.description)
    expect(html).not.toContain('Exercise tags')
    expect(html).not.toContain('Practice range')
    expect(html).toContain('Quarter notes')
    expect(html).not.toContain('Hi-Hat')
  })

  it('provides a keyboard-focusable scrolling table with measure, row and hit descriptions', () => {
    const html = renderToStaticMarkup(<StepGrid exercise={basicSixEight} />)
    expect(html).toMatch(/role="region"[^>]*tabindex="0"/i)
    expect(html).toContain('3 + 3')
    expect(html).toContain('Play marks in the same column together')
    expect(html.match(/scope="colgroup" colSpan="6"/gi)).toHaveLength(2)
    expect(html.match(/scope="col" class="group-start"/g)).toHaveLength(2)
    expect(html.match(/scope="row"/g)).toHaveLength(3)
    expect(html).toContain('Hi-Hat Closed Bow hit, measure 1, beat 1')
    expect(html).toContain('Snare Head hit, measure 2, beat 4')
    expect(html).not.toContain('<button')
  })

  it('renders more than two measures and reads an offbeat hit without relying on a MIDI note', () => {
    const html = renderToStaticMarkup(<StepGrid exercise={{
      ...quarterNoteFoundation, measureCount: 3, events: [{
        id: 'rim', startTick: 3960, instrument: 'Snare', articulation: 'Rim',
      }],
    }} />)
    expect(html).toContain('Measure 3')
    expect(html).toContain('Sixteenth notes')
    expect(html).toContain('Snare Rim hit, measure 3, beat 1 e')
    expect(html).toContain('data-tick="3960" data-event-id="rim"')
    expect(html.match(/scope="row"/g)).toHaveLength(1)
  })

  it('shows readable messages instead of an empty or approximate grid', () => {
    const empty = renderToStaticMarkup(<ExerciseLibrary exercises={[]} />)
    const invalid = renderToStaticMarkup(<ExerciseLibrary exercises={[{ ...basicRockGroove, events: [] }]} />)
    const unsupported = renderToStaticMarkup(<StepGrid exercise={{
      ...basicRockGroove, events: [{ ...basicRockGroove.events[0], startTick: 17 }],
    }} />)
    for (const html of [empty, invalid, unsupported]) {
      expect(html).toContain('role="alert"')
      expect(html).not.toContain('<table')
    }
    expect(invalid).toContain('exercises[0].events')
    expect(unsupported).toContain('sixteenth-note grid')
  })
})
