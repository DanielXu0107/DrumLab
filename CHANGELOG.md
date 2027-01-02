# DrumLab changelog

## v0.4.0 — Draft release notes (unreleased)

DrumLab brings listening, reading and playing along into the same exercise session. Choose Basic Rock Groove, Quarter Note Foundation or Basic 6/8 Groove. Follow the Step Grid or switch to percussion notation as you play.

### Added

- A validated exercise library with 480 ticks per quarter note, simultaneous hits and measure-based timing.
- A read-only Step Grid and VexFlow staff view with a shared playback cursor, loop highlighting and a locally remembered view preference.
- Synthesized drum previews, adjustable tempo, optional clicks, pause and resume, full-exercise loops and inclusive measure ranges.
- Exercise practice with an optional one-time count-in, independent demo and click settings, real MIDI hit totals, completed loops and session summaries.

### Corrected during release preparation

- Selecting another exercise after a session ends keeps the previous summary available without marking the new exercise complete.
- Early Finish no longer counts the remainder of a one-shot exercise as skipped notes in development diagnostics.

### Before upgrading

- Use a Web Audio browser with Web MIDI support for kit input. The Roland TD-07 is the reference kit. Other kits have not been verified.
- Notation is read-only and supports a limited set of written rhythms. The grid remains available for supported positions. Session summaries clear on reload.
- Intermittent silence has been reported during startup and tempo changes. Its cause remains unconfirmed. See the [diagnostic guide](docs/exercise-playback.md#capturing-a-playback-report).
- v0.5 is proposed to explore performance analysis. v0.4 counts hits without scoring them.

## v0.3.0 — Released

Standalone metronome, subdivisions, count-in and practice sessions. See the [v0.3.0 audit](docs/v0.3.0-rc-audit.md).
