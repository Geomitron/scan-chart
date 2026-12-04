import { describe, expect, it } from 'vitest'

import { parseSong } from 'src/song-document'
import { byteSourceFromBlob, ByteSource, SongFile } from 'src/song-files'
import { parseSongMetadata, songMetadata } from 'src/song-metadata'

const encode = (text: string) => new TextEncoder().encode(text)
const chart = encode('[Song]\r\n{\r\n  Name = "Chart <b>Name</b>"\r\n  Artist = "Chart Artist"\r\n  Year = ", 2002"\r\n'
	+ '  Difficulty = 4\r\n  Offset = 0.5604\r\n  PreviewStart = 45.28\r\n  Resolution = 192\r\n}\r\n'
	+ '[SyncTrack]\r\n{\r\n  0 = B 120000\r\n}\r\n[ExpertSingle]\r\n{\r\n  0 = N 0 0\r\n}\r\n')
const ini = encode('[song]\r\nname = Ini Name\r\nartist = Ini Artist\r\ndelay = 100\r\n')

/** A byte source that records each read, so a test can check what was read. */
function recorded(bytes: Uint8Array<ArrayBuffer>): ByteSource & { reads: number } {
	const source = byteSourceFromBlob(new Blob([bytes]))
	const counted = { size: source.size, reads: 0, read: (offset: number, length: number) => { counted.reads++; return source.read(offset, length) } }
	return counted
}

describe('song files', () => {
	it('can be byte sources; parsing reads the chart and song.ini, and leaves the audio unread', async () => {
		const audio = recorded(new Uint8Array(1000))
		const files: SongFile[] = [
			{ fileName: 'notes.chart', data: recorded(chart) },
			{ fileName: 'song.ini', data: recorded(ini) },
			{ fileName: 'song.ogg', data: audio },
		]
		const song = await parseSong(files)
		expect(song.chart?.format === 'chart' && song.chart.tokens.bytes).toEqual(chart)
		expect(song.ini?.tokens.bytes).toEqual(ini)
		expect(audio.reads).toBe(0)
		expect(song.files[2].data).toBe(audio)
	})

	it('give Clone Hero\'s metadata: song.ini when there is one', async () => {
		const { metadata, issues } = await parseSongMetadata([
			{ fileName: 'notes.chart', data: chart },
			{ fileName: 'song.ini', data: byteSourceFromBlob(new Blob([ini])) },
		])
		expect(metadata).toMatchObject({ name: 'Ini Name', artist: 'Ini Artist', album: 'Unknown Album', delay: 100, diff_guitar: -1, chartOffsetMs: 561 })
		expect(issues.map(issue => [issue.scope, issue.code, issue.file])).toEqual(Array(4).fill(['metadata', 'missingValue', 'song.ini']))
	})

	it('read a song.ini delay with a decimal point as not set, so [Song]\'s Offset applies, and a whole delay as milliseconds', async () => {
		const delayed = async (delay: string) => (await parseSongMetadata([{ fileName: 'notes.chart', data: chart }, { fileName: 'song.ini', data: encode(`[song]\r\ndelay = ${delay}\r\n`) }])).metadata
		for (const delay of ['0.1', '100.0', '-12.7', '.5']) expect(await delayed(delay)).toMatchObject({ delay: 0, chartOffsetMs: 561 })
		expect(await delayed('100')).toMatchObject({ delay: 100, chartOffsetMs: 561 })
		expect(await delayed('-12')).toMatchObject({ delay: -12, chartOffsetMs: 561 })
	})

	it('give [Song]\'s metadata when there\'s no song.ini, read as song.ini values are', async () => {
		const files = [{ fileName: 'notes.chart', data: chart }, { fileName: 'song.ogg', data: new Uint8Array(0) }]
		const { metadata, issues } = await parseSongMetadata(files)
		expect(metadata).toMatchObject({ name: 'Chart <b>Name</b>', artist: 'Chart Artist', year: '2002', diff_band: 4, preview_start_time: 45280, chartOffsetMs: 561 })
		expect((await parseSongMetadata(files, { removeStyleTags: true })).metadata.name).toBe('Chart Name')
		expect(issues).toEqual([{ scope: 'folder', code: 'noMetadata', severity: 'error', instrument: null, difficulty: null, tick: null, msTime: null, file: null, message: 'This chart doesn\'t have "song.ini".' }])
	})

	it('give [Song]\'s preview times when song.ini leaves them unset, as Clone Hero reads PreviewStart', async () => {
		const previews = encode('[Song]\r\n{\r\n  PreviewStart = 45.28\r\n  PreviewEnd = 75.5\r\n  Resolution = 192\r\n}\r\n[SyncTrack]\r\n{\r\n  0 = B 120000\r\n}\r\n')
		const read = async (iniText: string) => (await parseSongMetadata([{ fileName: 'notes.chart', data: previews }, { fileName: 'song.ini', data: encode(iniText) }])).metadata
		expect(await read('[song]\r\nname = Song\r\n')).toMatchObject({ preview_start_time: 45280, preview_end_time: 75500 })
		expect(await read('[song]\r\npreview_start_time = -1\r\npreview_end_time = 90000\r\n')).toMatchObject({ preview_start_time: 45280, preview_end_time: 90000 })
		expect(await read('[song]\r\npreview_start_time = 0\r\n')).toMatchObject({ preview_start_time: 0, preview_end_time: 75500 })
		// A preview can't end at the song's start, so song.ini's 0 isn't set either.
		expect(await read('[song]\r\npreview_end_time = 0\r\n')).toMatchObject({ preview_end_time: 75500 })
		// Moonscraper writes PreviewStart = 0 and PreviewEnd = 0 whether or not the charter chose a preview, so neither is
		// set, with song.ini or without it. song.ini's preview_start_time = 0 is still a start at 0.
		const moonscraper = encode('[Song]\r\n{\r\n  PreviewStart = 0\r\n  PreviewEnd = 0\r\n  Resolution = 192\r\n}\r\n')
		const { metadata } = await parseSongMetadata([{ fileName: 'notes.chart', data: moonscraper }])
		expect(metadata).toMatchObject({ preview_start_time: -1, preview_end_time: -1 })
		const withIni = async (iniText: string) => (await parseSongMetadata([{ fileName: 'notes.chart', data: moonscraper }, { fileName: 'song.ini', data: encode(iniText) }])).metadata
		expect(await withIni('[song]\r\nname = Song\r\n')).toMatchObject({ preview_start_time: -1 })
		expect(await withIni('[song]\r\npreview_start_time = 0\r\n')).toMatchObject({ preview_start_time: 0 })
	})

	it('give a song document\'s metadata the same way, with style tags or without', async () => {
		const files = [{ fileName: 'notes.chart', data: chart }, { fileName: 'song.ini', data: ini }]
		const song = await parseSong(files)
		expect(songMetadata(song)).toEqual((await parseSongMetadata(files)).metadata)
		const tagged = await parseSong([{ fileName: 'notes.chart', data: chart }, { fileName: 'song.ini', data: new TextEncoder().encode('[song]\r\nname = <color=#AEFFFF>Aren</color> & Geo\r\n') }])
		expect(songMetadata(tagged).name).toBe('<color=#AEFFFF>Aren</color> & Geo')
		expect(songMetadata(tagged, { removeStyleTags: true }).name).toBe('Aren & Geo')
		expect(songMetadata(tagged).name).toBe('<color=#AEFFFF>Aren</color> & Geo')
	})
})
