
import type { MidiEvent } from '@geomitron/midi-file'

import { defaultMetadata } from '../ini/metadata'
import { Difficulty, DrumType, drumTypes, getInstrumentType, Instrument, instrumentTypes } from '../types'
import { ChartFileTokens, chartFileSections, classifyChartFile, tokenizeChartFile } from './chart-file-parser'
import { applyMidiRules, classifyMidiFile, midiTokensForParsing } from './midi-file-parser'
import { midiTokensToMidiData, MidiTokens } from './midi-tokens'
import { parseRules, ParseRules } from './parse-rules'
import {
	IniChartModifiers,
	NoteEvent,
	lyricFlags,
	noteFlags,
	NoteType,
	noteTypes,
	VocalNote,
	VocalPhrase,
	VocalPart,
	VocalTrack,
} from './types'
import { EventType, eventTypes, RawChartData, VocalTrackData } from './raw-types'
import { parseLyricFlags, stripLyricSymbols } from './lyric-parser'
import {
	isFretChordRawEvents,
	isFretEventType,
	isInFretNoteRawEvents,
	isSameFretNoteRawEvents,
} from './natural-hopo'

type TrackEvent = RawChartData['trackData'][number]['trackEvents'][number]
/** A note as the chart file gives it, before the tempo map times it: a `NoteEvent` without `msTime` and `msLength`. */
export type UntimedNoteEvent = Omit<NoteEvent, 'msTime' | 'msLength'>

/** A chart file parsed to its tracks, events and tempo map, the input of the duration and hash calculations. */
// An interface, not a type alias, so declarations and the API reference name it instead of spelling out its fields.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface ParsedChartFile extends ReturnType<typeof parseChartFile> {}

/**
 * Parses `buffer` as a chart in the .chart or .mid format.
 *
 * Throws an exception if `buffer` could not be parsed as a chart in the .chart or .mid format.
 */
export function parseChartFile(data: Uint8Array, format: 'chart' | 'mid', partialIniChartModifiers: Partial<IniChartModifiers> = {}) {
	return parseChartFileWithRules(data, format, partialIniChartModifiers, parseRules.scanner)
}

/** Parses with the frozen Clone Hero 1.1.0.6142 identity rules. */
export function parseChartFileFrozenLegacyIdentity(data: Uint8Array, format: 'chart' | 'mid', modifiers: Partial<IniChartModifiers> = {}) {
	return parseChartFileWithRules(data, format, modifiers, parseRules.frozenLegacy6142)
}

/** Parses with the canonical 20260801 identity rules. Existing callers must keep using `parseChartFile`. */
export function parseChartFileCanonicalIdentity(
	data: Uint8Array,
	format: 'chart' | 'mid',
	partialIniChartModifiers: Partial<IniChartModifiers> = {},
) {
	return parseChartFileWithRules(data, format, partialIniChartModifiers, parseRules.canonical20260801)
}

function parseChartFileWithRules(
	data: Uint8Array,
	format: 'chart' | 'mid',
	partialIniChartModifiers: Partial<IniChartModifiers>,
	rules: ParseRules,
) {
	const source: ChartSource = format === 'mid' ? { format, bytes: data, tokens: null } : { format, tokens: tokenizeChartFile(data) }
	return parseChartSource(source, partialIniChartModifiers, rules)
}

/** A tokenized chart file. A song document's chart is one. */
export type ChartSource =
	| { readonly format: 'chart'; readonly tokens: ChartFileTokens }
	| { readonly format: 'mid'; readonly bytes: Uint8Array; readonly tokens: MidiTokens | null }

/**
 * Parses a tokenized chart file with a rule profile: classification, the profile's rules for the format, then resolution.
 *
 * Throws an exception exactly as parsing the file's bytes would.
 */
export function parseChartSource(source: ChartSource, partialIniChartModifiers: Partial<IniChartModifiers>, rules: ParseRules) {
	const iniChartModifiers = Object.assign({}, defaultMetadata, partialIniChartModifiers) as IniChartModifiers
	return resolveChartData(classifyChartSource(source, iniChartModifiers, rules), source.format, iniChartModifiers, rules)
}

/**
 * Classifies a tokenized chart file with a rule profile, before resolution: `parseChartSource`'s first step.
 *
 * Throws an exception exactly as parsing the file's bytes would.
 */
export function classifyChartSource(source: ChartSource, iniChartModifiers: IniChartModifiers, rules: ParseRules): RawChartData {
	return source.format === 'mid'
		? applyMidiRules(classifyMidiFile(midiTokensToMidiData(midiTokensForParsing(source.tokens, source.bytes, rules), rules), rules), iniChartModifiers, rules)
		: applyChartRules(classifyChartFile(chartFileSections(source.tokens), undefined, rules), rules)
}

/**
 * Resolves classified chart data with a rule profile: the drum type, sustain trimming, note modifiers, chord snapping,
 * times in milliseconds, and the profile's track allocation. Consumes `rawChartData`: its events become the result's.
 */
export function resolveChartData(
	rawChartData: RawChartData,
	format: 'chart' | 'mid',
	iniChartModifiers: IniChartModifiers,
	rules: ParseRules,
	resolveOne: (track: RawChartData['trackData'][number], context: TrackResolutionContext) => ResolvedTrack = resolveTrack,
) {
	const timedTempos = getTimedTempos(rawChartData.tempos, rawChartData.chartTicksPerBeat)
	const drumType = chartDrumType(rawChartData.trackData, iniChartModifiers, format, rules.midiDiffDrumsReal)

	const normalizedVocalTracks = normalizeVocalTracks(rawChartData.vocalTracks, timedTempos, rawChartData.chartTicksPerBeat, format)
	// Evaluate trackData first — normalizedVocalTracks is used below for phrase-level hasLyrics check.
	const context: TrackResolutionContext = {
		timedTempos, drumType, iniChartModifiers, resolution: rawChartData.chartTicksPerBeat, format, proDrumsGreenPair: rules.proDrumsGreenPair,
		kickPair: rules.kickPair, midiDefaultChordSnap: rules.midiDefaultChordSnap,
	}
	const resolvedTracks = rawChartData.trackData.map(track => resolveOne(track, context))

	return {
		resolution: rawChartData.chartTicksPerBeat,
		drumType,
		metadata: rawChartData.metadata,
		parseIssues: rawChartData.parseIssues,
		vocalTracks: normalizedVocalTracks,
		endEvents: setEventMsTimes(rawChartData.endEvents, timedTempos, rawChartData.chartTicksPerBeat),
		tempos: timedTempos,
		timeSignatures: setEventMsTimes(rawChartData.timeSignatures, timedTempos, rawChartData.chartTicksPerBeat),
		sections: setEventMsTimes(rawChartData.sections, timedTempos, rawChartData.chartTicksPerBeat),
		trackData: resolvedTracks.filter(track => isTrackAllocated(track.noteEventGroups, format, rules)),
		unrecognized: {
			eventsTrackTextEvents: setEventMsTimes(rawChartData.unrecognizedEventsTrackTextEvents, timedTempos, rawChartData.chartTicksPerBeat),
			eventsTrackMidiEvents: rawChartData.unrecognizedEventsTrackMidiEvents,
			midiTracks: rawChartData.unrecognizedMidiTracks,
			chartSections: rawChartData.unrecognizedChartSections,
			syncTrackEvents: rawChartData.unrecognizedSyncTrackEvents,
		},
	}
}

/** What resolving one track reads besides its own events. A drum marker edit can change the drum type. */
export interface TrackResolutionContext {
	readonly timedTempos: ReturnType<typeof getTimedTempos>
	readonly drumType: DrumType | null
	readonly iniChartModifiers: IniChartModifiers
	readonly resolution: number
	readonly format: 'chart' | 'mid'
	readonly proDrumsGreenPair: ParseRules['proDrumsGreenPair']
	readonly kickPair: ParseRules['kickPair']
	readonly midiDefaultChordSnap: ParseRules['midiDefaultChordSnap']
}

/**
 * The drum type of a chart's drum tracks: song.ini's setting, or else what the tracks' markers imply. A `.mid` chart
 * that would be 4-lane is pro when `diffDrumsReal` reads song.ini's pro drums difficulty (see `midiProDrumsByDifficulty`).
 * `null` when the chart has no drum track.
 */
export function chartDrumType(
	trackData: RawChartData['trackData'],
	iniChartModifiers: IniChartModifiers,
	format: 'chart' | 'mid',
	diffDrumsReal: ParseRules['midiDiffDrumsReal'],
): DrumType | null {
	const drumTracks = trackData.filter(track => track.instrument === 'drums')
	// Both flags are invalid together but remain preserved for diagnostics and round-tripping.
	// Five-lane takes semantic precedence, per the Clone Hero developer consensus of 2026-04-07.
	return drumTracks.length === 0 ? null
		: iniChartModifiers.five_lane_drums ? drumTypes.fiveLane
		: iniChartModifiers.pro_drums ? drumTypes.fourLanePro
		: drumTracks.find(track => track.trackEvents.find(e => isCymbalOrTomMarker(e.type))) ? drumTypes.fourLanePro
		: drumTracks.find(track => track.trackEvents.find(e => e.type === eventTypes.fiveGreenDrum)) ? drumTypes.fiveLane
		: format === 'mid' && diffDrumsReal === 'proDrums' && midiProDrumsByDifficulty(iniChartModifiers) ? drumTypes.fourLanePro
		: drumTypes.fourLane
}

/**
 * Whether song.ini makes the drums of a `.mid` chart that would otherwise be 4-lane pro: it sets `diff_drums_real`, a
 * number of 0 or above (a negative number means not set), and has no `pro_drums` line, whatever its value, so an
 * explicit `pro_drums = False` keeps the chart 4-lane.
 */
export function midiProDrumsByDifficulty(iniChartModifiers: Pick<IniChartModifiers, 'diff_drums_real' | 'pro_drums_set'>): boolean {
	return iniChartModifiers.diff_drums_real >= 0 && !iniChartModifiers.pro_drums_set
}

export type ResolvedTrack = ReturnType<typeof resolveTrack>

/** Resolves one classified track: its notes and phrases, with times in milliseconds. Consumes the track's events. */
export function resolveTrack(track: RawChartData['trackData'][number], context: TrackResolutionContext) {
	const { timedTempos, drumType, iniChartModifiers, resolution: tpb, format, proDrumsGreenPair, kickPair, midiDefaultChordSnap } = context
	const trimmed = trimSustains(track.trackEvents, iniChartModifiers.sustain_cutoff_threshold, tpb, format)
	const grouped = groupByTick(trimmed)
	// The ticks of a pro chart where a 5-lane green note shares a tick with the green note.
	const greenPairTicks: number[] = []
	const resolved = track.instrument === 'drums'
		? resolveDrumModifiers(grouped, drumType!, format, proDrumsGreenPair, greenPairTicks)
		: resolveFretModifiers(grouped, iniChartModifiers, tpb, format)
	const snapThreshold = chordSnapThreshold(iniChartModifiers.chord_snap_threshold, format, track.instrument, midiDefaultChordSnap)
	const snapped = snapChords(resolved, snapThreshold, track.instrument, kickPair)
	sortAndFixInvalidNoteOverlaps(snapped, kickPair)
	return {
		instrument: track.instrument,
		difficulty: track.difficulty,
		starPowerSections: sortAndFixInvalidEventOverlaps(setEventMsTimes(track.starPowerSections, timedTempos, tpb)),
		rejectedStarPowerSections: setEventMsTimes(track.rejectedStarPowerSections, timedTempos, tpb),
		soloSections: sortAndFixInvalidEventOverlaps(setEventMsTimes(track.soloSections, timedTempos, tpb)),
		flexLanes: sortAndFixInvalidFlexLaneOverlaps(setEventMsTimes(track.flexLanes, timedTempos, tpb)),
		drumFreestyleSections: setEventMsTimes(track.drumFreestyleSections, timedTempos, tpb),
		textEvents: setEventMsTimes(track.textEvents, timedTempos, tpb),
		versusPhrases: setEventMsTimes(track.versusPhrases, timedTempos, tpb),
		animations: setEventMsTimes(track.animations, timedTempos, tpb),
		unrecognizedMidiEvents: track.unrecognizedMidiEvents,
		...(track.drumMixes === undefined ? {} : { drumMixes: track.drumMixes }),
		...(greenPairTicks.length === 0 ? {} : {
			greenDrumPairs: setEventMsTimes(greenPairTicks.map(tick => ({ tick })), timedTempos, tpb).map(({ tick, msTime }) => ({ tick, msTime })),
		}),
		noteEventGroups: setEventGroupMsTimes(snapped, timedTempos, tpb),
	}
}

/** Applies the profile's `.chart` rules to classified data: without `chartFlam`, `N 109` markers are dropped. */
export function applyChartRules(rawChartData: RawChartData, rules: ParseRules): RawChartData {
	for (const track of rawChartData.trackData) applyChartTrackRules(track, rules)
	return rawChartData
}

/** Applies the profile's `.chart` rules to one classified track. */
export function applyChartTrackRules(track: RawChartData['trackData'][number], rules: ParseRules): void {
	if (rules.chartFlam === 'ignored') track.trackEvents = track.trackEvents.filter(event => event.type !== eventTypes.forceFlam)
}

/** Applies the profile's track-allocation rule after notes have been resolved. */
export function isTrackAllocated(noteEventGroups: unknown[][], format: 'chart' | 'mid', rules: ParseRules) {
	const hasNotes = noteEventGroups.some(group => group.length > 0)
	return format === 'mid' ? rules.midiTrackAllocation === 'difficultiesWithNotesAndExpert' || hasNotes
		: rules.chartTrackAllocation === 'everySection' || hasNotes
}

// ---------------------------------------------------------------------------
// Vocal track normalization
// ---------------------------------------------------------------------------

type TimedTempos = { tick: number; beatsPerMinute: number; msTime: number }[]

function normalizeVocalTracks(
	vocalTracks: { [part: string]: VocalTrackData },
	timedTempos: TimedTempos,
	resolution: number,
	format: 'chart' | 'mid',
): VocalTrack {
	const entries = Object.entries(vocalTracks)
	const parts: { [partName: string]: VocalPart } = {}

	// Find the source part for track-level data (vocals or harmony1)
	const sourcePart = vocalTracks['vocals'] ?? vocalTracks['harmony1']

	for (const [partName, data] of entries) {
		parts[partName] = normalizeVocalPart(data, timedTempos, resolution, partName, format)
	}

	return {
		parts,
		rangeShifts: sourcePart
			? setEventMsTimes(sourcePart.rangeShifts, timedTempos, resolution)
			: [],
		lyricShifts: sourcePart
			? setEventMsTimes(sourcePart.lyricShifts, timedTempos, resolution)
			: [],
	}
}

function normalizeVocalPart(
	data: VocalTrackData,
	timedTempos: TimedTempos,
	resolution: number,
	partName: string,
	format: 'chart' | 'mid',
): VocalPart {
	const isPartVocals = partName === 'vocals'
	const isHarm2or3 = partName === 'harmony2' || partName === 'harmony3'

	// PART VOCALS: merge note 105 + 106 into a single phrase list with player
	// tags. Both create scoring + static lyric phrases in YARG.
	// Harmonies: keep 105 (scoring) and 106 (static lyric) separate for
	// lossless round-trip — the writer needs to emit them on their original
	// MIDI note numbers, and CopyDown relies on HARM1's vocalPhrases (105 only).
	let notePhrases: VocalPhrase[]
	let staticLyricPhrases: VocalPhrase[]
	// The notes some phrase holds; the others are kept as unrecognized events.
	const placed = new Set<VocalTrackData['notes'][number]>()

	if (isPartVocals) {
		// Merge 105 + 106 for PART VOCALS
		const mergedPhrases: { tick: number; length: number; _source: 105 | 106 }[] = []
		for (const p of data.vocalPhrases) {
			mergedPhrases.push({ tick: p.tick, length: p.length, _source: 105 })
		}
		for (const p of data.staticLyricPhrases) {
			mergedPhrases.push({ tick: p.tick, length: p.length, _source: 106 })
		}
		mergedPhrases.sort((a, b) => a.tick - b.tick)

		// Dedup same-tick phrases (keep longest), track source of survivor
		const dedupedPhrases: typeof mergedPhrases = []
		const phraseSourceByTick = new Map<number, 105 | 106>()
		for (const p of mergedPhrases) {
			const existing = dedupedPhrases.find(d => d.tick === p.tick)
			if (existing) {
				if (p.length > existing.length) {
					existing.length = p.length
					existing._source = p._source
				}
			} else {
				dedupedPhrases.push(p)
			}
			phraseSourceByTick.set(p.tick, dedupedPhrases.find(d => d.tick === p.tick)!._source)
		}

		notePhrases = groupIntoPhrases(dedupedPhrases, data, timedTempos, resolution, format, placed)

		// Set player field
		for (const phrase of notePhrases) {
			const source = phraseSourceByTick.get(phrase.tick)
			phrase.player = source === 106 ? 2 : 1
		}

		// staticLyricPhrases = copy of notePhrases for PART VOCALS
		staticLyricPhrases = notePhrases.map(p => ({ ...p }))
	} else {
		// Harmonies: separate 105/106 for lossless round-trip
		notePhrases = groupIntoPhrases(data.vocalPhrases, data, timedTempos, resolution, format, placed)
		staticLyricPhrases = data.staticLyricPhrases.length > 0
			? groupIntoPhrases(data.staticLyricPhrases, data, timedTempos, resolution, format, placed)
			: []
	}

	return {
		notePhrases,
		staticLyricPhrases,
		starPowerSections: setEventMsTimes(data.starPowerSections, timedTempos, resolution),
		rangeShifts: setEventMsTimes(data.rangeShifts, timedTempos, resolution),
		lyricShifts: setEventMsTimes(data.lyricShifts, timedTempos, resolution),
		textEvents: setEventMsTimes(data.textEvents ?? [], timedTempos, resolution),
		unrecognizedMidiEvents: vocalUnrecognizedEvents(data, placed),
	}
}

/**
 * A vocal track's events no scanner reads: its unrecognized events, and a note-on and note-off for each note no phrase
 * holds, at the note's tick and length as read. In tick order; at one tick, in the order they were found.
 */
function vocalUnrecognizedEvents(data: VocalTrackData, placed: ReadonlySet<VocalTrackData['notes'][number]>): MidiEvent[] {
	const outside = data.notes.filter(note => !placed.has(note))
	if (outside.length === 0) return data.unrecognizedMidiEvents
	const noteEvents = outside.flatMap((note): MidiEvent[] => [
		{ deltaTime: note.tick, type: 'noteOn', channel: 0, noteNumber: note.pitch, velocity: 100 },
		{ deltaTime: note.tick + note.length, type: 'noteOff', channel: 0, noteNumber: note.pitch, velocity: 0 },
	])
	return [...data.unrecognizedMidiEvents, ...noteEvents].sort((a, b) => a.deltaTime - b.deltaTime)
}

/**
 * Whether a lyric is kept: when it shows text (YARG's IsNullOrWhiteSpace on its StripForVocals output), or when it's
 * only symbols that set a flag, such as `#`, which YARG gives the note without showing. A `+` alone isn't kept: its
 * note is marked as a pitch slide, and saving writes the `+` back.
 */
function isLyricKept(text: string, flags: number): boolean {
	const stripped = stripLyricSymbols(text)
	return (stripped.length > 0 && stripped.replace(/_/g, ' ').trim().length > 0) || (flags & ~lyricFlags.pitchSlide) !== 0
}

function groupIntoPhrases(
	phrases: { tick: number; length: number }[],
	data: VocalTrackData,
	timedTempos: TimedTempos,
	resolution: number,
	format: 'chart' | 'mid',
	placed: Set<VocalTrackData['notes'][number]>,
): VocalPhrase[] {
	// Dedup phrases by tick (both note 105 and 106 can create phrases at the same tick)
	const dedupedPhrases: typeof phrases = []
	const seenTicks = new Set<number>()
	for (const p of phrases) {
		if (!seenTicks.has(p.tick)) {
			seenTicks.add(p.tick)
			dedupedPhrases.push(p)
		}
	}
	const timedPhrases = setEventMsTimes(dedupedPhrases, timedTempos, resolution)

	// Sort lyrics by tick then by text (matching YARG's MoonText.InsertionCompareTo which
	// uses .NET string.Compare — culture-aware, case-insensitive). This affects
	// DeferredLyricJoinWorkaround and final lyricFlags when multiple lyrics share a tick.
	const sortedLyrics = [...data.lyrics].sort((a, b) => {
		if (a.tick !== b.tick) return a.tick - b.tick
		return a.text.localeCompare(b.text)
	})

	let noteIdx = 0
	/** Shared lyric index across all phrases (matching YARG's moonTextIndex pattern).
	 *  Lyrics from skipped phrases carry over to the next phrase with notes. */
	let lyricIdx = 0

	const result: VocalPhrase[] = []
	for (const [phraseIndex, phrase] of timedPhrases.entries()) {
		// A phrase holds the notes and lyrics from its start tick through its end tick, unless the next phrase starts on
		// its end tick (https://docs.enchor.us/share/e7g7a5j1ot/p/vocals-and-harmonies-ibhuqecDbR), as Clone Hero reads lyrics (Chart.cs:501-508). A .chart lyric outside
		// every phrase is ignored; a .mid lyric before a phrase belongs to it, as YARG's MIDI vocals loader reads it.
		const phraseEnd = phrase.tick + phrase.length
		const holdsBefore = timedPhrases[phraseIndex + 1]?.tick === phraseEnd ? phraseEnd : phraseEnd + 1

		// Collect raw notes within this phrase
		const rawNotes: typeof data.notes = []
		while (noteIdx < data.notes.length && data.notes[noteIdx].tick < holdsBefore) {
			if (data.notes[noteIdx].tick >= phrase.tick) {
				rawNotes.push(data.notes[noteIdx])
			}
			noteIdx++
		}

		const notes: VocalNote[] = []
		const untimedLyrics: { tick: number; text: string; flags: number }[] = []

		// Pre-collect all lyrics within this phrase's tick range. This advances
		// lyricIdx to a consistent position (the phrase's end) regardless of which
		// notes exist. Note processing uses a local iterator (phraseLyricIdx) over
		// this pre-collected list for flag detection.
		const phraseLyrics: { tick: number; text: string; flags: number }[] = []
		while (lyricIdx < sortedLyrics.length && sortedLyrics[lyricIdx].tick < holdsBefore) {
			const lyric = sortedLyrics[lyricIdx]
			lyricIdx++
			if (format === 'chart' && lyric.tick < phrase.tick) continue
			const text = lyric.text.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, '')
			// A bracketed .mid lyric is a control event, such as [idle]; a .chart lyric keeps its brackets, as Clone
			// Hero reads `lyric [Everyone liked that]`.
			if (format === 'mid' && text.startsWith('[')) continue
			phraseLyrics.push({ tick: lyric.tick, text, flags: parseLyricFlags(text) })
		}
		if (rawNotes.length === 0) {
			// No-notes path (.chart format, empty phrases): add all phrase lyrics
			for (const pl of phraseLyrics) {
				if (isLyricKept(pl.text, pl.flags)) {
					untimedLyrics.push({ tick: pl.tick, text: pl.text, flags: pl.flags })
				}
			}
		}

		// Process notes, using phraseLyrics for flag detection
		let phraseLyricIdx = 0
		for (const note of rawNotes) {
			placed.add(note)

			// Collect lyrics up to and including this note's tick (local iterator)
			let noteLyricFlags = 0
			while (phraseLyricIdx < phraseLyrics.length && phraseLyrics[phraseLyricIdx].tick <= note.tick) {
				let { tick, text, flags } = phraseLyrics[phraseLyricIdx]
				phraseLyricIdx++

				noteLyricFlags = flags

				// DeferredLyricJoinWorkaround: "+-" or "-+" merges the hyphen into
				// the previous lyric's flags. We update noteLyricFlags for pitch
				// slide detection but keep the original text "+-" for lossless
				// round-trip — changing it to "+" causes the workaround to trigger
				// differently on re-parse (state-dependent, not idempotent).
				// DeferredLyricJoinWorkaround: "+-" or "-+" merges the hyphen into the previous lyric
				if (untimedLyrics.length > 0 && (text === '+-' || text === '-+')) {
					const prev = untimedLyrics[untimedLyrics.length - 1]
					if ((prev.flags & (lyricFlags.joinWithNext | lyricFlags.hyphenateWithNext)) === 0) {
						untimedLyrics[untimedLyrics.length - 1] = {
							...prev,
							text: prev.text + '-',
							flags: prev.flags | lyricFlags.joinWithNext,
						}
						text = '+'
						flags = lyricFlags.pitchSlide
						noteLyricFlags = flags
					}
				}

				if (isLyricKept(text, flags)) {
					untimedLyrics.push({ tick, text, flags })
				}
			}

			const timed = setEventMsTimes([note], timedTempos, resolution)[0]
			notes.push({
				tick: timed.tick,
				msTime: timed.msTime,
				length: timed.length,
				msLength: timed.msLength,
				// Keep original MIDI pitch for pitched notes (even nonPitched ones
				// marked by lyric flags like #/^/*). Consumers check the lyric's
				// nonPitched flag instead. Percussion always gets -1 (fixed MIDI note 96).
				pitch: note.type === 'percussion' ? -1 : note.pitch,
				type: note.type,
				// YARG sings a pitch slide as part of the note before it; it stays a note here, so that it's written back.
				...((noteLyricFlags & lyricFlags.pitchSlide) !== 0 ? { pitchSlide: true as const } : {}),
			})
		}

		// Add remaining pre-collected lyrics after the last note (with-notes path only;
		// no-notes path already added all phraseLyrics above)
		while (rawNotes.length > 0 && phraseLyricIdx < phraseLyrics.length) {
			const { tick, text, flags } = phraseLyrics[phraseLyricIdx]
			phraseLyricIdx++
			if (isLyricKept(text, flags)) {
				untimedLyrics.push({ tick, text, flags })
			}
		}

		// NOTE: Intentionally do NOT drop "empty" phrases (no notes, no lyrics, no carried
		// note). Keeping them preserves the full set of phrase boundaries so that writers
		// can round-trip the full MIDI state. Consumers wanting a YARG-compatible filtered
		// view can filter notePhrases themselves.

		const isPercussion = notes.length > 0 && notes[0].type === 'percussion'

		result.push({
			tick: phrase.tick,
			msTime: phrase.msTime,
			length: phrase.length,
			msLength: phrase.msLength,
			isPercussion,
			notes,
			lyrics: setEventMsTimes(untimedLyrics, timedTempos, resolution),
		})
	}
	return result
}

/** The tempo map with each tempo's time in milliseconds, which `resolveTrack` times notes with. */
export function getTimedTempos(
	tempos: { tick: number; beatsPerMinute: number }[],
	chartTicksPerBeat: number,
): { tick: number; beatsPerMinute: number; msTime: number }[] {
	const newTempos: { tick: number; beatsPerMinute: number; msTime: number }[] = [{ tick: 0, beatsPerMinute: 120, msTime: 0 }]

	for (const tempo of tempos) {
		const newTempo = tempo as { tick: number; beatsPerMinute: number; msTime: number }
		const lastTempo = newTempos[newTempos.length - 1]

		newTempo.msTime = lastTempo.msTime + ((tempo.tick - lastTempo.tick) * 60000) / (lastTempo.beatsPerMinute * chartTicksPerBeat)
		newTempos.push(newTempo)
	}

	if (newTempos[1] && newTempos[1].tick === 0) {
		newTempos.shift()
	}
	return newTempos
}

type TimedTempo = { readonly tick: number; readonly beatsPerMinute: number; readonly msTime: number }

/** The time of a tick in milliseconds, from the timed tempo map, as `resolveTrack` times notes. */
export function msAtTick(tempos: readonly TimedTempo[], chartTicksPerBeat: number, tick: number): number {
	const tempo = [...tempos].reverse().find(candidate => candidate.tick <= tick) ?? tempos[0]
	return tempo.msTime + ((tick - tempo.tick) * 60000) / (tempo.beatsPerMinute * chartTicksPerBeat)
}

/** The tick at a time in milliseconds, from the timed tempo map, as a fraction. */
export function tickAtMs(tempos: readonly TimedTempo[], chartTicksPerBeat: number, ms: number): number {
	const tempo = [...tempos].reverse().find(candidate => candidate.msTime <= ms) ?? tempos[0]
	return tempo.tick + ((ms - tempo.msTime) * tempo.beatsPerMinute * chartTicksPerBeat) / 60000
}

function isCymbalOrTomMarker(type: EventType) {
	switch (type) {
		case eventTypes.yellowCymbalMarker:
		case eventTypes.blueCymbalMarker:
		case eventTypes.greenCymbalMarker:
		case eventTypes.yellowTomMarker:
		case eventTypes.blueTomMarker:
		case eventTypes.greenTomMarker:
			return true
		default:
			return false
	}
}

function setEventGroupMsTimes<T extends { tick: number; length?: number }>(
	events: T[][],
	tempos: { tick: number; beatsPerMinute: number; msTime: number }[],
	chartTicksPerBeat: number,
): (T & { msTime: number; msLength: number })[][] {
	const temposLen = tempos.length
	let lastTempoIndex = 0
	for (const group of events) {
		for (let i = 0; i < group.length; i++) {
			const ev = group[i] as T & { msTime: number; msLength: number }
			while (lastTempoIndex + 1 < temposLen && tempos[lastTempoIndex + 1].tick <= ev.tick) lastTempoIndex++
			const lastTempo = tempos[lastTempoIndex]
			ev.msTime = lastTempo.msTime + ((ev.tick - lastTempo.tick) * 60000) / (lastTempo.beatsPerMinute * chartTicksPerBeat)
			const len = ev.length
			if (len) {
				let endTempoIndex = lastTempoIndex
				const endTick = ev.tick + len
				while (endTempoIndex + 1 < temposLen && tempos[endTempoIndex + 1].tick <= endTick) endTempoIndex++
				const endTempo = tempos[endTempoIndex]
				ev.msLength = endTempo.msTime - ev.msTime + ((endTick - endTempo.tick) * 60000) / (endTempo.beatsPerMinute * chartTicksPerBeat)
			} else {
				ev.msLength = 0
			}
		}
	}
	return events as (T & { msTime: number; msLength: number })[][]
}

function setEventMsTimes<T extends { tick: number; length?: number }>(
	events: T[],
	tempos: { tick: number; beatsPerMinute: number; msTime: number }[],
	chartTicksPerBeat: number,
): (T & { msTime: number; msLength: number })[] {
	const temposLen = tempos.length
	let lastTempoIndex = 0
	for (let i = 0; i < events.length; i++) {
		const ev = events[i] as T & { msTime: number; msLength: number }
		while (lastTempoIndex + 1 < temposLen && tempos[lastTempoIndex + 1].tick <= ev.tick) lastTempoIndex++
		const lastTempo = tempos[lastTempoIndex]
		ev.msTime = lastTempo.msTime + ((ev.tick - lastTempo.tick) * 60000) / (lastTempo.beatsPerMinute * chartTicksPerBeat)
		const len = ev.length
		if (len) {
			let endTempoIndex = lastTempoIndex
			const endTick = ev.tick + len
			while (endTempoIndex + 1 < temposLen && tempos[endTempoIndex + 1].tick <= endTick) endTempoIndex++
			const endTempo = tempos[endTempoIndex]
			ev.msLength = endTempo.msTime - ev.msTime + ((endTick - endTempo.tick) * 60000) / (endTempo.beatsPerMinute * chartTicksPerBeat)
		} else {
			ev.msLength = 0
		}
	}
	return events as (T & { msTime: number; msLength: number })[]
}

function groupByTick(events: TrackEvent[]): TrackEvent[][] {
	const groups: TrackEvent[][] = []
	let currentTick = Number.NaN
	let currentGroup: TrackEvent[] | null = null
	for (const e of events) {
		if (e.tick !== currentTick) {
			currentTick = e.tick
			currentGroup = [e]
			groups.push(currentGroup)
		} else {
			currentGroup!.push(e)
		}
	}
	return groups
}

function trimSustains(
	trackEvents: { tick: number; length: number; type: EventType }[],
	sustain_cutoff_threshold: number,
	chartTicksPerBeat: number,
	format: 'chart' | 'mid',
) {
	// Like Clone Hero, any negative threshold selects the default.
	const sustainThresholdTicks =
		sustain_cutoff_threshold >= 0 ? sustain_cutoff_threshold
		: format === 'mid' ? Math.floor(chartTicksPerBeat / 3) + 1
		: 0

	if (sustainThresholdTicks > 0) {
		for (const event of trackEvents) {
			if (event.length <= sustainThresholdTicks) {
				event.length = 0
			}
		}
	}

	return trackEvents
}

/**
 * The note groups of a drum track. In a pro chart, a 5-lane green note on the tick of a green note is a blue tom, and
 * its tick is added to `greenPairTicks`. Where a blue note is also on the tick, `blueTom` drops the 5-lane green, and
 * `longerBlue` gives it the blue note's type, accent and ghost and keeps both, so the longer is kept (see
 * `sortAndFixInvalidNoteOverlaps`).
 */
function resolveDrumModifiers(
	trackEventGroups: TrackEvent[][],
	drumType: DrumType,
	format: 'chart' | 'mid',
	greenPair: ParseRules['proDrumsGreenPair'],
	greenPairTicks: number[],
): UntimedNoteEvent[][] {
	const noteEventGroups: UntimedNoteEvent[][] = []

	let activeDiscoFlip: EventType = eventTypes.discoFlipOff
	const notes: TrackEvent[] = []
	const kicks: TrackEvent[] = []
	const modifiers: EventType[] = []
	for (const events of trackEventGroups) {
		notes.length = 0
		kicks.length = 0
		modifiers.length = 0
		let flamFlag: number = noteFlags.none
		let hasOrange = false
		let hasGreen = false
		let hasBlue = false
		let discoFlipModifier: number | null = null

		for (const e of events) {
			const t = e.type
			if (isKickNote(t)) {
				kicks.push(e)
			} else if (isDrumNote(t)) {
				notes.push(e)
				if (t === eventTypes.fiveGreenDrum) hasGreen = true
				else if (t === eventTypes.fiveOrangeFourGreenDrum) hasOrange = true
				else if (t === eventTypes.blueDrum) hasBlue = true
			} else {
				modifiers.push(t)
				if (t === eventTypes.forceFlam) flamFlag = noteFlags.flam
				if (t === eventTypes.discoFlipOff || t === eventTypes.discoFlipOn || t === eventTypes.discoNoFlipOn) {
					if (discoFlipModifier === null || t < discoFlipModifier) discoFlipModifier = t
				}
			}
		}
		if (discoFlipModifier !== null) {
			activeDiscoFlip = discoFlipModifier as EventType
		}
		if (notes.length + kicks.length === 0) continue

		const noteEventGroup: UntimedNoteEvent[] = []

		for (const kick of kicks) {
			const kickTypeFlag = kick.type === eventTypes.kick ? noteFlags.none : noteFlags.doubleKick
			noteEventGroup.push({
				tick: kick.tick,
				length: kick.length,
				type: noteTypes.kick,
				flags: flamFlag | kickTypeFlag | getGhostOrAccentFlags(kick.type, modifiers),
			})
		}

		const hasOrangeAndGreen = hasOrange && hasGreen
		const isGreenPair = hasOrangeAndGreen && drumType === drumTypes.fourLanePro
		if (isGreenPair) greenPairTicks.push(events[0].tick)
		const dropsGreen = isGreenPair && hasBlue && greenPair === 'blueTom'
		// Clone Hero 1.1 gives a moved 5-lane green the blue note's flags, then keeps the longer of the two.
		const greenTakesBlueFlags = isGreenPair && hasBlue && greenPair === 'longerBlue'

		for (const note of notes) {
			if (dropsGreen && note.type === eventTypes.fiveGreenDrum) continue
			const flagsFrom = greenTakesBlueFlags && note.type === eventTypes.fiveGreenDrum ? eventTypes.blueDrum : note.type
			const type = getDrumNoteTypeFromEventType(note.type, hasOrangeAndGreen)!
			const canBeDisco = type === noteTypes.redDrum || type === noteTypes.yellowDrum
			const discoFlag =
				!canBeDisco || activeDiscoFlip === eventTypes.discoFlipOff ? noteFlags.none
				: activeDiscoFlip === eventTypes.discoFlipOn ? noteFlags.disco
				: noteFlags.discoNoflip
			const baseFlags = flamFlag | discoFlag
			noteEventGroup.push({
				tick: note.tick,
				length: note.length,
				type,
				flags: baseFlags | getTomOrCymbalFlags(flagsFrom, modifiers, drumType, format) | getGhostOrAccentFlags(flagsFrom, modifiers),
			})
		}

		noteEventGroups.push(noteEventGroup)
	}

	return noteEventGroups
}

function isDrumNote(eventType: EventType) {
	switch (eventType) {
		case eventTypes.kick:
		case eventTypes.kick2x:
		case eventTypes.redDrum:
		case eventTypes.yellowDrum:
		case eventTypes.blueDrum:
		case eventTypes.fiveOrangeFourGreenDrum:
		case eventTypes.fiveGreenDrum:
			return true
		default:
			return false
	}
}

function isKickNote(eventType: EventType) {
	switch (eventType) {
		case eventTypes.kick:
		case eventTypes.kick2x:
			return true
		default:
			return false
	}
}

function getDrumNoteTypeFromEventType(eventType: EventType, hasOrangeAndGreen: boolean): NoteType | null {
	switch (eventType) {
		case eventTypes.redDrum:
			return noteTypes.redDrum
		case eventTypes.yellowDrum:
			return noteTypes.yellowDrum
		case eventTypes.blueDrum:
			return noteTypes.blueDrum
		case eventTypes.fiveOrangeFourGreenDrum:
			return noteTypes.greenDrum
		case eventTypes.fiveGreenDrum:
			return hasOrangeAndGreen ? noteTypes.blueDrum : noteTypes.greenDrum
		default:
			return null
	}
}

function getTomOrCymbalFlags(eventType: EventType, modifiers: EventType[], drumType: DrumType, format: 'chart' | 'mid') {
	switch (drumType) {
		case drumTypes.fourLane:
			return noteFlags.tom
		case drumTypes.fourLanePro:
			switch (format) {
				case 'mid':
					switch (eventType) {
						case eventTypes.redDrum:
							return noteFlags.tom
						case eventTypes.yellowDrum:
							return modifiers.includes(eventTypes.yellowTomMarker) ? noteFlags.tom : noteFlags.cymbal
						case eventTypes.blueDrum:
							return modifiers.includes(eventTypes.blueTomMarker) ? noteFlags.tom : noteFlags.cymbal
						case eventTypes.fiveOrangeFourGreenDrum:
							return modifiers.includes(eventTypes.greenTomMarker) ? noteFlags.tom : noteFlags.cymbal
						case eventTypes.fiveGreenDrum:
							return noteFlags.tom
						default:
							return noteFlags.none
					}
				case 'chart':
					switch (eventType) {
						case eventTypes.redDrum:
							return noteFlags.tom
						case eventTypes.yellowDrum:
							return modifiers.includes(eventTypes.yellowCymbalMarker) ? noteFlags.cymbal : noteFlags.tom
						case eventTypes.blueDrum:
							return modifiers.includes(eventTypes.blueCymbalMarker) ? noteFlags.cymbal : noteFlags.tom
						case eventTypes.fiveOrangeFourGreenDrum:
							return modifiers.includes(eventTypes.greenCymbalMarker) ? noteFlags.cymbal : noteFlags.tom
						case eventTypes.fiveGreenDrum:
							return noteFlags.tom
						default:
							return noteFlags.none
					}
				default:
					return noteFlags.none
			}
		case drumTypes.fiveLane:
			switch (eventType) {
				case eventTypes.redDrum:
					return noteFlags.tom
				case eventTypes.yellowDrum:
					return noteFlags.cymbal
				case eventTypes.blueDrum:
					return noteFlags.tom
				case eventTypes.fiveOrangeFourGreenDrum:
					return noteFlags.cymbal
				case eventTypes.fiveGreenDrum:
					return noteFlags.tom
				default:
					return noteFlags.none
			}
		default:
			return noteFlags.none
	}
}

function getGhostOrAccentFlags(eventType: EventType, modifiers: EventType[]) {
	switch (eventType) {
		case eventTypes.redDrum:
			return (
				modifiers.includes(eventTypes.redAccent) ? noteFlags.accent
				: modifiers.includes(eventTypes.redGhost) ? noteFlags.ghost
				: noteFlags.none
			)
		case eventTypes.yellowDrum:
			return (
				modifiers.includes(eventTypes.yellowAccent) ? noteFlags.accent
				: modifiers.includes(eventTypes.yellowGhost) ? noteFlags.ghost
				: noteFlags.none
			)
		case eventTypes.blueDrum:
			return (
				modifiers.includes(eventTypes.blueAccent) ? noteFlags.accent
				: modifiers.includes(eventTypes.blueGhost) ? noteFlags.ghost
				: noteFlags.none
			)
		case eventTypes.fiveOrangeFourGreenDrum:
			return (
				modifiers.includes(eventTypes.fiveOrangeFourGreenAccent) ? noteFlags.accent
				: modifiers.includes(eventTypes.fiveOrangeFourGreenGhost) ? noteFlags.ghost
				: noteFlags.none
			)
		case eventTypes.fiveGreenDrum:
			return (
				modifiers.includes(eventTypes.fiveGreenAccent) ? noteFlags.accent
				: modifiers.includes(eventTypes.fiveGreenGhost) ? noteFlags.ghost
				: noteFlags.none
			)
		case eventTypes.kick:
			return (
				modifiers.includes(eventTypes.kickAccent) ? noteFlags.accent
				: modifiers.includes(eventTypes.kickGhost) ? noteFlags.ghost
				: noteFlags.none
			)
		case eventTypes.kick2x:
			return (
				modifiers.includes(eventTypes.kickAccent) ? noteFlags.accent
				: modifiers.includes(eventTypes.kickGhost) ? noteFlags.ghost
				: noteFlags.none
			)
		default:
			return noteFlags.none
	}
}

function resolveFretModifiers(
	trackEventGroups: TrackEvent[][],
	iniChartModifiers: IniChartModifiers,
	chartTicksPerBeat: number,
	format: 'chart' | 'mid',
): UntimedNoteEvent[][] {
	const hopoThresholdTicks =
		iniChartModifiers.hopo_frequency > 0 ? iniChartModifiers.hopo_frequency
		: iniChartModifiers.eighthnote_hopo ? Math.floor(1 + chartTicksPerBeat / 2)
		: Math.floor(format === 'mid' ? 1 + chartTicksPerBeat / 3 : (65 / 192) * chartTicksPerBeat)

	const noteEventGroups: UntimedNoteEvent[][] = []

	let lastNotes: TrackEvent[] | null = null
	for (let i = 0; i < trackEventGroups.length; i++) {
		const events = trackEventGroups[i]

		// Single partitioning pass over the group.
		const notes: TrackEvent[] = []
		let hasForceOpen = false
		let hasForceTap = false
		let hasForceHopo = false
		let hasForceStrum = false
		let hasForceUnnatural = false
		let longestNote: TrackEvent | null = null
		for (const e of events) {
			const t = e.type
			if (isFretEventType(t)) {
				notes.push(e)
				if (!longestNote || e.length > longestNote.length) longestNote = e
			} else if (t === eventTypes.forceOpen) {
				hasForceOpen = true
			} else if (t === eventTypes.forceTap) {
				hasForceTap = true
			} else if (t === eventTypes.forceHopo) {
				hasForceHopo = true
			} else if (t === eventTypes.forceStrum) {
				hasForceStrum = true
			} else if (t === eventTypes.forceUnnatural) {
				hasForceUnnatural = true
			}
		}

		let effectiveNotes: TrackEvent[]
		if (hasForceOpen && longestNote) {
			// Apply open modifier: drop all fret notes, promote the longest one to `open`.
			longestNote.type = eventTypes.open
			effectiveNotes = [longestNote]
			// Mutate events to drop forceOpen and all fret notes except the promoted one —
			// keep the original _.remove + push(longestEvent) semantics so callers see the
			// group with a single promoted event.
			let w = 0
			for (let r = 0; r < events.length; r++) {
				const et = events[r].type
				if (!isFretEventType(et) && et !== eventTypes.forceOpen) events[w++] = events[r]
			}
			events.length = w
			events.push(longestNote)
		} else {
			effectiveNotes = notes
		}

		if (!effectiveNotes.length) continue

		const isNaturalHopo =
			!!lastNotes &&
			effectiveNotes[0].tick - lastNotes[0].tick <= hopoThresholdTicks &&
			!isFretChordRawEvents(effectiveNotes) &&
			// Rule 4 of natural-HOPO: previous is a single note and current is the same single note → strum.
			// `isSameFretNoteRawEvents` deduplicates by fret type, so duplicate same-fret events
			// (e.g. `2304 = N 1 0` listed twice on either side) collapse to a single note before the
			// comparison — meaning [g, g] vs [g] is still "same single note" → strum. The
			// `!isFretChordRawEvents(lastNotes)` guard keeps rule 4 from firing when the previous
			// group is a real chord (e.g. [g, b] vs duplicate-single [g, g]).
			!(!isFretChordRawEvents(lastNotes) && isSameFretNoteRawEvents(events, lastNotes)) &&
			// This .mid exception is due to compatibility concerns with older games that primarily use .mid
			!(format === 'mid' && isFretChordRawEvents(lastNotes) && isInFretNoteRawEvents(effectiveNotes, lastNotes))
		const forceResult =
			hasForceTap ? noteFlags.tap
			: hasForceHopo ? noteFlags.hopo
			: hasForceStrum ? noteFlags.strum
			: (hasForceUnnatural && isNaturalHopo) || (!hasForceUnnatural && !isNaturalHopo) ? noteFlags.strum
			: noteFlags.hopo
		const out: UntimedNoteEvent[] = new Array(effectiveNotes.length)
		for (let j = 0; j < effectiveNotes.length; j++) {
			const n = effectiveNotes[j]
			out[j] = {
				tick: n.tick,
				length: n.length,
				type: getFretNoteTypeFromEventType(n.type)!,
				flags: forceResult,
			}
		}
		noteEventGroups.push(out)

		lastNotes = effectiveNotes
	}

	return noteEventGroups
}

function getFretNoteTypeFromEventType(eventType: EventType): NoteType | null {
	switch (eventType) {
		case eventTypes.open:
			return noteTypes.open
		case eventTypes.green:
			return noteTypes.green
		case eventTypes.red:
			return noteTypes.red
		case eventTypes.yellow:
			return noteTypes.yellow
		case eventTypes.blue:
			return noteTypes.blue
		case eventTypes.orange:
			return noteTypes.orange
		case eventTypes.black3:
			return noteTypes.black3
		case eventTypes.black2:
			return noteTypes.black2
		case eventTypes.black1:
			return noteTypes.black1
		case eventTypes.white3:
			return noteTypes.white3
		case eventTypes.white2:
			return noteTypes.white2
		case eventTypes.white1:
			return noteTypes.white1
		default:
			return null
	}
}

/**
 * The snap threshold of a `.mid` chart whose song.ini leaves `chord_snap_threshold` at its default, on every instrument
 * but drums: a note 1 to 10 ticks after a chord joins it, as Rock Band 3 joins notes into chords.
 */
export const defaultMidiChordSnapThreshold = 11

/**
 * The chord snap threshold of one track, in ticks; 0 snaps nothing. song.ini's `chord_snap_threshold` as written, except
 * that any negative value selects the default, as with `sustain_cutoff_threshold`: `defaultMidiChordSnapThreshold` for a
 * `.mid` track that `midiDefaultChordSnap` snaps, else 0.
 */
export function chordSnapThreshold(
	chord_snap_threshold: number,
	format: 'chart' | 'mid',
	instrument: Instrument,
	midiDefaultChordSnap: ParseRules['midiDefaultChordSnap'],
): number {
	if (chord_snap_threshold >= 0) return chord_snap_threshold
	return format === 'mid' && instrument !== 'drums' && midiDefaultChordSnap === 'instrumentsButDrums' ? defaultMidiChordSnapThreshold : 0
}

/**
 * Moves each note less than `chord_snap_threshold` ticks after the chord before it onto that chord. A moved drum note
 * takes the flags of the chord's note on its pad. With `kickPair` `kick`, a chord with a kick and a double kick gives a
 * moved kick the kick's flags, so the moved note joins the kick the chord keeps.
 */
function snapChords(noteGroups: UntimedNoteEvent[][], chord_snap_threshold: number, instrument: Instrument, kickPair: ParseRules['kickPair']) {
	if (chord_snap_threshold <= 0 || noteGroups.length === 0) {
		return noteGroups
	}

	const newNoteGroups: UntimedNoteEvent[][] = [noteGroups[0]]

	for (let i = 1; i < noteGroups.length; i++) {
		const noteGroup = noteGroups[i]
		const lastNoteGroup = newNoteGroups[newNoteGroups.length - 1]

		if (noteGroup[0].tick - lastNoteGroup[0].tick >= chord_snap_threshold) {
			newNoteGroups.push(noteGroup)
		} else {
			// Resolve flag differences between the note groups
			if (instrument === 'drums') {
				for (const note of noteGroup) {
					if (note.type === noteTypes.kick) {
						const kicks = lastNoteGroup.filter(n => n.type === noteTypes.kick)
						const keptKick = kickPair === 'kick' ? kicks.find(n => !(n.flags & noteFlags.doubleKick)) ?? kicks[0] : kicks[0]
						const lastKickFlags = keptKick?.flags ?? null
						note.flags = lastKickFlags === null ? note.flags : lastKickFlags
					} else if (note.type === noteTypes.redDrum) {
						const lastRedDrumFlags = lastNoteGroup.find(n => n.type === noteTypes.redDrum)?.flags ?? null
						note.flags = lastRedDrumFlags === null ? note.flags : lastRedDrumFlags
					} else if (note.type === noteTypes.yellowDrum) {
						const lastYellowDrumFlags = lastNoteGroup.find(n => n.type === noteTypes.yellowDrum)?.flags ?? null
						note.flags = lastYellowDrumFlags === null ? note.flags : lastYellowDrumFlags
					} else if (note.type === noteTypes.blueDrum) {
						const lastBlueDrumFlags = lastNoteGroup.find(n => n.type === noteTypes.blueDrum)?.flags ?? null
						note.flags = lastBlueDrumFlags === null ? note.flags : lastBlueDrumFlags
					} else if (note.type === noteTypes.greenDrum) {
						const lastGreenDrumFlags = lastNoteGroup.find(n => n.type === noteTypes.greenDrum)?.flags ?? null
						note.flags = lastGreenDrumFlags === null ? note.flags : lastGreenDrumFlags
					}

					// Handle edge case with resolving disco and discoNoflip modifier differences on red and yellow drum notes
					if (note.type === noteTypes.redDrum || note.type === noteTypes.yellowDrum) {
						const lastRedDrumFlags = lastNoteGroup.find(n => n.type === noteTypes.redDrum)?.flags ?? null
						const lastYellowDrumFlags = lastNoteGroup.find(n => n.type === noteTypes.yellowDrum)?.flags ?? null
						if (lastRedDrumFlags !== null || lastYellowDrumFlags !== null) {
							const discoNoteFlags = noteFlags.disco | noteFlags.discoNoflip
							const lastDiscoEventFlags = ((lastRedDrumFlags ?? 0) | (lastYellowDrumFlags ?? 0)) & discoNoteFlags
							note.flags &= ~discoNoteFlags
							note.flags |= lastDiscoEventFlags
						}
					}
				}
			} else {
				const lastNoteGroupFlags = lastNoteGroup[0].flags
				noteGroup.forEach(n => (n.flags = lastNoteGroupFlags))
			}

			// Snap notes to previous note group (this can cause stacked notes, but that's resolved later)
			for (const note of noteGroup) {
				note.tick = lastNoteGroup[0].tick
				lastNoteGroup.push(note)
			}
		}
	}

	return newNoteGroups
}

function sortAndFixInvalidFlexLaneOverlaps(events: { tick: number; length: number; isDouble: boolean; msTime: number; msLength: number }[]) {
	if (events.length <= 1) return events
	events.sort((a, b) => {
		if (a.tick !== b.tick) return a.tick - b.tick
		if (a.isDouble !== b.isDouble) return (a.isDouble ? 1 : 0) - (b.isDouble ? 1 : 0) // false first
		return b.length - a.length // length descending (longest lane is kept for duplicates)
	})
	// In-place dedup on consecutive same (tick, isDouble) entries.
	let w = 1
	for (let r = 1; r < events.length; r++) {
		if (!(events[r].tick === events[w - 1].tick && events[r].isDouble === events[w - 1].isDouble)) {
			events[w++] = events[r]
		}
	}
	events.length = w
	return events
}

function sortAndFixInvalidEventOverlaps(events: { tick: number; length: number; msTime: number; msLength: number }[]) {
	if (events.length <= 1) {
		// Empty or single-element arrays have no overlap to resolve.
	} else {
		events.sort((a, b) => a.tick - b.tick || b.length - a.length) // Longest event is kept for duplicates
		// In-place dedup on consecutive same-tick entries.
		let w = 1
		for (let r = 1; r < events.length; r++) {
			if (events[r].tick !== events[w - 1].tick) {
				events[w++] = events[r]
			}
		}
		events.length = w
	}

	let previousEvent: { tick: number; length: number; msTime: number; msLength: number } | null = null
	for (const event of events) {
		if (previousEvent && previousEvent.tick + previousEvent.length > event.tick) {
			event.length = Math.max(event.length, previousEvent.length - (event.tick - previousEvent.tick))
			event.msLength = Math.max(event.msLength, previousEvent.msLength - (event.msTime - previousEvent.msTime))
			previousEvent.length = event.tick - previousEvent.tick
			previousEvent.msLength = event.msTime - previousEvent.msTime
		}
		previousEvent = event
	}

	return events
}

/**
 * Keeps one note of each type at a tick, the longest, and sorts each group by type. With `kickPair` `kick`, a kick and
 * a double kick on one tick keep the kick, whatever their lengths.
 */
function sortAndFixInvalidNoteOverlaps(noteGroups: UntimedNoteEvent[][], kickPair: ParseRules['kickPair']) {
	const doubleKickOf = (note: UntimedNoteEvent) => kickPair === 'kick' && note.type === noteTypes.kick ? note.flags & noteFlags.doubleKick : 0
	for (const noteGroup of noteGroups) {
		if (noteGroup.length <= 1) continue
		noteGroup.sort((a, b) => a.type - b.type || doubleKickOf(a) - doubleKickOf(b) || b.length - a.length || b.flags - a.flags)
		// In-place dedup on consecutive same-type entries: the first is kept.
		let w = 1
		for (let r = 1; r < noteGroup.length; r++) {
			if (noteGroup[r].type !== noteGroup[w - 1].type) {
				noteGroup[w++] = noteGroup[r]
			}
		}
		noteGroup.length = w
	}

	// noteTypes are dense small integers; array index is faster than Map lookup.
	const previousNotesOfType: (UntimedNoteEvent | undefined)[] = new Array(Math.max(...Object.values(noteTypes)) + 1)
	for (const noteGroup of noteGroups) {
		for (const note of noteGroup) {
			const previousNoteOfType = previousNotesOfType[note.type]
			previousNotesOfType[note.type] = note
			if (previousNoteOfType && previousNoteOfType.tick + previousNoteOfType.length > note.tick) {
				note.length = Math.max(note.length, previousNoteOfType.length - (note.tick - previousNoteOfType.tick))
				previousNoteOfType.length = note.tick - previousNoteOfType.tick
			}
		}
	}
}
