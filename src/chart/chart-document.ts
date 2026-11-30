/**
 * `ChartDocument` bundles a {@link ParsedChart} with the non-chart files
 * (audio, album art, videos, any unrecognized files) from the source folder.
 *
 * This is the counterpart shape to `parseChartAndIni`'s input: in → raw file
 * list, out → `ChartDocument`; writing the reverse: `ChartDocument` → raw
 * file list via `writeChartFolder`.
 *
 * Metadata lives on `parsedChart.metadata` (the consolidated shape from
 * `parseChartAndIni`) — there is no separate `metadata` field on
 * `ChartDocument`, by design.
 */

import { writeChartFile } from './chart-writer'
import { midiNeedsChordSnapOff, midiSustainCutoff, writeMidiFile } from './midi-writer'
import type { ParsedChart } from './parse-chart-and-ini'
import { writeIniFile } from '../ini/ini-writer'
import type { File } from '../types'

export interface ChartDocument {
	/** The parsed chart data. `parsedChart.metadata` carries ini fields. */
	parsedChart: ParsedChart
	/** Non-chart / non-ini files from the source folder — passed through verbatim on write. */
	assets: File[]
}

/**
 * Serialize a {@link ChartDocument} back to a flat list of files suitable for
 * writing to disk or packaging into a zip/sng.
 *
 * Output:
 *   - `notes.chart` or `notes.mid`, depending on `parsedChart.format`
 *   - `song.ini` (from `parsedChart.metadata`, with a lower `sustain_cutoff_threshold` when a `.mid`
 *     file would otherwise cut a sustain, and `chord_snap_threshold = 0` when it would otherwise snap
 *     notes into chords: see `midiSustainCutoff` and `midiNeedsChordSnapOff`)
 *   - every entry in `doc.assets` that isn't already a chart or ini file, in order
 *
 * If `doc.assets` contains its own `notes.chart` / `notes.mid` / `song.ini`
 * entries (e.g. because the caller kept the full file list from
 * `parseChartAndIni` as-is), those entries are dropped — the fresh
 * serialized versions win. Comparisons are case-insensitive to match the
 * parser's file lookup.
 */
const CHART_FILE_NAMES = new Set(['notes.chart', 'notes.mid', 'song.ini'])

function isChartLikeFile(fileName: string): boolean {
	return CHART_FILE_NAMES.has(fileName.toLowerCase())
}

export function writeChartFolder(doc: ChartDocument): File[] {
	const encoder = new TextEncoder()
	const out: File[] = []

	if (doc.parsedChart.format === 'chart') {
		out.push({
			fileName: 'notes.chart',
			data: encoder.encode(writeChartFile(doc.parsedChart)),
		})
	} else {
		out.push({
			fileName: 'notes.mid',
			data: writeMidiFile(doc.parsedChart),
		})
	}

	// A .mid file reads back a sustain the overlap step left at or under the cutoff only with a lower one, and notes
	// close after a chord only with snapping off.
	const { format, iniChartModifiers, metadata } = doc.parsedChart
	const cutoff = format === 'mid' ? midiSustainCutoff(doc.parsedChart, iniChartModifiers.sustain_cutoff_threshold) : null
	const snapOff = format === 'mid' && midiNeedsChordSnapOff(doc.parsedChart, iniChartModifiers.chord_snap_threshold)
	out.push({
		fileName: 'song.ini',
		data: encoder.encode(writeIniFile({
			...metadata,
			...(cutoff?.write ? { sustain_cutoff_threshold: cutoff.value } : {}),
			...(snapOff ? { chord_snap_threshold: 0 } : {}),
		})),
	})

	for (const asset of doc.assets) {
		if (isChartLikeFile(asset.fileName)) continue
		out.push(asset)
	}

	return out
}
