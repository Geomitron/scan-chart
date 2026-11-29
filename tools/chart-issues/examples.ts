// The song folders the Chart issues page takes its messages from. Scanned with scan-chart, each reports the codes it
// lists, and the page shows the first message of each code at each severity. A message that names a file or a value
// shows these folders' names and values. The spelling issues aren't here: their messages name the line or section, and
// the page shows their general forms from `spellingIssueMessages`.
import type { IssueCode } from '../../src/issues'
import type { ScanOptions } from '../../src/scan-song-folder'
import type { SongFile } from '../../src/song-files'
import { jpeg, opus, webm } from '../../test/unit/helpers/media-files'
import { midiFile, midiNote, midiText } from '../../test/unit/helpers/midi-files'

export interface ExampleFolder {
	/** The codes this folder is the example of. */
	readonly codes: readonly IssueCode[]
	readonly files: readonly SongFile[]
	readonly options?: ScanOptions
}

const encode = (text: string) => new TextEncoder().encode(text)
const lines = (...text: string[]) => encode(text.join('\r\n') + '\r\n')
const file = (fileName: string, data: Uint8Array = new Uint8Array(1)): SongFile => ({ fileName, data })
const songIni = (...tags: string[]) => file('song.ini', lines('[song]', ...tags))
const songTags = ['name = Song', 'artist = Band', 'charter = Charter', 'album = Album', 'album_track = 1', 'genre = Rock', 'year = 2004', 'song_length = 80000']
/** song.ini with these tags after the ones a song needs. */
const fullIni = (...tags: string[]) => songIni(...songTags, ...tags)

/** A `.chart` file at 192 ticks per beat with these sections, after `[Song]` and `[SyncTrack]` at 120 BPM in 4/4 unless given. */
function chart(sections: Record<string, readonly string[]>): Uint8Array {
	const all = { Song: ['Resolution = 192'], SyncTrack: ['0 = TS 4', '0 = B 120000'], ...sections }
	return lines(...Object.entries(all).flatMap(([name, body]) => [`[${name}]`, '{', ...body.map(line => `  ${line}`), '}']))
}
/** `count` notes from `start`, `apart` ticks apart (a beat unless given), cycling through `frets`. */
const notes = (count: number, { start = 768, apart = 192, frets = [0, 1, 2] } = {}) =>
	Array.from({ length: count }, (_, i) => `${start + i * apart} = N ${frets[i % frets.length]} 0`)
const guitarChart = chart({ ExpertSingle: notes(4) })
/** A song folder of this chart, song.ini and an audio file. */
const song = (data: Uint8Array, ini = fullIni('diff_guitar = 3'), name = 'notes.chart') => [file(name, data), ini, file('song.opus')]

export const exampleFolders: readonly ExampleFolder[] = [
	// The song folder's files.
	{
		codes: ['invalidIni', 'multipleIniFiles', 'invalidChart', 'multipleChart', 'invalidAudio', 'noAudio', 'multipleAlbumArt', 'badAlbumArt', 'badVideo',
			'multipleVideo'],
		files: [file('notes.chart', guitarChart), file('notes (old).chart', guitarChart), fullIni('diff_guitar = 3'), file('Song.ini', lines('[song]', 'name = Other')),
			file('band.ogg'), file('album.png'), file('album.jpg'), file('video.avi'), file('video.webm')],
		options: { albumArt: true },
	},
	{ codes: ['noMetadata', 'noAlbumArt', 'multipleAudio', 'audioFormat'], files: [file('notes.chart', guitarChart), file('song.ogg'), file('song.opus')] },
	{ codes: ['noChart'], files: [fullIni(), file('song.opus')] },
	{ codes: ['badChart'], files: song(lines('[Song]', '{', '  Resolution = 192', '}')) },
	{ codes: ['badIniLine'], files: song(guitarChart, fullIni('diff_guitar = 3', 'not a line')) },
	{ codes: ['invalidMetadata'], files: song(guitarChart, file('song.ini', lines('[other]', 'name = Song'))) },
	{
		codes: ['badChartIdentity'],
		files: song(chart({ ExpertSingle: ['768 = N 0 0', '9007199254740993 = N 1 0'] })),
		options: { competitiveHashes: true },
	},
	{
		codes: ['unrecognizedFile', 'fileNameCase', 'folderSize', 'singleAudioName', 'discouragedAudio'],
		files: [file('notes.chart', guitarChart), fullIni('diff_guitar = 3'), file('ch.dat'), file('Album.png'), file('drums.ogg'), file('preview.opus'),
			{ fileName: 'video.webm', data: { size: 3.2e9, read: async (_offset, length) => new Uint8Array(length) } }],
	},
	{
		codes: ['albumArtSize', 'extensionMismatch', 'audioBitrate', 'backgroundSize', 'videoCodec', 'songLengthMismatch'],
		files: [file('notes.chart', guitarChart), songIni(...songTags.slice(0, -1), 'song_length = 5000', 'diff_guitar = 3'), file('album.jpg', jpeg(600, 600)), file('guitar.ogg', opus(120)), file('background.jpg', jpeg(800, 450)), file('video.webm', webm('V_VP9'))],
		options: { mediaIssues: true },
	},
	// song.ini's values.
	{
		codes: ['missingValue', 'invalidValue', 'extraValue', 'iniLayout', 'iniTagOrder', 'blankIniNumber', 'blankIniValue', 'quotedIniValue', 'unknownIniTag',
			'missingSongLength', 'missingAlbumTrack', 'difficultyRange', 'iconName', 'deprecatedIniTag', 'defaultIniValue', 'redundantDrumType'],
		files: song(guitarChart, file('song.ini', lines('; Charted in 2020', '# old comment', '[song]', 'artist = Band', 'name = Song', 'charter = Charter',
			'album = Album', 'genre = Rock', 'year =', 'loading_phrase = "Hi"', 'icon = Geo.png', 'custom = 1', 'diff_guitar = 12', 'diff_bass =',
			'diff_drums = three', 'diff_keys = 2', 'delay = 90', 'modchart = False', 'pro_drums = True'))),
		options: { styleNotes: true },
	},
	{ codes: ['shortSongLength'], files: song(guitarChart, songIni(...songTags.slice(0, -1), 'song_length = 1000', 'diff_guitar = 3')) },
	{
		codes: ['missingExplicitLyrics'],
		files: song(chart({ Events: ['768 = E "phrase_start"', '768 = E "lyric Oh"', '816 = E "lyric shit"', '1468 = E "phrase_end"'], ExpertSingle: notes(4) })),
	},
	{
		codes: ['creditSeparator', 'uncreditedPartCharter', 'textSpacing', 'featuringFormat', 'titleTagOrder', 'multipleGenres', 'yearFormat'],
		files: song(guitarChart, songIni('name = Song (Overchart) (Live)', 'artist = Band  feat. Other', 'charter = Charter A and Charter B',
			'charter_drums = Charter C', 'album = Album', 'album_track = 1', 'genre = Rock, Metal', 'year = 2004-05-12', 'song_length = 80000', 'diff_guitar = 3')),
		options: { metadataStyle: true },
	},
	{
		codes: ['bracketTitleTag', 'singleAlbum'],
		files: song(guitarChart, songIni('name = Song [Live]', 'artist = Band', 'charter = Charter', 'album = Song [Live] - Single', 'genre = Rock', 'year = 2004',
			'song_length = 80000', 'diff_guitar = 3')),
		options: { metadataStyle: true },
	},
	// The chart.
	{
		codes: ['misalignedTimeSignature', 'badEndEvent', 'smallLeadingSilence', 'brokenNote', 'badSustainGap', 'babySustain', 'invalidChord', 'emptyStarPower',
			'emptySoloSection', 'emptyFlexLane', 'difficultyForbiddenNote', 'chartOffset', 'emptyTrack'],
		files: song(chart({
			Song: ['Resolution = 192', 'Offset = 0.5'],
			SyncTrack: ['0 = TS 4', '0 = B 120000', '100 = TS 3'],
			Events: ['9000 = E "end"', '9100 = E "end"'],
			ExpertSingle: [
				'192 = N 0 0', '194 = N 1 0', // a first note half a second in, and a note 2 ticks after it
				'768 = N 0 96', '870 = N 1 0', // a sustain, and a note 15 ms after it ends
				'1152 = N 0 96', '1267 = N 1 0', // a sustain, and a note 49 ms after it ends
				'1536 = N 0 20', '1920 = N 0 58', // sustains of 52 ms and 151 ms
				'2304 = N 0 0', '2304 = N 1 0', '2304 = N 2 0', '2304 = N 3 0', '2304 = N 4 0',
				'3000 = S 2 100', '3200 = E solo', '3300 = E soloend', '3400 = S 65 100',
			],
			EasySingle: ['576 = N 4 0'],
			ExpertDrums: [],
		})),
	},
	{ codes: ['noNotes', 'isDefaultBPM', 'noSections'], files: song(chart({})) },
	{
		codes: ['noExpert', 'difficultyNotReduced', 'noStarPower', 'noDrumActivationLanes'],
		files: song(chart({
			HardSingle: notes(4),
			ExpertDoubleBass: notes(24),
			HardDoubleBass: notes(24),
			ExpertDoubleGuitar: notes(60, { apart: 480 }),
			ExpertDrums: ['768 = S 2 192', ...notes(60, { apart: 480, frets: [1, 2] })],
		}), fullIni('diff_guitar = 3', 'diff_bass = 3', 'diff_guitar_coop = 3', 'diff_drums = 3', 'song_length = 80000')),
	},
	{ codes: ['greenDrumPair'], files: song(chart({ ExpertDrums: ['0 = N 2 0', '0 = N 66 0', '768 = N 4 0', '768 = N 5 0'] }), fullIni('diff_drums = 3')) },
	{
		codes: ['invalidLyric', 'invalidPhraseStart', 'invalidPhraseEnd', 'badStarPower', 'misplacedLyricSymbol'],
		files: song(midiFile([
			{ name: 'EVENTS', events: [midiText(480, 'lyric Hello'), midiText(960, 'phrase_start'), midiText(1440, 'phrase_end')] },
			{ name: 'PART GUITAR', events: [...midiNote(1920, 116, 960), ...midiNote(1920, 96, 120), ...midiNote(2400, 97, 120)] },
			{ name: 'PART VOCALS', events: [...midiNote(1920, 105, 960), midiText(1920, 'x-ray', 'lyrics'), ...midiNote(1920, 60, 240)] },
		]), fullIni('diff_guitar = 3', 'diff_vocals = 3', 'multiplier_note = 103'), 'notes.mid'),
	},
]
