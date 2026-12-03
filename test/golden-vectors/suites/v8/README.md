# Canonical golden vectors v8

This suite fixes the input and output bytes of the canonical
`canonical-20260801` identity: the TrackHash of a `CHNF/20260801` BTrack and
the SongHash with preimage version `20260801`. `manifest.json` (schema
version 2) records stable vector IDs, provenance, byte lengths, SHA-256
checksums, raw BLAKE3 digests, TrackHashes, and SongHashes.

Version 8 supersedes version 7. It adds two readings of `.mid` drums: a tom
marker also makes a tom of a note of its color held into it, as Rock Band 3
does, and a `diff_drums_real` in song.ini makes `.mid` drums without tom markers
pro. Versions 1 to 7 remain in the repository as immutable historical suites.

Run the verifier from a clean `scan-chart` checkout:

```text
npm run vectors:verify
```

The verifier checks every artifact checksum before it runs the scanner, the
parser, the writers, or the BTrack reader. It has no write or update mode.

## Changes from version 7

The suite has 208 vectors: the 191 of version 7, and 17 new ones. No version 7
vector changes its hashes or its artifacts. The 152 source and song vectors of
version 7 record two more chart modifiers, and the 39 physical vectors are
unchanged.

### Tom markers and notes held into them

A `.mid` tom marker (note 110 for yellow, 111 for blue, 112 for green) already
makes a tom of the notes of its color that start between its note-on and its
note-off, and of a note of length 0 on its note-on tick. Now it also makes a tom
of a note of its color that starts 1 to 9 ticks before the marker's note-on and
is still held then, which means the note's note-off comes after the marker's
note-on. On Expert the notes of the marker's colors are 98 for yellow, 99 for blue, and
100 for green, and on Hard, Medium, and Easy they are 12, 24, and 36 lower. The
distance is counted in ticks, whatever the file's resolution, and the rule has no
exception near tick 0.

Each difficulty reads its own note by its own length, as written, before any
sustain cutoff. A note that starts 10 or more ticks before the marker, a note
that ends at the marker's note-on or before it, and a note of another color stay
cymbals. A note that ends on the marker's note-on tick is one of those: it isn't
held. A marker that covers a note only through this rule counts as covering a
note, so it makes the chart pro drums.

The 3 new vectors are:

- **`source-midi-tom-marker-lookback`** (Expert) and
  **`source-midi-tom-marker-lookback-hard`** (Hard) read the same `.mid`: eight
  markers at 480 to 3840, each with a note before it. On Expert, the yellow notes
  at 479 (1 tick before its marker, held), 951 (9 ticks, held), and 2400 (on the
  marker's tick) are toms. The yellow notes at 1430 (10 ticks before, held) and
  1915 (5 ticks before, ending at the marker's note-on) are cymbals. The blue
  note at 2877 and the green note at 3357 are toms of their own markers, and the
  blue note at 3837 is a cymbal, since its marker is yellow. On Hard, the yellow
  note at 479 is a cymbal, because its own note ends at the marker's note-on,
  and the yellow note at 951 is a tom.
- **`source-midi-tom-marker-lookback-only`** has one yellow marker at 480 and a
  yellow note at 477 held into it. The note is a tom, the chart is pro drums, and
  the yellow note at 960 is a cymbal.

### `diff_drums_real` and `.mid` drums

A `.mid` drums chart that the notes alone would make 4-lane (no tom marker that
covers a note, no 5-lane green note, and no `five_lane_drums = True`) is pro
drums when song.ini sets `diff_drums_real` to 0 or above and has no
`pro_drums` line. The pro drums reading follows: every yellow, blue, and green
note is a cymbal, as in any pro chart without tom markers. Every negative value,
a blank value, and a value that isn't a number mean the key isn't set. A line of
`pro_drums`, or of its older name `pro_drum`, turns this rule off whatever its
value: `pro_drums = False`, `pro_drums = 0`, a blank `pro_drums`, and
`pro_drums = yes` all keep the drums 4-lane. A tom marker, a 5-lane green note,
`five_lane_drums = True`, and `pro_drums = True` give the drum type as they do
without `diff_drums_real`, and a `.chart` file ignores `diff_drums_real`.

The source vectors record `diff_drums_real` and `pro_drums_set` (whether song.ini
has a `pro_drums` or `pro_drum` line, whatever its value) as modifiers. The 6
new source vectors are:

- `source-midi-diff-drums-real`: diff_drums_real 3 and no `pro_drums` line: pro
  drums, every pad but red a cymbal.
- `source-midi-diff-drums-real-minus-two`: the same notes at -2: 4-lane.
- `source-midi-diff-drums-real-pro-drums-false`: at 3 with `pro_drums = False`:
  4-lane.
- `source-midi-diff-drums-real-pro-drums-true`: at 3 with `pro_drums` `True`:
  pro drums, with the TrackHash of `source-midi-diff-drums-real`.
- `source-midi-diff-drums-real-five-lane`: a 5-lane green note (101) at 3:
  5-lane drums.
- `source-chart-diff-drums-real`: a `.chart` file at 3: 4-lane.

The 8 new song vectors read the key from song.ini:

- `song-ini-diff-drums-real` (4) and `song-ini-diff-drums-real-zero` (0): pro
  drums, with the drums TrackHash of `song-ini-pro-drum-older-name`.
- `song-ini-diff-drums-real-minus-one` and
  `song-ini-diff-drums-real-minus-two`: 4-lane, with the drums TrackHash of
  `song-ini-pro-drums-blank-over-pro-drum`.
- `song-ini-diff-drums-real-pro-drums-false`,
  `song-ini-diff-drums-real-pro-drum-false`, and
  `song-ini-diff-drums-real-pro-drums-blank`: `pro_drums = False`, the older
  `pro_drum = False`, or a blank `pro_drums`, beside 4: 4-lane, with the same
  TrackHash.
- `song-ini-diff-drums-real-chart`: a `.chart` song at 4: 4-lane.

### Recorded modifiers of the version 7 vectors

The chart modifiers of every source vector, and of every song vector's
`expected` section, now have `diff_drums_real` and `pro_drums_set` besides the
eight of version 7. The 152 version 7 source and song vectors record
`diff_drums_real` -1. They record `pro_drums_set` `false`, except the 4 song
vectors whose song.ini has a `pro_drums` or `pro_drum` line, which record
`true`: `song-ini-modifiers-booleans`, `song-ini-five-lane-over-pro`,
`song-ini-pro-drum-older-name`, and `song-ini-pro-drums-blank-over-pro-drum`.
Their artifacts, hashes, and checksums stay as they were, because no note in
them changes. A manifest of version 7 or earlier has only the eight
modifiers.

## Coverage

- 111 source vectors: one notes file and resolved chart modifiers in; the
  semantics, diagnostics, BTrack, projection, digest, and TrackHash of one
  Track out. They cover range shifts, modifier boundaries and tap ends (C22),
  stored ranges, quoted events (C6), flex lanes (C7), chart dynamics (C8) and
  kick dynamics (C17), tom markers (C9) and the notes held into them, disco in
  `.chart` and `.mid`, pro and four-lane (C10), `diff_drums_real`, mix event
  spellings (C20), `.chart` flam (C18) and `.mid` flam velocities, the
  `TS N ` trailing space, ENHANCED_OPENS in any letter case, MIDI track counts,
  events after the end of track, Phase Shift SysEx lengths and the byte order
  mark in `.mid` text (C20), five-lane drums, six-fret notes, a kick and a
  double kick on one tick, a pro drums green pair, mix flags that turn a flip
  off, mix events and chart dynamics in `.mid` lyric events, and chord
  snapping, including the `.mid` default.
- 58 song vectors: a song folder in, as raw file bytes; the selected notes
  file, the song.ini chart modifiers, the metadata before and after the
  SongHash writer resolves it, every member Track with its duration, the song
  duration, and the SongHash preimage, digest, and string out. They cover
  metadata (C1, C2), membership (C3), MIDI track names and track 0 (C4a-c),
  the notes-file choice (C5), song.ini chart modifiers (C11) and their older
  names (C21), durations (C12), six-fret keys, SongHash version `20260801`
  (C14), tempo rounding across formats (C16), flam across formats (C18), the
  default and explicit `chord_snap_threshold`, and `diff_drums_real`.
- 39 physical vectors: 8 accepted and 31 rejected BTracks. They cover every
  recognized section, physical layout, bounds, ordering, phrase pruning, note
  validation including kick dynamics (C17), overlapping and same-tick flex
  lanes (C7), and BTracks without a tempo or time-signature section (C13).

A BTrack without a tempo map hashes only the sections it has. It does not
hash like a BTrack with explicit 120 BPM and 4/4 sections.

The suite has accepted source vectors only, so the `.mid` files every profile
refuses (a SysEx value other than 00 or 01, a file that ends inside an event,
a time-signature exponent of 8 or more) are covered by the unit tests.

## Fixture policy

- A vector ID never changes meaning within a suite version.
- Do not regenerate an approved suite in place.
- To correct or change the contract, add a new suite version and record the
  reason.

All fixtures are minimal inputs authored for this repository and licensed
under the repository's MIT license. Each manifest entry states its purpose.
No chart archive or third-party song content is included.

## Reproduction status

- `scan-chart`: verify this suite before every change.
- Clone Hero: the 17 vectors that are new in this suite, and the
  `diff_drums_real` and `pro_drums_set` modifiers of the 152 others, are still
  to be checked. Owner reproduction is pending.

Use `OWNER_REPRODUCTION.md` for the comparison stages and response format.
