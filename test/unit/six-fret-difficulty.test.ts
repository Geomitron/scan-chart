import { describe, expect, it } from 'vitest'

import { analyzeChart } from 'src/analyze-chart'
import { resolveChart } from 'src/gameplay-chart'
import { parseSongFiles } from 'src/song-document'

const encode = (text: string) => new TextEncoder().encode(text)
const chart = (sections: Record<string, readonly string[]>) => {
	const lines = ['[Song]', '{', '  Resolution = 192', '}', '[SyncTrack]', '{', '  0 = TS 4', '  0 = B 120000', '}', '[Events]', '{', '}']
	for (const [name, body] of Object.entries(sections)) lines.push(`[${name}]`, '{', ...body.map(line => `  ${line}`), '}')
	return encode(lines.join('\r\n') + '\r\n')
}

// `.chart` six-fret lanes: N 0-2 are W1-W3, N 3 and N 4 are B1 and B2, N 8 is B3.
const forbiddenTicks = (difficulty: 'hard', chords: readonly (readonly number[])[]) => {
	const body = chords.flatMap((lanes, i) => lanes.map(lane => `${i * 192} = N ${lane} 0`))
	const files = [
		{ fileName: 'notes.chart', data: chart({ [`${difficulty[0].toUpperCase()}${difficulty.slice(1)}GHLGuitar`]: body }) },
		{ fileName: 'song.ini', data: encode('[song]\r\nname = Song\r\n') },
	]
	return analyzeChart(resolveChart(parseSongFiles(files))).issues
		.filter(issue => issue.code === 'difficultyForbiddenNote' && issue.difficulty === difficulty)
		.map(issue => issue.msTime)
}

describe('six-fret Hard', () => {
	it('allows the all-black and all-white 3-note chords', () => {
		expect(forbiddenTicks('hard', [[3, 4, 8], [0, 1, 2]])).toEqual([])
	})

	it('flags a 3-note chord that mixes white and black', () => {
		expect(forbiddenTicks('hard', [[3, 4, 8], [3, 1, 8], [0, 4, 2]])).toEqual([500, 1000])
	})
})
