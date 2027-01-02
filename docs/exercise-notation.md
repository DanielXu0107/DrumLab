# Reading DrumLab notation

Use the Exercise view buttons to switch between Step Grid and Standard Notation.
The browser remembers the choice under `drumlab:exercise-view:v1`. Mint marks
the selected loop. Gold marks the current written position in each voice.
A highlighted note can outlast its sound. A highlighted rest requires no strike.

Count lines and spaces from the bottom of the percussion staff.

| Instrument | Position | Head and markings |
| --- | --- | --- |
| Kick | Space 1 | Round |
| Snare | Space 3 | Round, head by default, R rim, CS cross-stick |
| Toms 1, 2, 3 | Space 4, line 4, space 2 | Round |
| Hi-Hat | Space above staff | × closed, ○ above for open |
| Hi-Hat pedal | Space below staff | × |
| Ride | Line 5 | ×, B bell |
| Crash 1, 2 | First upper ledger line, space above it | × |

Cymbals default to bow. E indicates edge. These articulation labels are
DrumLab conventions. Velocity remains part of the exercise and playback,
without a printed dynamic for every attack.

## Timing and rendering

At 480 ticks per quarter, the adapter accepts written lengths of 120, 240,
480 and 720 ticks (sixteenth, eighth, quarter and dotted quarter). It validates
through the existing grid model, including its 4,096-step limit. For an
unspecified length it chooses the longest aligned value within the pulse
before the next attack. It fills silence with aligned rests. In 6/8 the
two pulses span three eighths each. Other supported meters group by quarter.

Cymbals and drums have separate rhythms. Pedal belongs with drums. Simultaneous
hits in one voice share a stem and duration. Overlaps within one voice,
conflicting lengths, cross-bar ties and finer rhythms are unsupported.
The adapter reports unsupported patterns without moving events. The grid
remains available within its own resolution limits.

VexFlow is loaded locally on first use. Each measure has a separate SVG.
Groups carry absolute start and exclusive end ticks and a JSON array of
source event IDs. The common cursor subscription reads preview or practice
position from the existing controller. Only highlights and scrolling change
during playback. Changing the exercise disposes the previous rendering.
