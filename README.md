# DrumLab

DrumLab is a React and TypeScript practice app for electronic drums. It uses Web MIDI to monitor drum hits and Web Audio to play a metronome. The built-in mapping targets the Roland TD-07.

## Run locally

Install the locked dependencies with `npm ci`, then run `npm run dev`. Open the localhost URL in a browser with Web MIDI support, such as Chrome or Edge. Select **Request MIDI access** and choose the kit. The metronome and session timer also work without a MIDI device.

Run `npm run build`, `npm run lint` and `npm test` for validation. Use `npm run preview` after building to check the production bundle. See the [v0.3.0 release audit and hardware checklist](docs/v0.3.0-rc-audit.md).

## Practice timing

- BPM always counts quarter notes. At 120 BPM a 4/4 bar lasts 2 seconds and a 6/8 bar lasts 1.5 seconds. In 6/8 the count-in sounds all six eighths. Quarter clicks during practice sound on positions 1, 3 and 5.
- Count-in and paused time are excluded. **Resume** continues the partial bar. Only full bars count. The monitor keeps the latest 20 hits while session totals include every accepted hit during active practice.
- A background tab can keep playing while scheduling remains timely. A page freeze, page hide, audio interruption or scheduling gap of at least 500 ms stops the click. Running practice pauses at the last reliable audio position. Select **Resume** to continue. Start a canceled count-in or standalone metronome again manually.
- **Finish** keeps the summary in the open page. **New Session** or reloading the page clears it. Only metronome settings and mapping profiles are saved locally when browser storage is available.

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
