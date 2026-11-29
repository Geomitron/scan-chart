// The Chart issues page of the Charting docs, as Markdown: each issue code scan-chart reports, with its severity, its
// message, its threshold where it has one, whether `fixIssues` fixes it, and the places in the docs that say how to fix
// it (Geo, inbox request 1392 Q15 A, with Q9 A for the threshold). Each row's first cell has the code as its id, so a
// rule can link to its row.
//
// A link to a rule has no text: the docs' publisher writes the titles of its page and heading there, and of the
// expandable section it's in, which the link's title gives.
import { resolve } from 'node:path'

import { type FixHashes, issueFixes } from '../../src/issue-fixes'
import { type IssueCode, type IssueScope, type IssueSeverity, issueSeverities } from '../../src/issues'
import { scanSongFolder } from '../../src/scan-song-folder'
import { spellingIssueMessages } from '../../src/spelling-issues'
import { type ExampleFolder, exampleFolders } from './examples'
import { issueLinks, type RuleLink, SHARE } from './links'
import { sourceNumbers, thresholds } from './thresholds'

/** The page's sections: the issues of each scope, with the spelling issues apart from the other chart issues. */
export type IssueGroup = IssueScope | 'spelling'

/** What scan-chart reports for a code at one severity. */
export interface IssueMessage {
	readonly severity: IssueSeverity
	readonly message: string
}

/** Everything the page shows, by code. */
export interface ChartIssuesInput {
	/** Every code, in the order of the page. */
	readonly codes: readonly IssueCode[]
	readonly messages: ReadonlyMap<IssueCode, { readonly group: IssueGroup; readonly messages: readonly IssueMessage[] }>
	readonly links: { readonly [code in IssueCode]?: readonly RuleLink[] }
	readonly thresholds: { readonly [code in IssueCode]?: string }
	readonly fixes: { readonly [code in IssueCode]?: FixHashes }
}

const groupTitles: { readonly [group in IssueGroup]: string } = { folder: 'Song folder', metadata: 'Metadata', chart: 'Chart', spelling: 'Spelling' }
/** A line under a section's heading, where its title needs one. */
const groupLines: { readonly [group in IssueGroup]?: string } = { spelling: 'Lines of the chart file or song.ini that aren\'t written in the standard form.' }
const severityNames: { readonly [severity in IssueSeverity]: string } = { error: 'Error', warning: 'Warning', recommendation: 'Recommendation' }
const severityOrder: readonly IssueSeverity[] = ['error', 'warning', 'recommendation']
const fixLines: { readonly [hashes in FixHashes]: string } = {
	keepsHashes: '`fixIssues` fixes it.',
	mayChangeHashes: '`fixIssues` fixes it where the fix keeps the hashes, and otherwise with `changeHashes`.',
	changesHashes: '`fixIssues` fixes it with `changeHashes`.',
}

const intro = [
	'This page lists each issue scan-chart reports when it scans a song folder: its code, its severity, its message, and the places in these docs that '
	+ 'say how to fix it. Where a message names a file or a value, the message here is an example.',
	'An error means a game can\'t read the file, or games read it differently. A warning means games read it alike, but it\'s probably a mistake. A '
	+ 'recommendation means it works, but doesn\'t follow a charting recommendation.',
	'To leave a warning or a recommendation you\'ve chosen not to follow out of the issue list, add its code to `ignored_issues` in song.ini: see '
	+ `[](${SHARE}/p/metadata-1onHPiR7BG#read-by-tools). scan-chart's [fixIssues](${SHARE}/p/fixing-issues-kakRLsvp8N#fixissues) fixes the issues whose `
	+ 'row says so, and makes a fix that changes a TrackHash or the SongHash only with its `changeHashes` option.',
]

/** Text as Markdown shows it, whatever characters it has. */
const escaped = (text: string) => text.replace(/[\\`*_[\]<>|&~#]/g, '\\$&')

/** The page's Markdown. Throws for a code without a message or without an entry in the link table. */
export function chartIssuesMarkdown(input: ChartIssuesInput): string {
	const missing = (what: string, codes: readonly IssueCode[]) => codes.length ? [`${what}: ${codes.join(', ')}`] : []
	const problems = [
		...missing('No example reports these codes', input.codes.filter(code => !input.messages.get(code)?.messages.length)),
		...missing('The link table has no entry for these codes', input.codes.filter(code => input.links[code] === undefined)),
	]
	if (problems.length) throw new Error(problems.join('\n'))

	const row = (code: IssueCode) => {
		const { messages } = input.messages.get(code)!
		const ordered = [...messages].sort((a, b) => severityOrder.indexOf(a.severity) - severityOrder.indexOf(b.severity))
		const severities = ordered.map(({ severity }) => severityNames[severity])
		const issue = [`<a id="${code}"></a>\`${code}\``, severities.length === 1 ? severities[0] : `${severities.slice(0, -1).join(', ')} or ${severities.at(-1)!.toLowerCase()}`]
		const flagged = [
			...ordered.map(({ severity, message }) => (ordered.length === 1 ? '' : `${severityNames[severity]}: `) + escaped(message)),
			...input.thresholds[code] ? [`Threshold: ${escaped(input.thresholds[code])}.`] : [],
		]
		const links = input.links[code]!
		const fix = input.fixes[code]
		const howToFix = [
			...links.length ? links.map(link => `[](${link.href}${link.expandable ? ` "${link.expandable.replace(/["\\]/g, '\\$&')}"` : ''})`) : ['No page says how to fix it yet.'],
			...fix ? [fixLines[fix]] : [],
		]
		return `| ${[issue, flagged, howToFix].map(cell => cell.join('<br>')).join(' | ')} |`
	}

	const sections = (Object.keys(groupTitles) as IssueGroup[]).flatMap(group => {
		const codes = input.codes.filter(code => input.messages.get(code)!.group === group)
		const table = ['| Issue | What scan-chart flags | How to fix it |', '| --- | --- | --- |', ...codes.map(row)].join('\n')
		return codes.length ? [`## ${groupTitles[group]}`, ...groupLines[group] ? [groupLines[group]] : [], table] : []
	})
	return `${[...intro, ...sections].join('\n\n')}\n`
}

/**
 * The messages the example folders report, and the spelling issues' general messages: for each code, its page section
 * and the first message at each severity. Throws when a folder doesn't report a code it's the example of.
 */
export async function exampleMessages(folders: readonly ExampleFolder[] = exampleFolders): Promise<ChartIssuesInput['messages']> {
	const found = new Map<IssueCode, { group: IssueGroup; messages: IssueMessage[] }>()
	for (const [index, folder] of folders.entries()) {
		const scanned = await scanSongFolder(folder.files, folder.options)
		for (const code of folder.codes) {
			const reported = [...scanned.issues, ...scanned.ignoredIssues].filter(issue => issue.code === code)
			if (!reported.length) throw new Error(`Example folder ${index + 1} doesn't report ${code}, which it's the example of`)
			for (const { scope, severity, message } of reported) {
				const entry = found.get(code) ?? found.set(code, { group: scope, messages: [] }).get(code)!
				if (!entry.messages.some(known => known.severity === severity)) entry.messages.push({ severity, message })
			}
		}
	}
	for (const [code, message] of Object.entries(spellingIssueMessages) as [IssueCode, string][]) {
		found.set(code, { group: 'spelling', messages: [{ severity: issueSeverities[code], message }] })
	}
	return found
}

/** The page's Markdown, from scan-chart's code in the checkout at `root`. */
export async function generateChartIssuesPage(root = resolve(__dirname, '../..')): Promise<string> {
	const read = sourceNumbers(root)
	return chartIssuesMarkdown({
		codes: Object.keys(issueSeverities) as IssueCode[],
		messages: await exampleMessages(),
		links: issueLinks,
		thresholds: Object.fromEntries(Object.entries(thresholds).map(([code, threshold]) => [code, threshold(read)])),
		fixes: issueFixes,
	})
}
