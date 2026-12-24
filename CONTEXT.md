# scan-chart

Use scan-chart to parse and scan chart folders for Clone Hero and similar rhythm games. The library returns metadata, validation issues, and content hashes. The terms below describe the tests and tools for checking those results.

## Language

### Test surfaces

**Unit test**

A unit test builds synthetic chart or MIDI bytes in memory and checks how the parser reads them. It doesn't need chart files on disk. Run the tests in `test/unit/*.test.ts` with `npm test`.
_Avoid_ calling a unit test a "regression test".

**Corpus**

A corpus is a local library of real chart folders. The developer running the test supplies the library and doesn't commit it to the repository.

**Corpus test**

A corpus test scans the real chart folders in a corpus on disk and compares the results with a reference. The local corpus is what distinguishes this test from a unit test.
_Avoid_ "integration test" and "regression test". Both names are ambiguous here.

### Corpus tests

**Baseline**

The baseline is the fixed version of scan-chart used for comparison. The differential scan uses scan-chart `8.0.3`, installed under the name `scan-chart-baseline`. The label `v8.0.1` appears in snapshot and report names. Scanning the corpus is expensive, so the test caches the baseline output, which stays the same between runs.
_Avoid_ "old" and "old version".

**Working tree**

The working tree is the version of scan-chart you're editing in `src/`. When you change the code, the differential scan rescans the corpus with this version.
_Avoid_ "new" and "HEAD".

**HashScanTool**

HashScanTool is the external C# reference implementation. It parses charts independently and produces a hash for each track.

**btrack**

A btrack is the binary representation of one track. Scan-chart hashes those bytes to produce the track hash. Both scan-chart and HashScanTool emit the same binary format, so you can compare the bytes to find where the parsers disagree.

**Manifest**

The manifest is a sorted list of chart folder paths in the corpus. Both versions scan the same list so they process identical inputs.

**Snapshot**

A snapshot records the normalized output of one version of scan-chart as one NDJSON record per chart folder. Every version uses the same format. Normalization replaces binary data with its length and sorts arrays where order doesn't matter. Two snapshots can match even if the original binary data differs.

**Adapter**

An adapter calls the scan-chart API for one version and writes a snapshot. Each version needs its own adapter because the public APIs differ.

**Differential scan**

A differential scan compares two versions of scan-chart on the same corpus. It compares normalized results from the baseline and the working tree to detect unintended changes in parsing or hashing.
_Avoid_ "version compare" and "old vs new".

**Reference parity**

A reference parity test compares track hashes from scan-chart and HashScanTool for the same corpus. A difference identifies a track the two parsers processed differently.
_Avoid_ "ch-compare" and "hashscan test".

**Diff set**

The diff set includes every chart whose results differ between snapshots. The top-level report counts them all at little cost. The test generates more expensive files only for charts in the diff set, up to a configurable limit. If the entire corpus differs, fix the underlying problem before investigating individual cases.

**Investigation bundle**

An investigation bundle is a self-contained directory for one chart in the diff set. It contains a copy of the input, a structured diff, a human-readable diff, and a comparison of the btrack structures. Share the whole directory with another developer or an AI agent to start debugging.

## Current Layout

- `src/` contains the library code exported through `src/index.ts` and bundled into `dist/`.
- `test/unit/` contains the vitest unit tests you run with `npm test`.
- `test/corpus/shared/` contains helpers for walking the manifest, loading files, decoding btracks, and preparing investigation bundles. It also includes helpers to normalize, read, and write snapshots.
- `test/corpus/differential/` implements the differential scan. Run `npm run corpus:diff -- --input <corpus>`.
- `test/corpus/reference-parity/` implements the reference parity test. Run `npm run corpus:parity -- --input <corpus> --ch-bin <HashScanTool.exe>`.
- `test/corpus/reference-parity/hashes-cli.ts` generates hash JSON for developers through `npm run test:cli`.
- `test/corpus/snapshots/` stores local manifests, snapshots, reports, caches, and investigation bundles. Git ignores this directory.

## Relationships

- Each corpus test uses one corpus. A differential scan and a reference parity test are both corpus tests.
- A differential scan compares the working tree with one baseline.
- A reference parity test compares the working tree with HashScanTool.
- If two versions or implementations return different track hashes, their btrack bytes must differ.
- Each version's adapter reads the shared manifest and writes one snapshot.
- A differential scan compares two snapshots without calling a scanner directly. This lets you compare versions with incompatible APIs.

## Reference

If a differential scan or reference parity test finds a difference, use the canonical chart format specification to decide which parser is correct. See https://thenathannator.github.io/GuitarGame_ChartFormats/
