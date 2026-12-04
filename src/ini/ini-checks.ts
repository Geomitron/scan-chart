import { isNameListed, toLowerInvariant, trimDotnet } from '../shared/text'
import { msToRoughTime, undelayedSyncAdvice } from '../shared/time'
import { type IssueCode, issueSeverities, type MetadataFinding } from '../issues'
import { type DrumType, drumTypes, type MetadataIssueType } from '../types'
import type { ExplicitLyricMatch } from './explicit-lyrics'
import { defaultMetadata, isNumberTag, olderTags, tagOrder, tagRank } from './metadata'
import { marksSingle } from './metadata-style'
import type { IniTokens } from './parse-ini'
import { albumArtCreditKeys, isQuoted, knownIniKeys, parseBoolean, parseDotnetInt, readIniNumber, writtenKey } from './scan-ini'

type SongSection = { readonly [key: string]: string }

/** What the song.ini checks read. */
export interface SongIniInput {
	readonly tokens: IniTokens
	/** The `[song]` section as read. */
	readonly songSection: SongSection
	/** The metadata read from it. */
	readonly metadata: typeof defaultMetadata
	/** Keys another issue asks to set, such as a charted instrument's difficulty, which aren't reported as blank. */
	readonly requiredKeys: readonly string[]
	/**
	 * The chart's format, drum type and how far into the audio its last note ends, sustain included, in milliseconds, or
	 * `null` when it didn't parse. `detectedDrumType` reads it without song.ini's drum flags and `diff_drums_real`; `solosReadAsStarPower` says whether a guitar
	 * or keys track reads its solos as star power without `multiplier_note`; `explicitLyrics` gives the lyric phrases
	 * that hold a strong word.
	 */
	readonly chart: {
		readonly format: 'chart' | 'mid'
		readonly drumType: DrumType | null
		readonly lastNoteEndMs: number
		readonly detectedDrumType: () => DrumType | null
		readonly solosReadAsStarPower: () => boolean
		readonly explicitLyrics: () => readonly ExplicitLyricMatch[]
	} | null
	/** Tags a caller's game reads. */
	readonly extraIniKeys: readonly (string | RegExp)[]
	/** Whether to report what every reader reads alike: tags out of order, -1 numbers and blank text values, and lines that change nothing. */
	readonly styleNotes: boolean
}

/** The tags of GuitarGame_ChartFormats' song.ini standard. */
const standardTags = [
	'name', 'artist', 'album', 'genre', 'year', 'rating', 'charter', 'frets', 'version', 'preview_start_time', 'preview_end_time', 'playlist',
	'sub_playlist', 'album_track', 'track', 'playlist_track', 'song_length', 'modchart', 'loading_phrase', 'diff_band', 'diff_guitar', 'diff_guitarghl',
	'diff_guitar_coop', 'diff_guitar_coop_ghl', 'diff_guitar_real', 'diff_guitar_real_22', 'diff_rhythm', 'diff_rhythm_ghl', 'diff_bass', 'diff_bassghl',
	'diff_bass_real', 'diff_bass_real_22', 'diff_drums', 'diff_drums_real', 'diff_drums_real_ps', 'diff_keys', 'diff_keys_real', 'diff_keys_real_ps',
	'diff_vocals', 'diff_vocals_harm', 'diff_dance', 'pro_drums', 'five_lane_drums', 'vocal_gender', 'real_guitar_tuning', 'real_guitar_22_tuning',
	'real_bass_tuning', 'real_bass_22_tuning', 'vocal_scroll_speed', 'tuning_offset_cents', 'lyrics', 'delay', 'sustain_cutoff_threshold',
	'hopo_frequency', 'eighthnote_hopo', 'multiplier_note', 'star_power_note', 'icon', 'background', 'video', 'video_loop', 'video_start_time',
	'video_end_time', 'cover',
]
/**
 * Tags of other games and tools that scan-chart knows but doesn't read, so it doesn't report them as unknown. YARG's
 * SongIniHandler parses some of them without using them, and lists others commented out. Clone Hero's game reads
 * none of them: diff_coop, diff_coopghl and diff_rhythmghl are names from one of its test builds, and only its tool
 * that builds encrypted song packs reads md5_hash.
 */
const gameTags = [
	'diff_coop', 'diff_coopghl', 'diff_rhythmghl', 'md5_hash', 'banner_link_a', 'banner_link_b', 'bass_type', 'boss_battle', 'cassettecolor', 'count',
	'dance_type', 'drum_fallback_blue', 'early_hit_window_size', 'eof_midi_import_drum_accent_velocity',
	'eof_midi_import_drum_ghost_velocity', 'guitar_type', 'keys_type', 'kit_type', 'link_name_a', 'link_name_b', 'real_keys_lane_count_left',
	'real_keys_lane_count_right', 'scores', 'scores_ext', 'sysex_high_hat_ctrl', 'sysex_open_bass', 'sysex_pro_slide', 'sysex_rimshot', 'sysex_slider',
	'tutorial', 'unlock_completed', 'unlock_id', 'unlock_require', 'unlock_text',
]
/** scan-chart's own tag: the issue codes a chart means to have. */
const ignoredIssuesTag = 'ignored_issues'
/** The tags scan-chart doesn't report as unknown: the standard's, the ones it reads, other games' and tools', and its own. */
const knownTags = new Set([...standardTags, ...knownIniKeys, ...albumArtCreditKeys, ...gameTags, ignoredIssuesTag])

/**
 * The charting recommendations about song.ini: how it's written (its layout, its tags' order, blank and quoted values,
 * and tags no game reads), then its values. What every reader reads alike is reported only with `styleNotes`.
 */
export function songIniIssues(input: SongIniInput): MetadataFinding[] {
	const { tokens, songSection, extraIniKeys, styleNotes } = input
	// A line starting with "//" is reported as a comment, though readers read one with "=" in it as a key.
	const keys = Object.keys(songSection).filter(key => !key.startsWith('//'))
	const known = keys.filter(key => knownTags.has(key) || isNameListed(extraIniKeys, key))
	const unknown = keys.filter(key => !known.includes(key))
	const issues = layoutIssues(tokens)

	const ranked = known.filter(key => tagOrder.includes(key))
	for (let index = 1; index < ranked.length && styleNotes; index++) {
		const later = ranked.slice(0, index).find(key => tagOrder.indexOf(key) > tagOrder.indexOf(ranked[index]))
		if (later !== undefined) {
			issues.push({ metadataIssue: 'iniTagOrder', description: `In "song.ini", "${ranked[index]}" should come before "${later}".` })
			break
		}
	}

	const values = valueIssues(input)
	// A blank pro_drums line, by either name, keeps 4-lane the .mid drums that diff_drums_real would make pro without it.
	const kept = keepsMidiDrumsFourLane(input.metadata, input.chart) ? ['pro_drums', 'pro_drum'] : []
	const blank: string[] = keys.filter(key => key !== ignoredIssuesTag && isBlank(key, songSection[key]) && !input.requiredKeys.includes(key)
		&& !values.missing.includes(key) && !kept.includes(key))
	// Clone Hero reads a blank number as not set, and YARG as 0; a scanner reads a number's -1 or blank text as not set.
	const blankNumbers = blank.filter(key => songSection[key] === '' && isNumberTag(key))
	const blankStyle = blank.filter(key => !blankNumbers.includes(key))
	if (blankNumbers.length > 0) {
		const one = blankNumbers.length === 1
		issues.push({
			metadataIssue: 'blankIniNumber',
			keys: blankNumbers,
			description: `In "song.ini", ${keyList(blankNumbers)} ${one ? 'is' : 'are'} blank. Clone Hero reads ${one ? 'it' : 'them'} as not set, and YARG as 0: `
				+ `remove ${one ? 'that line' : 'those lines'}, or give ${one ? 'it a value' : 'them values'}.`,
		})
	}
	if (blankStyle.length > 0 && styleNotes) {
		issues.push({ metadataIssue: 'blankIniValue', keys: blankStyle, description: `In "song.ini", ${keyList(blankStyle)} ${blankStyle.length === 1 ? 'is' : 'are'} blank or -1. Remove ${blankStyle.length === 1 ? 'that line' : 'those lines'} instead.` })
	}
	const quoted = keys.filter(key => isQuoted(songSection[key]))
	if (quoted.length > 0) {
		issues.push({
			metadataIssue: 'quotedIniValue',
			keys: quoted,
			description: `In "song.ini", ${keyList(quoted)} ${quoted.length === 1 ? 'is' : 'are'} in quotes. Games show the quotes, and don't read a number in quotes, so remove them.`,
		})
	}
	if (unknown.length > 0) {
		const [tags, them] = unknown.length === 1 ? ['a tag', 'it'] : ['tags', 'them']
		issues.push({
			metadataIssue: 'unknownIniTag',
			description: `"song.ini" has ${tags} no game reads: ${keyList(unknown)}. Remove ${them}, unless your game reads ${them}.`,
		})
	}
	return [...issues, ...values.issues]
}

/**
 * song.ini tags in the order scan-chart writes them: the ones it reads in `defaultMetadata`'s order, then the other
 * tags some game reads, then the rest, each in the order given.
 */
export function standardTagOrder(keys: readonly string[]): string[] {
	const ranked = keys.filter(key => tagOrder.includes(key)).sort((a, b) => tagRank(a) - tagRank(b))
	const unranked = keys.filter(key => !tagOrder.includes(key))
	return [...ranked, ...unranked.filter(key => knownTags.has(key)), ...unranked.filter(key => !knownTags.has(key))]
}

/**
 * Whether song.ini's `pro_drums` line, by either of its names and whatever its value, keeps 4-lane the drums of a `.mid`
 * chart that `diff_drums_real` would make pro without it.
 */
const keepsMidiDrumsFourLane = (metadata: typeof defaultMetadata, chart: SongIniInput['chart']) =>
	chart?.format === 'mid' && chart.drumType === drumTypes.fourLane && metadata.diff_drums_real >= 0

/** Whether a tag's value reads as not set: blank, or -1 for a number tag. Text -1 is text, and a boolean -1 is true. */
const isBlank = (key: string, value: string | undefined) => value === '' || (value === '-1' && isNumberTag(key))
/** Whether a tag is written: present, and not blank or a number's -1. */
const hasValue = (songSection: SongSection, key: string) => songSection[key] !== undefined && !isBlank(key, songSection[key])

/**
 * The charting recommendations about song.ini's values, and the keys reported missing: song_length unset or shorter
 * than the chart, album_track unset, a difficulty outside 0 to 10, an icon that isn't an icon's name, lyrics with a
 * strong word but no `explicit_lyrics = True`, a tag for older charts that changes how the chart reads, and a drum
 * type flag the chart doesn't need.
 */
function valueIssues({ songSection, metadata, chart, styleNotes }: SongIniInput): { issues: MetadataFinding[]; missing: string[] } {
	const issues: MetadataFinding[] = []
	const missing: string[] = []
	const add = (metadataIssue: MetadataIssueType, description: string, keys?: readonly string[]) => issues.push({ metadataIssue, description, keys })

	if (!(metadata.song_length > 0)) {
		missing.push('song_length')
		add('missingSongLength', 'Metadata is missing "song_length": set it to the length of the longest audio file, in milliseconds.')
	} else if (chart !== null && metadata.song_length < chart.lastNoteEndMs) {
		// The audio's length can't be told from the chart, so only a length too short for the notes is reported.
		add('shortSongLength', `The "song_length" value is ${metadata.song_length}, but the chart's last note ends ${Math.ceil(chart.lastNoteEndMs)} ms into the audio. `
			+ 'Set it to the length of the longest audio file, in milliseconds.')
	}
	if (metadata.album_track === defaultMetadata.album_track && metadata.album !== defaultMetadata.album && !marksSingle(metadata.album)) {
		missing.push('album_track')
		add('missingAlbumTrack', 'Metadata is missing "album_track": set it to the song\'s position on its album.')
	}

	for (const key of Object.keys(songSection).filter(key => key.startsWith('diff_'))) {
		const value = parseDotnetInt(songSection[key])
		if (value !== null && value !== -1 && (value < 0 || value > 10)) {
			add('difficultyRange', `In "song.ini", "${key}" is ${value}. Difficulties go from 0 to 6, or up to 10 for very hard charts.`)
		}
	}

	const icon = songSection.icon
	if (hasValue(songSection, 'icon') && !/^[a-z0-9_-]+$/.test(icon)) {
		add('iconName', `In "song.ini", "icon" is "${icon}". Write the icon's file name without its extension, in lowercase letters, numbers, "-" and "_".`, ['icon'])
	}

	// A word list can't show that lyrics are clean, so explicit_lyrics = True is never reported.
	const explicit = chart === null || metadata.explicit_lyrics ? [] : chart.explicitLyrics()
	if (explicit.length > 0) {
		// A harmony part repeats the lead vocals' phrases, so phrases at one time count once.
		const phrases = new Set(explicit.map(match => match.msTime)).size
		const where = `${phrases === 1 ? 'a word that may be explicit, at' : `words that may be explicit in ${phrases} phrases, the first at`} ${msToRoughTime(explicit[0].msTime)}`
		add('missingExplicitLyrics', `The lyrics have ${where}: "${explicit[0].text}". If they're explicit, set "explicit_lyrics = True".`, ['explicit_lyrics'])
	}

	issues.push(...deprecatedTagIssues(songSection, metadata, chart))
	const unneededTags = unneededKeys(songSection, metadata, chart)
	const unneeded = unneededTags.map(key => `${key} = ${songSection[key]}`)
	if (unneeded.length > 0 && styleNotes) {
		const one = unneeded.length === 1
		add('defaultIniValue', `In "song.ini", ${keyList(unneeded)} ${one ? 'changes' : 'change'} nothing: games read the song the same without ${one ? 'it' : 'them'}. `
			+ `Remove ${one ? 'that line' : 'those lines'}.`, unneededTags)
	}

	// Both flags together are already invalid.
	const proDrums = parseBoolean(songSection.pro_drums) === true
	const fiveLaneDrums = parseBoolean(songSection.five_lane_drums) === true
	if (chart !== null && proDrums !== fiveLaneDrums) {
		const [key, type, name] = proDrums ? ['pro_drums', drumTypes.fourLanePro, '4-lane pro'] as const : ['five_lane_drums', drumTypes.fiveLane, '5-lane'] as const
		if (chart.drumType === null) {
			add('redundantDrumType', `"song.ini" sets "${key}", but the chart has no drums track. Remove the tag.`, [key])
		} else if (chart.detectedDrumType() === type) {
			add('redundantDrumType', `"song.ini" sets "${key}", but games already read this drums chart as ${name}. Remove the tag.`, [key])
		}
	}
	return { issues, missing }
}

/** The tags that set the HOPO threshold. */
export const hopoTags: readonly string[] = ['hopo_frequency', 'eighthnote_hopo']

/**
 * The tags only older charts need, which `deprecatedTagIssues` reports as `deprecatedIniTag` where they change how the
 * chart reads: the settings, and the older names of tags.
 */
export const deprecatedTags: ReadonlySet<string> = new Set(['delay', ...hopoTags, 'multiplier_note', ...olderTags.values()])

/**
 * The keys that change nothing: set to what Clone Hero and YARG both read without them, for the chart's format, or tags
 * for older charts that another tag or setting overrides. A value only one game reads the same without isn't one.
 */
function unneededKeys(songSection: SongSection, metadata: typeof defaultMetadata, chart: SongIniInput['chart']): string[] {
	const keys: string[] = []
	const check = (key: string, unneeded: (value: string, key: string) => boolean) => {
		const value = songSection[key]
		if (hasValue(songSection, key) && unneeded(value, key)) keys.push(key)
	}
	const isFalse = (value: string) => parseBoolean(value) === false
	// As getIniInteger reads it.
	const isZero = (value: string, key: string) => readIniNumber(key, value) === 0
	const isAtMostZero = (value: string) => (parseDotnetInt(value) ?? 1) <= 0
	// A delay with a decimal point reads as not set in Clone Hero, and YARG reads the digits before the point, so only one
	// whose digits before the point are 0 reads as not set in both.
	check('delay', (value, key) => isZero(value, key) || (value.includes('.') && parseDotnetInt(value.slice(0, value.indexOf('.'))) === 0))
	check('hopo_frequency', isAtMostZero)
	// hopo_frequency, when it's set, comes first.
	check('eighthnote_hopo', value => isFalse(value) || metadata.hopo_frequency > 0)
	// Without 116, Clone Hero reads a .mid guitar or keys track's two or more solos, and no star power, as star power.
	check('multiplier_note', value => chart !== null && (chart.format === 'chart' || parseDotnetInt(value) === 0 || (parseDotnetInt(value) === 116 && !chart.solosReadAsStarPower())))
	// Games read a tag over its older name, such as charter over frets, whenever it's in the file.
	for (const [tag, older] of olderTags) check(older, () => songSection[tag] !== undefined)
	// No reader acts on end_events.
	check('end_events', () => true)
	// .chart has no sustain cutoff unless it's set.
	check('sustain_cutoff_threshold', value => chart?.format === 'chart' && isAtMostZero(value))
	// Any negative value is the default. A .mid chart snaps without the key, so there 0 turns snapping off; a .chart chart snaps nothing at 0 too.
	check('chord_snap_threshold', value => (parseDotnetInt(value) ?? 0) < 0 || (chart?.format !== 'mid' && isAtMostZero(value)))
	check('modchart', isFalse)
	check('explicit_lyrics', isFalse)
	check('video_start_time', isZero)
	// YARG reads these as it reads them without the line.
	check('video_loop', isFalse)
	check('rating', isZero)
	check('clean_vocals', isFalse)
	check('tuning_offset_cents', isZero)
	// A false drum type tag means the same as no line, except where pro_drums = False keeps 4-lane the .mid drums that
	// diff_drums_real would make pro without it.
	check('pro_drums', value => isFalse(value) && !keepsMidiDrumsFourLane(metadata, chart))
	check('five_lane_drums', isFalse)
	return Object.keys(songSection).filter(key => keys.includes(key))
}

/**
 * The tags only older charts need, which the charting guidelines forbid, when they change how the chart reads. The
 * chart is changed to read the same without one before it's removed.
 */
function deprecatedTagIssues(songSection: SongSection, metadata: typeof defaultMetadata, chart: SongIniInput['chart']): MetadataFinding[] {
	const issues: MetadataFinding[] = []
	const add = (key: string, description: string) => issues.push({ metadataIssue: 'deprecatedIniTag', description, keys: [key] })
	const { delay } = metadata
	if (hasValue(songSection, 'delay') && delay !== 0) {
		add('delay', `"song.ini" sets "delay" to ${delay} ms, which only older charts need. Change the chart first so it plays the same without it: ${undelayedSyncAdvice(delay)}. Then remove the tag.`)
	}
	const changesHopos = (key: string) =>
		`"song.ini" sets "${key}", which changes which notes are HOPOs. Change the chart first so it plays the same without it, by forcing the notes that change. Then remove the tag.`
	// Clone Hero and YARG read hopo_frequency over eighthnote_hopo.
	const hopoFrequency = metadata.hopo_frequency > 0
	if (hasValue(songSection, 'hopo_frequency') && hopoFrequency) add('hopo_frequency', changesHopos('hopo_frequency'))
	if (hasValue(songSection, 'eighthnote_hopo') && metadata.eighthnote_hopo && !hopoFrequency) add('eighthnote_hopo', changesHopos('eighthnote_hopo'))
	if (chart?.format === 'mid' && metadata.multiplier_note === 103) {
		const key = writtenKey(songSection, 'multiplier_note')
		add(key, `"song.ini" sets "${key}" to 103, which makes MIDI note 103 the star power note. Move the star power phrases to note 116 first. Then remove the tag.`)
	}
	for (const [tag, older] of olderTags) {
		if (hasValue(songSection, older) && songSection[tag] === undefined && !issues.some(issue => issue.keys?.includes(older))) {
			add(older, `"song.ini" sets "${tag}" with "${older}", its name in older charts. Write "${tag}" instead.`)
		}
	}
	return issues
}

/**
 * The issue codes song.ini's `ignored_issues` lists, separated by commas: the ones a chart can ignore, a warning's or a
 * recommendation's, and an issue for each other code listed, which isn't an issue code or is an error's.
 */
export function ignoredIssueCodes(songSection: SongSection): { codes: ReadonlySet<IssueCode>; issues: MetadataFinding[] } {
	const codes = new Set<IssueCode>()
	const issues: MetadataFinding[] = []
	const listed = (songSection[ignoredIssuesTag] ?? '').split(',').map(trimDotnet).filter(code => code !== '')
	for (const code of listed) {
		const severity = Object.prototype.hasOwnProperty.call(issueSeverities, code) ? issueSeverities[code as IssueCode] : null
		if (severity === null || severity === 'error') {
			issues.push({
				metadataIssue: 'invalidValue',
				description: `The "${ignoredIssuesTag}" value in "song.ini" lists "${code}", ${severity === null ? 'which isn\'t an issue code' : 'an error, which can\'t be ignored'}.`,
			})
		} else {
			codes.add(code as IssueCode)
		}
	}
	return { codes, issues }
}

/**
 * A line before `[song]`, a comment included, which makes YARG ignore the file; a second `[song]` section; a section
 * other than `[song]`; and comments that don't start with ";": the first of each kind.
 */
function layoutIssues(tokens: IniTokens): MetadataFinding[] {
	if (tokens.text === null) return []
	// As parseIniTokens reads lines: without one leading byte order mark, and trimmed.
	const lines = tokens.text.replace(/^\uFEFF/, '').split(/\r?\n/g).map(trimDotnet)
	const found = new Map<string, string>()
	const report = (kind: string, description: string) => {
		if (!found.has(kind)) found.set(kind, description)
	}
	let songSections = 0
	lines.forEach((line, index) => {
		const at = `Line ${index + 1} of "song.ini"`
		const isSection = line.startsWith('[') && line.endsWith(']')
		if (line.length > 0 && !isSection && songSections === 0) report('before', `${at} comes before "[song]". Start the file with "[song]".`)
		if (line.startsWith('#')) report('#', `${at} is a comment that starts with "#". Start comments with ";".`)
		else if (line.startsWith('//')) report('//', `${at} is a comment that starts with "//", which some readers read as a tag. Start comments with ";".`)
		else if (isSection) {
			if (toLowerInvariant(line.slice(1, -1)) !== 'song') report(`[${line}`, `"song.ini" has a "${line}" section. Games read only "[song]": move its tags there, or remove it.`)
			else if (++songSections === 2) {
				report('second', `${at} starts a second "[song]" section. Clone Hero reads the sections as one, and YARG only the last: write every tag in one "[song]" section.`)
			}
		}
	})
	return [...found.values()].map(description => ({ metadataIssue: 'iniLayout', description }))
}

/** Keys for a message: up to four, quoted, then how many more. */
export function keyList(keys: readonly string[]) {
	const named = keys.slice(0, keys.length > 4 ? 3 : 4).map(key => `"${key}"`)
	const rest = keys.length - named.length
	if (rest > 0) return `${named.join(', ')} and ${rest} more`
	return named.length === 1 ? named[0] : `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}`
}
