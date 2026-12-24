# Tests

The vitest unit tests in `test/unit` run in memory.

To print the library’s JSON output for a local chart folder or a collection of chart folders (a corpus), run this command.

```bash
$ npm run scan -- --input <chart-or-corpus>
```

For the tests in `test/corpus`, supply your own corpus. Choose the comparison you need.

- Run a differential scan with `npm run corpus:diff -- --input <corpus>`.
- Check reference parity with `npm run corpus:parity -- --input <corpus> --ch-bin <HashScanTool.exe>`.

The tests write snapshots, reports, caches, and investigation bundles to `test/corpus/snapshots/`. Keep your corpus and the HashScanTool binary local. Don’t commit either one.

See `../CONTEXT.md` for definitions of the testing terms.
