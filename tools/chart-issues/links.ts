// For each issue code, the places in the Charting docs that say how to fix it: the heading of a rule, and the
// expandable section under it when the rule is in one (an expandable section has no address of its own). An empty list
// means no page says how to fix it yet.
import type { IssueCode } from '../../src/issues'

/** The public share of the Charting docs, whose page addresses scan-chart's comments cite too. */
export const SHARE = 'https://docs.enchor.us/share/e7g7a5j1ot'

/** A place a rule is: its page and heading in the share, and the title of the expandable section it's in, if any. */
export interface RuleLink {
	readonly href: string
	readonly expandable?: string
}

const at = (page: string) => (heading: string, expandable?: string): RuleLink => ({ href: `${SHARE}/p/${page}#${heading}`, ...expandable ? { expandable } : {} })
const guidelines = at('charting-guidelines-CrWvaq6nLm')
const songFolders = at('files-in-a-song-folder-X9QCkS6pIj')
const chartSyntax = at('syntax-qW9LN5jaPE')
const chartSong = at('song-YVJgHnzGEu')
const chartEvents = at('events-fgKhw3GD2l')
const chartSections = at('instrument-sections-M00JCm3ENV')
const chartModifiers = at('note-modifiers-GzVCwq0nKW')
const chartPhrases = at('phrases-KTjoGUMwAq')
const chartDrums = at('drums-PuJoIZoOlb')
const chartSyncTrack = at('synctrack-jUIhHaRrrb')
const btrack = at('btrack-and-trackhash-nH5r77Xho2')
const midStructure = at('structure-eeppkE4r2l')
const midEvents = at('events-track-c1uRoYYk8d')
const midTracks = at('instrument-tracks-RlRKXYUIIn')
const midModifiers = at('note-modifiers-BBrFXDmrBK')
const midPhrases = at('phrases-JCjxxyKulU')
const midDrums = at('drums-QbD064cZlB')
const midVocals = at('vocals-and-harmonies-ibhuqecDbR')
const midPairing = at('note-pairing-7ulu58jSgM')
const iniSyntax = at('syntax-K4kkCe2gnl')
const iniMetadata = at('metadata-1onHPiR7BG')
const iniSettings = at('settings-2pgeMbCnzy')
const nonstandardFiles = at('nonstandard-files-zdaFl4zNoS')

const emptyPhrase = [chartPhrases('invalid-forms', 'A phrase that covers no notes'), midPhrases('invalid-forms', 'A phrase that covers no notes')]
const eventsTrackLyrics = [midEvents('invalid-forms', 'Lyrics or phrase events in EVENTS')]

export const issueLinks: { readonly [code in IssueCode]: readonly RuleLink[] } = {
	// Folder issues
	noMetadata: [songFolders('songini'), songFolders('invalid-forms', 'No song.ini')],
	invalidIni: [songFolders('songini'), songFolders('file-names'), songFolders('invalid-forms', 'A file name in another letter case, such as Song.ini')],
	invalidMetadata: [iniSyntax('the-song-section'), iniSyntax('encoding'), iniSyntax('invalid-forms', 'No [song] section')],
	badIniLine: [iniSyntax('lines'), iniSyntax('invalid-forms', 'A line without =')],
	multipleIniFiles: [songFolders('songini')],
	noAlbumArt: [songFolders('art-and-video')],
	albumArtSize: [songFolders('art-and-video')],
	badAlbumArt: [songFolders('art-and-video')],
	multipleAlbumArt: [songFolders('art-and-video')],
	noAudio: [songFolders('audio'), songFolders('invalid-forms', 'No audio file')],
	invalidAudio: [songFolders('audio'), songFolders('invalid-forms', 'A file name in another letter case, such as Song.ini')],
	multipleAudio: [songFolders('audio'), songFolders('invalid-forms', 'Two audio files with one name, such as guitar.ogg and guitar.opus')],
	noChart: [songFolders('the-chart')],
	invalidChart: [songFolders('the-chart'), songFolders('invalid-forms', 'A chart file with another name, such as song.mid')],
	badChart: [chartSyntax('invalid-forms'), midStructure('invalid-forms')],
	badChartIdentity: [btrack('invalid-forms', 'A chart with a number too large to hash'), chartSyncTrack('invalid-forms', 'A tempo, numerator or exponent too large')],
	multipleChart: [songFolders('the-chart')],
	badVideo: [songFolders('art-and-video')],
	multipleVideo: [songFolders('art-and-video')],
	unrecognizedFile: [songFolders('files'), guidelines('files')],
	fileNameCase: [songFolders('file-names'), songFolders('invalid-forms', 'A file name in another letter case, such as Song.ini')],
	folderSize: [guidelines('files')],
	audioFormat: [songFolders('audio')],
	singleAudioName: [songFolders('audio')],
	discouragedAudio: [songFolders('deprecated')],
	extensionMismatch: [songFolders('audio'), songFolders('art-and-video')],
	audioBitrate: [songFolders('audio')],
	backgroundSize: [songFolders('art-and-video')],
	videoCodec: [songFolders('art-and-video')],
	// Metadata issues
	missingValue: [iniMetadata('the-song'), iniMetadata('difficulties')],
	invalidValue: [iniSyntax('values'), iniSettings('invalid-forms'), iniMetadata('read-by-tools')],
	extraValue: [iniMetadata('difficulties')],
	iniLayout: [iniSyntax('the-song-section'), iniSyntax('comments'), iniSyntax('invalid-forms', 'Lines before [song]')],
	iniTagOrder: [iniSyntax('key-order')],
	blankIniValue: [iniSyntax('values-that-mean-not-set'), iniSyntax('invalid-forms', 'A blank value')],
	blankIniNumber: [iniSyntax('values-that-mean-not-set'), iniSyntax('invalid-forms', 'A blank value')],
	quotedIniValue: [iniSyntax('key-lines'), iniSyntax('invalid-forms', 'Quotation marks around a value')],
	unknownIniTag: [iniMetadata('ignored'), iniSettings('ignored')],
	missingSongLength: [iniMetadata('song_length')],
	shortSongLength: [iniMetadata('song_length')],
	missingAlbumTrack: [iniMetadata('album_track-and-playlist_track')],
	difficultyRange: [iniMetadata('difficulties')],
	iconName: [iniMetadata('icon')],
	missingExplicitLyrics: [iniMetadata('explicit_lyrics')],
	deprecatedIniTag: [iniSettings('deprecated'), iniMetadata('deprecated')],
	redundantDrumType: [iniSettings('drum-type')],
	defaultIniValue: [iniMetadata('modchart'), iniMetadata('read-by-yarg-only'), iniSettings('drum-type'), iniSettings('ignored')],
	songLengthMismatch: [iniMetadata('song_length')],
	creditSeparator: [iniMetadata('text-values'), iniMetadata('charter')],
	uncreditedPartCharter: [iniMetadata('part-credits')],
	textSpacing: [iniMetadata('text-values')],
	featuringFormat: [iniMetadata('name')],
	titleTagOrder: [iniMetadata('name')],
	bracketTitleTag: [iniMetadata('name')],
	multipleGenres: [iniMetadata('genre')],
	yearFormat: [iniMetadata('year')],
	singleAlbum: [iniMetadata('album')],
	// Chart issues
	misalignedTimeSignature: [guidelines('tempo-map-and-sync')],
	noNotes: [chartSections('tracks'), midTracks('difficulties')],
	noExpert: [guidelines('expert')],
	difficultyNotReduced: [guidelines('lower-difficulties')],
	isDefaultBPM: [guidelines('tempo-map-and-sync'), iniMetadata('read-by-tools')],
	noSections: [guidelines('practice-sections'), chartEvents('practice-sections'), midEvents('practice-sections')],
	badEndEvent: [chartEvents('the-end-of-the-song'), midEvents('the-end-of-the-song')],
	smallLeadingSilence: [guidelines('leading-silence')],
	noStarPower: [guidelines('star-power')],
	emptyStarPower: emptyPhrase,
	badStarPower: [iniSettings('deprecated')],
	emptySoloSection: emptyPhrase,
	noDrumActivationLanes: [guidelines('drum-fills')],
	emptyFlexLane: emptyPhrase,
	difficultyForbiddenNote: [guidelines('lower-difficulties'), chartDrums('double-kicks'), midDrums('double-kicks')],
	invalidChord: [guidelines('chords')],
	brokenNote: [guidelines('notes-close-together')],
	badSustainGap: [guidelines('sustain-gaps')],
	babySustain: [guidelines('short-sustains')],
	invalidLyric: eventsTrackLyrics,
	invalidPhraseStart: eventsTrackLyrics,
	invalidPhraseEnd: eventsTrackLyrics,
	chartOffset: [chartSong('deprecated'), guidelines('leading-silence')],
	emptyTrack: [chartSections('tracks'), midTracks('difficulties')],
	greenDrumPair: [chartDrums('invalid-forms', 'N 4 and N 5 at one tick in a pro chart'), midDrums('invalid-forms', '100 and 101 at one tick in a pro chart')],
	misplacedLyricSymbol: [midVocals('lyric-symbols'), midVocals('invalid-forms', "A - or + that isn't at the end of a lyric")],
	// Spelling issues
	unsortedChartLines: [chartSyntax('tick-order'), chartSyntax('invalid-forms', 'Events out of tick order')],
	quotedChartTrackEvent: [chartSyntax('invalid-forms', 'A quoted text event in an instrument section')],
	multipleMidiTrackNames: [midStructure('track-names'), midStructure('invalid-forms', 'More than one track name at tick 0, or an event before the name')],
	multipleMidiTracks: [midTracks('invalid-forms', 'Two tracks for one instrument')],
	overlappingMidiNotes: [midPairing('invalid-forms', 'Overlapping notes of one number')],
	duplicateIniKey: [iniSyntax('key-lines'), iniSyntax('invalid-forms', 'A key written more than once')],
	duplicateChartLine: [chartSections('invalid-forms', 'Two notes of one value at one tick')],
	nonstandardChartLine: [nonstandardFiles('lines-read-as-they-probably-mean'), nonstandardFiles('lines-read-as-written'),
		chartSyntax('invalid-forms', 'Other spellings, such as a missing = or extra spaces')],
	unreadableChartLine: [nonstandardFiles('lines-that-cant-be-read')],
	nonstandardChartSections: [nonstandardFiles('sections')],
	discoNoflipDuringFlip: [chartDrums('invalid-forms', 'A dnoflip while a d flip is on'), midDrums('invalid-forms', 'A dnoflip while a d flip is on')],
	chartModifierWithoutNote: [chartModifiers('invalid-forms', 'A modifier on a tick with no note'), chartDrums('invalid-forms', 'A modifier on a tick without its note')],
	midiDrumModifierWithoutNote: [midDrums('invalid-forms', 'A modifier that covers no note')],
	nonstandardMixEvent: [chartDrums('invalid-forms', 'A mix event spelled another way'), midDrums('invalid-forms', 'A mix event spelled another way')],
	midiDrumsLyricEvent: [midStructure('invalid-forms', 'Text of another type in EVENTS or an instrument track')],
	nonstandardEnhancedOpens: [midModifiers('invalid-forms', 'ENHANCED_OPENS spelled another way')],
	wrongMidiTrackCount: [midStructure('invalid-forms', "A track count that doesn't match the tracks")],
	eventsAfterEndOfTrack: [midStructure('invalid-forms', 'No end of track, or events after it')],
	nonstandardPhaseShiftSysEx: [midModifiers('invalid-forms', 'A SysEx event of another length')],
}
