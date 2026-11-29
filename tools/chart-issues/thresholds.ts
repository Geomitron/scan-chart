// The value at which scan-chart reports an issue by default, for the codes that have one, read from the code of its
// check. The charting recommendations' own values aren't here: they're in the docs' rules, and in the messages of the
// findings that miss them.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { IssueCode } from '../../src/issues'

/** The numbers a pattern's groups capture in one of scan-chart's files, which the pattern must match once. */
export type SourceNumbers = (file: string, pattern: RegExp) => number[]

export function sourceNumbers(root: string): SourceNumbers {
	return (file, pattern) => {
		const matches = [...readFileSync(join(root, file), 'utf8').matchAll(new RegExp(pattern.source, 'g'))]
		if (matches.length !== 1) throw new Error(`${file} matches ${pattern} ${matches.length} times, not once: its threshold moved`)
		return matches[0].slice(1).map(Number)
	}
}

/** The one number a pattern captures. */
const one = (read: SourceNumbers, file: string, pattern: RegExp) => read(file, pattern)[0]

const analysis = 'src/chart/chart-analysis.ts'
const media = 'src/assets/scan-media.ts'
/** A `const` of a number, such as `const MIN_SUSTAIN_MS = 100` or `const MAX_FOLDER_BYTES = 3e9`. */
const constant = (name: string) => new RegExp(`const ${name} = (\\d+(?:e\\d+)?)\\b`)
/** The note count and the span in milliseconds a track needs before the check under `// <code>` reports it. */
const tracksOver = (read: SourceNumbers, code: string) => {
	const [count, ms] = read(analysis, new RegExp(`// ${code}\\r?\\n[\\s\\S]*?noteEventGroups\\.length > (\\d+)[\\s\\S]*?\\.msTime > (\\d+)\\b`))
	return `more than ${count} notes over more than ${ms / 1000} seconds`
}

/** Each threshold, as the end of a sentence that starts "Threshold:". */
export const thresholds: { readonly [code in IssueCode]?: (read: SourceNumbers) => string } = {
	difficultyNotReduced: read => `a difficulty with more than ${one(read, analysis, /track\.noteEventGroups\.length > (\d+) && isSameAsExpert/)} notes`,
	smallLeadingSilence: read => `a warning for a first note less than ${one(read, analysis, constant('LEADING_SILENCE_THRESHOLD_MS'))} ms after the start`,
	noStarPower: read => `a track with ${tracksOver(read, 'noStarPower')}`,
	noDrumActivationLanes: read => `a drums track with star power and ${tracksOver(read, 'noDrumActivationLanes')}`,
	brokenNote: read => `a note ${one(read, analysis, /distance > 0 && distance <= (\d+)/)} ms or less after the previous one`,
	badSustainGap: read => `a warning for a gap of less than ${one(read, analysis, constant('MIN_SUSTAIN_GAP_MS'))} ms`,
	babySustain: read => `a warning for a sustain shorter than ${one(read, analysis, constant('MIN_SUSTAIN_MS'))} ms`,
	folderSize: read => `more than ${one(read, 'src/assets/scan-folder.ts', constant('MAX_FOLDER_BYTES')) / 1e9} GB`,
	albumArtSize: read => `any size but ${read('src/scan-song-folder.ts', /options\.albumArtSizes \?\? \[(\d+)\]/).map(size => `${size}x${size}`).join(', ')}, `
		+ 'unless ScanOptions.albumArtSizes lists others',
	audioBitrate: read => `Opus above ${one(read, media, constant('OPUS_MAX_KBPS'))} kbps, or below ${one(read, media, constant('OPUS_MIN_KBPS'))} kbps as a `
		+ `song's only audio file, and Ogg Vorbis below ${one(read, media, constant('VORBIS_MIN_KBPS'))} or above ${one(read, media, constant('VORBIS_MAX_KBPS'))} kbps`,
	songLengthMismatch: read => `more than ${one(read, media, constant('SONG_LENGTH_TOLERANCE_MS'))} ms from the longest audio file's length`,
	backgroundSize: read => `smaller than ${read(media, /const MIN_BACKGROUND = \{ width: (\d+), height: (\d+) \}/).join('x')}`,
	difficultyRange: read => {
		const [lowest, highest] = read('src/ini/ini-checks.ts', /value < (\d+) \|\| value > (\d+)/)
		return `below ${lowest} or above ${highest}`
	},
}
