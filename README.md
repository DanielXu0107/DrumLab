# DrumLab

DrumLab is a local React and TypeScript practice app for electronic drums. Use Web Audio to hear an exercise or metronome, follow the music on screen and use Web MIDI to count real strikes. The built-in mapping targets the Roland TD-07. Other kits have not been verified.

## Run locally

Use Node.js 26 with npm for the current locked development tools. Use a recent desktop Chrome or Edge browser with Web Audio and Web MIDI on localhost or HTTPS. No backend or account is required.

```sh
npm ci
npm run dev
```

Open the localhost URL printed by Vite. Start audio with a button in the app. The metronome, exercises and practice timer work without a MIDI device.

Run `npm run build` for TypeScript and the production bundle, `npm run lint` for ESLint and `npm test` for Vitest. Use `npm run preview` after building to check the production bundle.

## Connect a kit

Connect the TD-07 over USB, select **Request MIDI access**, allow the browser prompt and choose the connected input. Check the live monitor and the last 20 hits in Basic or Debug view. CC4 reports Hi-Hat position separately from drum hits. The default pedal strike is Note 44.

In **Drum Mapping**, make an editable copy of the preset before changing assignments. MIDI Learn captures a pad strike for review. Confirm to change future hits. Check the selected input and browser site permissions if no hits appear.

## Exercise Library

Choose Basic Rock Groove (4/4), Quarter Note Foundation (4/4) or Basic 6/8 Groove. Each has two measures. The timing model supports 2/4, 3/4, 4/4 and 6/8 at 480 ticks per quarter. The BPM controls accept 40–240.

- **Step Grid** shows instruments in rows. Play hits in the same column together.
- **Standard Notation** uses a percussion staff with separate voices. See the [notation legend and limits](docs/exercise-notation.md). Switch views without restarting the exercise. Scroll inside a wide score or grid on small screens.
- **Preview** plays the demo drums with an optional synchronized click. Adjust tempo before playing. Pause and resume or stop and replay. Preview adds no session hits.
- **Practice** lets you choose a count-in, demo drums and metronome independently. Start, play along, then Finish to review duration, completed loops and MIDI totals by instrument and articulation. The count-in plays once. Practice without a kit records zero hits.
- **Loop** repeats the exercise or an inclusive range of measures. Set both selectors to the same measure to repeat one bar. With Loop off, playback ends after the full exercise. Stop or finish before changing playback settings.
- The standalone metronome, preview and practice share one audio transport. A paused session keeps its reservation. Standalone and generic practice also support quarter, eighth and sixteenth clicks and three click sounds.

## Practice timing

- BPM always counts quarter notes. At 120 BPM a 4/4 bar lasts 2 seconds and a 6/8 bar lasts 1.5 seconds. In 6/8 the count-in sounds all six eighths. Quarter clicks during practice sound on positions 1, 3 and 5.
- Count-in and paused time are excluded. **Resume** continues the partial bar. Only full bars count. The monitor keeps the latest 20 hits while session totals include every accepted hit during active practice.
- A background tab can keep playing while scheduling remains timely. A page freeze, page hide, audio interruption or scheduling gap of at least 500 ms stops the click. Running practice pauses at the last reliable audio position. Select **Resume** to continue. Start a canceled count-in or standalone metronome again manually.
- **Finish** keeps the summary in the open page. **New Session** or reloading the page clears it. The exercise view preference, metronome settings and mapping profiles are saved locally when browser storage is available.

## DrumLab mapping profile files

In **Drum Mapping**, choose **Export Profile** to download the active profile as JSON. Use **Import Profile** to preview a local `.json` file of up to 1 MiB. **Confirm Import** saves an editable copy with a fresh ID. Select it from **Active profile** to use it.

Version 1 uses the same mapping fields as a stored DrumLab profile.

```json
{
  "version": 1,
  "name": "Practice kit",
  "entries": [
    { "note": 36, "instrument": "Kick", "articulation": null },
    { "note": 38, "instrument": "Snare", "articulation": "Head" }
  ]
}
```

- Each integer MIDI note from 0 through 127 can appear once. Several notes can share the same supported instrument and articulation. Use `null` for an instrument with no articulation. Assignments apply across channels.
- The file contains a single profile. Export omits its local ID. Import also accepts a version 1 profile object with an `id` and assigns a new local one.
- Name collisions are matched case-insensitively, including the built-in preset name. The preview shows the next available name, such as `Practice kit (2)`.
- Unsupported versions or invalid entries stop the import. A future schema migration can validate an older version and convert it explicitly before saving. Exporting and reimporting the TD-07 preset creates an editable copy.

## Known limitations and roadmap

- Intermittent silence has been reported on first play and after BPM changes. The cause remains unconfirmed. For a development reproduction, follow the [playback diagnostic instructions](docs/exercise-playback.md). A measured signal does not verify speaker output.
- Exercises and notation are read-only. The grid supports positions through sixteenths. Unsupported notation reports a message and falls back to the grid where representable. Session summaries live in the open page.
- The proposed v0.5 focus is performance analysis. Current totals count hits without matching them to exercise notes or grading timing.

See the [exercise format](docs/exercise-format-v1.md), [release candidate audit](docs/v0.4.0-rc-audit.md) and [draft release notes](CHANGELOG.md).
