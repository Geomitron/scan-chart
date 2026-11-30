import { describe, expect, it } from 'vitest'

import { writeChartFolder } from 'src/chart/chart-document'
import { getChartHash } from 'src/chart/chart-hash'
import { parseChartAndIni } from 'src/chart/parse-chart-and-ini'
import { parseChartFile, parseChartFileCanonicalIdentity, parseChartFileFrozenLegacyIdentity } from 'src/chart/parse-chart-file'
import { defaultIniChartModifiers, noteTypes } from 'src/chart/types'
import { convertChart } from 'src/convert-chart'
import { resolveChart } from 'src/gameplay-chart'
import { parseSongFiles } from 'src/song-document'
import { Instrument } from 'src/types'

import { chartFile, expertSection } from './helpers/chart-files'
import { midiFile, midiNote } from './helpers/midi-files'

type Parse = typeof parseChartFile

const encode = (text: string) => new TextEncoder().encode(text)

/** Each Expert note of `instrument` as its tick and type, in order. */
const expertNotes = (parsed: ReturnType<Parse>, instrument: Instrument) => parsed.trackData
	.find(track => track.instrument === instrument && track.difficulty === 'expert')!.noteEventGroups
	.flatMap(group => group.map(note => [note.tick, note.type]))

// An Expert chord at 0, then a note 10 ticks after it and a note 11 ticks after the next chord, at 480 ticks per beat.
const trackNotes = [...midiNote(0, 96), ...midiNote(480, 96), ...midiNote(490, 97), ...midiNote(960, 96), ...midiNote(971, 97)]
const midi = (name: string) => midiFile([{ name, events: trackNotes }])
const guitarMidi = midi('PART GUITAR')

// The note 10 ticks after the chord at 480 joins it; the note 11 ticks after the chord at 960 doesn't.
const green = noteTypes.green
const red = noteTypes.red
const snapped = [[0, green], [480, green], [480, red], [960, green], [971, red]]
const asWritten = [[0, green], [480, green], [490, red], [960, green], [971, red]]

describe('a .mid chart without chord_snap_threshold', () => {
	for (const parse of [parseChartFile, parseChartFileCanonicalIdentity]) {
		it(`snaps a note 1 to 10 ticks after a chord into it, not one 11 ticks after (${parse.name})`, () => {
			expect(expertNotes(parse(guitarMidi, 'mid'), 'guitar')).toEqual(snapped)
			for (const negative of [-1, -2, -2147483648]) {
				expect(expertNotes(parse(guitarMidi, 'mid', { chord_snap_threshold: negative }), 'guitar')).toEqual(snapped)
			}
		})
	}

	it.each([
		['PART BASS', 'bass', noteTypes.green, noteTypes.red],
		['PART KEYS', 'keys', noteTypes.green, noteTypes.red],
		['PART GUITAR GHL', 'guitarghl', noteTypes.white2, noteTypes.white3],
	] as const)('snaps every instrument but drums: %s', (name, instrument, first, second) => {
		expect(expertNotes(parseChartFile(midi(name), 'mid'), instrument)).toEqual([[0, first], [480, first], [480, second], [960, first], [971, second]])
	})

	it('snaps no drum note', () => {
		expect(expertNotes(parseChartFile(midi('PART DRUMS'), 'mid'), 'drums')).toEqual([
			[0, noteTypes.kick], [480, noteTypes.kick], [490, noteTypes.redDrum], [960, noteTypes.kick], [971, noteTypes.redDrum],
		])
	})

	it('snaps nothing in the frozen profile, as Clone Hero 1.1 reads it', () => {
		expect(expertNotes(parseChartFileFrozenLegacyIdentity(guitarMidi, 'mid'), 'guitar')).toEqual(asWritten)
	})
})

describe('chord_snap_threshold set in a .mid chart', () => {
	it('snaps nothing at 0', () => {
		for (const parse of [parseChartFile, parseChartFileCanonicalIdentity]) {
			expect(expertNotes(parse(guitarMidi, 'mid', { chord_snap_threshold: 0 }), 'guitar')).toEqual(asWritten)
		}
	})

	it('reads any negative value as the default: no drum note snaps, and the frozen profile snaps nothing', () => {
		expect(expertNotes(parseChartFile(midi('PART DRUMS'), 'mid', { chord_snap_threshold: -2 }), 'drums')).toEqual([
			[0, noteTypes.kick], [480, noteTypes.kick], [490, noteTypes.redDrum], [960, noteTypes.kick], [971, noteTypes.redDrum],
		])
		expect(expertNotes(parseChartFileFrozenLegacyIdentity(guitarMidi, 'mid', { chord_snap_threshold: -2 }), 'guitar')).toEqual(asWritten)
	})

	it('snaps a note less than a positive value after a chord, drums too', () => {
		// At 11, the 10-tick note joins its chord and the 11-tick note doesn't; at 12, both join, drums included.
		expect(expertNotes(parseChartFile(guitarMidi, 'mid', { chord_snap_threshold: 11 }), 'guitar')).toEqual(snapped)
		expect(expertNotes(parseChartFile(guitarMidi, 'mid', { chord_snap_threshold: 12 }), 'guitar')).toEqual([[0, green], [480, green], [480, red], [960, green], [960, red]])
		expect(expertNotes(parseChartFile(midi('PART DRUMS'), 'mid', { chord_snap_threshold: 12 }), 'drums')).toEqual([
			[0, noteTypes.kick], [480, noteTypes.kick], [480, noteTypes.redDrum], [960, noteTypes.kick], [960, noteTypes.redDrum],
		])
	})

	it('reads the key from song.ini: without it or at a negative value the default, at 0 none', () => {
		const ticks = (ini: string | null) => {
			const files = [{ fileName: 'notes.mid', data: guitarMidi }, ...(ini === null ? [] : [{ fileName: 'song.ini', data: encode(`[song]\nname = Song\n${ini}`) }])]
			return expertNotes(parseChartAndIni(files).parsedChart!, 'guitar').map(([tick]) => tick)
		}
		expect(ticks(null)).toEqual([0, 480, 480, 960, 971])
		expect(ticks('')).toEqual([0, 480, 480, 960, 971])
		expect(ticks('chord_snap_threshold = -1\n')).toEqual([0, 480, 480, 960, 971])
		expect(ticks('chord_snap_threshold = -2\n')).toEqual([0, 480, 480, 960, 971])
		expect(ticks('chord_snap_threshold = -2147483648\n')).toEqual([0, 480, 480, 960, 971])
		expect(ticks('chord_snap_threshold = 0\n')).toEqual([0, 480, 490, 960, 971])
	})
})

describe('a .chart chart without chord_snap_threshold', () => {
	it('snaps nothing, at -1, at any other negative value and at 0 too', () => {
		// At 192 ticks per beat, a note 5 ticks after the chord at 192.
		const chart = chartFile(expertSection('0 = N 0 0', '192 = N 0 0', '197 = N 1 0'))
		for (const parse of [parseChartFile, parseChartFileCanonicalIdentity]) {
			expect(expertNotes(parse(chart, 'chart'), 'guitar')).toEqual([[0, green], [192, green], [197, red]])
			for (const threshold of [-1, -2, 0]) {
				expect(expertNotes(parse(chart, 'chart', { chord_snap_threshold: threshold }), 'guitar')).toEqual([[0, green], [192, green], [197, red]])
			}
		}
	})
})

describe('the chart hash', () => {
	it('is the same for a song.ini without chord_snap_threshold, with any negative value and with 0', () => {
		const withThreshold = (chord_snap_threshold: number) => getChartHash(guitarMidi, { ...defaultIniChartModifiers, chord_snap_threshold })
		expect(withThreshold(0)).toBe(getChartHash(guitarMidi, defaultIniChartModifiers))
		expect(withThreshold(-1)).toBe(getChartHash(guitarMidi, defaultIniChartModifiers))
		expect(withThreshold(-2)).toBe(getChartHash(guitarMidi, defaultIniChartModifiers))
		expect(withThreshold(2)).not.toBe(getChartHash(guitarMidi, defaultIniChartModifiers))
	})
})

describe('writing a .mid file of notes a .mid would snap', () => {
	const chartSong = (lines: string[]) => parseSongFiles([
		{ fileName: 'notes.chart', data: chartFile(expertSection(...lines)) },
		{ fileName: 'song.ini', data: encode('[song]\r\nname = Song\r\n') },
	])
	const ticks = (song: ReturnType<typeof parseSongFiles>) => resolveChart(song).tracks[0].noteGroups.map(group => group.map(note => note.tick))

	it('converts a .chart chord and a note 5 ticks after it with chord_snap_threshold = 0, keeping the track', () => {
		const song = chartSong(['0 = N 0 0', '192 = N 0 0', '197 = N 1 0'])
		const { song: converted, report } = convertChart(song, 'mid')
		expect(report.settings).toEqual([{ key: 'chord_snap_threshold', value: '0' }])
		expect(report.tracks.every(track => track.kept)).toBe(true)
		expect(ticks(converted)).toEqual([[0], [192], [197]])
	})

	it('writes no chord_snap_threshold when no note is that close', () => {
		const { report } = convertChart(chartSong(['0 = N 0 0', '192 = N 0 0', '203 = N 1 0']), 'mid')
		expect(report.settings).toEqual([])
	})

	it('writes chord_snap_threshold = 0 into a .mid folder whose notes the default would snap', () => {
		const parsed = parseChartAndIni([{ fileName: 'notes.mid', data: guitarMidi }, { fileName: 'song.ini', data: encode('[song]\nname = Song\nchord_snap_threshold = 0\n') }]).parsedChart!
		const iniOf = (files: ReturnType<typeof writeChartFolder>) => new TextDecoder().decode(files.find(file => file.fileName === 'song.ini')!.data)
		// The song.ini's 0 is written back as it is, and so is a default that the notes don't need.
		expect(iniOf(writeChartFolder({ parsedChart: parsed, assets: [] }))).toContain('chord_snap_threshold = 0')
		for (const negative of [-1, -2]) {
			const unset = { ...parsed, iniChartModifiers: { ...parsed.iniChartModifiers, chord_snap_threshold: negative }, metadata: { ...parsed.metadata, chord_snap_threshold: negative } }
			expect(iniOf(writeChartFolder({ parsedChart: unset, assets: [] }))).toContain('chord_snap_threshold = 0')
		}
		const snappedChart = parseChartAndIni([{ fileName: 'notes.mid', data: guitarMidi }, { fileName: 'song.ini', data: encode('[song]\nname = Song\n') }]).parsedChart!
		expect(iniOf(writeChartFolder({ parsedChart: snappedChart, assets: [] }))).not.toContain('chord_snap_threshold')
	})
})
