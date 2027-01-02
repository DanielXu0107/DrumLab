# Exercise playback and practice

## Audio ownership

The [practice controller](../src/practice/controller.ts) grants exclusive access to one Web Audio scheduler. A standalone metronome, practice session or exercise preview can start only when the transport is free. The controller reserves it before waiting for the browser to start audio.

Pause keeps the reservation. Preview stops and disconnects its sources and suspends the browser audio context between runs. Resume waits for suspension to finish and uses fresh nodes at the saved position. A new Play rebuilds the timeline at the selected BPM and starts at the beginning of the selected range. Editing BPM alone never opens audio. Switching to generic practice or standalone playback, or unmounting, closes the parked context. Stop, Finish, preview completion or a failed initial start releases ownership. Selecting another exercise stops any preview, leaving standalone playback, practice and MIDI monitoring alone.

## Looping and exercise practice

Loop is off by default. A one-shot preview or practice plays the whole exercise once. Enable Loop to repeat the entire exercise or select the first and last measures. Selecting another exercise resets the range. Finish ends practice and preserves the summary until New Session.

Measure numbers are one-based and inclusive. At 480 PPQ, measure 2 in 6/8 covers ticks `[1440, 2880)`. The attack at 1440 belongs to this measure. The exclusive upper limit prevents duplicating a downbeat. [Loop helpers](../src/exercises/loop.ts) retain one cycle of attacks, including its full duration even when the final beat is silent.

The scheduler places each attack at `origin + count-in + cycle × duration + local offset`. It schedules across the seam without restarting playback. The cursor uses `startTick + elapsedTicks % rangeTicks`. The quotient counts completed passes. Loop 1 is in progress before the first pass is complete.

Exercise practice shares the practice controller and the single MIDI input pipeline. Its count-in initially follows the saved metronome setting and can be changed in the exercise controls. The count-in sounds even with ongoing clicks disabled. It plays once and is excluded from active time. Pause holds the audio reservation and Resume skips the count-in. The session accumulates mapped Note On hits across all passes. Synthesized demo drums and CC4 position messages never enter those counts. A positive-velocity pedal Note On (44 on the default TD-07 profile) counts as a hit.

## Capturing a playback report

Run `npm run dev`, append `?debugAudio=1` to the Vite URL and open Chrome DevTools. Play the same exercise several times. After a silent run use the Console command `copy(JSON.stringify(window.drumLabAudio.latest, null, 2))`. To compare with a successful run at the same BPM, copy `window.drumLabAudio.history` the same way. The last 40 Play or Resume attempts stay in memory until reload. The production build exposes no diagnostic controls.

- Compare `expected`, `scheduled`, `late`, `recovered`, `firstTick`, `origin` and `firstTime`. A resume excludes already heard positions. A manual stop can leave future notes unscheduled. Early practice Finish records `finished` and preserves the summary. Only a natural one-shot completion sets `completedAt` and computes skipped hits. For a loop, `expected` grows with scheduling, so compare the event IDs and counts against the selected range independently.
- `canceledDrums` counts drum sources explicitly stopped during cleanup, including any remaining decay. `endedSources` counts natural end callbacks, including scheduled click envelopes. `stale` identifies rejected callbacks from that generation.
- `drumPeak` samples the demo gain output before mixing. `outputPeak` samples the limiter output and includes the click. Test with the click off to isolate the drums. These are sampled maxima, so a signal anywhere in the run does not prove every hit sounded.
- `connectedBeforeCleanup` tracks the application's connection to the destination. `connected` becomes false after cleanup. Neither field measures Windows or speaker output. If a run ends with zero peaks, check whether `currentTime` ever reached `firstTime`. A running context can still be waiting for the output clock to advance. Record the output device and whether sound was actually heard alongside each report.

The optional click uses the metronome's sound and volume. Preview controls its own tempo and drum volume. Preview uses the exercise meter with no count-in and the default beat spacing for that meter. Simple meters get quarter-note clicks. In 6/8 the BPM still counts quarter notes, with six eighth-note clicks per measure and accents on 1 and 4.

## From a score to the speakers

The [timeline](../src/exercises/playbackTimeline.ts) groups simultaneous attacks and orders them by event ID. At 480 pulses per quarter note, the offset in seconds is `startTick / 480 × 60 / BPM`. At 120 BPM, tick 240 falls 0.25 seconds after the downbeat. Total duration comes from the number and length of measures, including rests.

The [scheduler](../src/audio/metronome.ts) wakes about every 25 ms to schedule 100 ms ahead. Each source receives an absolute Web Audio start time computed from a shared origin plus its offset. Preview chooses that origin after the audio context resumes, the voices are ready and synchronous startup callbacks finish. It places the downbeat one lookahead window in the future and immediately queues the first window of music, including the downbeat.

If a short stall leaves an unqueued drum or click overdue, preview schedules the earliest pending sound one window ahead. The remaining drums, clicks and cursor shift together. This can lengthen the gap before that sound, but preserves subsequent spacing without skipping or bunching hits. A pause during the stall cannot advance past an unqueued attack. Standalone metronome and generic practice keep their original bar phase by skipping missed clicks. A polling gap of 500 ms or more still triggers an interruption.

[Drum voices](../src/audio/drumSounds.ts) combine pitched waves with seeded noise and a short attack and decay. Each context caches one buffer per instrument and articulation. Velocity scales individual strikes, defaulting to 96 out of 127. The drum and click gains feed a shared soft limiter. Written note length is separate from the synthesized decay.

## Transport and cursor

The [preview controller](../src/exercises/playbackController.ts) moves from idle through starting to playing. Pause samples the output position and cancels queued sources. Resume queues attacks strictly after that position. A pause before the first output preserves the downbeat. A pause exactly at tick zero has already heard it. Each start and disposal changes a generation number so callbacks from an older context cannot restart playback.

An interrupted preview pauses for explicit Resume. A failed initial start shows an error and allows Play again. Completion holds the final column until replay or Stop. Stop clears the cursor and returns to the beginning.

The [Step Grid](../src/StepGrid.tsx) reads the output timestamp when available, with the audio context clock as fallback. It renders a new column only when the step changes. A delayed paint can catch up to the current step without moving any audio events.
