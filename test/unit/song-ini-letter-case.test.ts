import { describe, expect, it } from 'vitest'

import { parseChartAndIni } from 'src/chart/parse-chart-and-ini'
import { scanSongFolder } from 'src/scan-song-folder'
import { parseSongFiles } from 'src/song-document'

const encode = (text: string) => new TextEncoder().encode(text)
const chart = encode(['[Song]', '{', '  Resolution = 192', '}', '[SyncTrack]', '{', '  0 = TS 4', '  0 = B 120000', '}', '[ExpertSingle]', '{', '  0 = N 0 0', '  192 = N 1 0', '}'].join('\r\n') + '\r\n')
const audio = { fileName: 'song.ogg', data: new Uint8Array([1, 2, 3]) }
const ini = (fileName: string, name: string) => ({ fileName, data: encode(`[song]\r\nname = ${name}\r\nartist = Artist\r\n`) })
const folder = (...inis: { fileName: string; data: Uint8Array }[]) => [{ fileName: 'notes.chart', data: chart }, audio, ...inis]

/** The name song.ini gives, and the SongHash scan-chart calculates for the folder. */
async function scan(files: { fileName: string; data: Uint8Array }[]) {
	const scanned = await scanSongFolder(files, { competitiveHashes: true })
	return {
		name: scanned.metadata?.name,
		songHash: scanned.competitive?.accepted ? scanned.competitive.songHash : null,
		accepted: scanned.competitive?.accepted,
		codes: scanned.issues.filter(issue => ['noMetadata', 'invalidIni', 'multipleIniFiles'].includes(issue.code)).map(issue => `${issue.code}:${issue.file ?? ''}`),
		iniFile: parseSongFiles(files).ini?.fileName,
	}
}

describe('song.ini in more than one letter case', () => {
	it('reads the only song.ini', async () => {
		const scanned = await scan(folder(ini('song.ini', 'Lower')))
		expect(scanned).toMatchObject({ name: 'Lower', iniFile: 'song.ini', accepted: true, codes: [] })
		expect(scanned.songHash).toEqual(expect.any(String))
	})

	it('reads the only Song.ini, and reports that it isn\'t named song.ini', async () => {
		const scanned = await scan(folder(ini('Song.ini', 'Mixed')))
		expect(scanned).toMatchObject({ name: 'Mixed', iniFile: 'Song.ini', accepted: true, codes: ['invalidIni:Song.ini'] })
		expect(scanned.songHash).toEqual(expect.any(String))
	})

	it('reads song.ini of a folder with both, in either file order, and calculates the hashes', async () => {
		const only = await scan(folder(ini('song.ini', 'Lower')))
		for (const inis of [[ini('song.ini', 'Lower'), ini('Song.ini', 'Mixed')], [ini('Song.ini', 'Mixed'), ini('song.ini', 'Lower')]]) {
			const scanned = await scan(folder(...inis))
			expect(scanned).toMatchObject({ name: 'Lower', iniFile: 'song.ini', accepted: true, songHash: only.songHash })
			// The charter hears about the second file.
			expect(scanned.codes.sort()).toEqual(['invalidIni:Song.ini', 'multipleIniFiles:'])
			expect(parseChartAndIni(folder(...inis)).parsedChart?.metadata.name).toBe('Lower')
		}
	})

	it('reads the same file of three or more letter cases whatever the file order', async () => {
		const variants = [ini('Song.ini', 'Mixed'), ini('SONG.INI', 'Upper'), ini('sOng.ini', 'Odd')]
		const orders = [variants, [...variants].reverse(), [variants[1], variants[2], variants[0]]]
		// Without song.ini, the name that sorts first by UTF-16 code units: "SONG.INI".
		for (const inis of orders) expect(await scan(folder(...inis))).toMatchObject({ name: 'Upper', iniFile: 'SONG.INI', accepted: true })
		// With song.ini, that file.
		for (const inis of orders.map(order => [ini('song.ini', 'Lower'), ...order])) {
			expect(await scan(folder(...inis))).toMatchObject({ name: 'Lower', iniFile: 'song.ini', accepted: true })
		}
	})
})
