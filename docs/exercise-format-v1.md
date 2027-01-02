# DrumLab exercise format v1

An exercise describes the intended music. A normalized MIDI hit records what a player actually played. Both use the same `DrumNoteMapping` fields, so a kick can match the same exercise whether a kit sends MIDI note 36 or a custom assignment sends note 60. The port, channel, raw bytes, pedal reading and arrival timestamp belong to the performance.

## Authoring a fixture

Use the [readonly TypeScript types](../src/exercises/types.ts) and register the fixture in [the exercise library](../src/exercises/exerciseLibrary.ts). A small example is [Quarter Note Foundation](../src/exercises/data/quarterNoteFoundation.ts).

| Field | Version 1 rule |
| --- | --- |
| `version`, `ticksPerQuarter` | Use 1 and 480. The schema version is independent of the app release. |
| `id`, `title`, `description` | Supply nonblank strings. Use a stable, case-sensitive ID unique within the library, without surrounding whitespace. |
| `difficulty`, `tags` | Difficulty is `beginner`, `intermediate` or `advanced`. Optional tags are nonblank strings. |
| `meter`, `measureCount` | Use 2/4, 3/4, 4/4 or 6/8 and a positive whole number of measures. |
| `recommendedBpm`, `minBpm`, `maxBpm` | All tempos use 40–240 quarter notes per minute. Both bounds are optional and inclusive. The recommendation must satisfy any supplied bounds. |
| `events` | Provide at least one event. Give each event a stable ID unique within its exercise. |

Each event has a whole `startTick`, an `instrument` and its `articulation`. Use `null` for instruments without an articulation. Separate drums can share a start tick. Version 1 allows one attack per instrument per tick, including when two proposed articulations differ.

The optional `durationTicks` is a positive written length. It can cross a bar line and must end by the exercise boundary. The optional demonstration `velocity` is an integer from 1 to 127. An omitted duration represents an attack without a specified written length.

## Timing conventions

PPQ means pulses per quarter note. At 480 PPQ, a quarter spans 480 ticks, an eighth spans 240 and a sixteenth spans 120. Tick zero is the first downbeat. Measures and displayed beat positions start at one. The offset inside each beat starts at zero.

| Meter | Positions per measure | Ticks per position | Ticks per measure | Seconds at 120 BPM |
| --- | ---: | ---: | ---: | ---: |
| 2/4 | 2 | 480 | 960 | 1 |
| 3/4 | 3 | 480 | 1440 | 1.5 |
| 4/4 | 4 | 480 | 1920 | 2 |
| 6/8 | 6 | 240 | 1440 | 1.5 |

Use `ticksToSeconds(tick, bpm)` to compute an absolute offset with `tick / 480 × 60 / bpm`. The inverse rounds to the nearest whole tick. Changing tempo leaves the events unchanged. Duration includes all measures, even trailing silence. One metronome grid unit equals 120 exercise ticks.

## Reading exercises in Phase 2

TypeScript checks authored code during the build. Treat external values as `unknown` until [runtime validation](../src/exercises/validation.ts) succeeds. Validate a collection with `validateExerciseLibrary` to check exercise ID uniqueness. Validation preserves the input and reports field paths such as `events[2].startTick`. Unknown fields and unsupported versions are rejected. A future format can explicitly migrate older data before validating the result.

```ts
const result = validateExercise(candidate)
if (result.type === 'valid') {
  const exercise = result.data
  const firstMeasure = eventsInMeasure(exercise, 1)
  const positions = firstMeasure.map(event => eventPosition(event, exercise.meter))
  const seconds = exerciseDurationSeconds(exercise)
}
```

The [timing helpers](../src/exercises/timing.ts) are pure functions. They read their arguments without changing the exercise, opening audio or consulting React state. Range queries preserve input order and select attacks in `[startTick, endTick)`. This keeps a boundary hit in exactly one measure. Use the exercise ID and event ID together for stable identity across fixtures.
