import { describe, expect, it } from 'vitest'

import { analyzeChart } from 'src/analyze-chart'
import { writeChartFolder } from 'src/chart/chart-document'
import { parseChartAndIni } from 'src/chart/parse-chart-and-ini'
import { parseChartFile, parseChartFileCanonicalIdentity, parseChartFileFrozenLegacyIdentity } from 'src/chart/parse-chart-file'
import { noteFlags, noteTypes } from 'src/chart/types'
import { convertChart } from 'src/convert-chart'
import { resolveChart } from 'src/gameplay-chart'
import { scanSongFolder } from 'src/scan-song-folder'
import { songContext } from 'src/song-context'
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

describe('diff_drums_real and a .mid chart without tom markers', () => {
	// Expert yellow and blue, and no tom marker.
	const plain = drumsMidi(midiNote(480, 98, 0), midiNote(960, 99, 0))
	const withTom = drumsMidi(midiNote(480, 98, 0), midiNote(480, 110, 1), midiNote(960, 99, 0))

	for (const parse of [parseChartFile, parseChartFileCanonicalIdentity]) {
		it(`reads pro drums, every pad a cymbal, when song.ini sets it and has no pro_drums line (${parse.name})`, () => {
			for (const difficulty of [0, 3, 10]) {
				const parsed = parse(plain, 'mid', { diff_drums_real: difficulty })
				expect(parsed.drumType).toBe(drumTypes.fourLanePro)
				expect(drumNotes(parsed)).toEqual([[480, yellow, 'cymbal'], [960, blue, 'cymbal']])
			}
		})
	}

	it('reads 4-lane without it, or at a negative value', () => {
		expect(parseChartFile(plain, 'mid').drumType).toBe(drumTypes.fourLane)
		for (const difficulty of [-1, -2, -100]) expect(parseChartFile(plain, 'mid', { diff_drums_real: difficulty }).drumType).toBe(drumTypes.fourLane)
	})

	it('reads a pro_drums line instead: True pro, and any other value 4-lane', () => {
		expect(parseChartFile(plain, 'mid', { diff_drums_real: 3, pro_drums: true, pro_drums_set: true }).drumType).toBe(drumTypes.fourLanePro)
		expect(parseChartFile(plain, 'mid', { diff_drums_real: 3, pro_drums: false, pro_drums_set: true }).drumType).toBe(drumTypes.fourLane)
	})

	it('changes nothing with a tom marker, 5-lane notes, five_lane_drums or a .chart file', () => {
		expect(drumNotes(parseChartFile(withTom, 'mid', { diff_drums_real: 3, pro_drums_set: true }))).toEqual([[480, yellow, 'tom'], [960, blue, 'cymbal']])
		expect(parseChartFile(drumsMidi(midiNote(480, 101, 0)), 'mid', { diff_drums_real: 3 }).drumType).toBe(drumTypes.fiveLane)
		expect(parseChartFile(plain, 'mid', { diff_drums_real: 3, five_lane_drums: true }).drumType).toBe(drumTypes.fiveLane)
		const chart = chartFile(['[ExpertDrums]', '{', '  768 = N 2 0', '}'])
		expect(parseChartFile(chart, 'chart', { diff_drums_real: 3 }).drumType).toBe(drumTypes.fourLane)
	})

	it('keeps Clone Hero 1.1\'s reading in the frozen profile: 4-lane', () => {
		expect(parseChartFileFrozenLegacyIdentity(plain, 'mid', { diff_drums_real: 3 }).drumType).toBe(drumTypes.fourLane)
	})

	it('reads both keys from song.ini: pro_drums absent, True, False, blank, not a boolean, or by its older name', () => {
		const drumType = (...lines: string[]) => {
			const files = [{ fileName: 'notes.mid', data: plain }, { fileName: 'song.ini', data: encode(['[song]', 'name = Song', ...lines, ''].join('\r\n')) }]
			return parseChartAndIni(files).parsedChart!.drumType
		}
		expect(drumType()).toBe(drumTypes.fourLane)
		expect(drumType('diff_drums_real = 4')).toBe(drumTypes.fourLanePro)
		expect(drumType('diff_drums_real = 0')).toBe(drumTypes.fourLanePro)
		expect(drumType('diff_drums_real = -1')).toBe(drumTypes.fourLane)
		expect(drumType('diff_drums_real = -2')).toBe(drumTypes.fourLane)
		expect(drumType('diff_drums_real =')).toBe(drumTypes.fourLane)
		expect(drumType('diff_drums_real = abc')).toBe(drumTypes.fourLane)
		expect(drumType('diff_drums_real = 4', 'pro_drums = True')).toBe(drumTypes.fourLanePro)
		expect(drumType('diff_drums_real = 4', 'pro_drums = False')).toBe(drumTypes.fourLane)
		expect(drumType('diff_drums_real = 4', 'pro_drums = 0')).toBe(drumTypes.fourLane)
		expect(drumType('diff_drums_real = 4', 'pro_drums =')).toBe(drumTypes.fourLane)
		expect(drumType('diff_drums_real = 4', 'pro_drums = yes')).toBe(drumTypes.fourLane)
		expect(drumType('diff_drums_real = 4', 'pro_drum = False')).toBe(drumTypes.fourLane)
		expect(drumType('diff_drums_real = 4', 'pro_drum =')).toBe(drumTypes.fourLane)
		expect(drumType('diff_drums_real = 4', 'pro_drums =', 'pro_drum = False')).toBe(drumTypes.fourLane)
		expect(drumType('diff_drums_real = 4', 'pro_drums =', 'pro_drum = True')).toBe(drumTypes.fourLane)
		expect(drumType('diff_drums_real = 4', 'pro_drum = True')).toBe(drumTypes.fourLanePro)
	})

	it('records whether song.ini has a pro_drums line, whatever its value, in the song\'s settings', () => {
		const settings = (lines: string) => songContext(parseSongFiles([{ fileName: 'notes.mid', data: plain },
			{ fileName: 'song.ini', data: encode(`[song]\r\n${lines}`) }])).settings
		expect(settings('pro_drums = False\r\n')).toMatchObject({ pro_drums: false, pro_drums_set: true })
		expect(settings('pro_drums =\r\n')).toMatchObject({ pro_drums: false, pro_drums_set: true })
		expect(settings('PRO_DRUM = yes\r\n')).toMatchObject({ pro_drums: false, pro_drums_set: true })
		expect(settings('name = Song\r\n')).toMatchObject({ pro_drums: false, pro_drums_set: false })
	})

	describe('the song.ini checks', () => {
		const codes = (lines: string[], chart: Uint8Array = plain) => scanSongFolder([{ fileName: 'notes.mid', data: chart },
			{ fileName: 'song.ini', data: encode(['[song]', ...lines].join('\r\n') + '\r\n') }], { styleNotes: true })
			.then(scanned => scanned.issues.filter(issue => ['defaultIniValue', 'redundantDrumType', 'blankIniValue'].includes(issue.code))
				.map(issue => [issue.code, issue.message]))

		it('keep a pro_drums = False that keeps the drums 4-lane, and report one that changes nothing', async () => {
			expect(await codes(['diff_drums_real = 3', 'pro_drums = False'])).toEqual([])
			expect(await codes(['pro_drums = False'])).toEqual([['defaultIniValue',
				'In "song.ini", "pro_drums = False" changes nothing: games read the song the same without it. Remove that line.']])
			expect(await codes(['diff_drums_real = 3', 'pro_drums = False'], withTom)).toEqual([['defaultIniValue',
				'In "song.ini", "pro_drums = False" changes nothing: games read the song the same without it. Remove that line.']])
		})

		it('keep a blank pro_drums line that keeps the drums 4-lane, and report one that changes nothing', async () => {
			expect(await codes(['diff_drums_real = 3', 'pro_drums ='])).toEqual([])
			expect(await codes(['diff_drums_real = 3', 'pro_drum ='])).toEqual([])
			expect(await codes(['pro_drums ='])).toEqual([['blankIniValue', 'In "song.ini", "pro_drums" is blank or -1. Remove that line instead.']])
		})

		it('don\'t call pro_drums = True redundant where only diff_drums_real would make the drums pro', async () => {
			expect(await codes(['diff_drums_real = 3', 'pro_drums = True'])).toEqual([])
		})
	})

	describe('writing a .mid file of 4-lane drums whose song.ini sets diff_drums_real', () => {
		const chartSong = (ini: string) => parseSongFiles([
			{ fileName: 'notes.chart', data: chartFile(['[ExpertDrums]', '{', '  768 = N 2 0', '  960 = N 3 0', '}']) },
			{ fileName: 'song.ini', data: encode(`[song]\r\nname = Song\r\n${ini}`) },
		])

		it('converts with pro_drums = False, keeping the TrackHashes', () => {
			const { song: converted, report } = convertChart(chartSong('diff_drums_real = 3\r\n'), 'mid')
			expect(report.settings).toEqual([{ key: 'pro_drums', value: 'False' }])
			expect(report.tracks.every(track => track.kept)).toBe(true)
			expect(songContext(converted).chart).toMatchObject({ parsed: { drumType: drumTypes.fourLane } })
		})

		it('writes no pro_drums without diff_drums_real, or with a pro_drums line already', () => {
			expect(convertChart(chartSong(''), 'mid').report.settings).toEqual([])
			expect(convertChart(chartSong('diff_drums_real = 3\r\npro_drums = False\r\n'), 'mid').report.settings).toEqual([])
			expect(convertChart(chartSong('diff_drums_real = 3\r\npro_drums =\r\n'), 'mid').report.settings).toEqual([])
		})

		it('writes pro_drums = False in a song folder of a .mid file', () => {
			const folder = [{ fileName: 'notes.mid', data: plain }, { fileName: 'song.ini', data: encode('[song]\r\nname = Song\r\ndiff_drums_real = 3\r\npro_drums = False\r\n') }]
			const written = writeChartFolder({ parsedChart: parseChartAndIni(folder).parsedChart!, assets: [] })
			expect(new TextDecoder().decode(written.find(file => file.fileName === 'song.ini')!.data)).toContain('pro_drums = False')
			expect(parseChartAndIni(written).parsedChart!.drumType).toBe(drumTypes.fourLane)
		})
	})
})
