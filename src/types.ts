/**
 * A single file from a chart folder: the (case-preserved) file name and the
 * raw bytes. Every scan-chart API that takes "a chart folder" takes a
 * `File[]` of this shape.
 */
export interface File {
	fileName: string
	data: Uint8Array
}

export interface ScanChartConfig {
	/**
	 * Set this to false to skip calculating `ScannedChart.md5`. It will be set to 'md5 calculation skipped' instead.
	 *
	 * Default: `true`.
	 */
	includeMd5?: boolean

	/**
	 * Set this to true to calculate `ScannedChart.notesData.trackHashes[].btrack`. Otherwise, it will have the value `null`.
	 *
	 * Default: `false`.
	 */
	includeBTrack?: boolean

	/**
	 * Set this to false to skip parsing `ScannedChart.albumArt`. It will be set to `null` instead.
	 *
	 * Default: `true`.
	 */
	includeAlbumArt?: boolean
}

export interface ScannedChart {
	/** An MD5 hash of the names and binary contents of every file in the chart. */
	md5: string
	/** A blake3 hash of just the chart file and the .ini modifiers that impact chart parsing. If this changes, the in-game score is reset. */
	chartHash: string
	/**
	 * The canonical 20260801 SongHash, as unpadded base64url. It identifies the song on leaderboards and covers the
	 * song's metadata, `songDurationMs`, and the TrackHash of every track in `notesData.trackHashes`.
	 * `null` if the chart couldn't be parsed, or if the canonical profile rejected it (see the `badChartIdentity` folder issue).
	 */
	songHash: string | null
	/**
	 * The canonical song duration in milliseconds: the time at song speed 1.0 of the latest note end across every
	 * track plus one quarter-note, rounded up. It doesn't depend on audio or `song_length`. `null` when `songHash` is.
	 */
	songDurationMs: number | null
	/** If the chart is able to be played in-game. This is `false` if `notesData` is `null`. */
	playable: boolean

	/** Metadata read from the chart's song.ini or .chart [Song] section. */
	metadata: ScannedChartMetadata

	/** The chart's album art, or `null` if there is no album art. */
	albumArt: AlbumArt | null
	/** Data describing properties of the .chart or .mid file, or `null` if the .chart or .mid file doesn't exist or couldn't be parsed. */
	notesData: NotesData | null
	/** Issues with the chart files. */
	folderIssues: { folderIssue: FolderIssueType; description: string }[]
	/** Issues with the chart's metadata. */
	metadataIssues: { metadataIssue: MetadataIssueType; description: string }[]
	/** `true` if the chart has a video background. */
	hasVideoBackground: boolean
}

/** Song metadata read from song.ini or from a .chart file's [Song] section. */
export interface ScannedChartMetadata {
	/** The song name. */
	name?: string
	/** The song artist. */
	artist?: string
	/** The song album. */
	album?: string
	/** The song genre. */
	genre?: string
	/** The song year. */
	year?: string
	/** The chart's charter(s). */
	charter?: string
	/** The length of the chart's audio, in milliseconds. If there are stems, this is the length of the longest stem. */
	song_length?: number
	/** The difficulty rating of the chart as a whole. Usually an integer between 0 and 6 (inclusive) */
	diff_band?: number
	/** The difficulty rating of the lead guitar chart. Usually an integer between 0 and 6 (inclusive) */
	diff_guitar?: number
	/** The difficulty rating of the co-op guitar chart. Usually an integer between 0 and 6 (inclusive) */
	diff_guitar_coop?: number
	/** The difficulty rating of the rhythm guitar chart. Usually an integer between 0 and 6 (inclusive) */
	diff_rhythm?: number
	/** The difficulty rating of the bass guitar chart. Usually an integer between 0 and 6 (inclusive) */
	diff_bass?: number
	/** The difficulty rating of the drums chart. Usually an integer between 0 and 6 (inclusive) */
	diff_drums?: number
	/**
	 * The difficulty rating of the Phase Shift "real drums" chart. Usually an integer between 0 and 6 (inclusive). It also
	 * makes a `.mid` chart's drums pro when they would otherwise be 4-lane and song.ini has no `pro_drums` line.
	 */
	diff_drums_real?: number
	/** The difficulty rating of the keys chart. Usually an integer between 0 and 6 (inclusive) */
	diff_keys?: number
	/** The difficulty rating of the GHL (6-fret) keys chart. Usually an integer between 0 and 6 (inclusive) */
	diff_keys_ghl?: number
	/** The difficulty rating of the GHL (6-fret) lead guitar chart. Usually an integer between 0 and 6 (inclusive) */
	diff_guitarghl?: number
	/** The difficulty rating of the GHL (6-fret) co-op guitar chart. Usually an integer between 0 and 6 (inclusive) */
	diff_guitar_coop_ghl?: number
	/** The difficulty rating of the GHL (6-fret) rhythm guitar chart. Usually an integer between 0 and 6 (inclusive) */
	diff_rhythm_ghl?: number
	/** The difficulty rating of the GHL (6-fret) bass guitar chart. Usually an integer between 0 and 6 (inclusive) */
	diff_bassghl?: number
	/** The difficulty rating of the vocals chart. Usually an integer between 0 and 6 (inclusive) */
	diff_vocals?: number
	/** The number of milliseconds into the song where the chart's audio preview should start playing. */
	preview_start_time?: number
	/** The number of milliseconds into the song where the chart's audio preview should stop playing. */
	preview_end_time?: number
	/** The name of the icon to be displayed on the chart. Usually represents a charter or setlist. */
	icon?: string
	/** A text phrase that will be displayed before the chart begins. */
	loading_phrase?: string
	/** The ordinal position of the song on the album. This is `undefined` if it's not on an album. */
	album_track?: number
	/** The ordinal position of the chart in its setlist. This is `undefined` if it's not on a setlist. */
	playlist_track?: number
	/** The playlist Clone Hero lists the chart under. Without it, Clone Hero makes one from the chart's folder path. */
	playlist?: string
	/** A playlist within `playlist`. */
	sub_playlist?: string
	/** `true` if the chart is a modchart. This only affects how the chart is filtered and displayed, and doesn't impact gameplay. */
	modchart?: boolean
	/** `true` if the chart's lyrics are explicit. Clone Hero shows a badge for it. */
	explicit_lyrics?: boolean
	/** The amount of time the game should delay the start of the track in milliseconds. */
	delay?: number
	/** The amount of time the game should delay the start of the track in seconds. */
	chart_offset?: number
	/** Overrides the default HOPO threshold with a specified value in ticks. Only applies to .mid charts. */
	hopo_frequency?: number
	/** Sets the HOPO threshold to be a 1/8th step. Only applies to .mid charts. */
	eighthnote_hopo?: boolean
	/** Overrides the .mid note number for Star Power on 5-Fret Guitar. Valid values are 103 and 116. Only applies to .mid charts. */
	multiplier_note?: number
	/**
	 * For .mid charts, setting this causes any sustains shorter than the threshold (in number of ticks) to be reduced to length 0.
	 * By default, this happens to .mid sustains shorter than 1/12 step.
	 */
	sustain_cutoff_threshold?: number
	/**
	 * In ticks: a note less than this after a chord moves to the chord's tick and joins it, keeping its own sustain.
	 * Any negative value, -1 by default, selects the default: a .mid chart snaps notes 1 to 10 ticks after a chord on
	 * every instrument but drums, and a .chart chart snaps none. 0 snaps nothing.
	 */
	chord_snap_threshold?: number
	/**
	 * The amount of time that should be skipped from the beginning of the video background in milliseconds.
	 * A negative value will delay the start of the video by that many milliseconds.
	 */
	video_start_time?: number
	/** `true` if the "drums" track should be interpreted as 5-lane drums. */
	five_lane_drums?: boolean
	/** `true` if the "drums" track should be interpreted as 4-lane pro drums. */
	pro_drums?: boolean
	/**
	 * `true` if the chart's end events should be used to end the chart early. Most games will ignore this,
	 * and instead use end events if and only if they are between the last note and the end of the audio.
	 */
	end_events?: boolean
}

export interface AlbumArt {
	/** The album art file's bytes, as written. */
	data: Uint8Array
	/** The MD5 hash of `data`. */
	md5: string
}

export interface NotesData {
	/** The list of instruments that contain more than zero notes. */
	instruments: Instrument[]
	/** The type of drums that are charted. `null` if drums are not charted. */
	drumType: DrumType | null
	/** If a solo section event occurs in any track. */
	hasSoloSections: boolean
	/** If the chart contains any lyric events. */
	hasLyrics: boolean
	/** If the chart contains a "vocals" track. */
	hasVocals: boolean
	/** If a forced note event occurs in any track. */
	hasForcedNotes: boolean
	/** If a tap note event occurs in any track. */
	hasTapNotes: boolean
	/** If an open note event occurs in any track. */
	hasOpenNotes: boolean
	/** If a 2xKick event occurs in any "drums" track. */
	has2xKick: boolean
	/** If a single or double roll lane event occurs in any "drums" track, or a trill or tremolo lane event occurs in any 5-fret track. */
	hasFlexLanes: boolean
	/** Issues detected in the chart file. */
	chartIssues: {
		/** `null` if the issue applies to all instruments. */
		instrument: Instrument | null
		/** `null` if the issue applies to all difficulties. */
		difficulty: Difficulty | null
		noteIssue: ChartIssueType
		description: string
	}[]
	/** The number of individual notes in the chart. Does not include star power, solo markers, or activation lanes. */
	noteCounts: {
		instrument: Instrument
		difficulty: Difficulty
		count: number
	}[]
	/** The one-second region in each track where the notes-per-second is highest. */
	maxNps: {
		instrument: Instrument
		difficulty: Difficulty
		/** Time of the first note in the high NPS region, in milliseconds. Rounded to 3 decimal places. */
		time: number
		/** The notes-per-second in this region. */
		nps: number
	}[]
	/**
	 * The canonical 20260801 TrackHash of each track that has at least one note, in SongHash order (by instrument,
	 * then Easy to Expert). A TrackHash changes if and only if the track changes in a way that impacts scoring or
	 * difficulty, so games can use it to decide which charts share a leaderboard. Empty if the canonical profile
	 * rejected the chart (see the `badChartIdentity` folder issue).
	 */
	trackHashes: {
		instrument: Instrument
		difficulty: Difficulty
		/** The canonical TrackHash, as unpadded base64url. */
		hash: string
		/** The track's `CHNF/20260801` BTrack. `hash` is derived from it. `null` if `ScanChartConfig.includeBTrack` is `false`. */
		btrack: Uint8Array<ArrayBuffer> | null
	}[]
	/** MD5 hash of the chart's tempo map, including BPM markers and time signature markers. */
	tempoMapHash: string
	/** The number of BPM markers in the chart. */
	tempoMarkerCount: number
	/**
	 * The amount of time between the chart's first and last note starts in milliseconds. Rounded to 3 decimal places.
	 * If there are multiple tracks, the first note start is the earliest first note across all the tracks,
	 * and the last note start is the latest last note across all the tracks.
	 */
	effectiveLength: number
}

export type Instrument = (typeof instruments)[number]
export const instruments = [
	'guitar', // Lead Guitar
	'guitarcoop', // Co-op Guitar
	'rhythm', // Rhythm Guitar
	'bass', // Bass Guitar
	'drums', // Drums
	'keys', // Keys
	'guitarghl', // GHL (6-fret) Lead Guitar
	'guitarcoopghl', // GHL (6-fret) Co-op Guitar
	'rhythmghl', // GHL (6-fret) Rhythm Guitar
	'bassghl', // GHL (6-fret) Bass Guitar
	'keysghl', // GHL (6-fret) Keys
] as const

export type InstrumentType = (typeof instrumentTypes)[keyof typeof instrumentTypes]
export const instrumentTypes = {
	sixFret: 0,
	fiveFret: 1,
	drums: 2,
} as const
export function getInstrumentType(instrument: Instrument) {
	if (instrument === 'drums') {
		return instrumentTypes.drums
	} else if (instrument === 'guitarghl' || instrument === 'guitarcoopghl' || instrument === 'rhythmghl' || instrument === 'bassghl' || instrument === 'keysghl') {
		return instrumentTypes.sixFret
	} else {
		return instrumentTypes.fiveFret
	}
}

export type DrumType = (typeof drumTypes)[keyof typeof drumTypes]
export const drumTypes = {
	fourLane: 0,
	fourLanePro: 1,
	fiveLane: 2,
} as const

export type Difficulty = (typeof difficulties)[number]
export const difficulties = ['expert', 'hard', 'medium', 'easy'] as const

export type ChartIssueType =
	| 'misalignedTimeSignature' // This time signature marker doesn't appear at the start of a measure
	| 'noNotes' // This chart has no notes
	| 'noExpert' // One of this chart's instruments has Easy, Medium, or Hard charted but not Expert
	| 'difficultyNotReduced' // The notes of this difficulty are identical to the notes of a higher difficulty
	| 'isDefaultBPM' // This chart has only one 120 BPM marker and only one 4/4 time signature
	| 'noSections' // This chart has no sections
	| 'badEndEvent' // This end event is in an invalid location and will be ignored by most games
	| 'smallLeadingSilence' // This track has a note that is less than 2000ms after the start of the track
	| 'noStarPower' // This track has no star power (not included if there are fewer than 50 notes or the song is less than a minute)
	| 'emptyStarPower' // This star power phrase does not apply to any notes
	| 'badStarPower' // This star power is being ignored due to the .ini "multiplier_note" setting
	| 'emptySoloSection' // This solo section does not contain any notes
	| 'noDrumActivationLanes' // This track has no activation lanes (not included if there are fewer than 50 notes or the song is less than a minute)
	| 'emptyFlexLane' // This flex lane does not apply to any notes
	| 'difficultyForbiddenNote' // This is a note or drum lane that isn't allowed on the track's difficulty
	| 'invalidChord' // The use of this type of chord is strongly discouraged
	| 'brokenNote' // This note is so close to the previous note that this was likely a charting mistake
	| 'badSustainGap' // This note is not far enough ahead of the previous sustain
	| 'babySustain' // The sustain on this note is too short
	| 'invalidLyric' // A lyric event was found on the EVENTS track in a .mid chart and will not be displayed
	| 'invalidPhraseStart' // A phrase_start text event was found on the EVENTS track in a .mid chart (vocal phrases use MIDI notes 105/106 on PART VOCALS, not text events)
	| 'invalidPhraseEnd' // A phrase_end text event was found on the EVENTS track in a .mid chart (vocal phrases use MIDI notes 105/106 on PART VOCALS, not text events)
	| 'chartOffset' // The .chart [Song] Offset isn't 0
	| 'emptyTrack' // This instrument section or track has no notes, so games don't list it
	| 'greenDrumPair' // In this pro drums chart, a 5-lane green note shares a tick with a green note, which games read differently
	| 'misplacedLyricSymbol' // This lyric has a "-" or "+" that isn't at its end, which Clone Hero and YARG read differently

export type FolderIssueType =
	| 'noMetadata' // This chart doesn't have "song.ini"
	| 'invalidIni' // .ini file is not named "song.ini"
	| 'invalidMetadata' // "song.ini" doesn't have a "[Song]" section
	| 'badIniLine' // This line in "song.ini" couldn't be parsed
	| 'multipleIniFiles' // This chart has multiple .ini files
	| 'noAlbumArt' // This chart doesn't have album art
	| 'albumArtSize' // This chart's album art is not square, or not a size ScanOptions.albumArtSizes accepts
	| 'badAlbumArt' // This chart's album art couldn't be parsed
	| 'multipleAlbumArt' // This chart has multiple album art files
	| 'noAudio' // This chart doesn't have an audio file
	| 'invalidAudio' // Audio file is not a valid audio stem name
	| 'multipleAudio' // This chart has multiple audio files of the same stem
	| 'noChart' // This chart doesn't have "notes.chart"/"notes.mid"
	| 'invalidChart' // .chart/.mid file is not named "notes.chart"/"notes.mid"
	| 'badChart' // This chart's .chart/.mid file couldn't be parsed
	| 'badChartIdentity' // The canonical identity profile rejected this chart, so it has no TrackHashes or SongHash
	| 'multipleChart' // This chart has multiple .chart/.mid files
	| 'badVideo' // This chart has a video background that will not work on Linux
	| 'multipleVideo' // This chart has multiple video background files
	| 'unrecognizedFile' // No game reads this file
	| 'fileNameCase' // This album art, background or video file name matches only when lowercased
	| 'folderSize' // This chart's files total more than Chorus Encore scans
	| 'audioFormat' // This audio file isn't Opus, the recommended format
	| 'singleAudioName' // This chart's only audio file is named neither "song" nor "guitar"
	| 'discouragedAudio' // This chart has preview audio
	// Found reading the media files' headers, only with ScanOptions.mediaIssues
	| 'extensionMismatch' // This audio or image file's extension doesn't match its content
	| 'audioBitrate' // This audio file's bitrate isn't the recommended one
	| 'backgroundSize' // This background image is smaller than 1280x720
	| 'videoCodec' // This .webm video isn't VP8, which Clone Hero needs

export type MetadataIssueType =
	| 'missingValue' // Metadata is missing a required value
	| 'invalidValue' // Metadata property was set to an unsupported value
	| 'extraValue' // Metadata contains a property that should not be included
	| 'iniLayout' // "song.ini" has a line before "[song]", a second "[song]" section, another section, or a comment that doesn't start with ";"
	| 'iniTagOrder' // The tags of "song.ini" aren't in the standard order; only with ScanOptions.styleNotes
	| 'blankIniValue' // A "song.ini" number is -1, or a text value is blank; only with ScanOptions.styleNotes
	| 'blankIniNumber' // A "song.ini" number is blank, which Clone Hero reads as not set and YARG as 0
	| 'quotedIniValue' // A "song.ini" value is in quotes
	| 'unknownIniTag' // "song.ini" has a tag no game reads
	| 'missingSongLength' // "song.ini" doesn't set song_length
	| 'shortSongLength' // song_length is shorter than the end of the chart's last note
	| 'missingAlbumTrack' // "song.ini" doesn't set album_track, and the album isn't a single
	| 'difficultyRange' // A difficulty rating is outside 0 to 10
	| 'iconName' // The icon isn't written as an icon's name
	| 'missingExplicitLyrics' // The lyrics hold a strong word, and explicit_lyrics isn't True
	| 'deprecatedIniTag' // A tag only older charts need changes how the chart reads
	| 'redundantDrumType' // pro_drums or five_lane_drums sets the drum type games already read
	| 'defaultIniValue' // A "song.ini" value changes nothing: games read the song the same without it; only with ScanOptions.styleNotes
	| 'songLengthMismatch' // song_length is far from the longest audio file's length; only with ScanOptions.mediaIssues
	// Guesses about the metadata's style, reported only with ScanOptions.metadataStyle
	| 'creditSeparator' // The charter value lists several names joined with something other than " & "
	| 'uncreditedPartCharter' // A part credit key, such as charter_drums, names someone the charter value doesn't
	| 'textSpacing' // A value has two spaces in a row
	| 'featuringFormat' // A featured artist isn't in a title tag on the song name
	| 'titleTagOrder' // A title tag that tells charts apart comes before one that belongs to the song
	| 'bracketTitleTag' // The song name has a title tag in brackets
	| 'multipleGenres' // The genre value lists more than one genre
	| 'yearFormat' // The year value isn't four digits
	| 'singleAlbum' // A single's album isn't written as the song name followed by " - (Single)"
