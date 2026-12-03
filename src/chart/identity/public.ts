import { blake3 } from '@awasm/noble'

import { parseIni } from '../../ini/parse-ini'
import { extractSongMetadata, hasProDrumsKey } from '../../ini/scan-ini'
import { Difficulty, Instrument } from '../../types'
import { defaultIniChartModifiers, IniChartModifiers } from '../types'
import { parseChartFileFrozenLegacyIdentity, ParsedChartFile } from '../parse-chart-file'
import { calculateTrackHash } from '../track-hasher'
import {
	calculateCanonicalTrackDuration,
	calculateParsedTrackDuration,
} from '../chart-duration'
import type { CanonicalChartDuration, TrackDuration } from '../chart-duration'
import {
	CanonicalBTrackReadOutcome,
	CanonicalTrackSemantics,
	CanonicalTrackIdentity,
	identifyCanonicalTrack,
	readBTrack20260801,
} from './btrack-20260801'
import {
	CanonicalParsedTrack,
	CanonicalParsedChart,
	CanonicalParseOutcome,
	CanonicalSourceNotice,
	parseCanonicalSource,
} from './canonical-source'
import {
	CanonicalSongIdentityRequest,
	CanonicalSongIdentity,
	identifyCanonicalSong,
	identifyLegacySong,
	canonicalSongHashDifficultyOrder,
	canonicalSongHashInstrumentOrder,
	legacySongHashDifficultyOrder,
	LegacySongHashMember,
	LegacySongIdentity,
	LegacySongIdentityRequest,
	SongHashMetadata,
} from './song-hash-20251010'
import {
	HistoricalSongHashDurationMs,
} from './duration-types'
import { calculateTempoMapHash } from './tempo-map-hash'
import { identityTrackKey } from './track-key'

const frozenLegacyChartToken: unique symbol = Symbol('frozenLegacyChart')
const legacyPhysicalToken: unique symbol = Symbol('legacyPhysicalBTrack')
const legacyProjectionToken: unique symbol = Symbol('legacyTrackHashProjection')
const legacyDigestToken: unique symbol = Symbol('legacyBlake3Digest')
const legacyTrackHashToken: unique symbol = Symbol('legacyTrackHash')

export type ChartSource =
	| { readonly format: 'chart'; readonly bytes: Uint8Array }
	| { readonly format: 'mid'; readonly bytes: Uint8Array }

export interface SourceParseRequest {
	readonly source: ChartSource
	readonly modifiers: IniChartModifiers
}

/** Why the canonical profile rejected a chart: `sourceParseFailed` when the file couldn't be parsed. */
export interface SourceParseError {
	readonly code: 'sourceParseFailed'
	readonly message: string
}

export interface FrozenLegacyParsedChart {
	readonly profile: 'clone-hero-1.1.0.6142'
	readonly [frozenLegacyChartToken]: ParsedChartFile
}

export type FrozenLegacyParseOutcome =
	| {
		readonly kind: 'accepted'
		readonly chart: FrozenLegacyParsedChart
	}
	| {
		readonly kind: 'rejected'
		readonly errors: readonly [SourceParseError, ...SourceParseError[]]
	}

export interface LegacyPhysicalBTrack {
	readonly kind: 'legacy-contiguous-btrack'
	readonly profile: 'clone-hero-1.1.0.6142'
	readonly physicalVersion: 20240320
	readonly bytes: Uint8Array
	readonly [legacyPhysicalToken]: true
}

export interface LegacyTrackHashProjection {
	readonly kind: 'legacy-whole-file'
	readonly profile: 'clone-hero-1.1.0.6142'
	readonly bytes: Uint8Array
	readonly [legacyProjectionToken]: true
}

export interface LegacyBlake3Digest {
	readonly algorithm: 'blake3-256'
	readonly bytes: Uint8Array
	readonly [legacyDigestToken]: true
}

export interface LegacyTrackHash {
	readonly encoding: 'base64url-unpadded'
	readonly value: string
	readonly [legacyTrackHashToken]: true
}

export interface FrozenLegacyTrackIdentity {
	readonly profile: 'clone-hero-1.1.0.6142'
	readonly physicalBTrack: LegacyPhysicalBTrack
	readonly projection: LegacyTrackHashProjection
	readonly digest: LegacyBlake3Digest
	readonly trackHash: LegacyTrackHash
}

export interface FrozenLegacy6142Api {
	/**
	 * The chart modifiers Clone Hero 1.1.0.6142 read from a song folder's song.ini, given its bytes or `null` without one,
	 * for `parseSource` and `songBundle20251010`. They're read as for the canonical hashes, but without `pro_drum` and
	 * `star_power_note`, the older names of `pro_drums` and `multiplier_note`, which it didn't read.
	 */
	readModifiers(songIni: Uint8Array | null): IniChartModifiers
	parseSource(request: SourceParseRequest): FrozenLegacyParseOutcome
	calculateTrackDuration(request: FrozenLegacyTrackRequest): TrackDuration
	calculateTrackIdentity(request: FrozenLegacyTrackRequest): FrozenLegacyTrackIdentity
	calculateSongIdentity(request: LegacySongIdentityRequest): LegacySongIdentity
}

export interface Canonical20260801Api {
	parseSource(request: SourceParseRequest): CanonicalParseOutcome
	calculateTrackDuration(semantics: CanonicalTrackSemantics): TrackDuration
	calculateTrackIdentity(track: CanonicalParsedTrack): CanonicalTrackIdentity
	calculateSongIdentity(request: CanonicalSongIdentityRequest): CanonicalSongIdentity
	/** Calculates every member track's identity and duration, and the song's SongHash, from one parsed chart. */
	calculateSongBundle(request: CanonicalSongBundleRequest): CanonicalSongBundle
	/** Calculates Clone Hero's tempo map hash, which the leaderboard backend compares across scores. */
	calculateTempoMapHash(chart: CanonicalParsedChart): string
	readBTrack(bytes: Uint8Array): CanonicalBTrackReadOutcome
}

export interface CanonicalSongBundleRequest {
	readonly chart: CanonicalParsedChart
	/** The song's metadata before the SongHash writer resolves it; see `CanonicalSongIdentityRequest.metadata`. */
	readonly metadata: SongHashMetadata
}

export interface CanonicalSongBundle {
	/** The SongHash members in SongHash order: every parsed track, each with its identity and duration. */
	readonly tracks: readonly CanonicalBundleTrackIdentity[]
	readonly song: CanonicalSongIdentity
	readonly duration: CanonicalChartDuration
}

export interface FrozenLegacyTrackRequest {
	readonly chart: FrozenLegacyParsedChart
	readonly instrument: Instrument
	readonly difficulty: Difficulty
}

export interface SongBundleIdentityRequest extends SourceParseRequest {
	/**
	 * The modifiers the legacy hashes read, from `frozenLegacy6142.readModifiers`. They can differ from `modifiers`, since
	 * Clone Hero 1.1.0.6142 didn't read song.ini's `pro_drum` or `star_power_note`.
	 */
	readonly legacyModifiers: IniChartModifiers
	/** The header strings for the legacy SongHash, written as given. */
	readonly legacyMetadata: SongHashMetadata
	/** The metadata for the canonical SongHash, which its writer resolves (see `CanonicalSongIdentityRequest`). */
	readonly canonicalMetadata: SongHashMetadata
	readonly legacyDurationMs?: HistoricalSongHashDurationMs
}

export type FrozenLegacySongBundleIdentity =
	| { readonly kind: 'available'; readonly identity: LegacySongIdentity }
	| { readonly kind: 'unavailable'; readonly reason: 'historicalDurationUnavailable' }

export interface LegacyBundleTrackIdentity {
	readonly instrument: Instrument
	readonly difficulty: Difficulty
	readonly duration: TrackDuration
	readonly identity: FrozenLegacyTrackIdentity
}

export interface CanonicalBundleTrackIdentity {
	readonly instrument: Instrument
	readonly difficulty: Difficulty
	readonly duration: TrackDuration
	readonly identity: CanonicalTrackIdentity
}

export type SongBundleIdentityOutcome =
	| {
		readonly kind: 'accepted'
		readonly frozenLegacy6142: {
			readonly tracks: readonly LegacyBundleTrackIdentity[]
			readonly song: FrozenLegacySongBundleIdentity
		}
		readonly canonical20260801: {
			readonly tracks: readonly CanonicalBundleTrackIdentity[]
			readonly song: CanonicalSongIdentity
			readonly duration: CanonicalParsedChart['duration']
			readonly notices: readonly CanonicalSourceNotice[]
		}
	}
	| {
		readonly kind: 'rejected'
		readonly errors: readonly [SourceParseError, ...SourceParseError[]]
	}

export interface SongBundle20251010Api {
	calculate(request: SongBundleIdentityRequest): SongBundleIdentityOutcome
}

function copyBytes(source: Uint8Array): () => Uint8Array {
	const owned = source.slice()
	return () => owned.slice()
}

function describeError(error: unknown): string {
	return error instanceof Error ? error.message : String(error)
}

function parseFrozenLegacySource(request: SourceParseRequest): FrozenLegacyParseOutcome {
	try {
		const parsed = parseChartFileFrozenLegacyIdentity(request.source.bytes.slice(), request.source.format, request.modifiers)
		return {
			kind: 'accepted',
			chart: {
				profile: 'clone-hero-1.1.0.6142',
				[frozenLegacyChartToken]: parsed,
			},
		}
	} catch (error: unknown) {
		return {
			kind: 'rejected',
			errors: [{ code: 'sourceParseFailed', message: describeError(error) }],
		}
	}
}

function calculateFrozenLegacyTrackIdentity(
request: FrozenLegacyTrackRequest,
): FrozenLegacyTrackIdentity {
	const current = calculateTrackHash(
		request.chart[frozenLegacyChartToken],
		request.instrument,
		request.difficulty,
	)
	const physicalBytes = copyBytes(current.btrack)
	const projectionBytes = copyBytes(current.btrack)
	const digestBytes = copyBytes(blake3(current.btrack))

	return {
		profile: 'clone-hero-1.1.0.6142',
		physicalBTrack: {
			kind: 'legacy-contiguous-btrack',
			profile: 'clone-hero-1.1.0.6142',
			physicalVersion: 20240320,
			get bytes() { return physicalBytes() },
			[legacyPhysicalToken]: true,
		},
		projection: {
			kind: 'legacy-whole-file',
			profile: 'clone-hero-1.1.0.6142',
			get bytes() { return projectionBytes() },
			[legacyProjectionToken]: true,
		},
		digest: {
			algorithm: 'blake3-256',
			get bytes() { return digestBytes() },
			[legacyDigestToken]: true,
		},
		trackHash: {
			encoding: 'base64url-unpadded',
			value: current.hash,
			[legacyTrackHashToken]: true,
		},
	}
}

/** The song.ini older names Clone Hero 1.1.0.6142 didn't read: `pro_drum` and `star_power_note`. */
const olderNamesUnreadByLegacy: readonly string[] = ['pro_drum', 'star_power_note']

function readFrozenLegacyModifiers(songIni: Uint8Array | null): IniChartModifiers {
	let songSection: { readonly [key: string]: string } | undefined
	try {
		songSection = songIni === null ? undefined : parseIni(songIni).iniObject.song
	} catch {
		songSection = undefined
	}
	if (songSection === undefined) return { ...defaultIniChartModifiers }
	const legacySection = Object.fromEntries(Object.entries(songSection).filter(([key]) => !olderNamesUnreadByLegacy.includes(key)))
	const read = extractSongMetadata(legacySection).metadata
	return {
		song_length: frozenLegacySongLength(songSection.song_length),
		hopo_frequency: read.hopo_frequency,
		eighthnote_hopo: read.eighthnote_hopo,
		multiplier_note: read.multiplier_note,
		sustain_cutoff_threshold: read.sustain_cutoff_threshold,
		chord_snap_threshold: read.chord_snap_threshold,
		five_lane_drums: read.five_lane_drums,
		pro_drums: read.pro_drums,
		diff_drums_real: read.diff_drums_real,
		pro_drums_set: hasProDrumsKey(legacySection),
	}
}

/**
 * `song_length` as scan-chart 8.x read it, which the frozen profile keeps: the leading number, rounded, or 0 when
 * there's none or it's -1.
 */
function frozenLegacySongLength(value: string | undefined): number {
	const read = parseFloat(value ?? '')
	return isNaN(read) || read === -1 ? 0 : Math.round(read)
}

export const frozenLegacy6142: FrozenLegacy6142Api = {
	readModifiers: readFrozenLegacyModifiers,
	parseSource: parseFrozenLegacySource,
	calculateTrackDuration: request => calculateParsedTrackDuration({
		chart: request.chart[frozenLegacyChartToken],
		instrument: request.instrument,
		difficulty: request.difficulty,
	}),
	calculateTrackIdentity: calculateFrozenLegacyTrackIdentity,
	calculateSongIdentity: identifyLegacySong,
}

function calculateCanonicalSongBundle(request: CanonicalSongBundleRequest): CanonicalSongBundle {
	const tracksByKey = new Map(request.chart.tracks.map(track => [identityTrackKey(track.key.instrument, track.key.difficulty), track]))
	const tracks: CanonicalBundleTrackIdentity[] = []
	for (const instrument of canonicalSongHashInstrumentOrder) {
		for (const difficulty of canonicalSongHashDifficultyOrder) {
			const track = tracksByKey.get(identityTrackKey(instrument, difficulty))
			if (!track) continue
			const identity = identifyCanonicalTrack(track.semantics)
			tracks.push({ instrument, difficulty, duration: calculateCanonicalTrackDuration(track.semantics), identity })
		}
	}
	return {
		tracks,
		song: identifyCanonicalSong({
			metadata: request.metadata,
			durationMs: request.chart.duration.durationMs,
			members: tracks.map(({ instrument, difficulty, identity }) => ({ instrument, difficulty, digest: identity.digest })),
		}),
		duration: request.chart.duration,
	}
}

export const canonical20260801: Canonical20260801Api = {
	parseSource: parseCanonicalSource,
	calculateTrackDuration: calculateCanonicalTrackDuration,
	calculateTrackIdentity: track => identifyCanonicalTrack(track.semantics),
	calculateSongIdentity: identifyCanonicalSong,
	calculateSongBundle: calculateCanonicalSongBundle,
	calculateTempoMapHash: chart => calculateTempoMapHash(chart.tempoMap),
	readBTrack: readBTrack20260801,
}

function calculateSongBundleIdentity(request: SongBundleIdentityRequest): SongBundleIdentityOutcome {
	const legacyParsed = parseFrozenLegacySource({ source: request.source, modifiers: request.legacyModifiers })
	if (legacyParsed.kind === 'rejected') return legacyParsed
	const canonicalParsed = parseCanonicalSource(request)
	if (canonicalParsed.kind === 'rejected') return canonicalParsed

	const legacySourceKeys = new Set(legacyParsed.chart[frozenLegacyChartToken].trackData
		.map(track => identityTrackKey(track.instrument, track.difficulty)))
	const legacyTracks: LegacyBundleTrackIdentity[] = []
	const legacyMembers: LegacySongHashMember[] = []
	for (const instrument of canonicalSongHashInstrumentOrder) {
		for (const difficulty of legacySongHashDifficultyOrder) {
			if (!legacySourceKeys.has(identityTrackKey(instrument, difficulty))) continue
			const identity = calculateFrozenLegacyTrackIdentity({ chart: legacyParsed.chart, instrument, difficulty })
			const duration = calculateParsedTrackDuration({
				chart: legacyParsed.chart[frozenLegacyChartToken],
				instrument,
				difficulty,
			})
			legacyTracks.push({ instrument, difficulty, duration, identity })
			if (instrument !== 'keysghl') legacyMembers.push({ instrument, difficulty, digest: identity.digest })
		}
	}

	const canonical = calculateCanonicalSongBundle({ chart: canonicalParsed.chart, metadata: request.canonicalMetadata })

	return {
		kind: 'accepted',
		frozenLegacy6142: {
			tracks: legacyTracks,
			song: request.legacyDurationMs === undefined
				? { kind: 'unavailable', reason: 'historicalDurationUnavailable' }
				: {
					kind: 'available',
					identity: identifyLegacySong({
						metadata: request.legacyMetadata,
						durationMs: request.legacyDurationMs,
						members: legacyMembers,
					}),
				},
		},
		canonical20260801: { ...canonical, notices: canonicalParsed.notices },
	}
}

export const songBundle20251010: SongBundle20251010Api = {
	calculate: calculateSongBundleIdentity,
}
