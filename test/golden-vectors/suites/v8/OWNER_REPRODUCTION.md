# Owner reproduction guide

The current suite is version 8. Its `manifest.json` SHA-256 is:

```text
fb6ff9acc92b353b9a0c5acfd481b999d1aeaa6533d2eda01937136524794381
```

Pin the scan-chart commit used for the comparison. Do not regenerate expected
artifacts. Verify every fixture length and SHA-256 from the manifest before
comparing component output.

## Source parser and writer

Run the canonical parser and writer against all 111 `source-accepted`
vectors, with the vector's resolved `modifiers`, which now include
`diff_drums_real` and `pro_drums_set`. For the target instrument and
difficulty, compare in this order and report the first stage that differs:
parsed semantics, diagnostics, physical BTrack, projection, raw digest, and
TrackHash.

## Song folders and SongHash

Treat the `files` of each of the 58 `song-accepted` vectors as one song
folder. Compare in this order:

1. the notes file the folder is read from;
2. the chart modifiers read from song.ini;
3. the metadata held on the song (`metadata.selected`), then the metadata the
   SongHash writer resolves (`metadata.resolved`);
4. the SongHash members, in order, and for each member its semantics, physical
   BTrack, projection, raw digest, TrackHash, last note end tick, and track
   duration;
5. the song duration;
6. the SongHash preimage, raw digest, and SongHash.

## BTrack reader and TrackHash

Run the canonical reader against all 39 physical vectors:

- the 8 `btrack-accepted` vectors must match semantics, projection bytes, raw
  digest, and TrackHash; and
- the 31 `btrack-rejected` vectors must fail without returning partial
  semantics or identity.

Internal error names can differ. Report the corresponding manifest error
category.

## Alignment rules

1. C1: `.chart [Song]` metadata is read and resolved as Clone Hero does, and
   is used only when no song.ini `[song]` section loads.
2. C2: every trim uses the .NET whitespace set, which includes U+0085 and
   excludes U+FEFF.
3. C3: a Track is a SongHash member only if it has a note after parsing.
4. C4: MIDI track names match in any letter case (with the `part drum`
   alias), the first track of an instrument wins, the last tick-0 track
   name names a track, and track 0 is never an instrument.
5. C5: a folder with both notes files is read from `notes.mid`.
6. C6: quoted `.chart` track events read like unquoted ones.
7. C7: flex lanes may overlap; same-tick lanes of one type keep the longest,
   and single comes before double.
8. C8: `[ENABLE_CHART_DYNAMICS]` applies from the event onward on every
   difficulty, including a same-tick note only when the event comes first.
9. C9: a MIDI tom marker makes a chart pro drums only if it covers a note.
10. C10: the latest mix event wins; on a shared tick off > `d` > `dnoflip`.
11. C11: song.ini chart modifiers parse like `int.TryParse` and `TryGetBool`.
12. C12: durations are taken at song speed 1.0 through the full tempo map.
13. C13: a BTrack may omit its tempo and time-signature sections, and then
    hashes only the sections it has.
14. C14: the canonical SongHash preimage has version `20260801`.
15. C16: the TrackHash projection and the canonical durations use each tempo
    rounded to 0.001 BPM, `floor(bpm * 1000 + 0.5) / 1000`; BTrack files keep
    the exact tempo.
16. C17: after `[ENABLE_CHART_DYNAMICS]`, MIDI velocity on a kick adds no
    accent or ghost, and a BTrack with an accent or ghost on a kick is
    malformed.
17. C18: `N 109` in a `.chart` drum section flams every drum note on its tick
    in that difficulty, kicks included, whatever its length.
18. C21: song.ini `pro_drum` and `star_power_note` are read as `pro_drums`
    and `multiplier_note` only when the main key has no line.
19. C22: a MIDI tap, tap SysEx events or note 104, doesn't cover a note on
    its end tick, whichever of the tap's end event and the note-on comes
    first on that tick.
20. C20 (R2, R10): a `.chart` or `.mid` mix event is read as Clone Hero's
    `TryParseDiscoMixEvent` and `ParseDiscoMix` read it: a text that starts
    with `[mix` or `mix`, any number of spaces or underscores between its
    parts, and the configuration as 0 unless it is a digit from 0 to 5. No
    flag, and any flag that doesn't start with `d` (`easy`, `easynokick`, or an
    unknown flag such as `x` or `'`), turns the flip off; `dnoflip` starts no
    flip, and any other flag that starts with `d` starts a flip.
21. C20 (R13): a `.mid` `[ENHANCED_OPENS]` or `ENHANCED_OPENS` text event is
    read in any letter case.
22. C20 (R15): every MTrk chunk is a track, whatever the header counts.
23. C20 (R16): a `.mid` track's events after its first end of track are
    ignored.
24. C20 (R12): a Phase Shift SysEx event is read only when it is exactly 8
    bytes long, ending with F7.
25. A UTF-8 byte order mark at the start of a `.mid` text stays part of the
    text, as U+FEFF.
26. A kick and a double kick on one tick (N 0 and N 32 in `.chart`, notes 96
    and 95 in `.mid`) read as the kick, with the kick's own length, whatever
    the two lengths.
27. When a kick or a double kick snaps onto a chord that has a kick and a
    double kick, it takes the kick's flags: the chord keeps one kick, the
    longer of its own and the moved note's, and the double kick is dropped with
    its length. When a kick and a double kick snap together onto a chord
    without a kick, the pair keeps the kick, with its own length.
28. A `.mid` flam (note 109) applies on Easy at velocities 21 to 30, on Medium
    at 21 to 40, on Hard at 21 to 50, and on Expert at every velocity.
29. On one difficulty of a pro drums chart, an N 5 (`.mid` 101, 89, 77, 65) on
    the tick of an N 4 (100, 88, 76, 64), tom or cymbal, is a blue tom with its
    own length and accent or ghost. Where an N 3 (99, 87, 75, 63) is also on
    the tick, the N 5 is dropped. Of two N 5 notes beside an N 4, both are blue
    toms and the longer stays.
30. A `.mid` drums mix event or `[ENABLE_CHART_DYNAMICS]` written as a lyric
    event is read as the text event it spells.
31. A `.mid` chart whose song.ini sets no `chord_snap_threshold`, or sets a
    negative value, snaps with threshold 11 on every instrument but drums: a
    note 1 to 10 ticks after a chord joins it, measured from the chord. A
    drums `.mid` chart and a `.chart` chart snap nothing at a negative value,
    and no chart snaps at 0. A positive value snaps on every instrument, in
    both formats.
32. A `.mid` tom marker (110 yellow, 111 blue, 112 green) also makes a tom of a
    drum note of its color that starts 1 to 9 ticks before the marker's note-on
    and is still held then, which means the note's note-off comes after the
    marker's note-on. This holds on every difficulty, each by its own note and
    its own written length, before any sustain cutoff, and at any resolution
    and any tick. A note 10 or more ticks before the marker, a note that ends
    on the marker's note-on tick or before it, and a note of another color stay
    cymbals. A marker that covers a note only this way makes the chart pro
    drums.
33. A `.mid` drums chart that the notes alone would make 4-lane (no tom marker
    that covers a note, no 5-lane green note, and no `five_lane_drums = True`)
    is pro drums when song.ini sets `diff_drums_real` to 0 or above and does
    not set `pro_drums`, by that name or its older name `pro_drum` (the older
    name counts only when song.ini has no `pro_drums` line). Every negative
    value, a blank value, and a value that is not a number mean
    `diff_drums_real` is not set. A `pro_drums` value that Clone Hero reads as
    a boolean, `true` or `false` in any letter case or an integer (0 is false),
    sets it; a blank value or other text does not. A `pro_drums` set to a false
    value keeps the drums 4-lane. A `.chart` chart ignores `diff_drums_real`.

Record `agree`, `disagree`, or `not applicable` for each rule. For a
disagreement, identify the vector or a minimal counterexample, the first stage
that differs, and the preferred rule.

## Response format

```text
Component: <game, validator, or library>
Component revision: <commit or immutable build ID>
Suite: v8
Manifest SHA-256: fb6ff9acc92b353b9a0c5acfd481b999d1aeaa6533d2eda01937136524794381

Alignment rules:
1: agree | disagree | not applicable - <brief reason if needed>
...
33: agree | disagree | not applicable - <brief reason if needed>

Reproduction: passed | discrepancy
Passed vectors: <count>/<required count>
Discrepancies:
- <vector ID> - <first differing stage> - expected <checksum/hash>, observed <checksum/hash>
```
