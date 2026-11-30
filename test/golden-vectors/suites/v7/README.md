# Canonical golden vectors v7

This suite fixes the input and output bytes of the canonical
`canonical-20260801` identity: the TrackHash of a `CHNF/20260801` BTrack and
the SongHash with preimage version `20260801`. `manifest.json` (schema
version 2) records stable vector IDs, provenance, byte lengths, SHA-256
checksums, raw BLAKE3 digests, TrackHashes, and SongHashes.

Version 7 supersedes version 6. A `.mid` chart whose song.ini sets no
`chord_snap_threshold`, or sets a negative value, now joins a note 1 to 10 ticks
after a chord into that chord on every instrument but drums, as Rock Band 3
does. The suite also adds the vectors for the readings that were drafted after
version 6.
Versions 1 to 6 remain in the repository as immutable historical suites.

Run the verifier from a clean `scan-chart` checkout:

```text
npm run vectors:verify
```

The verifier checks every artifact checksum before it runs the scanner, the
parser, the writers, or the BTrack reader. It has no write or update mode.

## Changes from version 6

The suite has 191 vectors: the 152 of version 6, and 39 new ones. 110 version 6
vectors change, and the other 42 are byte-identical to their version 6
artifacts.

### Default chord snapping for `.mid`

`chord_snap_threshold` is the number of ticks within which a note after a
chord joins that chord: a note less than the threshold after the chord moves
onto it. Its default is now -1, and any negative value selects the default, as
it does for `sustain_cutoff_threshold`. A `.mid` track on any instrument but
drums reads a negative value as 11, so a note 1 to 10 ticks after a chord joins
it, and a note 11 or more ticks after it stays apart. A `.mid` drums track and
every `.chart` track read a negative value as 0, which snaps nothing. A value of
0 snaps nothing in any format. A positive value works as before, on every
instrument.

The 10 new vectors are:

- **`.mid` guitar, keys, and 6-fret guitar at the default.**
  `source-midi-chord-snap-default-guitar`,
  `source-midi-chord-snap-default-keys` and
  `source-midi-chord-snap-default-ghl` have the same notes: the notes 1 and 10
  ticks after the chord at 480, and 5 and 10 ticks after the chord at 1440,
  join their chords. The notes 11 ticks after the chord at 960 and 15 ticks
  after the chord at 1440 stay apart. The note at 1455 is measured from the
  chord at 1440, not from the notes that moved onto it.
- **`.mid` drums at the default.** `source-midi-chord-snap-default-drums` has
  the same pattern, and no note snaps.
- **`.mid` at 0 and -2.** `source-midi-chord-snap-zero` and
  `source-midi-chord-snap-negative` have the guitar pattern. At 0 no note
  snaps. -2 is a negative value other than -1, which reads as the default, so
  the notes snap as in `source-midi-chord-snap-default-guitar`, and the two
  vectors have the same TrackHash.
- **`.chart` at the default.** `source-chart-chord-snap-default` has the
  guitar pattern, and no note snaps.
- **Song folders.** `song-ini-chord-snap-minus-one` sets
  `chord_snap_threshold = -1` in song.ini and has the TrackHashes of
  `song-ini-modifiers-mid-defaults`. `song-ini-chord-snap-zero` sets 0, so the
  note 3 ticks after the note at 840 stays a note of its own.
  `song-ini-chord-snap-chart-default` is a `.chart` song without the key, so
  the note a tick after the note at 336 stays a note of its own.

The nine song vectors whose hashes change are the `.mid` songs whose song.ini
does not set a usable `chord_snap_threshold`, so the note 3 ticks after the
note at 840 now joins it: `song-ini-modifiers-mid-defaults`,
`song-ini-modifiers-invalid-integers`, `song-ini-modifiers-booleans`,
`song-ini-multiplier-note-103`, `song-ini-multiplier-note-absent`,
`song-ini-star-power-note-older-name`,
`song-ini-multiplier-note-over-star-power-note`,
`song-ini-star-power-note-last-line` and `song-ini-star-power-note-invalid`.
For each of them the recorded `chord_snap_threshold`, the member TrackHash and
its artifacts, the SongHash preimage, and the SongHash change.

### Cases that were authored after version 6

The 29 other new vectors are source vectors that the authored cases already
held when version 7 was drafted:

- **A kick and a double kick on one tick.**
  `source-chart-kick-and-double-kick` and `source-midi-kick-and-double-kick`
  put N 0 and N 32 (notes 96 and 95) on each of three ticks, with the double
  kick longer, shorter, and the same length. Each tick reads as the kick with
  its own length.
- **Snapping onto a chord with a kick and a double kick.** In `.chart` and
  `.mid`, with `chord_snap_threshold` 2, a kick or double kick that snaps onto
  the pair takes the kick's flags, so the chord keeps one kick, 192 ticks long:
  `source-chart-kick-snaps-onto-kick-and-double-kick`,
  `source-chart-double-kick-snaps-onto-kick-and-double-kick`,
  `source-chart-kick-snaps-onto-kick-and-longer-double-kick` and their `.mid`
  counterparts. The last pair also has a double kick 480 ticks long, dropped
  with its length. `source-chart-kick-and-double-kick-snap-onto-red` and its
  `.mid` counterpart snap a kick and a double kick together onto a red note, so
  the chord has no kick to join and the pair keeps the kick, 0 ticks long.
- **Flam velocities.** `source-midi-flam-velocities-easy`, `-medium`, `-hard`
  and `-expert` have note 109 at the velocities 1, 20, 21, 30, 31, 40, 41, 50,
  51, and 127, each over a red note. The flams of 21 to 30 apply on Easy, 21 to
  40 on Medium, 21 to 50 on Hard, and every velocity on Expert.
- **Drums mix flags that turn the flip off.** In `.chart` and `.mid`, a flip
  that `drums0d` starts at 192 ends at 768 with the flag `easy`
  (`source-chart-mix-flag-easy`, `source-midi-mix-flag-easy`), `easynokick`
  (`-easynokick`), an unknown flag `x` (`-unknown`), or `'` (`-apostrophe`).
  `source-chart-mix-easy-beside-d` and `source-midi-mix-easy-beside-d` put
  `drums0d` and `drums0easy` on the tick at 768, where the flag that is not
  `d` turns the flip off.
- **A pro drums green pair.** `source-chart-pro-drums-green-pair` and
  `source-midi-pro-drums-green-pair` have an N 5 on the tick of an N 4 (in
  `.mid`, 101 on the tick of 100). It is a blue tom with its own length and
  accent or ghost, and where an N 3 is also on the tick, the N 5 is dropped.
  `source-chart-pro-drums-two-green-pair` has two N 5 lines beside an N 4, in
  either length order: both are blue toms, and the longer stays.
- **Lyric events in `.mid` drums.** `source-midi-lyric-mix-events` writes
  `[mix 3 drums0d]` and `[mix 3 drums0]` as lyric events, which flip the notes
  from 192 to before 1344. `source-midi-lyric-chart-dynamics` writes
  `[ENABLE_CHART_DYNAMICS]` as a lyric event, which makes velocity 127 and 1 an
  accent and a ghost.

### Recorded `chord_snap_threshold` of the source vectors

The other 101 changed version 6 vectors are source vectors. Each changes only its
`modifiers` field: `chord_snap_threshold`, the default that every source vector
records, is -1 instead of 0. None of their artifacts or hashes change, because
no note in them snaps.

## Coverage

- 102 source vectors: one notes file and resolved chart modifiers in; the
  semantics, diagnostics, BTrack, projection, digest, and TrackHash of one
  Track out. They cover range shifts, modifier boundaries and tap ends (C22),
  stored ranges, quoted events (C6), flex lanes (C7), chart dynamics (C8) and
  kick dynamics (C17), tom markers (C9), disco in `.chart` and `.mid`, pro
  and four-lane (C10), mix event spellings (C20), `.chart` flam (C18) and
  `.mid` flam velocities, the `TS N ` trailing space, ENHANCED_OPENS in any
  letter case, MIDI track counts, events after the end of track, Phase Shift
  SysEx lengths and the byte order mark in `.mid` text (C20), five-lane
  drums, six-fret notes, a kick and a double kick on one tick, a pro drums
  green pair, mix flags that turn a flip off, mix events and chart dynamics in
  `.mid` lyric events, and chord snapping, including the `.mid` default.
- 50 song vectors: a song folder in, as raw file bytes; the selected notes
  file, the song.ini chart modifiers, the metadata before and after the
  SongHash writer resolves it, every member Track with its duration, the song
  duration, and the SongHash preimage, digest, and string out. They cover
  metadata (C1, C2), membership (C3), MIDI track names and track 0 (C4a-c),
  the notes-file choice (C5), song.ini chart modifiers (C11) and their older
  names (C21), durations (C12), six-fret keys, SongHash version `20260801`
  (C14), tempo rounding across formats (C16), flam across formats (C18), and
  the default and explicit `chord_snap_threshold`.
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
- Clone Hero: the 39 vectors that are new in this suite, and the nine song
  vectors whose hashes changed, are still to be checked. Owner reproduction is
  pending.

Use `OWNER_REPRODUCTION.md` for the comparison stages and response format.
