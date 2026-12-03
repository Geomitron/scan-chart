import { describe, expect, it } from 'vitest'

import { analyzeChart } from 'src/analyze-chart'
import { parseChartFile, parseChartFileCanonicalIdentity, parseChartFileFrozenLegacyIdentity } from 'src/chart/parse-chart-file'
import { noteFlags, noteTypes } from 'src/chart/types'
import { convertChart } from 'src/convert-chart'
import { resolveChart } from 'src/gameplay-chart'
import { parseSongFiles } from 'src/song-document'
import { drumTypes } from 'src/types'

import { chartFile } from './helpers/chart-files'
import { midiFile, midiNote, type TimedMidiEvent } from './helpers/midi-files'

type Parse = typeof parseChartFile

const encode = (text: string) => new TextEncoder().encode(text)
const drumsMidi = (...events: TimedMidiEvent[][]) => midiFile([{ name: 'PART DRUMS', events: events.flat() }])
const cymbalOrTom = (flags: number) => flags & noteFlags.tom ? 'tom' : flags & noteFlags.cymbal ? 'cymbal' : 'neither'

/** Each note of one difficulty's drums as its tick, type and tom or cymbal. */
const drumNotes = (parsed: ReturnType<Parse>, difficulty = 'expert') => parsed.trackData
	.find(track => track.instrument === 'drums' && track.difficulty === difficulty)!.noteEventGroups
	.flatMap(group => group.map(note => [note.tick, note.type, cymbalOrTom(note.flags)]))

const yellow = noteTypes.yellowDrum
const blue = noteTypes.blueDrum
const green = noteTypes.greenDrum

// A blue tom at 1920 makes the chart pro without the yellow tom marker at 480.
const proElsewhere = [...midiNote(1920, 99, 10), ...midiNote(1920, 111, 10)]

describe('a .mid tom marker and the drum notes just before it, as Rock Band 3 reads them', () => {
	/** An Expert yellow note `before` ticks before a yellow tom marker at 480, `length` ticks long. */
	const lookback = (before: number, length: number) => drumsMidi(midiNote(480 - before, 98, length), midiNote(480, 110, 10), proElsewhere)

	for (const parse of [parseChartFile, parseChartFileCanonicalIdentity]) {
		it(`makes a tom of a note of its color 1 to 9 ticks before it, still held when it starts (${parse.name})`, () => {
			expect(drumNotes(parse(lookback(1, 5), 'mid'))[0]).toEqual([479, yellow, 'tom'])
			expect(drumNotes(parse(lookback(9, 10), 'mid'))[0]).toEqual([471, yellow, 'tom'])
			expect(drumNotes(parse(lookback(9, 480), 'mid'))[0]).toEqual([471, yellow, 'tom'])
		})

		it(`leaves a cymbal a note 10 ticks before it, or one that ends at its start or before (${parse.name})`, () => {
			expect(drumNotes(parse(lookback(10, 20), 'mid'))[0]).toEqual([470, yellow, 'cymbal'])
			expect(drumNotes(parse(lookback(1, 1), 'mid'))[0]).toEqual([479, yellow, 'cymbal'])
			expect(drumNotes(parse(lookback(9, 9), 'mid'))[0]).toEqual([471, yellow, 'cymbal'])
			expect(drumNotes(parse(lookback(1, 0), 'mid'))[0]).toEqual([479, yellow, 'cymbal'])
		})
	}

	it('makes a tom of a note at its start, as before', () => {
		expect(drumNotes(parseChartFile(lookback(0, 0), 'mid'))[0]).toEqual([480, yellow, 'tom'])
	})

	it('changes only notes of its color, on each difficulty by its own notes', () => {
		// Expert yellow and blue held into the yellow marker; Hard yellow on the same tick, not held; Medium yellow held.
		const chart = drumsMidi(midiNote(476, 98, 20), midiNote(476, 99, 20), midiNote(476, 86, 2), midiNote(474, 74, 10), midiNote(480, 110, 10), proElsewhere)
		const parsed = parseChartFile(chart, 'mid')
		expect(drumNotes(parsed).slice(0, 2)).toEqual([[476, yellow, 'tom'], [476, blue, 'cymbal']])
		expect(drumNotes(parsed, 'hard')).toEqual([[476, yellow, 'cymbal']])
		expect(drumNotes(parsed, 'medium')).toEqual([[474, yellow, 'tom']])
	})

	it('applies each color\'s marker to its own notes: blue and green', () => {
		const chart = drumsMidi(midiNote(1000, 99, 10), midiNote(1005, 111, 1), midiNote(2000, 100, 10), midiNote(2003, 112, 1), midiNote(2003, 98, 0))
		expect(drumNotes(parseChartFile(chart, 'mid'))).toEqual([[1000, blue, 'tom'], [2000, green, 'tom'], [2003, yellow, 'cymbal']])
	})

	it('makes the chart pro when the marker covers only a note held into it', () => {
		const chart = drumsMidi(midiNote(477, 98, 10), midiNote(480, 110, 1), midiNote(960, 98, 0))
		const parsed = parseChartFile(chart, 'mid')
		expect(parsed.drumType).toBe(drumTypes.fourLanePro)
		expect(drumNotes(parsed)).toEqual([[477, yellow, 'tom'], [960, yellow, 'cymbal']])
	})

	it('keeps Clone Hero 1.1\'s reading in the frozen profile: only notes from the marker\'s start', () => {
		expect(drumNotes(parseChartFileFrozenLegacyIdentity(lookback(1, 5), 'mid'))[0]).toEqual([479, yellow, 'cymbal'])
		const onlyHeld = drumsMidi(midiNote(477, 98, 10), midiNote(480, 110, 1), midiNote(960, 98, 0))
		expect(parseChartFileFrozenLegacyIdentity(onlyHeld, 'mid').drumType).toBe(drumTypes.fourLane)
	})

	it('doesn\'t report a marker that covers only a note held into it as covering no note', () => {
		const issues = (chart: Uint8Array) => analyzeChart(resolveChart(parseSongFiles([{ fileName: 'notes.mid', data: chart }])), { styleNotes: true })
			.issues.filter(issue => issue.code === 'midiDrumModifierWithoutNote').length
		expect(issues(drumsMidi(midiNote(477, 98, 10), midiNote(480, 110, 1), midiNote(960, 98, 0)))).toBe(0)
		expect(issues(drumsMidi(midiNote(470, 98, 20), midiNote(480, 110, 1), midiNote(960, 98, 0)))).toBe(1)
		expect(issues(drumsMidi(midiNote(477, 99, 10), midiNote(480, 110, 1), midiNote(960, 98, 0)))).toBe(1)
	})

	it('writes a .mid file whose notes read back the same, a cymbal held into a later tom of its color ending at the marker', () => {
		// Expert: a sustained yellow cymbal at 768, Hard: a yellow tom 5 ticks later, in a pro .chart file.
		const song = parseSongFiles([
			{ fileName: 'notes.chart', data: chartFile(['[ExpertDrums]', '{', '  768 = N 2 400', '  768 = N 66 0', '  1536 = N 3 0', '}',
				'[HardDrums]', '{', '  773 = N 2 0', '  1536 = N 3 0', '}']) },
			{ fileName: 'song.ini', data: encode('[song]\r\nname = Song\r\n') },
		])
		const { song: converted, report } = convertChart(song, 'mid')
		expect(report.tracks.filter(track => track.instrument === 'drums' && !track.kept)).toEqual([
			{ instrument: 'drums', difficulty: 'expert', kept: false, causes: ['notes'] },
		])
		const notes = resolveChart(converted).tracks.find(track => track.instrument === 'drums' && track.difficulty === 'expert')!
			.noteGroups.flat().map(note => [note.tick, note.type, cymbalOrTom(note.flags), note.length])
		expect(notes[0]).toEqual([768, yellow, 'cymbal', 0])
		const hard = resolveChart(converted).tracks.find(track => track.instrument === 'drums' && track.difficulty === 'hard')!
		expect(hard.noteGroups[0].map(note => [note.tick, cymbalOrTom(note.flags)])).toEqual([[773, 'tom']])
	})

	it('writes a cymbal that a later tom marker of its color doesn\'t reach, so its TrackHash is kept', () => {
		const song = parseSongFiles([
			{ fileName: 'notes.chart', data: chartFile(['[ExpertDrums]', '{', '  768 = N 2 0', '  768 = N 66 0', '  1536 = N 3 0', '}',
				'[HardDrums]', '{', '  773 = N 2 0', '  1536 = N 3 0', '}']) },
			{ fileName: 'song.ini', data: encode('[song]\r\nname = Song\r\n') },
		])
		const { report } = convertChart(song, 'mid')
		expect(report.tracks.every(track => track.kept)).toBe(true)
	})
})
