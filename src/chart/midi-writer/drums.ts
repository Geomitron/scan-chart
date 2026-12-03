/**
 * PART DRUMS emission for the `.mid` writer.
 */
import type { MidiEvent } from '@geomitron/midi-file'

import { type DrumType, drumTypes } from '../../types'
import type { NoteType } from '../types'
import { noteFlags, noteTypes } from '../types'
import { isHeldIntoTomMarker } from '../midi-file-parser'
import { drumsDiffStarts } from '../midi-note-numbers'
import type { ParsedChart } from '../parse-chart-and-ini'
import { chartMixTextEvents, drumMixText, isChartMixText } from '../disco-flip'
import { drumMixEvents, wrapEventBrackets } from '../writer-shared'
import {
	addNoteOnOff,
	addFlexLanes,
	addNoteOnOffWithChannel,
	addVerbatimEvents,
	addVersusPhrases,
	finalizeMidiTrack,
	instrumentSections,
	laneVelocities,
	metaTextEvent,
	type MidiWriteOptions,
	noteOffEvent,
	noteOnEvent,
	stretchUnsustainedNotes,
	trackNameEvent,
} from './shared'
import type { AbsoluteEvent, ParsedTrack } from './shared'


// ---------------------------------------------------------------------------
// Drum track emission
// ---------------------------------------------------------------------------

/** NoteType → offset from difficulty base for drum notes (4-lane / 4-lane-pro). */
const drumNoteTypeToOffset: Partial<Record<NoteType, number>> = {
	[noteTypes.kick]: 0,
	[noteTypes.redDrum]: 1,
	[noteTypes.yellowDrum]: 2,
	[noteTypes.blueDrum]: 3,
	[noteTypes.greenDrum]: 4,
}

/**
 * NoteType → offset for 5-lane drum notes. `greenDrum` is the 5th lane
 * (MIDI 101) and `orangeDrum` (the 4th lane) is represented as greenDrum +
 * cymbal flag — the writer remaps to offset 4 at emission time for those.
 */
const drumNoteTypeToOffsetFiveLane: Partial<Record<NoteType, number>> = {
	[noteTypes.kick]: 0,
	[noteTypes.redDrum]: 1,
	[noteTypes.yellowDrum]: 2,
	[noteTypes.blueDrum]: 3,
	[noteTypes.greenDrum]: 5,
}

/** NoteType → tom-marker MIDI note number. Only yellow/blue/green have markers. */
const drumTomMarkerNote: Partial<Record<NoteType, number>> = {
	[noteTypes.yellowDrum]: 110,
	[noteTypes.blueDrum]: 111,
	[noteTypes.greenDrum]: 112,
}

/**
 * Build a PART DRUMS track from one or more parsed drum tracks (one entry per
 * difficulty). All difficulties emit into the same MIDI track.
 */
export function buildDrumTrack(
	trackDataEntries: ParsedTrack[],
	chart: ParsedChart,
	trackName: string,
	options: MidiWriteOptions = {},
): MidiEvent[] {
	const events: AbsoluteEvent[] = []

	events.push({
		tick: 0,
		event: trackNameEvent(trackName),
	})

	let hasAccentsOrGhosts = false
	const allStarPower: { tick: number; length: number }[][] = []
	const allSolo: { tick: number; length: number }[][] = []
	const allActivation: { tick: number; length: number }[][] = []
	const emittedTomMarker = new Set<string>()

	// In fourLanePro, a green-drum that has BOTH tom and cymbal flags at the
	// same tick across difficulties would get forced to tom by a global
	// greenTomMarker. Detect those ticks up-front so emitDrumNotes can fall
	// back to MIDI 101 (offset 5) for the tom note instead of emitting a
	// conflicting marker.
	const conflictedGreenTomTicks = new Set<number>()
	{
		const greenTickFlags = new Map<number, { tom: boolean; cymbal: boolean }>()
		for (const td of trackDataEntries) {
			for (const group of td.noteEventGroups) {
				for (const n of group) {
					if (n.type !== noteTypes.greenDrum) continue
					const isTom = (n.flags & noteFlags.tom) !== 0
					const isCym = (n.flags & noteFlags.cymbal) !== 0
					if (!isTom && !isCym) continue
					const cur = greenTickFlags.get(n.tick) ?? { tom: false, cymbal: false }
					if (isTom) cur.tom = true
					if (isCym) cur.cymbal = true
					greenTickFlags.set(n.tick, cur)
				}
			}
		}
		for (const [tick, f] of greenTickFlags) {
			if (f.tom && f.cymbal) conflictedGreenTomTicks.add(tick)
		}
	}

	const noteContext: DrumNoteContext = {
		chart, emittedTomMarker, flamVelocityByTick: flamMarkerVelocities(trackDataEntries, drumOffsetTable(chart.drumType)), conflictedGreenTomTicks, cymbals: [],
	}

	for (const td of trackDataEntries) {
		if (emitDrumNotes(events, td, noteContext)) hasAccentsOrGhosts = true

		// Collect instrument-wide sections (dedup after loop).
		allStarPower.push(td.starPowerSections)
		allSolo.push(td.soloSections)
		allActivation.push(td.drumFreestyleSections)

		// Per-track extras — emit once from the first difficulty (scan-chart
		// populates textEvents / versusPhrases / animations / unrecognizedMidiEvents
		// identically across all 4 difficulties; writing them 4× would duplicate).
		if (td === trackDataEntries[0]) {
			const sourceIsMidi = chart.format === 'mid'
			for (const te of td.textEvents) {
				// A `.chart` file's mix events are written below, from every difficulty's section.
				if (!sourceIsMidi && isChartMixText(te.text)) continue
				const text = sourceIsMidi ? te.text : wrapEventBrackets(te.text)
				events.push({
					tick: te.tick,
					event: metaTextEvent(text),
				})
			}
			addVersusPhrases(events, td.versusPhrases)
			addVerbatimEvents(events, td.unrecognizedMidiEvents)
		}
	}

	// A `.chart` file holds mix events in each difficulty's section, and the drums track holds them once.
	if (chart.format === 'chart') {
		for (const te of chartMixTextEvents(trackDataEntries).kept) events.push({ tick: te.tick, event: metaTextEvent(te.text) })
	}

	// Instrument-wide sections. Preserve velocity/channel from source if the
	// parser attached them (MIDI-parsed sections carry raw MIDI properties).
	const soloNote = 103
	for (const sp of instrumentSections(trackDataEntries, allStarPower, options)) {
		const vel = (sp as { velocity?: number }).velocity ?? 100
		const ch = (sp as { channel?: number }).channel ?? 0
		addNoteOnOffWithChannel(events, sp.tick, sp.length, 116, vel, ch, options.zeroLengthPhrases)
	}
	for (const solo of instrumentSections(trackDataEntries, allSolo, options)) {
		const vel = (solo as { velocity?: number }).velocity ?? 100
		const ch = (solo as { channel?: number }).channel ?? 0
		addNoteOnOffWithChannel(events, solo.tick, solo.length, soloNote, vel, ch, options.zeroLengthPhrases)
	}
	for (const fs of instrumentSections(trackDataEntries, allActivation, options)) {
		const vel = (fs as { velocity?: number }).velocity ?? 100
		const ch = (fs as { channel?: number }).channel ?? 0
		addNoteOnOffWithChannel(events, fs.tick, fs.length, 120, vel, ch, options.zeroLengthPhrases)
	}

	addFlexLanes(events, trackDataEntries)

	if (hasAccentsOrGhosts) {
		events.push({
			tick: 0,
			event: metaTextEvent('ENABLE_CHART_DYNAMICS'),
		})
	}

	// fourLanePro sentinel tom marker: if drumType=1 but no tom markers were
	// emitted (e.g. all yellow/blue defaulted to cymbal and green-toms used
	// the offset-5 encoding), scan-chart's drumType detection falls through
	// to fourLane. Emit a greenTomMarker at a tick where it attaches only to
	// non-affected notes (kick, red, or fiveGreenDrum — which are always tom),
	// or else a marker of a color no note at its tick is a cymbal of.
	if (chart.drumType === drumTypes.fourLanePro && emittedTomMarker.size === 0) {
		let markerTick: number | null = null
		// Prefer a green-tom tick.
		for (const td of trackDataEntries) {
			for (const g of td.noteEventGroups) {
				for (const n of g) {
					if (n.type === noteTypes.greenDrum && (n.flags & noteFlags.tom)) {
						if (conflictedGreenTomTicks.has(n.tick)) continue
						if (markerTick === null || n.tick < markerTick) markerTick = n.tick
					}
				}
			}
		}
		if (markerTick === null) {
			// Fall back: pick a tick with only kick/red (no yellow/blue/green drum)
			// across ALL difficulties — tom markers apply to the whole track.
			const unsafeTicks = new Set<number>()
			for (const td of trackDataEntries) {
				for (const g of td.noteEventGroups) {
					if (g.some(n =>
						n.type === noteTypes.yellowDrum ||
						n.type === noteTypes.blueDrum ||
						n.type === noteTypes.greenDrum,
					)) unsafeTicks.add(g[0].tick)
				}
			}
			for (const td of trackDataEntries) {
				for (const g of td.noteEventGroups) {
					if (unsafeTicks.has(g[0].tick)) continue
					const hasKickOrRed = g.some(n => n.type === noteTypes.kick || n.type === noteTypes.redDrum)
					if (hasKickOrRed && (markerTick === null || g[0].tick < markerTick)) {
						markerTick = g[0].tick
					}
				}
			}
		}
		let markerNote = 112
		if (markerTick === null) {
			// Last: a marker of a color none of the tick's notes on any difficulty is a cymbal of, which turns no note
			// into a tom, at the first tick with a note.
			const cymbalColors = new Map<number, Set<NoteType>>()
			for (const td of trackDataEntries) {
				for (const g of td.noteEventGroups) {
					const colors = cymbalColors.get(g[0].tick) ?? new Set<NoteType>()
					cymbalColors.set(g[0].tick, colors)
					for (const n of g) if (n.flags & noteFlags.cymbal) colors.add(n.type)
				}
			}
			for (const [tick, colors] of [...cymbalColors].sort(([a], [b]) => a - b)) {
				const color = ([noteTypes.greenDrum, noteTypes.blueDrum, noteTypes.yellowDrum] as const).find(type => !colors.has(type))
				if (color !== undefined) {
					markerTick = tick
					markerNote = drumTomMarkerNote[color]!
					break
				}
			}
		}
		if (markerTick !== null) addNoteOnOff(events, markerTick, 1, markerNote, 100)
	}

	if (options.sustainCutoff !== undefined) stretchUnsustainedNotes(events, options.sustainCutoff)
	endCymbalsBeforeTomMarkers(events, noteContext.cymbals)
	return finalizeMidiTrack(events)
}

/**
 * Ends each cymbal note at the start of a tom marker of its color that a scanner would otherwise give it, as a note held
 * into the marker's start (see `midiTomMarkerLookbackTicks`), so that it stays a cymbal. The markers are every tom
 * marker in `events`, those written for toms and those kept as written.
 */
function endCymbalsBeforeTomMarkers(events: readonly AbsoluteEvent[], cymbals: DrumNoteContext['cymbals']): void {
	if (cymbals.length === 0) return
	const markerTicks = new Map<number, number[]>()
	for (const { tick, event } of events) {
		if (event.type !== 'noteOn' || event.velocity === 0 || !tomMarkerNotes.has(event.noteNumber)) continue
		const ticks = markerTicks.get(event.noteNumber)
		if (ticks === undefined) markerTicks.set(event.noteNumber, [tick])
		else ticks.push(tick)
	}
	for (const { marker, on } of cymbals) {
		const off = on.pairOff!
		for (const markerTick of markerTicks.get(marker) ?? []) {
			if (!isHeldIntoTomMarker(on.tick, off.tick - on.tick, markerTick)) continue
			off.tick = markerTick
			// Once the note-off is on a later tick, it sorts like any other.
			delete off.seq
		}
	}
}

const tomMarkerNotes: ReadonlySet<number> = new Set(Object.values(drumTomMarkerNote))

/** What `emitDrumNotes` reads besides the track, the same for each of an instrument's difficulties. */
interface DrumNoteContext {
	readonly chart: ParsedChart
	/** The tom markers written so far, as `tick:length:note`, which each difficulty adds to. */
	readonly emittedTomMarker: Set<string>
	/** The velocity of each flam marker still to write, by tick; the first difficulty with a flam at the tick writes it. */
	readonly flamVelocityByTick: Map<number, number>
	/** The ticks where one difficulty has a green tom and another a green cymbal. */
	readonly conflictedGreenTomTicks: ReadonlySet<number>
	/** The cymbal notes written in a pro chart, each with the tom marker of its color and its note-on. */
	readonly cymbals: { readonly marker: number; readonly on: AbsoluteEvent }[]
}

/** Adds a drum difficulty's notes, markers and mix events. Returns whether it wrote an accent or a ghost. */
function emitDrumNotes(events: AbsoluteEvent[], td: ParsedTrack, context: DrumNoteContext): boolean {
	const { chart, emittedTomMarker, flamVelocityByTick, conflictedGreenTomTicks } = context
	let hasAccentsOrGhosts = false
	const base = drumsDiffStarts[td.difficulty]
	for (const event of drumMixEvents(td)) {
		events.push({ tick: event.tick, event: metaTextEvent(drumMixText(td.difficulty, event)) })
	}

	const drumType = chart.drumType
	const isFiveLaneTrack = drumType === drumTypes.fiveLane
	const isFourLanePro = drumType === drumTypes.fourLanePro
	const offsetTable = drumOffsetTable(drumType)

	for (const group of td.noteEventGroups) {
		// Ensure regular kicks emit BEFORE double kicks at the same tick — YARG's
		// MoonNote insertion dedupes by (tick, rawNote), so if both a regular kick
		// and a 2x-kick pedal exist at the same tick, whichever is inserted second
		// is dropped. Emitting the regular kick first keeps Expert playable when
		// the non-Expert+ pass filters out the 2x kicks.
		const orderedGroup = group.slice().sort((a, b) => {
			const aIsDK = a.type === noteTypes.kick && (a.flags & noteFlags.doubleKick) ? 1 : 0
			const bIsDK = b.type === noteTypes.kick && (b.flags & noteFlags.doubleKick) ? 1 : 0
			return aIsDK - bIsDK
		})

		for (const note of orderedGroup) {
			let offset = offsetTable[note.type]
			if (offset === undefined) continue

			// Velocity encoding for accent/ghost.
			let velocity = 100
			if (note.flags & noteFlags.accent) {
				velocity = 127
				hasAccentsOrGhosts = true
			} else if (note.flags & noteFlags.ghost) {
				velocity = 1
				hasAccentsOrGhosts = true
			}

			const emitLength = note.length

			// fourLanePro green-tom conflict handling: if another difficulty at
			// the same tick has greenDrum+cymbal, emitting a global tom marker
			// would flip that cymbal note to tom. Fall back to offset 5 (MIDI
			// 101 = fiveGreenDrum, always tom) instead.
			const isGreenDrumTom = note.type === noteTypes.greenDrum && (note.flags & noteFlags.tom) !== 0
			const useOffset5Fallback = isFourLanePro && isGreenDrumTom && conflictedGreenTomTicks.has(note.tick)
			if (useOffset5Fallback) offset = 5

			// 5-lane green-drum+cymbal → emit at offset 4 (MIDI 100, orange pad).
			if (isFiveLaneTrack && note.type === noteTypes.greenDrum && (note.flags & noteFlags.cymbal)) {
				offset = 4
			}
			// 5-lane detection requires at least one fiveGreenDrum (MIDI 101).
			// Blue at the same tick as green+cymbal gets emitted as MIDI 101 to
			// restore the MIDI 100 + 101 pair the parser collapsed into blue.
			if (
				isFiveLaneTrack &&
				note.type === noteTypes.blueDrum &&
				group.some(n => n.type === noteTypes.greenDrum && (n.flags & noteFlags.cymbal))
			) {
				offset = 5
			}

			const isDoubleKick = note.type === noteTypes.kick && (note.flags & noteFlags.doubleKick)
			if (isDoubleKick) {
				addNoteOnOff(events, note.tick, emitLength, base - 1, velocity, true, true)
			} else {
				addNoteOnOff(events, note.tick, emitLength, base + offset, velocity, true, true)
				const marker = drumTomMarkerNote[note.type]
				if (isFourLanePro && (note.flags & noteFlags.cymbal) && marker !== undefined) context.cymbals.push({ marker, on: events[events.length - 2] })
			}

			// Tom markers only emit in fourLanePro. Skip the offset-5 fallback
			// ticks (MIDI 101 already conveys tom for fiveGreenDrum).
			if ((note.flags & noteFlags.tom) && isFourLanePro && !useOffset5Fallback) {
				const tomNote = drumTomMarkerNote[note.type]
				if (tomNote !== undefined) {
					const key = `${note.tick}:1:${tomNote}`
					if (!emittedTomMarker.has(key)) {
						emittedTomMarker.add(key)
						addNoteOnOff(events, note.tick, 1, tomNote, 100)
					}
				}
			}
		}

		// One flam marker (MIDI 109) per tick, shared by the difficulties.
		const flamVelocity = hasWrittenFlam(group, offsetTable) ? flamVelocityByTick.get(group[0].tick) : undefined
		if (flamVelocity !== undefined) {
			flamVelocityByTick.delete(group[0].tick)
			addNoteOnOff(events, group[0].tick, 1, 109, flamVelocity)
		}
	}
	return hasAccentsOrGhosts
}

/** The offset from its difficulty's base note of each drum note type the writer writes for `drumType`. */
function drumOffsetTable(drumType: DrumType | null): Partial<Record<NoteType, number>> {
	return drumType === drumTypes.fiveLane ? drumNoteTypeToOffsetFiveLane : drumNoteTypeToOffset
}

/** Whether a note group has a flam the writer writes: one on a drum note it writes. */
function hasWrittenFlam(group: ParsedTrack['noteEventGroups'][number], offsetTable: Partial<Record<NoteType, number>>): boolean {
	return group.some(note => (note.flags & noteFlags.flam) !== 0 && offsetTable[note.type] !== undefined)
}

/**
 * The velocity of the flam marker at each tick with a flam: that of the easiest difficulty with one there, as for a lane,
 * so that the marker reaches each difficulty with a flam there. A harder difficulty with a note but no flam at the tick
 * gets one too, as a `.mid` file can't leave it out.
 */
function flamMarkerVelocities(tracks: readonly ParsedTrack[], offsetTable: Partial<Record<NoteType, number>>): Map<number, number> {
	const velocities = new Map<number, number>()
	for (const track of tracks) {
		const velocity = laneVelocities[track.difficulty]
		for (const group of track.noteEventGroups) {
			if (!hasWrittenFlam(group, offsetTable)) continue
			const tick = group[0].tick
			velocities.set(tick, Math.min(velocity, velocities.get(tick) ?? velocity))
		}
	}
	return velocities
}
