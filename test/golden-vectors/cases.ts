import { MidiData, writeMidi } from '@geomitron/midi-file'

import { CanonicalTrackSemantics, identifyCanonicalTrack } from 'src/chart/identity/btrack-20260801'
import { IniChartModifiers, noteFlags, noteTypes } from 'src/chart/types'
import { defaultMetadata } from 'src/ini/metadata'
import { Difficulty, Instrument } from 'src/types'

/*
 * The authored cases of the next suite, v9: the canonical `canonical-20260801` profile only. Approved suites are
 * frozen in `suites/`; changing a case here changes only drafts generated from now on.
 */

export const resolvedModifiers = {
	song_length: defaultMetadata.song_length,
	hopo_frequency: defaultMetadata.hopo_frequency,
	eighthnote_hopo: defaultMetadata.eighthnote_hopo,
	multiplier_note: defaultMetadata.multiplier_note,
	sustain_cutoff_threshold: defaultMetadata.sustain_cutoff_threshold,
	chord_snap_threshold: defaultMetadata.chord_snap_threshold,
	five_lane_drums: defaultMetadata.five_lane_drums,
	pro_drums: defaultMetadata.pro_drums,
	diff_drums_real: defaultMetadata.diff_drums_real,
	pro_drums_set: false,
}

export interface AuthoredSourceCase {
	readonly id: string
	readonly purpose: string
	readonly format: 'chart' | 'mid'
	readonly bytes: Uint8Array
	readonly target: { readonly instrument: Instrument; readonly difficulty: Difficulty }
	/** The resolved chart modifiers; the defaults when omitted. */
	readonly modifiers?: IniChartModifiers
}

export interface AuthoredPhysicalCase {
	readonly id: string
	readonly purpose: string
	readonly expected: 'accepted' | 'rejected'
	readonly bytes: Uint8Array
}

/** A song folder: its notes file or files and an optional song.ini, by file name. */
export interface AuthoredSongCase {
	readonly id: string
	readonly purpose: string
	readonly files: readonly { readonly name: string; readonly bytes: Uint8Array }[]
}

function chart(sections: Record<string, readonly string[]>): Uint8Array {
	const lines: string[] = []
	for (const [name, values] of Object.entries(sections)) {
		lines.push(`[${name}]`, '{', ...values.map(value => `  ${value}`), '}')
	}
	return new TextEncoder().encode(`${lines.join('\r\n')}\r\n`)
}

type MidiEvent = MidiData['tracks'][number][number]

/** A track whose tick-0 track names are `names`, in order, then `events` sorted by tick and then by listed order. */
function midiTrack(names: string | readonly string[], events: readonly { tick: number; event: MidiEvent }[]): MidiData['tracks'][number] {
	const ordered = events.map((entry, sourceOrder) => ({ ...entry, sourceOrder }))
		.sort((left, right) => left.tick - right.tick || left.sourceOrder - right.sourceOrder)
	const result: MidiData['tracks'][number] = (typeof names === 'string' ? [names] : names)
		.map((text): MidiEvent => ({ deltaTime: 0, type: 'trackName', text }))
	let previousTick = 0
	for (const entry of ordered) {
		const event: MidiEvent = { ...entry.event }
		event.deltaTime = entry.tick - previousTick
		result.push(event)
		previousTick = entry.tick
	}
	result.push({ deltaTime: 0, type: 'endOfTrack' })
	return result
}

function modifierBoundaryMidi(): Uint8Array {
	const conductor: MidiData['tracks'][number] = [
		{ deltaTime: 0, type: 'trackName', text: '' },
		{ deltaTime: 0, type: 'setTempo', microsecondsPerBeat: 500001 },
		{ deltaTime: 0, type: 'timeSignature', numerator: 4, denominator: 4, metronome: 24, thirtyseconds: 8 },
		{ deltaTime: 0, type: 'endOfTrack' },
	]
	const guitarEvents: { tick: number; event: MidiEvent }[] = [
		{ tick: 100, event: { deltaTime: 0, type: 'sysEx', data: [0x50, 0x53, 0, 0, 3, 1, 1, 0xf7] } },
		{ tick: 200, event: { deltaTime: 0, type: 'sysEx', data: [0x50, 0x53, 0, 0, 3, 1, 0, 0xf7] } },
		{ tick: 400, event: { deltaTime: 0, type: 'sysEx', data: [0x50, 0x53, 0, 0, 0xff, 4, 1, 0xf7] } },
		{ tick: 500, event: { deltaTime: 0, type: 'sysEx', data: [0x50, 0x53, 0, 0, 0xff, 4, 0, 0xf7] } },
		{ tick: 700, event: { deltaTime: 0, type: 'noteOn', channel: 0, noteNumber: 101, velocity: 100 } },
		{ tick: 800, event: { deltaTime: 0, type: 'noteOff', channel: 0, noteNumber: 101, velocity: 0 } },
		{ tick: 1000, event: { deltaTime: 0, type: 'noteOn', channel: 0, noteNumber: 102, velocity: 100 } },
		{ tick: 1100, event: { deltaTime: 0, type: 'noteOff', channel: 0, noteNumber: 102, velocity: 0 } },
		{ tick: 400, event: { deltaTime: 0, type: 'text', text: '[ld_range_shift 3 1 5]' } },
		{ tick: 400, event: { deltaTime: 0, type: 'text', text: '[ld_range_shift 3 3 3]' } },
		{ tick: 600, event: { deltaTime: 0, type: 'text', text: '[ld_range_shift 3 3 3]' } },
		{ tick: 650, event: { deltaTime: 0, type: 'text', text: '[ld_range_shift 3 3 0]' } },
	]
	for (const rangeStart of [100, 400, 700, 1000]) {
		for (const [index, tick] of [rangeStart, rangeStart + 50, rangeStart + 100, rangeStart + 150].entries()) {
			const noteNumber = rangeStart === 1000 && index % 2 === 1 ? 97 : 96
			guitarEvents.push(
				{ tick, event: { deltaTime: 0, type: 'noteOn', channel: 0, noteNumber, velocity: 100 } },
				{ tick: tick + 1, event: { deltaTime: 0, type: 'noteOff', channel: 0, noteNumber, velocity: 0 } },
			)
		}
	}
	for (const tick of [400, 450, 500, 550]) {
		guitarEvents.push(
			{ tick, event: { deltaTime: 0, type: 'noteOn', channel: 0, noteNumber: 60, velocity: 100 } },
			{ tick: tick + 1, event: { deltaTime: 0, type: 'noteOff', channel: 0, noteNumber: 60, velocity: 0 } },
		)
	}
	return new Uint8Array(writeMidi({
		header: { format: 1, numTracks: 3, ticksPerBeat: 480 },
		tracks: [conductor, midiTrack('EVENTS', []), midiTrack('PART GUITAR', guitarEvents)],
	}))
}

function rangeShiftChart(): Uint8Array {
	return chart({
		Song: ['Resolution = 192'],
		SyncTrack: ['0 = B 120001', '0 = B 130000', '0 = B 120001', '0 = TS 3', '0 = TS 4'],
		Events: [],
		EasySingle: ['0 = N 0 0', '100 = E "ld_range_shift 0 1"'],
		MediumDoubleBass: ['0 = N 0 0', '100 = E "ld_range_shift 1 2"'],
		HardDoubleRhythm: ['0 = N 0 0', '100 = E "ld_range_shift 2 1"'],
		ExpertDoubleGuitar: ['0 = N 0 0', '100 = E "ld_range_shift 3 1 5"'],
		ExpertKeyboard: [
			'0 = N 0 0',
			'50 = E "ld_range_shift"',
			'60 = E "ld_range_shift 9 1 3"',
			'70 = E "ld_range_shift 2 1 3"',
			'100 = E "ld_range_shift 3 1 5"',
			'100 = E "ld_range_shift 3 3 3"',
			'200 = E "ld_range_shift 3 3 3"',
			'250 = E "ld_range_shift 3 3 0"',
		],
		ExpertDrums: ['0 = N 1 0', '100 = E "ld_range_shift 3 1 5"'],
	})
}

function storedRangeBoundaryChart(): Uint8Array {
	return chart({
		Song: ['Resolution = 192'],
		SyncTrack: ['0 = B 120000', '0 = TS 4'],
		Events: [],
		ExpertDrums: [
			'0 = S 2 100', '100 = N 1 0',
			'200 = S 2 100', '299 = N 1 0',
			'400 = E "solo"', '500 = E "soloend"', '501 = N 1 0',
			'600 = E "solo"', '700 = E "soloend"', '700 = N 1 0',
			'800 = S 65 100', '900 = N 1 0',
			'1000 = S 66 100', '1101 = N 1 0',
			'1200 = S 64 100', '1300 = N 1 0',
			'1400 = S 64 100', '1501 = N 1 0',
		],
	})
}

export const sourceCases: readonly AuthoredSourceCase[] = [
	{
		id: 'source-chart-minimal-unaffected',
		purpose: 'Minimal source with no range shifts or modifier-boundary differences.',
		format: 'chart',
		bytes: chart({
			Song: ['Resolution = 192'],
			SyncTrack: ['0 = B 120000', '0 = TS 4'],
			Events: [],
			ExpertSingle: ['0 = N 0 0'],
		}),
		target: { instrument: 'guitar', difficulty: 'expert' },
	},
	{
		id: 'source-chart-range-shifts-tempo',
		purpose: 'Chart-form range shifts, defaults, same-tick precedence, redundant markers, diagnostics, and exact milli-BPM conversion.',
		format: 'chart',
		bytes: rangeShiftChart(),
		target: { instrument: 'keys', difficulty: 'expert' },
	},
	{
		id: 'source-chart-range-shifts-guitar',
		purpose: 'Chart-form range shifts on the applicable five-fret Guitar track.',
		format: 'chart',
		bytes: rangeShiftChart(),
		target: { instrument: 'guitar', difficulty: 'easy' },
	},
	{
		id: 'source-chart-range-shifts-bass',
		purpose: 'Chart-form range shifts on the applicable five-fret Bass track.',
		format: 'chart',
		bytes: rangeShiftChart(),
		target: { instrument: 'bass', difficulty: 'medium' },
	},
	{
		id: 'source-chart-range-shifts-rhythm',
		purpose: 'Chart-form range shifts on the applicable five-fret Rhythm track.',
		format: 'chart',
		bytes: rangeShiftChart(),
		target: { instrument: 'rhythm', difficulty: 'hard' },
	},
	{
		id: 'source-chart-range-shifts-guitar-coop',
		purpose: 'Chart-form range shifts on the applicable five-fret Guitar Co-op track.',
		format: 'chart',
		bytes: rangeShiftChart(),
		target: { instrument: 'guitarcoop', difficulty: 'expert' },
	},
	{
		id: 'source-midi-modifier-boundaries',
		purpose: 'Per-difficulty open, all-difficulty tap, forced-HOPO, and forced-strum boundaries plus range shifts and exact tempo conversion.',
		format: 'mid',
		bytes: modifierBoundaryMidi(),
		target: { instrument: 'guitar', difficulty: 'expert' },
	},
	{
		id: 'source-midi-all-difficulty-tap-boundary',
		purpose: 'All-difficulty tap applies to a second charted difficulty and ends before the note on its end tick.',
		format: 'mid',
		bytes: modifierBoundaryMidi(),
		target: { instrument: 'guitar', difficulty: 'easy' },
	},
	{
		id: 'source-chart-duplicate-overlap-sorted',
		purpose: 'Duplicate pruning and overlap correction for phrases and notes, with every line in tick order.',
		format: 'chart',
		bytes: chart({
			Song: ['Resolution = 192'],
			SyncTrack: ['0 = B 120000', '0 = TS 4'],
			Events: [],
			ExpertSingle: [
				'0 = N 0 200',
				'0 = N 0 100',
				'0 = S 2 250',
				'0 = S 2 200',
				'100 = N 0 200',
				'100 = S 2 200',
			],
		}),
		target: { instrument: 'guitar', difficulty: 'expert' },
	},
	{
		id: 'source-chart-stored-range-boundaries',
		purpose: 'Star-power and solo exclusive ends plus flex-lane and freestyle inclusive ends.',
		format: 'chart',
		bytes: storedRangeBoundaryChart(),
		target: { instrument: 'drums', difficulty: 'expert' },
	},
	...quotedEventCases(),
	...flexLaneCases(),
	...chartDynamicsCases(),
	...drumMarkerCases(),
	...chartFlamCases(),
	...midiFlamVelocityCases(),
	...kickPairCases(),
	...defaultChordSnapCases(),
	...tomMarkerLookbackCases(),
	...diffDrumsRealCases(),
	...greenPairCases(),
	...discoCases(),
	...syncTrackAndInstrumentCases(),
	...tapEndCases(),
	...mixSpellingCases(),
	...mixOtherFlagCases(),
	...lyricDrumsEventCases(),
	...enhancedOpensLetterCaseCases(),
	...byteOrderMarkCases(),
	...trackCountCases(),
	...eventsAfterEndCases(),
	...sysExLengthCases(),
]

function note(tick: number, noteNumber: number, length: number, velocity = 100): { tick: number; event: MidiEvent }[] {
	return [
		{ tick, event: { deltaTime: 0, type: 'noteOn', channel: 0, noteNumber, velocity } },
		{ tick: tick + length, event: { deltaTime: 0, type: 'noteOff', channel: 0, noteNumber, velocity: 0 } },
	]
}

/** A text event (`FF 01`), or a lyric event (`FF 05`). */
function textEvent(tick: number, text: string, type: 'text' | 'lyrics' = 'text'): { tick: number; event: MidiEvent } {
	return { tick, event: { deltaTime: 0, type, text } }
}

/** A format-1 MIDI file whose track 0 is `conductor`: by default 120 BPM and 4/4 at tick 0. */
function midi(tracks: readonly MidiData['tracks'][number][], ticksPerBeat = 480, conductor?: MidiData['tracks'][number]): Uint8Array {
	const tempoTrack: MidiData['tracks'][number] = conductor ?? [
		{ deltaTime: 0, type: 'trackName', text: '' },
		{ deltaTime: 0, type: 'setTempo', microsecondsPerBeat: 500000 },
		{ deltaTime: 0, type: 'timeSignature', numerator: 4, denominator: 4, metronome: 24, thirtyseconds: 8 },
		{ deltaTime: 0, type: 'endOfTrack' },
	]
	return new Uint8Array(writeMidi({
		header: { format: 1, numTracks: tracks.length + 1, ticksPerBeat },
		tracks: [tempoTrack, ...tracks],
	}))
}

/** C6: a quoted `.chart` track event reads the same as the unquoted one, so each pair has one TrackHash. */
function quotedEventCases(): AuthoredSourceCase[] {
	const guitar = (expertQuoted: boolean, code: number) => {
		const event = (text: string) => expertQuoted ? `E "${text}"` : `E ${text}`
		return [
			'0 = N 0 0',
			`96 = ${event(`ld_range_shift ${code} 2 4`)}`,
			`192 = ${event('solo')}`,
			'192 = N 1 0',
			'384 = N 2 0',
			`576 = ${event('soloend')}`,
			'576 = N 3 0',
			'768 = N 4 0',
		]
	}
	const drums = (quoted: boolean, code: number) => {
		const event = (text: string) => quoted ? `E "${text}"` : `E ${text}`
		return [
			'0 = N 1 0', '0 = N 2 0',
			`192 = ${event(`[mix ${code} drums0d]`)}`, '192 = N 1 0', '192 = N 2 0',
			'384 = N 1 0', '384 = N 2 0',
			`576 = ${event(`[mix ${code} drums0]`)}`, '576 = N 1 0', '576 = N 2 0',
		]
	}
	const bytes = chart({
		Song: ['Resolution = 192'],
		SyncTrack: ['0 = B 120000', '0 = TS 4'],
		Events: [],
		ExpertSingle: guitar(true, 3),
		HardSingle: guitar(false, 2),
		ExpertDrums: drums(true, 3),
		HardDrums: drums(false, 2),
	})
	return [
		{
			id: 'source-chart-quoted-solo-and-range-shift',
			purpose: 'Quoted E "solo", E "soloend" and E "ld_range_shift 3 2 4" read like their unquoted forms; same TrackHash as source-chart-unquoted-solo-and-range-shift.',
			format: 'chart',
			bytes,
			target: { instrument: 'guitar', difficulty: 'expert' },
		},
		{
			id: 'source-chart-unquoted-solo-and-range-shift',
			purpose: 'Unquoted E solo, E soloend and E ld_range_shift 2 2 4, the control for the quoted forms.',
			format: 'chart',
			bytes,
			target: { instrument: 'guitar', difficulty: 'hard' },
		},
		{
			id: 'source-chart-quoted-mix-events',
			purpose: 'Quoted E "[mix 3 drums0d]" and E "[mix 3 drums0]" read like their unquoted forms; same TrackHash as source-chart-unquoted-mix-events.',
			format: 'chart',
			bytes,
			target: { instrument: 'drums', difficulty: 'expert' },
		},
		{
			id: 'source-chart-unquoted-mix-events',
			purpose: 'Unquoted E [mix 2 drums0d] and E [mix 2 drums0], the control for the quoted forms.',
			format: 'chart',
			bytes,
			target: { instrument: 'drums', difficulty: 'hard' },
		},
	]
}

/** C7: flex lanes keep overlaps, keep the longest same-tick duplicate of a type, and order single before double. */
function flexLaneCases(): AuthoredSourceCase[] {
	return [{
		id: 'source-chart-flex-lane-overlaps',
		purpose: 'Overlapping single-roll lanes both remain; same-tick duplicates of one type keep the longest; a single and a double lane on one tick are ordered single first; a lane without notes is dropped.',
		format: 'chart',
		bytes: chart({
			Song: ['Resolution = 192'],
			SyncTrack: ['0 = B 120000', '0 = TS 4'],
			Events: [],
			ExpertDrums: [
				'0 = N 1 0', '0 = S 65 768',
				'192 = N 1 0',
				'384 = N 1 0', '384 = S 65 768',
				'576 = N 1 0',
				'768 = N 1 0',
				'1152 = N 1 0',
				'1536 = S 65 96', '1536 = S 66 192', '1536 = S 65 192', '1536 = N 2 0',
				'1920 = S 65 96',
				'2304 = N 1 0',
			],
		}),
		target: { instrument: 'drums', difficulty: 'expert' },
	}]
}

/** Yellow Expert (98) and Hard (86) notes, with `[ENABLE_CHART_DYNAMICS]` at `eventTick`, before or after a same-tick note. */
function dynamicsMidi(eventTick: number, eventBeforeNotes: boolean): Uint8Array {
	const events: { tick: number; event: MidiEvent }[] = []
	for (const [tick, velocity] of [[0, 127], [480, 1], [1920, 127], [2400, 1]]) {
		if (tick === eventTick && eventBeforeNotes) events.push(textEvent(tick, '[ENABLE_CHART_DYNAMICS]'))
		events.push(...note(tick, 98, 60, velocity), ...note(tick, 86, 60, velocity))
		if (tick === eventTick && !eventBeforeNotes) events.push(textEvent(tick, '[ENABLE_CHART_DYNAMICS]'))
	}
	if (![0, 480, 1920, 2400].includes(eventTick)) events.push(textEvent(eventTick, '[ENABLE_CHART_DYNAMICS]'))
	return midi([midiTrack('PART DRUMS', events)])
}

/**
 * Expert green notes at 0 and 480 under a tap from 0 to 480 (tap SysEx events or note 104), with the tap's end event
 * listed before or after the note-on on its tick.
 */
function tapEndMidi(form: 'sysEx' | 'note104', endBeforeNote: boolean): Uint8Array {
	const tapEvent = (on: boolean): MidiEvent =>
		form === 'sysEx' ? { deltaTime: 0, type: 'sysEx', data: [0x50, 0x53, 0, 0, 3, 4, on ? 1 : 0, 0xf7] }
		: on ? { deltaTime: 0, type: 'noteOn', channel: 0, noteNumber: 104, velocity: 100 }
		: { deltaTime: 0, type: 'noteOff', channel: 0, noteNumber: 104, velocity: 0 }
	const end = { tick: 480, event: tapEvent(false) }
	return midi([midiTrack('PART GUITAR', [
		{ tick: 0, event: tapEvent(true) },
		...note(0, 96, 60),
		...endBeforeNote ? [end, ...note(480, 96, 60)] : [...note(480, 96, 60), end],
	])])
}

/** C22: a tap covers no note on its end tick, whichever form it has and whichever event comes first there. */
function tapEndCases(): AuthoredSourceCase[] {
	return ([['sysex', 'sysEx', 'Tap SysEx events'], ['note-104', 'note104', 'Note 104']] as const).flatMap(([idForm, form, name]) =>
		([['before', true], ['after', false]] as const).map(([order, endBeforeNote]) => ({
			id: `source-midi-tap-${idForm}-end-${order}-note`,
			purpose: `${name}: a tap whose end event is listed ${order} the note-on on its end tick leaves that note untapped.`,
			format: 'mid' as const,
			bytes: tapEndMidi(form, endBeforeNote),
			target: { instrument: 'guitar', difficulty: 'expert' } as const,
		})))
}

/** C8: `[ENABLE_CHART_DYNAMICS]` applies from its event onward on every difficulty; `.chart` dynamics need no event. */
function chartDynamicsCases(): AuthoredSourceCase[] {
	const late = dynamicsMidi(1440, true)
	return [
		{
			id: 'source-midi-late-chart-dynamics-expert',
			purpose: 'A late [ENABLE_CHART_DYNAMICS] makes velocity 127 and 1 accents and ghosts only on Expert notes after the event.',
			format: 'mid',
			bytes: late,
			target: { instrument: 'drums', difficulty: 'expert' },
		},
		{
			id: 'source-midi-late-chart-dynamics-hard',
			purpose: 'The same late event applies to Hard from the event onward too, not to the whole difficulty.',
			format: 'mid',
			bytes: late,
			target: { instrument: 'drums', difficulty: 'hard' },
		},
		{
			id: 'source-midi-chart-dynamics-before-same-tick-note',
			purpose: '[ENABLE_CHART_DYNAMICS] listed before the note-ons of its own tick applies to those notes.',
			format: 'mid',
			bytes: dynamicsMidi(1920, true),
			target: { instrument: 'drums', difficulty: 'expert' },
		},
		{
			id: 'source-midi-chart-dynamics-after-same-tick-note',
			purpose: '[ENABLE_CHART_DYNAMICS] listed after the note-ons of its own tick applies only to later notes.',
			format: 'mid',
			bytes: dynamicsMidi(1920, false),
			target: { instrument: 'drums', difficulty: 'expert' },
		},
		{
			id: 'source-chart-dynamics-without-event',
			purpose: '.chart accent (N 35) and ghost (N 41) modifiers apply without any [ENABLE_CHART_DYNAMICS] event.',
			format: 'chart',
			bytes: chart({
				Song: ['Resolution = 480'],
				SyncTrack: ['0 = B 120000', '0 = TS 4'],
				Events: [],
				ExpertDrums: ['0 = N 2 0', '0 = N 35 0', '1920 = N 2 0', '1920 = N 41 0'],
			}),
			target: { instrument: 'drums', difficulty: 'expert' },
		},
		{
			id: 'source-midi-kick-dynamics-ignored',
			purpose: 'C17: kicks have no dynamics. After [ENABLE_CHART_DYNAMICS], velocity 127 and 1 on a kick or 2x kick add no flag, while the red and yellow pads still get an accent and a ghost.',
			format: 'mid',
			bytes: midi([midiTrack('PART DRUMS', [
				textEvent(0, '[ENABLE_CHART_DYNAMICS]'),
				...note(0, 96, 60, 127), ...note(480, 96, 60, 1), ...note(960, 95, 60, 127), ...note(1440, 95, 60, 1),
				...note(1920, 97, 60, 127), ...note(2400, 98, 60, 1),
			])]),
			target: { instrument: 'drums', difficulty: 'expert' },
		},
	]
}

/** C9: a MIDI tom marker makes the chart pro drums only if it covers a note, kicks included, with an exclusive end. */
function drumMarkerCases(): AuthoredSourceCase[] {
	const drums = (notes: readonly (readonly [number, number])[], marker: readonly [number, number]) => midi([midiTrack('PART DRUMS', [
		...notes.flatMap(([tick, noteNumber]) => note(tick, noteNumber, 60)),
		...note(marker[0], 110, marker[1] - marker[0]),
	])])
	return [
		{
			id: 'source-midi-tom-marker-covering-no-notes',
			purpose: 'A yellow tom marker whose range holds no note (a note sits on its exclusive end) leaves the chart four-lane, so every pad is a tom.',
			format: 'mid',
			bytes: drums([[0, 97], [480, 98], [960, 99], [1440, 100]], [1000, 1440]),
			target: { instrument: 'drums', difficulty: 'expert' },
		},
		{
			id: 'source-midi-tom-marker-covering-a-kick',
			purpose: 'A tom marker covering only a kick makes the chart pro drums, so the uncovered yellow notes are cymbals.',
			format: 'mid',
			bytes: drums([[0, 98], [480, 98], [960, 96]], [960, 1200]),
			target: { instrument: 'drums', difficulty: 'expert' },
		},
		{
			id: 'source-midi-tom-marker-covering-a-note',
			purpose: 'A tom marker covering a yellow note makes the chart pro drums: the covered yellow is a tom and the next is a cymbal.',
			format: 'mid',
			bytes: drums([[0, 98], [480, 98]], [0, 240]),
			target: { instrument: 'drums', difficulty: 'expert' },
		},
	]
}

/** C18: `N 109` in a `.chart` drum section flams the drum notes of its tick, on that difficulty only, whatever its length. */
function chartFlamCases(): AuthoredSourceCase[] {
	return [
		{
			id: 'source-chart-flam',
			purpose: 'C18: N 109 flams the kick and yellow at 0 on Expert. The 480-tick length of the marker is ignored, so the red at 240 isn\'t flammed, and Hard\'s notes at 0 aren\'t either.',
			format: 'chart',
			bytes: chart({
				Song: ['Resolution = 480'],
				SyncTrack: ['0 = B 120000'],
				Events: [],
				ExpertDrums: ['0 = N 0 0', '0 = N 2 0', '0 = N 109 480', '240 = N 1 0'],
				HardDrums: ['0 = N 0 0', '0 = N 2 0'],
			}),
			target: { instrument: 'drums', difficulty: 'expert' },
		},
	]
}

/**
 * In a pro drums chart, a 5-lane green note on the tick of a green note, tom or cymbal, is a blue tom with its own
 * length and accent or ghost, whatever the blue markers say; where a blue note is also on the tick, the 5-lane green is
 * dropped, and the blue note keeps its own type and length. A yellow at tick 0 makes each chart pro: a cymbal in the
 * `.chart`, and in the `.mid` a tom under a yellow tom marker.
 */
function greenPairCases(): AuthoredSourceCase[] {
	return [
		{
			id: 'source-chart-pro-drums-green-pair',
			purpose: 'Pro .chart drums: N 4 with a 240-tick N 5, its accent N 38 and a blue cymbal marker N 67 at 480 (a 240-tick accented blue tom and a green tom); N 4 cymbal and N 5 at 960 (a blue tom and a green cymbal); N 3 under N 67, N 4, and a 480-tick N 5 with its ghost N 44 at 1440 (the N 5 dropped: a 0-tick blue cymbal and a green tom).',
			format: 'chart',
			bytes: chart({
				Song: ['Resolution = 480'],
				SyncTrack: ['0 = B 120000'],
				Events: [],
				ExpertDrums: [
					'0 = N 2 0', '0 = N 66 0',
					'480 = N 4 0', '480 = N 5 240', '480 = N 38 0', '480 = N 67 0',
					'960 = N 4 0', '960 = N 68 0', '960 = N 5 0',
					'1440 = N 3 0', '1440 = N 67 0', '1440 = N 4 0', '1440 = N 5 480', '1440 = N 44 0',
				],
			}),
			target: { instrument: 'drums', difficulty: 'expert' },
		},
		{
			id: 'source-midi-pro-drums-green-pair',
			purpose: 'Pro .mid drums: 100 and a 240-tick 101 at 480 (a 240-tick blue tom with no tom marker 111, and a green cymbal); 100 under a green tom marker 112 and 101 at 960 (a blue tom and a green tom); 99, 100 and a 480-tick 101 at 1440 (the 101 dropped: a 0-tick blue cymbal and a green cymbal).',
			format: 'mid',
			bytes: midi([midiTrack('PART DRUMS', [
				...note(0, 98, 0), ...note(0, 110, 0),
				...note(480, 100, 0), ...note(480, 101, 240),
				...note(960, 100, 0), ...note(960, 101, 0), ...note(960, 112, 0),
				...note(1440, 99, 0), ...note(1440, 100, 0), ...note(1440, 101, 480),
			])]),
			target: { instrument: 'drums', difficulty: 'expert' },
		},
		{
			id: 'source-chart-pro-drums-two-green-pair',
			purpose: 'Pro .chart drums: N 4 with two N 5 lines, 120 then 240 ticks, at 480, and 240 then 120 ticks at 960 (each a 240-tick blue tom and a green tom: both N 5 lines become blue toms and the longer stays, in either order).',
			format: 'chart',
			bytes: chart({
				Song: ['Resolution = 480'],
				SyncTrack: ['0 = B 120000'],
				Events: [],
				ExpertDrums: [
					'0 = N 2 0', '0 = N 66 0',
					'480 = N 4 0', '480 = N 5 120', '480 = N 5 240',
					'960 = N 4 0', '960 = N 5 240', '960 = N 5 120',
				],
			}),
			target: { instrument: 'drums', difficulty: 'expert' },
		},
	]
}

/**
 * A `.mid` flam, note 109, takes the lane velocities: 21 to 30 every difficulty, 31 to 40 Medium and up, 41 to 50 Hard and
 * up, and any other Expert only. A red note on every difficulty at each of ten ticks, under a flam of velocity 1, 20, 21,
 * 30, 31, 40, 41, 50, 51 and 127 in turn, one case for each difficulty.
 */
function midiFlamVelocityCases(): AuthoredSourceCase[] {
	const velocities = [1, 20, 21, 30, 31, 40, 41, 50, 51, 127]
	const bytes = midi([midiTrack('PART DRUMS', velocities.flatMap((velocity, index) => [
		...[61, 73, 85, 97].flatMap(red => note(index * 480, red, 60)),
		...note(index * 480, 109, 60, velocity),
	]))])
	const flammed = { easy: '21 to 30', medium: '21 to 40', hard: '21 to 50', expert: 'every velocity' } as const
	return (['easy', 'medium', 'hard', 'expert'] as const).map((difficulty): AuthoredSourceCase => ({
		id: `source-midi-flam-velocities-${difficulty}`,
		purpose: `Note 109 at velocities 1, 20, 21, 30, 31, 40, 41, 50, 51 and 127, each over a red note: on ${difficulty}, the flams of ${flammed[difficulty]} apply.`,
		format: 'mid',
		bytes,
		target: { instrument: 'drums', difficulty },
	}))
}

/**
 * A kick and a double kick on one tick read as the kick, with the kick's own length, whatever the two lengths: on each of
 * three ticks the double kick is longer, the kick is longer, and the two are the same length. A kick or double kick that
 * snaps onto such a pair joins the kick, which takes the longer of the kicks' lengths. A pair that snaps together onto
 * a chord without a kick keeps the kick, with its own length.
 */
function kickPairCases(): AuthoredSourceCase[] {
	const pairs = [[0, 240, 480], [960, 480, 240], [1920, 240, 240]] as const
	return [
		{
			id: 'source-chart-kick-and-double-kick',
			purpose: 'N 0 and N 32 on each of three ticks, the N 32 longer, shorter, and the same length: each reads as the kick with its own length.',
			format: 'chart',
			bytes: chart({
				Song: ['Resolution = 480'],
				SyncTrack: ['0 = B 120000'],
				Events: [],
				ExpertDrums: pairs.flatMap(([tick, kick, doubleKick]) => [`${tick} = N 0 ${kick}`, `${tick} = N 32 ${doubleKick}`]),
			}),
			target: { instrument: 'drums', difficulty: 'expert' },
		},
		{
			id: 'source-midi-kick-and-double-kick',
			purpose: 'Notes 96 and 95 on each of three ticks, the 95 longer, shorter, and the same length: each reads as the kick with its own length.',
			format: 'mid',
			bytes: midi([midiTrack('PART DRUMS', pairs.flatMap(([tick, kick, doubleKick]) => [...note(tick, 96, kick), ...note(tick, 95, doubleKick)]))]),
			target: { instrument: 'drums', difficulty: 'expert' },
		},
		...([['kick', 0, 96], ['double-kick', 32, 95]] as const).flatMap(([name, chartNote, midiNote]) => [{
			id: `source-chart-${name}-snaps-onto-kick-and-double-kick`,
			purpose: `.chart, chord_snap_threshold 2: N 0 and then N 32 at tick 0, each 0 ticks long, and a 192-tick N ${chartNote} at tick 1, which snaps onto them: one kick at 0, 192 ticks long.`,
			format: 'chart' as const,
			bytes: chart({
				Song: ['Resolution = 480'],
				SyncTrack: ['0 = B 120000'],
				Events: [],
				ExpertDrums: ['0 = N 0 0', '0 = N 32 0', `1 = N ${chartNote} 192`],
			}),
			target: { instrument: 'drums', difficulty: 'expert' } as const,
			modifiers: { ...resolvedModifiers, chord_snap_threshold: 2 },
		}, {
			id: `source-midi-${name}-snaps-onto-kick-and-double-kick`,
			purpose: `.mid, chord_snap_threshold 2: notes 96 and then 95 at tick 0, each 0 ticks long, and a 192-tick ${midiNote} at tick 1, which snaps onto them: one kick at 0, 192 ticks long.`,
			format: 'mid' as const,
			bytes: midi([midiTrack('PART DRUMS', [...note(0, 96, 0), ...note(0, 95, 0), ...note(1, midiNote, 192)])]),
			target: { instrument: 'drums', difficulty: 'expert' } as const,
			modifiers: { ...resolvedModifiers, chord_snap_threshold: 2 },
		}]),
		{
			id: 'source-chart-kick-snaps-onto-kick-and-longer-double-kick',
			purpose: '.chart, chord_snap_threshold 2: N 0 0 ticks long and N 32 480 ticks long at tick 0, and a 192-tick N 0 at tick 1, which snaps onto them: one kick at 0, 192 ticks long, the double kick dropped with its length.',
			format: 'chart',
			bytes: chart({ Song: ['Resolution = 480'], SyncTrack: ['0 = B 120000'], Events: [], ExpertDrums: ['0 = N 0 0', '0 = N 32 480', '1 = N 0 192'] }),
			target: { instrument: 'drums', difficulty: 'expert' },
			modifiers: { ...resolvedModifiers, chord_snap_threshold: 2 },
		},
		{
			id: 'source-midi-kick-snaps-onto-kick-and-longer-double-kick',
			purpose: '.mid, chord_snap_threshold 2: notes 96 0 ticks long and 95 480 ticks long at tick 0, and a 192-tick 96 at tick 1, which snaps onto them: one kick at 0, 192 ticks long, the double kick dropped with its length.',
			format: 'mid',
			bytes: midi([midiTrack('PART DRUMS', [...note(0, 96, 0), ...note(0, 95, 480), ...note(1, 96, 192)])]),
			target: { instrument: 'drums', difficulty: 'expert' },
			modifiers: { ...resolvedModifiers, chord_snap_threshold: 2 },
		},
		{
			id: 'source-chart-kick-and-double-kick-snap-onto-red',
			purpose: '.chart, chord_snap_threshold 2: a red note at tick 0, and N 0 0 ticks long and N 32 480 ticks long at tick 1, which snap onto it together: the chord has no kick to join, so the pair keeps the kick, 0 ticks long.',
			format: 'chart',
			bytes: chart({ Song: ['Resolution = 480'], SyncTrack: ['0 = B 120000'], Events: [], ExpertDrums: ['0 = N 1 0', '1 = N 0 0', '1 = N 32 480'] }),
			target: { instrument: 'drums', difficulty: 'expert' },
			modifiers: { ...resolvedModifiers, chord_snap_threshold: 2 },
		},
		{
			id: 'source-midi-kick-and-double-kick-snap-onto-red',
			purpose: '.mid, chord_snap_threshold 2: note 97 at tick 0, and 96 0 ticks long and 95 480 ticks long at tick 1, which snap onto it together: the chord has no kick to join, so the pair keeps the kick, 0 ticks long.',
			format: 'mid',
			bytes: midi([midiTrack('PART DRUMS', [...note(0, 97, 0), ...note(1, 96, 0), ...note(1, 95, 480)])]),
			target: { instrument: 'drums', difficulty: 'expert' },
			modifiers: { ...resolvedModifiers, chord_snap_threshold: 2 },
		},
	]
}

/**
 * A `.mid` chart whose song.ini leaves `chord_snap_threshold` at its default, -1 or any other negative value, snaps a
 * note 1 to 10 ticks after a chord into it on every instrument but drums, as Rock Band 3 does; 0 snaps nothing, and a
 * `.chart` chart snaps nothing by default.
 */
function defaultChordSnapCases(): AuthoredSourceCase[] {
	// Notes 1, 10, 11 and 15 ticks after a chord, at 480 ticks per beat: [tick, lane], lane 0 the lowest. Snapping at the
	// .mid default joins the notes at 481 and 490 to the chord at 480, and those at 1445 and 1450 to the chord at 1440.
	// The notes at 971 and 1455 stay notes of their own, 11 and 15 ticks after their chords.
	const chordSnapPattern = [[0, 0], [480, 0], [481, 1], [490, 2], [960, 0], [971, 1], [1440, 0], [1445, 1], [1450, 2], [1455, 3], [1920, 0]] as const
	const midiOf = (name: string, lowest: number) => midi([midiTrack(name, chordSnapPattern.flatMap(([tick, lane]) => note(tick, lowest + lane, 0)))])
	const guitar = midiOf('PART GUITAR', 96)
	const snaps = 'the notes 1 and 10 ticks after the chord at 480 and 5 and 10 ticks after the chord at 1440 join their chords; those 11 and 15 ticks after a chord stay apart'
	return [
		{
			id: 'source-midi-chord-snap-default-guitar',
			purpose: `.mid guitar, chord_snap_threshold -1, the default: ${snaps}.`,
			format: 'mid',
			bytes: guitar,
			target: { instrument: 'guitar', difficulty: 'expert' },
		},
		{
			id: 'source-midi-chord-snap-default-keys',
			purpose: `.mid keys, chord_snap_threshold -1, the default: ${snaps}.`,
			format: 'mid',
			bytes: midiOf('PART KEYS', 96),
			target: { instrument: 'keys', difficulty: 'expert' },
		},
		{
			id: 'source-midi-chord-snap-default-ghl',
			purpose: `.mid 6-fret guitar, chord_snap_threshold -1, the default: ${snaps}.`,
			format: 'mid',
			bytes: midiOf('PART GUITAR GHL', 95),
			target: { instrument: 'guitarghl', difficulty: 'expert' },
		},
		{
			id: 'source-midi-chord-snap-default-drums',
			purpose: '.mid drums, chord_snap_threshold -1, the default: no note snaps, since drums don\'t snap by default.',
			format: 'mid',
			bytes: midiOf('PART DRUMS', 96),
			target: { instrument: 'drums', difficulty: 'expert' },
		},
		...([0, -2] as const).map((threshold): AuthoredSourceCase => ({
			id: `source-midi-chord-snap-${threshold === 0 ? 'zero' : 'negative'}`,
			purpose: threshold === 0 ?
				'.mid guitar, chord_snap_threshold 0: no note snaps.'
			:	`.mid guitar, chord_snap_threshold -2, a negative value other than -1, which reads as the default: ${snaps}.`,
			format: 'mid',
			bytes: guitar,
			target: { instrument: 'guitar', difficulty: 'expert' },
			modifiers: { ...resolvedModifiers, chord_snap_threshold: threshold },
		})),
		{
			id: 'source-chart-chord-snap-default',
			purpose: '.chart guitar, chord_snap_threshold -1, the default: no note snaps, since a .chart chart snaps only with a positive value.',
			format: 'chart',
			bytes: chart({
				Song: ['Resolution = 480'],
				SyncTrack: ['0 = B 120000', '0 = TS 4'],
				Events: [],
				ExpertSingle: chordSnapPattern.map(([tick, lane]) => `${tick} = N ${lane} 0`),
			}),
			target: { instrument: 'guitar', difficulty: 'expert' },
		},
	]
}

/**
 * A `.mid` tom marker also makes a tom of a note of its color that starts fewer than 10 ticks before it and is still
 * held when it starts, as Rock Band 3 reads it, on each difficulty by that difficulty's own note.
 */
function tomMarkerLookbackCases(): AuthoredSourceCase[] {
	// At 480 ticks per beat, each marker 1 tick long. Expert: yellow 1 tick before the marker at 480 and held (tom); 9 ticks
	// before 960, held (tom); 10 ticks before 1440, held (cymbal); 5 ticks before 1920, ending at its start (cymbal); on
	// the marker's tick at 2400 (tom); blue 3 ticks before a blue marker at 2880 and green 3 ticks before a green marker
	// at 3360, held (toms); blue held into a yellow marker at 3840 (cymbal). Hard: yellow 1 tick before 480, ending at its
	// start (cymbal), and 9 ticks before 960, held (tom).
	const expert = [[479, 98, 5, 110], [951, 98, 20, 110], [1430, 98, 20, 110], [1915, 98, 5, 110], [2400, 98, 0, 110],
		[2877, 99, 10, 111], [3357, 100, 10, 112], [3837, 99, 10, 110]] as const
	const markerTicks = [480, 960, 1440, 1920, 2400, 2880, 3360, 3840]
	const bytes = midi([midiTrack('PART DRUMS', [
		...expert.flatMap(([tick, noteNumber, length]) => note(tick, noteNumber, length)),
		...note(479, 86, 1), ...note(951, 86, 20),
		...expert.flatMap(([, , , marker], index) => note(markerTicks[index], marker, 1)),
	])])
	const purpose = 'Tom markers at 480 to 3840, each with a note of its color before it: a note 1 to 9 ticks before a marker of its color and still held when it starts is a tom; one 10 ticks before, one that ends at the marker\'s start, and one of another color are cymbals.'
	return [
		{
			id: 'source-midi-tom-marker-lookback',
			purpose: `${purpose} Expert: yellow toms at 479, 951 and 2400, cymbals at 1430 and 1915, blue and green toms at 2877 and 3357, a blue cymbal at 3837.`,
			format: 'mid',
			bytes,
			target: { instrument: 'drums', difficulty: 'expert' },
		},
		{
			id: 'source-midi-tom-marker-lookback-hard',
			purpose: `${purpose} Hard, by its own notes: a yellow cymbal at 479, which ends at the marker's start, and a yellow tom at 951.`,
			format: 'mid',
			bytes,
			target: { instrument: 'drums', difficulty: 'hard' },
		},
		{
			id: 'source-midi-tom-marker-lookback-only',
			purpose: 'A yellow tom marker at 480 covers only a yellow note at 477 held into it, and makes the chart pro: a yellow tom at 477 and a yellow cymbal at 960.',
			format: 'mid',
			bytes: midi([midiTrack('PART DRUMS', [...note(477, 98, 10), ...note(480, 110, 1), ...note(960, 98, 0)])]),
			target: { instrument: 'drums', difficulty: 'expert' },
		},
	]
}

/**
 * A `.mid` chart whose drums would be 4-lane, with no tom marker, is pro when song.ini sets `diff_drums_real` and has no
 * `pro_drums` line; a `pro_drums = False` keeps it 4-lane, and a `.chart` file and 5-lane notes are read as before.
 */
function diffDrumsRealCases(): AuthoredSourceCase[] {
	const pads = [[0, 97], [480, 98], [960, 99], [1440, 100]] as const
	const plain = midi([midiTrack('PART DRUMS', pads.flatMap(([tick, noteNumber]) => note(tick, noteNumber, 0)))])
	const drums = { instrument: 'drums', difficulty: 'expert' } as const
	return [
		{
			id: 'source-midi-diff-drums-real',
			purpose: '.mid red, yellow, blue and green with no tom marker, diff_drums_real 3 and no pro_drums line: pro drums, every pad but red a cymbal.',
			format: 'mid',
			bytes: plain,
			target: drums,
			modifiers: { ...resolvedModifiers, diff_drums_real: 3 },
		},
		{
			id: 'source-midi-diff-drums-real-minus-two',
			purpose: 'The same .mid with diff_drums_real -2, a negative value other than -1, and no pro_drums line: 4-lane drums, every pad a tom, since every negative value means not set.',
			format: 'mid',
			bytes: plain,
			target: drums,
			modifiers: { ...resolvedModifiers, diff_drums_real: -2 },
		},
		{
			id: 'source-midi-diff-drums-real-pro-drums-false',
			purpose: 'The same .mid with diff_drums_real 3 and pro_drums = False: 4-lane drums, every pad a tom.',
			format: 'mid',
			bytes: plain,
			target: drums,
			modifiers: { ...resolvedModifiers, diff_drums_real: 3, pro_drums_set: true },
		},
		{
			id: 'source-midi-diff-drums-real-pro-drums-true',
			purpose: 'The same .mid with diff_drums_real 3 and pro_drums True: pro drums; the TrackHash equals source-midi-diff-drums-real.',
			format: 'mid',
			bytes: plain,
			target: drums,
			modifiers: { ...resolvedModifiers, diff_drums_real: 3, pro_drums: true, pro_drums_set: true },
		},
		{
			id: 'source-midi-diff-drums-real-five-lane',
			purpose: '.mid with a 5-lane green note, 101, diff_drums_real 3 and no pro_drums line: 5-lane drums, as without diff_drums_real.',
			format: 'mid',
			bytes: midi([midiTrack('PART DRUMS', [...pads.flatMap(([tick, noteNumber]) => note(tick, noteNumber, 0)), ...note(1920, 101, 0)])]),
			target: drums,
			modifiers: { ...resolvedModifiers, diff_drums_real: 3 },
		},
		{
			id: 'source-chart-diff-drums-real',
			purpose: '.chart red, yellow, blue and green with no cymbal marker, diff_drums_real 3 and no pro_drums line: 4-lane drums, since the rule is for .mid only.',
			format: 'chart',
			bytes: chart({
				Song: ['Resolution = 480'],
				SyncTrack: ['0 = B 120000', '0 = TS 4'],
				Events: [],
				ExpertDrums: pads.map(([tick, noteNumber]) => `${tick} = N ${noteNumber - 96} 0`),
			}),
			target: drums,
			modifiers: { ...resolvedModifiers, diff_drums_real: 3 },
		},
	]
}

type Mix = readonly [tick: number, flag: '' | 'd' | 'dnoflip']

/** The ticks of the red and yellow Expert notes in the disco cases. */
function discoProbeTicks(): readonly number[] {
	return [0, 192, 384, 768, 960, 1344, 1536]
}

/** Red and yellow Expert drums at each probe tick, with Expert mix events in listed order. */
function discoChart(mixes: readonly Mix[], yellowCymbalTicks: readonly number[] = []): Uint8Array {
	const lines: { tick: number; order: number; text: string }[] = []
	mixes.forEach(([tick, flag], order) => lines.push({ tick, order, text: `E [mix 3 drums0${flag}]` }))
	for (const tick of discoProbeTicks()) lines.push({ tick, order: 100, text: 'N 1 0' }, { tick, order: 101, text: 'N 2 0' })
	for (const tick of yellowCymbalTicks) lines.push({ tick, order: 102, text: 'N 66 0' })
	lines.sort((left, right) => left.tick - right.tick || left.order - right.order)
	return chart({
		Song: ['Resolution = 192'],
		SyncTrack: ['0 = TS 4', '0 = B 120000'],
		Events: [],
		ExpertDrums: lines.map(line => `${line.tick} = ${line.text}`),
	})
}

function discoMidi(mixes: readonly Mix[]): Uint8Array {
	const events = mixes.map(([tick, flag]) => textEvent(tick, `[mix 3 drums0${flag}]`))
	for (const tick of discoProbeTicks()) events.push(...note(tick, 97, 10), ...note(tick, 98, 10))
	return midi([midiTrack('PART DRUMS', events)], 192)
}

/** C10: the latest mix event wins, and on a shared tick off > `d` > `dnoflip`, in `.chart` and `.mid`, pro and non-pro. */
function discoCases(): AuthoredSourceCase[] {
	const scenarios: readonly { readonly name: string; readonly mixes: readonly Mix[]; readonly purpose: string; readonly pro: boolean }[] = [
		{
			name: 'disco-d-dnoflip-off',
			mixes: [[192, 'd'], [768, 'dnoflip'], [1344, '']],
			purpose: 'd at 192, dnoflip at 768, off at 1344: disco, then no-flip disco, then none.',
			pro: true,
		},
		{
			name: 'disco-d-dnoflip-without-off',
			mixes: [[192, 'd'], [768, 'dnoflip']],
			purpose: 'd at 192 then dnoflip at 768 and no off: no-flip disco lasts to the end.',
			pro: true,
		},
		{
			name: 'disco-dnoflip-d-off',
			mixes: [[192, 'dnoflip'], [768, 'd'], [1344, '']],
			purpose: 'dnoflip at 192, d at 768, off at 1344: the later d replaces dnoflip.',
			pro: false,
		},
		{
			name: 'disco-same-tick-d-and-dnoflip',
			mixes: [[192, 'd'], [192, 'dnoflip'], [768, ''], [960, 'dnoflip'], [960, 'd'], [1344, '']],
			purpose: 'd and dnoflip on one tick, in both listed orders: d wins each time.',
			pro: false,
		},
		{
			name: 'disco-same-tick-off',
			mixes: [[192, 'd'], [384, ''], [384, 'd'], [768, 'd'], [960, 'd'], [960, ''], [1344, 'dnoflip'], [1536, 'dnoflip'], [1536, '']],
			purpose: 'off shares a tick with d (both listed orders) and with dnoflip: off wins each time.',
			pro: false,
		},
	]
	const cases: AuthoredSourceCase[] = []
	for (const scenario of scenarios) {
		cases.push({
			id: `source-chart-${scenario.name}`,
			purpose: `.chart, four-lane: ${scenario.purpose}`,
			format: 'chart',
			bytes: discoChart(scenario.mixes),
			target: { instrument: 'drums', difficulty: 'expert' },
		}, {
			id: `source-midi-${scenario.name}`,
			purpose: `.mid, four-lane: ${scenario.purpose}`,
			format: 'mid',
			bytes: discoMidi(scenario.mixes),
			target: { instrument: 'drums', difficulty: 'expert' },
		})
		if (scenario.pro) {
			cases.push({
				id: `source-chart-${scenario.name}-pro`,
				purpose: `.chart, pro drums from yellow cymbal markers (N 66) at 384 and 960: ${scenario.purpose}`,
				format: 'chart',
				bytes: discoChart(scenario.mixes, [384, 960]),
				target: { instrument: 'drums', difficulty: 'expert' },
			}, {
				id: `source-midi-${scenario.name}-pro`,
				purpose: `.mid, pro drums from song.ini pro_drums, so yellow notes are cymbals: ${scenario.purpose}`,
				format: 'mid',
				bytes: discoMidi(scenario.mixes),
				target: { instrument: 'drums', difficulty: 'expert' },
				modifiers: { ...resolvedModifiers, pro_drums: true },
			})
		}
	}
	return cases
}

/** Red and yellow Expert drums at each probe tick, with each mix event written as given. */
function spelledMixChart(mixes: readonly (readonly [tick: number, text: string])[]): Uint8Array {
	const lines = [...mixes.map(([tick, text]) => ({ tick, order: 0, text: `E ${text}` })),
		...discoProbeTicks().flatMap(tick => [{ tick, order: 1, text: 'N 1 0' }, { tick, order: 2, text: 'N 2 0' }])]
	lines.sort((left, right) => left.tick - right.tick || left.order - right.order)
	return chart({ Song: ['Resolution = 192'], SyncTrack: ['0 = TS 4', '0 = B 120000'], Events: [], ExpertDrums: lines.map(line => `${line.tick} = ${line.text}`) })
}

function spelledMixMidi(mixes: readonly (readonly [tick: number, text: string])[]): Uint8Array {
	const events = mixes.map(([tick, text]) => textEvent(tick, text))
	for (const tick of discoProbeTicks()) events.push(...note(tick, 97, 10), ...note(tick, 98, 10))
	return midi([midiTrack('PART DRUMS', events)], 192)
}

/**
 * C20 (R2, R10): a mix event is read as Clone Hero reads it, in any spelling its TryParseDiscoMixEvent and ParseDiscoMix
 * read: a flip from 192 and off from 1344, each spelled another way.
 */
function mixSpellingCases(): AuthoredSourceCase[] {
	const target = { instrument: 'drums', difficulty: 'expert' } as const
	return [
		{
			id: 'source-chart-mix-two-spaces-and-drumsd',
			purpose: '.chart: "mix 3  drums0d", with two spaces, flips at 192, and "mix 3 drumsd", with no configuration, turns the flip off at 1344.',
			format: 'chart', bytes: spelledMixChart([[192, 'mix 3  drums0d'], [1344, 'mix 3 drumsd']]), target,
		},
		{
			id: 'source-chart-mix-letter-configuration',
			purpose: '.chart: "mix 3 drumsxd", with x as the configuration, flips at 192; "mix 3 drums0" turns it off at 1344.',
			format: 'chart', bytes: spelledMixChart([[192, 'mix 3 drumsxd'], [1344, 'mix 3 drums0']]), target,
		},
		...([['leading-zero', '[mix 03 drums0d]'], ['configuration-6', '[mix 3 drums6d]'], ['flag-dx', '[mix 3 drums0dx]']] as const).map(([name, text]) => ({
			id: `source-midi-mix-${name}`,
			purpose: `.mid: "${text}" flips at 192, and "[mix 3 drumsd]", with no configuration, turns the flip off at 1344.`,
			format: 'mid' as const, bytes: spelledMixMidi([[192, text], [1344, '[mix 3 drumsd]']]), target,
		})),
		{
			id: 'source-midi-mix-leading-space',
			purpose: '.mid: " [mix 3 drums0d]", which starts with a space, sets nothing, so no note flips.',
			format: 'mid', bytes: spelledMixMidi([[192, ' [mix 3 drums0d]'], [1344, '[mix 3 drums0]']]), target,
		},
	]
}

/**
 * A mix event whose flag doesn't start with `d` turns the flip off, as one with no flag does: `easy`, `easynokick` and
 * an unknown flag, each after a flip from 192, and beside a `d` on its tick, which it wins over.
 */
function mixOtherFlagCases(): AuthoredSourceCase[] {
	const target = { instrument: 'drums', difficulty: 'expert' } as const
	const flags = [['easy', 'easy'], ['easynokick', 'easynokick'], ['unknown', 'x'], ['apostrophe', "'"]] as const
	return [
		...flags.flatMap(([name, flag]) => [{
			id: `source-chart-mix-flag-${name}`,
			purpose: `.chart: "mix 3 drums0d" flips at 192, and "mix 3 drums0${flag}" turns the flip off at 768.`,
			format: 'chart' as const, bytes: spelledMixChart([[192, 'mix 3 drums0d'], [768, `mix 3 drums0${flag}`]]), target,
		}, {
			id: `source-midi-mix-flag-${name}`,
			purpose: `.mid: "[mix 3 drums0d]" flips at 192, and "[mix 3 drums0${flag}]" turns the flip off at 768.`,
			format: 'mid' as const, bytes: spelledMixMidi([[192, '[mix 3 drums0d]'], [768, `[mix 3 drums0${flag}]`]]), target,
		}]),
		{
			id: 'source-chart-mix-easy-beside-d',
			purpose: '.chart: "mix 3 drums0d" flips at 192, and at 768 "mix 3 drums0d" then "mix 3 drums0easy" turn the flip off.',
			format: 'chart', bytes: spelledMixChart([[192, 'mix 3 drums0d'], [768, 'mix 3 drums0d'], [768, 'mix 3 drums0easy']]), target,
		},
		{
			id: 'source-midi-mix-easy-beside-d',
			purpose: '.mid: "[mix 3 drums0d]" flips at 192, and at 768 "[mix 3 drums0d]" then "[mix 3 drums0easy]" turn the flip off.',
			format: 'mid', bytes: spelledMixMidi([[192, '[mix 3 drums0d]'], [768, '[mix 3 drums0d]'], [768, '[mix 3 drums0easy]']]), target,
		},
	]
}

/** C20 (R13): a `.mid` track's ENHANCED_OPENS is read in any letter case, as Clone Hero reads it, so note 95 is an open note. */
function enhancedOpensLetterCaseCases(): AuthoredSourceCase[] {
	return ([['capitals', '[ENHANCED_OPENS]'], ['lowercase', '[enhanced_opens]'], ['mixed-case-bare', 'Enhanced_Opens']] as const).map(([name, text]) => ({
		id: `source-midi-enhanced-opens-${name}`,
		purpose: `"${text}" at tick 0 makes the Expert note 95 at 480 an open note, before a green at 960.`,
		format: 'mid' as const,
		bytes: midi([midiTrack('PART GUITAR', [textEvent(0, text), ...note(480, 95, 10), ...note(960, 96, 10)])]),
		target: { instrument: 'guitar', difficulty: 'expert' } as const,
	}))
}

/**
 * A drums track's mix events and [ENABLE_CHART_DYNAMICS] written as lyric events (FF 05) read as in text events (FF 01):
 * a flip over the probe notes, and accents and ghosts. Clone Hero 1.1 ignores both.
 */
function lyricDrumsEventCases(): AuthoredSourceCase[] {
	const target = { instrument: 'drums', difficulty: 'expert' } as const
	const flip = [textEvent(192, '[mix 3 drums0d]', 'lyrics'), textEvent(1344, '[mix 3 drums0]', 'lyrics')]
	for (const tick of discoProbeTicks()) flip.push(...note(tick, 97, 10), ...note(tick, 98, 10))
	return [
		{
			id: 'source-midi-lyric-mix-events',
			purpose: '.mid: "[mix 3 drums0d]" at 192 and "[mix 3 drums0]" at 1344, both lyric events, flip the red and yellow notes from 192 to before 1344.',
			format: 'mid', bytes: midi([midiTrack('PART DRUMS', flip)], 192), target,
		},
		{
			id: 'source-midi-lyric-chart-dynamics',
			purpose: '.mid: [ENABLE_CHART_DYNAMICS] in a lyric event at 0 makes velocity 127 and 1 accents and ghosts, on the yellow notes at 0 and 480.',
			format: 'mid',
			bytes: midi([midiTrack('PART DRUMS', [textEvent(0, '[ENABLE_CHART_DYNAMICS]', 'lyrics'), ...note(0, 98, 60, 127), ...note(480, 98, 60, 1), ...note(960, 98, 60)])]),
			target,
		},
	]
}

/**
 * A UTF-8 byte order mark at the start of a `.mid` text stays part of the text, as Clone Hero's UTF-8 decoding keeps it,
 * so "[ENHANCED_OPENS]" after one isn't the ENHANCED_OPENS event: the Expert note 95 is no note, and a green at 960 is read.
 */
function byteOrderMarkCases(): AuthoredSourceCase[] {
	return [{
		id: 'source-midi-text-byte-order-mark',
		purpose: 'EF BB BF then "[ENHANCED_OPENS]" at tick 0, a note 95 at 480 and a green at 960: only the green is read.',
		format: 'mid',
		bytes: midi([midiTrack('PART GUITAR', [textEvent(0, '\ufeff[ENHANCED_OPENS]'), ...note(480, 95, 10), ...note(960, 96, 10)])]),
		target: { instrument: 'guitar', difficulty: 'expert' },
	}]
}

/** C20 (R15): every MTrk chunk is a track, whatever the header counts, as Clone Hero reads them. */
function trackCountCases(): AuthoredSourceCase[] {
	return ([['right', 3], ['short', 2], ['zero', 0]] as const).map(([name, count]) => {
		const bytes = midi([midiTrack('PART BASS', note(0, 96, 10)), midiTrack('PART GUITAR', [...note(480, 96, 10), ...note(960, 97, 10)])])
		bytes[11] = count
		return {
			id: `source-midi-track-count-${name}`,
			purpose: `A header that counts ${count} of the 3 tracks; PART GUITAR, the third, is read all the same.`,
			format: 'mid' as const,
			bytes,
			target: { instrument: 'guitar', difficulty: 'expert' } as const,
		}
	})
}

/**
 * C20 (R16): a track's events after its end of track are ignored, as Clone Hero ignores them: a green at 960, and the
 * note-off of a red that starts before the end, so the red is left out too.
 */
function eventsAfterEndCases(): AuthoredSourceCase[] {
	const before = [...note(480, 96, 10), ...note(500, 97, 150)]
	const endOfTrack = { tick: 600, event: { deltaTime: 0, type: 'endOfTrack' } as MidiEvent }
	return [
		{
			id: 'source-midi-events-after-end-of-track',
			purpose: 'A green at 480, a red from 500 to 650, an end of track at 600, then a green at 960: only the green at 480 is read.',
			format: 'mid', bytes: midi([midiTrack('PART GUITAR', [...before, endOfTrack, ...note(960, 96, 10)])]),
			target: { instrument: 'guitar', difficulty: 'expert' },
		},
		{
			id: 'source-midi-green-before-end-of-track',
			purpose: 'A green at 480 alone, which reads as the case with events after the end of track does.',
			format: 'mid', bytes: midi([midiTrack('PART GUITAR', note(480, 96, 10))]),
			target: { instrument: 'guitar', difficulty: 'expert' },
		},
	]
}

/** C20 (R12): a Phase Shift SysEx event is read only at exactly 8 bytes, ending with F7, as Clone Hero reads it. */
function sysExLengthCases(): AuthoredSourceCase[] {
	const forms = [['8-byte', [0xf7], 'taps the greens at 0 and 240'], ['7-byte', [], 'sets nothing'], ['9-byte', [0, 0xf7], 'sets nothing']] as const
	return forms.map(([name, rest, reading]) => ({
		id: `source-midi-sysex-${name}-tap`,
		purpose: `An Expert tap SysEx start at 0 and end at 480, each ${name === '8-byte' ? '8 bytes long' : `${name.slice(0, 1)} bytes long`}: it ${reading}.`,
		format: 'mid' as const,
		bytes: midi([midiTrack('PART GUITAR', [
			{ tick: 0, event: { deltaTime: 0, type: 'sysEx', data: [0x50, 0x53, 0, 0, 3, 4, 1, ...rest] } as MidiEvent },
			...note(0, 96, 60), ...note(240, 96, 60),
			{ tick: 480, event: { deltaTime: 0, type: 'sysEx', data: [0x50, 0x53, 0, 0, 3, 4, 0, ...rest] } as MidiEvent },
			...note(720, 96, 60),
		])]),
		target: { instrument: 'guitar', difficulty: 'expert' } as const,
	}))
}

/** The `.chart` `TS N ` trailing space, five-lane drums, GHL notes, and MIDI range shifts. */
function syncTrackAndInstrumentCases(): AuthoredSourceCase[] {
	const rangeShiftEvents = [
		textEvent(100, '[ld_range_shift 3 2 3]'),
		textEvent(200, 'ld_range_shift 3 3 3'),
		textEvent(300, '[ld_range_shift 3 3 3]'),
		textEvent(300, '[ld_range_shift 3 1 4]'),
		textEvent(400, '[ld_range_shift 2 1 3]'),
		textEvent(500, '[ld_range_shift 3 3 4]'),
		textEvent(600, '[ld_range_shift  3 2 2]'),
		textEvent(700, '[ld_range_shift 3 1]'),
	]
	return [
		{
			id: 'source-chart-time-signature-trailing-space',
			purpose: '"0 = TS 3 " and "768 = TS 5 " end in a space: the denominator exponent is read only when a digit follows, so both are quarter-note signatures.',
			format: 'chart',
			bytes: chart({
				Song: ['Resolution = 192'],
				SyncTrack: ['0 = B 120000', '0 = TS 3 ', '768 = TS 5 '],
				Events: [],
				ExpertSingle: ['0 = N 0 0', '768 = N 1 0'],
			}),
			target: { instrument: 'guitar', difficulty: 'expert' },
		},
		{
			id: 'source-chart-five-lane-drums',
			purpose: 'A .chart five-lane green (N 5) makes the chart five-lane: orange becomes green, and green becomes blue only in an orange-green chord.',
			format: 'chart',
			bytes: chart({
				Song: ['Resolution = 192'],
				SyncTrack: ['0 = B 120000', '0 = TS 4'],
				Events: [],
				ExpertDrums: ['0 = N 0 0', '0 = N 1 0', '192 = N 2 0', '384 = N 3 0', '576 = N 4 0', '768 = N 5 0', '960 = N 4 0', '960 = N 5 0'],
			}),
			target: { instrument: 'drums', difficulty: 'expert' },
		},
		{
			id: 'source-midi-five-lane-drums',
			purpose: 'A MIDI five-lane green (note 101) makes the chart five-lane, with the same orange-green chord rule.',
			format: 'mid',
			bytes: midi([midiTrack('PART DRUMS', [
				...note(0, 96, 60), ...note(0, 97, 60), ...note(480, 98, 60), ...note(960, 99, 60), ...note(1440, 100, 60),
				...note(1920, 101, 60), ...note(2400, 100, 60), ...note(2400, 101, 60),
			])]),
			target: { instrument: 'drums', difficulty: 'expert' },
		},
		{
			id: 'source-chart-ghl-guitar',
			purpose: 'Six-fret notes: three white and three black frets, open, a white-black chord, and a forced tap.',
			format: 'chart',
			bytes: chart({
				Song: ['Resolution = 192'],
				SyncTrack: ['0 = B 120000', '0 = TS 4'],
				Events: [],
				ExpertGHLGuitar: [
					'0 = N 0 0', '96 = N 1 0', '192 = N 2 0', '288 = N 3 0', '384 = N 4 0', '480 = N 8 0', '576 = N 7 0',
					'672 = N 0 0', '672 = N 3 0', '768 = N 2 0', '768 = N 6 0',
				],
			}),
			target: { instrument: 'guitarghl', difficulty: 'expert' },
		},
		{
			id: 'source-midi-range-shifts',
			purpose: 'MIDI range shifts: bracketed form only, same-tick last wins, a Hard marker, out-of-bounds and malformed markers with diagnostics, omitted size, and an inapplicable drums marker.',
			format: 'mid',
			bytes: midi([
				midiTrack('PART GUITAR', [
					...[0, 480, 960, 1440, 1920].flatMap(tick => [...note(tick, 96, 60), ...note(tick, 84, 60)]),
					...rangeShiftEvents,
				]),
				midiTrack('PART DRUMS', [...note(0, 97, 60), ...note(480, 97, 60), textEvent(100, '[ld_range_shift 3 1 5]')]),
			]),
			target: { instrument: 'guitar', difficulty: 'expert' },
		},
	]
}

function emptySemantics(): CanonicalTrackSemantics {
	return {
		resolution: 480,
		tempos: [],
		timeSignatures: [],
		starPower: [],
		solos: [],
		flexLanes: [],
		drumFreestyle: [],
		rangeShifts: [],
		notes: [],
	}
}

function data(length: number, write: (view: DataView) => void): Uint8Array {
	const value = new Uint8Array(length)
	write(new DataView(value.buffer))
	return value
}

function counted(...records: Uint8Array[]): Uint8Array {
	const value = data(4 + records.reduce((total, record) => total + record.length, 0), view => view.setUint32(0, records.length, true))
	let offset = 4
	for (const record of records) { value.set(record, offset); offset += record.length }
	return value
}

function physical(sections: readonly { id: bigint; payload: Uint8Array }[]): Uint8Array {
	const mapEnd = 12 + sections.length * 20
	const value = data(sections.reduce((total, section) => total + section.payload.length, mapEnd), view => {
		view.setUint32(4, 20260801, true)
		view.setUint32(8, sections.length, true)
	})
	value.set([0x43, 0x48, 0x4e, 0x46])
	const view = new DataView(value.buffer)
	let offset = mapEnd
	sections.forEach((section, index) => {
		const entry = 12 + index * 20
		view.setBigUint64(entry, section.id, true)
		view.setBigUint64(entry + 8, BigInt(offset), true)
		view.setUint32(entry + 16, section.payload.length, true)
		value.set(section.payload, offset)
		offset += section.payload.length
	})
	return value
}

const resolution = data(4, view => view.setUint32(0, 480, true))
const resolutionOnly = identifyCanonicalTrack(emptySemantics()).physicalBTrack.bytes
const allSections = identifyCanonicalTrack({
	resolution: 480,
	tempos: [{ tick: 0n, beatsPerMinute: 119.99976000048 }],
	timeSignatures: [{ tick: 0n, numerator: 4, denominator: 4 }],
	starPower: [{ tick: 0n, length: 100n }],
	solos: [{ tick: 100n, length: 100n }],
	flexLanes: [{ tick: 200n, length: 50n, isDouble: false }, { tick: 200n, length: 50n, isDouble: true }],
	drumFreestyle: [{ tick: 300n, length: 100n, isCoda: false }],
	rangeShifts: [
		{ tick: 400n, position: 1, size: 5 },
		{ tick: 500n, position: 2, size: 4 },
		{ tick: 600n, position: 3, size: 3 },
		{ tick: 700n, position: 4, size: 2 },
	],
	notes: [
		{ tick: 0n, length: 100n, type: noteTypes.green, flags: noteFlags.strum },
		{ tick: 0n, length: 0n, type: noteTypes.red, flags: noteFlags.hopo },
		{ tick: 100n, length: 0n, type: noteTypes.green, flags: noteFlags.tap },
		{ tick: 250n, length: 0n, type: noteTypes.green, flags: noteFlags.strum },
		{ tick: 400n, length: 0n, type: noteTypes.green, flags: noteFlags.strum },
	],
}).physicalBTrack.bytes

const duplicateIds = physical([{ id: 1n, payload: resolution }, { id: 1n, payload: resolution }])
const emptyTempo = physical([{ id: 1n, payload: resolution }, { id: 2n, payload: new Uint8Array(4) }])
const negativeRange = physical([{ id: 1n, payload: resolution }, {
	id: 8n,
	payload: counted(data(24, view => {
		view.setBigInt64(0, -1n, true)
		view.setBigInt64(8, 1n, true)
		view.setBigInt64(16, 5n, true)
	})),
}])
const unknown = physical([{ id: 1n, payload: resolution }, { id: 100n, payload: new Uint8Array([0xaa, 0xbb]) }])
const trailing = new Uint8Array(resolutionOnly.length + 1)
trailing.set(resolutionOnly)

function tickRangeRecord(tick: bigint, length: bigint): Uint8Array {
	return data(16, view => {
		view.setBigInt64(0, tick, true)
		view.setBigInt64(8, length, true)
	})
}

function rangeRecord(tick: bigint, position: bigint, size: bigint): Uint8Array {
	return data(24, view => {
		view.setBigInt64(0, tick, true)
		view.setBigInt64(8, position, true)
		view.setBigInt64(16, size, true)
	})
}

function noteRecord(tick: bigint, length: bigint, type: number, flags: number): Uint8Array {
	return data(24, view => {
		view.setBigInt64(0, tick, true)
		view.setBigInt64(8, length, true)
		view.setUint32(16, type, true)
		view.setUint32(20, flags, true)
	})
}

const badMagic = resolutionOnly.slice(); badMagic[0] = 0
const unsupportedVersion = resolutionOnly.slice(); new DataView(unsupportedVersion.buffer).setUint32(4, 1, true)
const noncanonicalOffset = new Uint8Array(resolutionOnly.length + 1); noncanonicalOffset.set(resolutionOnly); new DataView(noncanonicalOffset.buffer).setBigUint64(20, 33n, true)
const outOfBounds = resolutionOnly.slice(); new DataView(outOfBounds.buffer).setUint32(28, 5, true)
const arithmeticOverflow = resolutionOnly.slice(); new DataView(arithmeticOverflow.buffer).setBigUint64(20, 0xffffffffffffffffn, true)
const missingResolution = physical([{ id: 100n, payload: new Uint8Array([1]) }])
const countLengthMismatch = physical([{ id: 1n, payload: resolution }, {
	id: 2n,
	payload: data(4, view => view.setUint32(0, 1, true)),
}])
const invalidRangeBounds = physical([{ id: 1n, payload: resolution }, { id: 8n, payload: counted(rangeRecord(0n, 3n, 4n)) }])
const duplicateRangeTick = physical([{ id: 1n, payload: resolution }, {
	id: 8n,
	payload: counted(rangeRecord(0n, 1n, 5n), rangeRecord(0n, 2n, 4n)),
}])
const invalidBoolean = physical([{ id: 1n, payload: resolution }, {
	id: 6n,
	payload: counted(data(17, view => {
		view.setBigInt64(0, 0n, true)
		view.setBigInt64(8, 1n, true)
		view.setUint8(16, 2)
	})),
}])
const invalidNoteType = physical([{ id: 1n, payload: resolution }, { id: 9n, payload: counted(noteRecord(0n, 0n, 99, noteFlags.strum)) }])
const invalidNoteFlagBits = physical([{ id: 1n, payload: resolution }, { id: 9n, payload: counted(noteRecord(0n, 0n, noteTypes.green, 0x800)) }])
const oneTempo = counted(data(16, view => {
	view.setBigInt64(0, 0n, true)
	view.setFloat64(8, 120, true)
}))
const oneTimeSignature = counted(data(16, view => {
	view.setBigInt64(0, 0n, true)
	view.setUint32(8, 4, true)
	view.setUint32(12, 4, true)
}))
// Since C13 a BTrack may omit its tempo map, so a vector for another rule carries one and fails only for that rule.
const tempoMap = [{ id: 2n, payload: oneTempo }, { id: 3n, payload: oneTimeSignature }]
const invalidNoteFlagCombination = physical([{ id: 1n, payload: resolution }, ...tempoMap, {
	id: 9n,
	payload: counted(noteRecord(0n, 0n, noteTypes.green, noteFlags.strum | noteFlags.tap)),
}])
const kickAccent = physical([{ id: 1n, payload: resolution }, ...tempoMap, {
	id: 9n,
	payload: counted(noteRecord(0n, 0n, noteTypes.kick, noteFlags.accent)),
}])
const unorderedNotes = physical([{ id: 1n, payload: resolution }, {
	id: 9n,
	payload: counted(
		noteRecord(0n, 0n, noteTypes.red, noteFlags.strum),
		noteRecord(0n, 0n, noteTypes.green, noteFlags.strum),
	),
}])
const overlappingPhrase = physical([{ id: 1n, payload: resolution }, {
	id: 4n,
	payload: counted(tickRangeRecord(0n, 100n), tickRangeRecord(50n, 10n)),
}])
const overlappingNote = physical([{ id: 1n, payload: resolution }, {
	id: 9n,
	payload: counted(
		noteRecord(0n, 100n, noteTypes.green, noteFlags.strum),
		noteRecord(50n, 10n, noteTypes.green, noteFlags.strum),
	),
}])
const descendingIds = physical([{ id: 2n, payload: oneTempo }, { id: 1n, payload: resolution }])
const canonicalTwoSections = physical([{ id: 1n, payload: resolution }, { id: 2n, payload: oneTempo }])
const reorderedPayloads = canonicalTwoSections.slice()
new DataView(reorderedPayloads.buffer).setBigUint64(20, 56n, true)
new DataView(reorderedPayloads.buffer).setBigUint64(40, 52n, true)
const overlappingPayloads = canonicalTwoSections.slice()
new DataView(overlappingPayloads.buffer).setBigUint64(40, 54n, true)
const emptyStarPower = physical([{ id: 1n, payload: resolution }, ...tempoMap, { id: 4n, payload: counted(tickRangeRecord(0n, 100n)) }])
const emptySolo = physical([{ id: 1n, payload: resolution }, ...tempoMap, { id: 5n, payload: counted(tickRangeRecord(0n, 100n)) }])
const emptyFlex = physical([{ id: 1n, payload: resolution }, ...tempoMap, {
	id: 6n,
	payload: counted(data(17, view => view.setBigInt64(8, 100n, true))),
}])
const emptyFreestyle = physical([{ id: 1n, payload: resolution }, {
	id: 7n,
	payload: counted(data(17, view => view.setBigInt64(8, 100n, true))),
}])

function flexLaneRecord(tick: bigint, length: bigint, isDouble: boolean): Uint8Array {
	return data(17, view => {
		view.setBigInt64(0, tick, true)
		view.setBigInt64(8, length, true)
		view.setUint8(16, isDouble ? 1 : 0)
	})
}

function canonicalTrack(semantics: Partial<CanonicalTrackSemantics>): Uint8Array {
	return identifyCanonicalTrack({ ...emptySemantics(), ...semantics }).physicalBTrack.bytes
}

const redTom = { length: 0n, type: noteTypes.redDrum, flags: noteFlags.tom }
const overlappingSameTypeFlexLanes = canonicalTrack({
	tempos: [{ tick: 0n, beatsPerMinute: 120 }],
	timeSignatures: [{ tick: 0n, numerator: 4, denominator: 4 }],
	flexLanes: [{ tick: 0n, length: 100n, isDouble: false }, { tick: 50n, length: 100n, isDouble: false }],
	notes: [{ tick: 0n, ...redTom }, { tick: 150n, ...redTom }],
})
const sameTickSameTypeFlexLanes = physical([{ id: 1n, payload: resolution }, ...tempoMap, {
	id: 6n,
	payload: counted(flexLaneRecord(0n, 100n, false), flexLaneRecord(0n, 50n, false)),
}, { id: 9n, payload: counted(noteRecord(0n, 0n, noteTypes.redDrum, noteFlags.tom)) }])
const doubleBeforeSingleFlexLanes = physical([{ id: 1n, payload: resolution }, ...tempoMap, {
	id: 6n,
	payload: counted(flexLaneRecord(0n, 100n, true), flexLaneRecord(0n, 100n, false)),
}, { id: 9n, payload: counted(noteRecord(0n, 0n, noteTypes.redDrum, noteFlags.tom)) }])
const greenStrum = { tick: 0n, length: 0n, type: noteTypes.green, flags: noteFlags.strum }
const timeSignatureWithoutTempo = canonicalTrack({ timeSignatures: [{ tick: 0n, numerator: 3, denominator: 4 }], notes: [greenStrum] })
const tempoWithoutTimeSignature = canonicalTrack({ tempos: [{ tick: 0n, beatsPerMinute: 150 }], notes: [greenStrum] })
const notesWithoutTempoMap = canonicalTrack({ notes: [greenStrum] })

export const physicalCases: readonly AuthoredPhysicalCase[] = [
	{ id: 'physical-resolution-only', purpose: 'Mandatory Resolution with every empty optional section omitted.', expected: 'accepted', bytes: resolutionOnly },
	{ id: 'physical-all-sections', purpose: 'Every recognized section and four representative stored range shapes.', expected: 'accepted', bytes: allSections },
	{ id: 'physical-unknown-section', purpose: 'Unknown physical section excluded from semantics and TrackHash.', expected: 'accepted', bytes: unknown },
	{ id: 'physical-reject-duplicate-ids', purpose: 'Duplicate section IDs are malformed.', expected: 'rejected', bytes: duplicateIds },
	{ id: 'physical-reject-empty-optional', purpose: 'A zero-count optional recognized section is malformed.', expected: 'rejected', bytes: emptyTempo },
	{ id: 'physical-reject-negative-range', purpose: 'Negative signed range data is malformed.', expected: 'rejected', bytes: negativeRange },
	{ id: 'physical-reject-trailing-byte', purpose: 'Physical padding and trailing bytes are malformed.', expected: 'rejected', bytes: trailing },
	{ id: 'physical-reject-truncated-header', purpose: 'A file shorter than the shared header is malformed.', expected: 'rejected', bytes: resolutionOnly.slice(0, 7) },
	{ id: 'physical-reject-bad-magic', purpose: 'A non-CHNF magic value is malformed.', expected: 'rejected', bytes: badMagic },
	{ id: 'physical-reject-version', purpose: 'An unsupported physical version is rejected.', expected: 'rejected', bytes: unsupportedVersion },
	{ id: 'physical-reject-truncated-map', purpose: 'A truncated section map is malformed.', expected: 'rejected', bytes: resolutionOnly.slice(0, 31) },
	{ id: 'physical-reject-noncanonical-offset', purpose: 'A physical gap is rejected instead of normalized.', expected: 'rejected', bytes: noncanonicalOffset },
	{ id: 'physical-reject-out-of-bounds', purpose: 'A section range beyond the file is malformed.', expected: 'rejected', bytes: outOfBounds },
	{ id: 'physical-reject-offset-overflow', purpose: 'Checked section-range arithmetic rejects uint64 overflow.', expected: 'rejected', bytes: arithmeticOverflow },
	{ id: 'physical-reject-missing-resolution', purpose: 'Resolution is mandatory even when unknown sections are present.', expected: 'rejected', bytes: missingResolution },
	{ id: 'physical-reject-count-length', purpose: 'A recognized count and payload-length mismatch is malformed.', expected: 'rejected', bytes: countLengthMismatch },
	{ id: 'physical-reject-range-bounds', purpose: 'Range position and size must stay within five lanes.', expected: 'rejected', bytes: invalidRangeBounds },
	{ id: 'physical-reject-duplicate-range-tick', purpose: 'Physical range records must have strictly increasing ticks.', expected: 'rejected', bytes: duplicateRangeTick },
	{ id: 'physical-reject-boolean', purpose: 'Boolean record bytes must be zero or one.', expected: 'rejected', bytes: invalidBoolean },
	{ id: 'physical-reject-note-type', purpose: 'Unknown NoteType values are malformed.', expected: 'rejected', bytes: invalidNoteType },
	{ id: 'physical-reject-note-flag-bits', purpose: 'Unknown NoteFlags bits are malformed.', expected: 'rejected', bytes: invalidNoteFlagBits },
	{
		id: 'physical-reject-note-flag-combination',
		purpose: 'Mutually exclusive attack flags cannot coexist; the tempo map is present.',
		expected: 'rejected',
		bytes: invalidNoteFlagCombination,
	},
	{
		id: 'physical-reject-kick-dynamics',
		purpose: 'C17: kicks have no dynamics, so an accent or ghost on a kick is malformed; the tempo map is present.',
		expected: 'rejected',
		bytes: kickAccent,
	},
	{ id: 'physical-reject-note-order', purpose: 'Same-tick notes must use ascending NoteType order.', expected: 'rejected', bytes: unorderedNotes },
	{ id: 'physical-reject-phrase-overlap', purpose: 'Canonical phrase records cannot overlap.', expected: 'rejected', bytes: overlappingPhrase },
	{ id: 'physical-reject-note-overlap', purpose: 'Canonical notes of the same type cannot overlap.', expected: 'rejected', bytes: overlappingNote },
	{ id: 'physical-reject-descending-ids', purpose: 'Descending section IDs are malformed.', expected: 'rejected', bytes: descendingIds },
	{ id: 'physical-reject-reordered-payloads', purpose: 'Payload order must follow strict section ID order.', expected: 'rejected', bytes: reorderedPayloads },
	{ id: 'physical-reject-overlapping-payloads', purpose: 'Overlapping physical section ranges are malformed.', expected: 'rejected', bytes: overlappingPayloads },
	{ id: 'physical-reject-empty-star-power', purpose: 'A star-power phrase without notes is noncanonical; the tempo map is present.', expected: 'rejected', bytes: emptyStarPower },
	{ id: 'physical-reject-empty-solo', purpose: 'A solo phrase without notes is noncanonical; the tempo map is present.', expected: 'rejected', bytes: emptySolo },
	{ id: 'physical-reject-empty-flex', purpose: 'A flex lane without notes is noncanonical; the tempo map is present.', expected: 'rejected', bytes: emptyFlex },
	{ id: 'physical-empty-freestyle', purpose: 'A freestyle range without notes remains canonical and hash-relevant.', expected: 'accepted', bytes: emptyFreestyle },
	{
		id: 'physical-flex-overlap-same-type',
		purpose: 'Overlapping flex lanes of the same type are canonical; the writer and the reader keep both.',
		expected: 'accepted',
		bytes: overlappingSameTypeFlexLanes,
	},
	{
		id: 'physical-reject-flex-same-tick-same-type',
		purpose: 'Two flex lanes of one type on one tick are noncanonical; a parser keeps only the longest.',
		expected: 'rejected',
		bytes: sameTickSameTypeFlexLanes,
	},
	{
		id: 'physical-reject-flex-double-before-single',
		purpose: 'On a shared tick the single flex lane comes before the double one.',
		expected: 'rejected',
		bytes: doubleBeforeSingleFlexLanes,
	},
	{
		id: 'physical-time-signature-without-tempo',
		purpose: 'A BTrack without a tempo section is valid; its TrackHash covers only the sections present.',
		expected: 'accepted',
		bytes: timeSignatureWithoutTempo,
	},
	{
		id: 'physical-tempo-without-time-signature',
		purpose: 'A BTrack without a time-signature section is valid; its TrackHash covers only the sections present.',
		expected: 'accepted',
		bytes: tempoWithoutTimeSignature,
	},
	{
		id: 'physical-notes-without-tempo-map',
		purpose: 'A BTrack with notes and neither a tempo nor a time-signature section is valid.',
		expected: 'accepted',
		bytes: notesWithoutTempoMap,
	},
]

/*
 * Song vectors: a song folder in, the canonical SongHash out. They cover the rules that only a whole song shows:
 * metadata, song.ini chart modifiers, SongHash membership, MIDI track selection, the notes-file choice, and durations.
 */

function utf8(text: string): Uint8Array {
	return new TextEncoder().encode(text)
}

/** A song.ini with a `[song]` section and the given `key = value` lines, CRLF line ends. */
function songIni(lines: readonly string[]): Uint8Array {
	return utf8(['[song]', ...lines, ''].join('\r\n'))
}

const threeGuitarNotes = ['0 = N 0 0', '192 = N 1 0', '384 = N 2 0']

/** A `.chart` at 192 ticks per beat, 120 BPM and 4/4, whose `[Song]` section adds `songLines`. */
function songChart(songLines: readonly string[], tracks: Record<string, readonly string[]> = { ExpertSingle: threeGuitarNotes }): Uint8Array {
	return chart({
		Song: ['Resolution = 192', ...songLines],
		SyncTrack: ['0 = B 120000', '0 = TS 4'],
		Events: [],
		...tracks,
	})
}

function chartOnly(id: string, purpose: string, songLines: readonly string[]): AuthoredSongCase {
	return { id, purpose, files: [{ name: 'notes.chart', bytes: songChart(songLines) }] }
}

function chartWithIni(id: string, purpose: string, songLines: readonly string[], ini: Uint8Array): AuthoredSongCase {
	return { id, purpose, files: [{ name: 'notes.chart', bytes: songChart(songLines) }, { name: 'song.ini', bytes: ini }] }
}

/** Five-fret notes at 480 ticks per beat: gaps around the HOPO thresholds, sustains around the cutoffs, a near-chord. */
const modifierPattern: readonly (readonly [tick: number, fret: number, length: number])[] = [
	[0, 0, 0], [80, 1, 40], [200, 2, 100], [360, 1, 200], [600, 3, 0], [840, 4, 0], [843, 0, 0], [960, 2, 0],
	[1000, 3, 30], [1120, 2, 0], [1440, 0, 480], [1920, 1, 0], [2040, 2, 0],
]

function modifierChart(): Uint8Array {
	const scale = (ticks: number) => Math.round(ticks * 192 / 480)
	return chart({
		Song: ['Resolution = 192'],
		SyncTrack: ['0 = B 120000', '0 = TS 4'],
		Events: [],
		ExpertSingle: ['0 = S 2 384', ...modifierPattern.map(([tick, fret, length]) => `${scale(tick)} = N ${fret} ${scale(length)}`)],
	})
}

/** The modifier pattern on Expert guitar with a phrase on `phraseNote` (116 star power, or 103) over its first two beats. */
function modifierGuitarTrack(phraseNote = 116): MidiData['tracks'][number] {
	return midiTrack('PART GUITAR', [
		...note(0, phraseNote, 960),
		...modifierPattern.flatMap(([tick, fret, length]) => note(tick, 96 + fret, Math.max(length, 10))),
	])
}

function modifierMidi(phraseNote = 116): Uint8Array {
	return midi([modifierGuitarTrack(phraseNote)])
}

/** Red, yellow, blue and orange Expert drums, one per beat. */
function fourPadDrums(name = 'PART DRUMS'): MidiData['tracks'][number] {
	return midiTrack(name, [...note(0, 97, 60), ...note(480, 98, 60), ...note(960, 99, 60), ...note(1440, 100, 60)])
}

function midiWithIni(id: string, purpose: string, bytes: Uint8Array, ini: Uint8Array): AuthoredSongCase {
	return { id, purpose, files: [{ name: 'notes.mid', bytes }, { name: 'song.ini', bytes: ini }] }
}

const songIniBase = ['name = Golden Vector', 'artist = Golden Artist', 'charter = Golden Charter']

function metadataCases(): AuthoredSongCase[] {
	return [
		chartOnly('song-chart-metadata-without-ini',
			'C1: without song.ini, .chart [Song] values are trimmed and used, and Year loses its leading ", ".',
			['Name = "Chart Name"', 'Artist = "Chart Artist "', 'Album = "Chart Album"', 'Genre = "Chart Genre"', 'Year = ", 2004"', 'Charter = "Chart Charter"']),
		chartOnly('song-chart-year-without-separator',
			'C1: a .chart Year without a leading ", " is kept whole.',
			['Name = "Year Without Separator"', 'Year = "2004"']),
		chartOnly('song-chart-year-comma-without-space',
			'C1: only a leading ", " is removed from a .chart Year; ",2004" is kept.',
			['Name = "Year Comma"', 'Year = ",2004"']),
		chartOnly('song-chart-metadata-sentinels-and-tags',
			'C1: .chart [Song] "0" and "-1" are unset, ", 0" is an unset Year, and style tags are stripped.',
			['Name = "0"', 'Artist = "-1"', 'Album = "<b>Bold</b> Album"', 'Genre = "<color=#FF0000>Red</color>"', 'Year = ", 0"', 'Charter = "0"']),
		chartOnly('song-chart-metadata-key-rules',
			'C1: .chart [Song] keys match by case, the first nonblank value wins, a lone quote is removed, and Name "midi_export" stops the reader.',
			['name = "lower"', 'Name = "First"', 'Name = "Second"', 'Artist = ""', 'Artist = "Later"', 'Genre = Unquoted"', 'Name = "midi_export"', 'Album = "After The Stop"']),
		chartWithIni('song-ini-precedence-over-chart',
			'C1: a song.ini [song] section replaces .chart [Song] entirely; its missing keys are unknown.',
			['Name = "Chart Name"', 'Artist = "Chart Artist"', 'Album = "Chart Album"'],
			songIni(['artist = Ini Artist'])),
		chartWithIni('song-ini-without-song-section',
			'C1: a song.ini without a [song] section is ignored, so the .chart [Song] values are used.',
			['Name = "Chart Name"', 'Artist = "Chart Artist"'],
			utf8('[other]\r\nname = Other Name\r\n')),
		chartWithIni('song-ini-empty-file',
			'C1: an empty song.ini is ignored, so the .chart [Song] values are used and trimmed.',
			['Name = "Chart Name"', 'Artist = "Trailing Artist "'],
			new Uint8Array(0)),
		chartWithIni('song-ini-sentinels-tags-and-icon',
			'C1: song.ini "0" and "-1" are unset, a tag-wrapped "0" is kept, style tags are stripped, and an icon equal to the charter is cleared.',
			[],
			songIni(['name = 0', 'artist = -1', 'album = <b>0</b>', 'genre = <i>Rock</i>', 'year = <u>2020</u>', 'charter = <color=#00ff00>Geo</color>', 'icon = GEO'])),
		chartWithIni('song-ini-frets-fallback-and-icon',
			'C1: without a charter key the charter comes from frets, and the icon is lowercased.',
			[],
			songIni(['name = Frets Fallback', 'frets = Frets Charter', 'icon = MyIcon'])),
		chartWithIni('song-ini-angle-text-and-nested-tags',
			'C1: angle-bracket text that is not a style tag is kept; nested and upper-case style tags are stripped.',
			[],
			songIni(['name = <LOST> in Time', 'artist = <|°_°|>', 'album = >_< Album', 'genre = Love <3', 'year = <b><i>2020</i></b>', 'charter = <B>Upper</B> Tag'])),
		chartWithIni('song-ini-dotnet-whitespace',
			'C2: song.ini lines, keys and values are trimmed with the .NET whitespace set, including U+0085, U+00A0, U+1680, U+2000-U+200A, U+2028, U+2029, U+202F, U+205F and U+3000.',
			[],
			songIni([
				'name = 　Name\u0085',
				'artist = Artist  ',
				'album =  Album ',
				'genre = Genre  ',
				'year =  2020  ',
				'charter = \tCharter\u000b\u000c',
				'\u0085icon = Icon ',
			])),
		{
			id: 'song-ini-feff-is-not-whitespace',
			purpose: 'C2: one leading byte order mark is removed from song.ini, but U+FEFF inside values is not whitespace and is kept.',
			files: [
				{ name: 'notes.chart', bytes: songChart([]) },
				{ name: 'song.ini', bytes: Uint8Array.from([0xef, 0xbb, 0xbf, ...songIni(['name = Name﻿', 'artist = ﻿Artist', 'charter = Golden Charter'])]) },
			],
		},
		chartOnly('song-chart-metadata-dotnet-whitespace',
			'C2: .chart [Song] values are trimmed with the .NET set (U+0085, U+00A0), and U+FEFF is kept.',
			['Name = "Name\u0085"', 'Artist = " Artist"', 'Album = "Album﻿"']),
		chartOnly('song-minimal-chart-without-ini',
			'C14: a minimal .chart without song.ini; every metadata field is unknown and the preimage carries version 20260801.',
			[]),
	]
}

function membershipCases(): AuthoredSongCase[] {
	return [
		{
			id: 'song-chart-noteless-sections',
			purpose: 'C3: only .chart sections with a note after parsing are members: empty, star-power-only, modifier-only, freestyle-only and event-only sections are not; a kick-only section is.',
			files: [{
				name: 'notes.chart',
				bytes: songChart(['Name = "Noteless Sections"'], {
					ExpertSingle: ['0 = N 0 0'],
					HardSingle: [],
					MediumSingle: ['0 = S 2 192'],
					EasySingle: ['0 = N 5 0', '0 = N 6 0', '0 = E "solo"', '100 = E "soloend"'],
					ExpertDrums: ['0 = N 66 0', '0 = S 64 192'],
					HardDrums: ['0 = N 0 0'],
					EasyDoubleBass: ['100 = E "ld_range_shift 0 1"'],
				}),
			}],
		},
		midiWithIni('song-midi-noteless-tracks',
			'C3: a MIDI difficulty with only phrases or markers is not a member; a Medium difficulty with only a kick is.',
			midi([
				midiTrack('PART GUITAR', note(0, 96, 10)),
				midiTrack('PART BASS', [...note(0, 116, 480), ...note(0, 103, 480)]),
				midiTrack('PART DRUMS', [...note(0, 110, 10), ...note(480, 72, 10)]),
			]),
			songIni(songIniBase)),
		midiWithIni('song-midi-track-name-case',
			'C4a: MIDI track names match in any letter case, including the "part drum" alias.',
			midi([
				midiTrack('part guitar', note(0, 96, 10)),
				midiTrack('Part Bass', note(0, 97, 10)),
				midiTrack('part drum', note(0, 97, 10)),
				midiTrack('pArT kEyS', note(0, 98, 10)),
			]),
			songIni(songIniBase)),
		midiWithIni('song-midi-duplicate-instrument-first-wins',
			'C4b: of two tracks for one instrument the first wins; the second track adds no notes, difficulties or duration.',
			midi([
				midiTrack('PART DRUMS', note(0, 97, 10)),
				midiTrack('part drum', [...note(1920, 98, 10), ...note(1920, 86, 10)]),
			]),
			songIni(songIniBase)),
		midiWithIni('song-midi-duplicate-instrument-noteless-first',
			'C4b: a first guitar track with only a star-power phrase still hides a later T1 GEMS guitar track.',
			midi([
				midiTrack('PART GUITAR', note(0, 116, 480)),
				midiTrack('T1 GEMS', note(0, 96, 10)),
				midiTrack('PART BASS', note(480, 96, 10)),
			]),
			songIni(songIniBase)),
		midiWithIni('song-midi-tick-zero-track-names',
			'C4c: with several tick-0 track names the last one names the track, as in Clone Hero: PART DRUMS then Drums is not drums, PART BASS then PART GUITAR is guitar, and Keys then PART KEYS is keys.',
			midi([
				midiTrack(['PART DRUMS', 'Drums'], note(0, 97, 10)),
				midiTrack(['PART BASS', 'PART GUITAR'], note(0, 96, 10)),
				midiTrack(['Keys', 'PART KEYS'], note(0, 97, 10)),
			]),
			songIni(songIniBase)),
		midiWithIni('song-midi-track-zero-is-not-an-instrument',
			'MIDI track 0 is never an instrument, even when it is named PART GUITAR and holds notes.',
			midi([midiTrack('PART BASS', note(0, 96, 10))], 480, midiTrack('PART GUITAR', [
				{ tick: 0, event: { deltaTime: 0, type: 'setTempo', microsecondsPerBeat: 500000 } },
				...note(0, 96, 10),
			])),
			songIni(songIniBase)),
		{
			id: 'song-folder-both-notes-files',
			purpose: 'C5: a folder with both notes.chart and notes.mid is read from notes.mid.',
			files: [
				{ name: 'notes.chart', bytes: songChart([], { ExpertSingle: threeGuitarNotes }) },
				{ name: 'notes.mid', bytes: midi([fourPadDrums()]) },
				{ name: 'song.ini', bytes: songIni(songIniBase) },
			],
		},
		{
			id: 'song-ghl-and-keysghl-members',
			purpose: 'Six-fret guitar and six-fret keys are canonical members next to five-fret guitar, in SongHash instrument order.',
			files: [{
				name: 'notes.chart',
				bytes: songChart([], {
					ExpertSingle: threeGuitarNotes,
					ExpertGHLGuitar: ['0 = N 0 0', '192 = N 3 0', '384 = N 8 0'],
					ExpertGHLKeys: ['0 = N 1 0', '192 = N 4 0', '384 = N 7 0'],
				}),
			}],
		},
	]
}

function modifierCases(): AuthoredSongCase[] {
	return [
		{
			id: 'song-ini-modifiers-chart-integers',
			purpose: 'C11: .chart with integer song.ini modifiers: hopo_frequency 100, sustain_cutoff_threshold 50 and chord_snap_threshold 5.',
			files: [
				{ name: 'notes.chart', bytes: modifierChart() },
				{ name: 'song.ini', bytes: songIni([...songIniBase, 'hopo_frequency = 100', 'sustain_cutoff_threshold = 50', 'chord_snap_threshold = 5']) },
			],
		},
		midiWithIni('song-ini-modifiers-mid-defaults',
			'C11: .mid with no modifier keys in song.ini, the control for the other MIDI modifier vectors. The note 3 ticks after the note at 840 joins it, as a .mid chart snaps chords by default.',
			modifierMidi(), songIni(songIniBase)),
		midiWithIni('song-ini-modifiers-mid-signed-integers',
			'C11: integers parse like int.TryParse: "+250" is 250 and "050" is 50.',
			modifierMidi(), songIni([...songIniBase, 'hopo_frequency = +250', 'sustain_cutoff_threshold = 050', 'chord_snap_threshold = 5'])),
		midiWithIni('song-ini-modifiers-invalid-integers',
			'C11: "170.5", "1e3", "2147483648" and "103.0" are not integers, so every modifier keeps its default; TrackHashes equal song-ini-modifiers-mid-defaults.',
			modifierMidi(), songIni([...songIniBase, 'hopo_frequency = 170.5', 'sustain_cutoff_threshold = 1e3', 'chord_snap_threshold = 2147483648', 'multiplier_note = 103.0'])),
		midiWithIni('song-ini-modifiers-clamp-and-negative',
			'C11: hopo_frequency 70000 is clamped to 65535, a negative sustain_cutoff_threshold uses the default, and chord_snap_threshold "-0" is 0, so no note snaps.',
			modifierMidi(), songIni([...songIniBase, 'hopo_frequency = 70000', 'sustain_cutoff_threshold = -5', 'chord_snap_threshold = -0'])),
		midiWithIni('song-ini-chord-snap-minus-one',
			'.mid with chord_snap_threshold -1, its default: TrackHashes equal song-ini-modifiers-mid-defaults.',
			modifierMidi(), songIni([...songIniBase, 'chord_snap_threshold = -1'])),
		midiWithIni('song-ini-chord-snap-zero',
			'.mid with chord_snap_threshold 0: no note snaps, so the note 3 ticks after the note at 840 stays a note of its own.',
			modifierMidi(), songIni([...songIniBase, 'chord_snap_threshold = 0'])),
		{
			id: 'song-ini-chord-snap-chart-default',
			purpose: '.chart without chord_snap_threshold: no note snaps, so the note a tick after the note at 336 stays a note of its own.',
			files: [{ name: 'notes.chart', bytes: modifierChart() }, { name: 'song.ini', bytes: songIni(songIniBase) }],
		},
		midiWithIni('song-ini-modifiers-booleans',
			'C11: booleans read like TryGetBool: eighthnote_hopo "2" and pro_drums "-1" are true, and five_lane_drums "yes" is false.',
			midi([modifierGuitarTrack(), fourPadDrums()]),
			songIni([...songIniBase, 'eighthnote_hopo = 2', 'pro_drums = -1', 'five_lane_drums = yes'])),
		midiWithIni('song-ini-multiplier-note-103',
			'C11: multiplier_note 103 turns the note-103 phrase into star power; the TrackHash equals song-ini-modifiers-mid-defaults, whose phrase is on note 116.',
			modifierMidi(103), songIni([...songIniBase, 'multiplier_note = 103'])),
		midiWithIni('song-ini-multiplier-note-absent',
			'C11: without multiplier_note a single note-103 phrase stays a solo.',
			modifierMidi(103), songIni(songIniBase)),
		midiWithIni('song-ini-five-lane-over-pro',
			'Drums: song.ini five_lane_drums and pro_drums together make the chart five-lane, not pro.',
			midi([fourPadDrums()]), songIni([...songIniBase, 'pro_drums = True', 'five_lane_drums = 1'])),
		...olderNameCases(),
	]
}

/**
 * C21: `pro_drum` and `star_power_note` are older names of `pro_drums` and `multiplier_note`. The older name is read,
 * as its tag would be, only when the tag has no line in the `[song]` section; a line of the tag wins whatever its value
 * and wherever it is.
 */
function olderNameCases(): AuthoredSongCase[] {
	return [
		midiWithIni('song-ini-pro-drum-older-name',
			'C21: without a pro_drums line, PRO_DRUM = true, in any letter case, makes the drums pro; the drums TrackHash equals song-ini-modifiers-booleans\'s, whose pro_drums is -1.',
			midi([fourPadDrums()]), songIni([...songIniBase, 'PRO_DRUM = true'])),
		midiWithIni('song-ini-pro-drums-blank-over-pro-drum',
			'C21: a blank pro_drums line is read, as not set, so pro_drum = True after it is not, and the drums are not pro.',
			midi([fourPadDrums()]), songIni([...songIniBase, 'pro_drums =', 'pro_drum = True'])),
		midiWithIni('song-ini-star-power-note-older-name',
			'C21: without a multiplier_note line, star_power_note = 103 turns the note-103 phrase into star power; the TrackHash equals song-ini-multiplier-note-103\'s.',
			modifierMidi(103), songIni([...songIniBase, 'star_power_note = 103'])),
		midiWithIni('song-ini-multiplier-note-over-star-power-note',
			'C21: multiplier_note = 0 is read, though star_power_note = 103 comes after it, so the single note-103 phrase stays a solo; the TrackHash equals song-ini-multiplier-note-absent\'s.',
			modifierMidi(103), songIni([...songIniBase, 'multiplier_note = 0', 'star_power_note = 103'])),
		midiWithIni('song-ini-star-power-note-last-line',
			'C21: of two star_power_note lines, the last, 103, is read, as for any key; the TrackHash equals song-ini-multiplier-note-103\'s.',
			modifierMidi(103), songIni([...songIniBase, 'star_power_note = 116', 'star_power_note = 103'])),
		midiWithIni('song-ini-star-power-note-invalid',
			'C21: star_power_note = 50 is read as multiplier_note = 50 would be, as 0, so the single note-103 phrase stays a solo; the TrackHash equals song-ini-multiplier-note-absent\'s.',
			modifierMidi(103), songIni([...songIniBase, 'star_power_note = 50'])),
	]
}

function durationCases(): AuthoredSongCase[] {
	return [
		{
			id: 'song-duration-tempo-change-in-added-beat',
			purpose: 'C12: the song duration adds one beat after the last note end and converts it through a tempo change inside that beat.',
			files: [{
				name: 'notes.chart',
				bytes: chart({ Song: ['Resolution = 192'], SyncTrack: ['0 = B 120000', '0 = TS 4', '288 = B 60000'], Events: [], ExpertSingle: ['0 = N 0 192'] }),
			}],
		},
		{
			id: 'song-duration-latest-note-across-tracks',
			purpose: 'C12: the song duration starts from the latest note end of any track; each track duration uses its own last note end and no added beat.',
			files: [{ name: 'notes.chart', bytes: songChart([], { ExpertSingle: ['0 = N 0 192'], EasyDoubleBass: ['384 = N 0 192'] }) }],
		},
		{
			id: 'song-duration-rounding-and-track-minimum',
			purpose: 'C12: at resolution 3 and 25 BPM the conversion lands just above 2400 ms and rounds up once; a track whose last note ends at tick 0 lasts 1 ms.',
			files: [{
				name: 'notes.chart',
				bytes: chart({ Song: ['Resolution = 3'], SyncTrack: ['0 = B 25000', '0 = TS 4'], Events: [], ExpertSingle: ['0 = N 0 0'] }),
			}],
		},
		midiWithIni('song-duration-midi-sustain-and-tempo',
			'C12: a MIDI sustain longer than the cutoff ends the content, after a change to 200 BPM. Converting end tick 2400 needs the StrikeCore bit increment (1.9 s becomes 1.9000000000000001 s), so the song lasts 1901 ms.',
			midi([midiTrack('PART GUITAR', [...note(0, 96, 10), ...note(1440, 97, 480)])], 480, midiTrack('', [
				{ tick: 0, event: { deltaTime: 0, type: 'setTempo', microsecondsPerBeat: 500000 } },
				{ tick: 0, event: { deltaTime: 0, type: 'timeSignature', numerator: 4, denominator: 4, metronome: 24, thirtyseconds: 8 } },
				{ tick: 960, event: { deltaTime: 0, type: 'setTempo', microsecondsPerBeat: 300000 } },
			])),
			songIni(songIniBase)),
	]
}

/** Green, red and yellow guitar notes a beat apart at 480 ticks per beat, the content of both tempo-rounding vectors. */
const tempoRoundingNotes: readonly (readonly [tick: number, fret: number])[] = [[0, 0], [480, 1], [960, 2]]

/**
 * C16: `.chart` stores 140 BPM as `B 140000` and `.mid` as 428571 microseconds per beat, 140.00014 BPM. Both round
 * to 140.000, so the two folders have equal TrackHashes and durations.
 */
function tempoRoundingCases(): AuthoredSongCase[] {
	return [
		{
			id: 'song-tempo-rounding-chart',
			purpose: 'C16: a .chart at B 140000; its TrackHash and durations equal song-tempo-rounding-mid.',
			files: [
				{
					name: 'notes.chart',
					bytes: chart({
						Song: ['Resolution = 480'],
						SyncTrack: ['0 = B 140000', '0 = TS 4'],
						Events: [],
						ExpertSingle: tempoRoundingNotes.map(([tick, fret]) => `${tick} = N ${fret} 0`),
					}),
				},
				{ name: 'song.ini', bytes: songIni(songIniBase) },
			],
		},
		midiWithIni('song-tempo-rounding-mid',
			'C16: a .mid at 428571 microseconds per beat, which rounds to 140.000 BPM; its TrackHash and durations equal song-tempo-rounding-chart.',
			midi([midiTrack('PART GUITAR', tempoRoundingNotes.flatMap(([tick, fret]) => note(tick, 96 + fret, 10)))], 480, midiTrack('', [
				{ tick: 0, event: { deltaTime: 0, type: 'setTempo', microsecondsPerBeat: 428571 } },
				{ tick: 0, event: { deltaTime: 0, type: 'timeSignature', numerator: 4, denominator: 4, metronome: 24, thirtyseconds: 8 } },
			])),
			songIni(songIniBase)),
	]
}

/**
 * C18: a flammed kick and yellow, then an unflammed yellow, written with `N 109` in `.chart` and with MIDI's flam note
 * in `.mid`. The two folders have equal TrackHashes.
 */
function flamConversionCases(): AuthoredSongCase[] {
	return [
		{
			id: 'song-flam-chart',
			purpose: 'C18: .chart flam as N 109 on the tick; its TrackHash equals song-flam-mid.',
			files: [
				{
					name: 'notes.chart',
					bytes: chart({
						Song: ['Resolution = 480'],
						SyncTrack: ['0 = B 120000', '0 = TS 4'],
						Events: [],
						ExpertDrums: ['0 = N 0 0', '0 = N 2 0', '0 = N 109 0', '480 = N 2 0'],
					}),
				},
				{ name: 'song.ini', bytes: songIni(songIniBase) },
			],
		},
		midiWithIni('song-flam-mid',
			'C18: .mid flam as note 109 over the same notes; its TrackHash equals song-flam-chart.',
			midi([midiTrack('PART DRUMS', [...note(0, 96, 10), ...note(0, 98, 10), ...note(0, 109, 10), ...note(480, 98, 10)])], 480, midiTrack('', [
				{ tick: 0, event: { deltaTime: 0, type: 'setTempo', microsecondsPerBeat: 500000 } },
				{ tick: 0, event: { deltaTime: 0, type: 'timeSignature', numerator: 4, denominator: 4, metronome: 24, thirtyseconds: 8 } },
			])),
			songIni(songIniBase)),
	]
}

/**
 * A song folder's `.mid` drums without tom markers are pro when song.ini sets `diff_drums_real`, a number of 0 or
 * above (a negative number means not set), and has no `pro_drums` line, by its own name or its older one, whatever its
 * value.
 */
function diffDrumsRealSongCases(): AuthoredSongCase[] {
	const drums = midi([fourPadDrums()])
	const pro = 'the drums are pro, every pad but red a cymbal; the drums TrackHash equals song-ini-pro-drum-older-name\'s'
	const fourLane = 'the drums are 4-lane; the drums TrackHash equals song-ini-pro-drums-blank-over-pro-drum\'s'
	return [
		midiWithIni('song-ini-diff-drums-real',
			`.mid drums without tom markers, diff_drums_real = 4 and no pro_drums: ${pro}.`,
			drums, songIni([...songIniBase, 'diff_drums_real = 4'])),
		midiWithIni('song-ini-diff-drums-real-zero',
			`.mid drums without tom markers, diff_drums_real = 0, a difficulty, and no pro_drums: ${pro}.`,
			drums, songIni([...songIniBase, 'diff_drums_real = 0'])),
		midiWithIni('song-ini-diff-drums-real-minus-one',
			`.mid drums without tom markers and diff_drums_real = -1, which isn't set: ${fourLane}.`,
			drums, songIni([...songIniBase, 'diff_drums_real = -1'])),
		midiWithIni('song-ini-diff-drums-real-minus-two',
			`.mid drums without tom markers and diff_drums_real = -2, a negative value other than -1, which isn't set either: ${fourLane}.`,
			drums, songIni([...songIniBase, 'diff_drums_real = -2'])),
		midiWithIni('song-ini-diff-drums-real-pro-drums-false',
			`.mid drums without tom markers, diff_drums_real = 4 and pro_drums = False: ${fourLane}.`,
			drums, songIni([...songIniBase, 'diff_drums_real = 4', 'pro_drums = False'])),
		midiWithIni('song-ini-diff-drums-real-pro-drums-blank',
			`.mid drums without tom markers, diff_drums_real = 4 and a blank pro_drums, a pro_drums line all the same: ${fourLane}.`,
			drums, songIni([...songIniBase, 'diff_drums_real = 4', 'pro_drums ='])),
		midiWithIni('song-ini-diff-drums-real-pro-drum-false',
			`.mid drums without tom markers, diff_drums_real = 4 and the older name pro_drum = False: ${fourLane}.`,
			drums, songIni([...songIniBase, 'diff_drums_real = 4', 'pro_drum = False'])),
		{
			id: 'song-ini-diff-drums-real-chart',
			purpose: '.chart drums without cymbal markers, diff_drums_real = 4 and no pro_drums: the drums are 4-lane, since the rule is for .mid only.',
			files: [
				{ name: 'notes.chart', bytes: songChart([], { ExpertDrums: ['0 = N 1 0', '192 = N 2 0', '384 = N 3 0', '576 = N 4 0'] }) },
				{ name: 'song.ini', bytes: songIni([...songIniBase, 'diff_drums_real = 4']) },
			],
		},
	]
}

export const songCases: readonly AuthoredSongCase[] = [
	...metadataCases(),
	...membershipCases(),
	...modifierCases(),
	...diffDrumsRealSongCases(),
	...durationCases(),
	...tempoRoundingCases(),
	...flamConversionCases(),
]
