import { describe, expect, it } from 'vitest'

import { chartIssuesMarkdown, type ChartIssuesInput, exampleMessages } from '../../tools/chart-issues/page'

const share = 'https://docs.enchor.us/share/e7g7a5j1ot/p'
const input: ChartIssuesInput = {
	codes: ['noChart', 'smallLeadingSilence'],
	messages: new Map([
		['noChart', { group: 'folder', messages: [{ severity: 'error', message: 'This chart doesn\'t have "notes.chart"/"notes.mid".' }] }],
		['smallLeadingSilence', {
			group: 'chart',
			messages: [
				{ severity: 'recommendation', message: 'Put the "-" after "</i>" | at *the* end.' },
				{ severity: 'warning', message: 'This track has a note that is less than 1000ms after the start of the track.' },
			],
		}],
	]),
	links: {
		noChart: [],
		smallLeadingSilence: [{ href: `${share}/charting-guidelines-CrWvaq6nLm#leading-silence` }, { href: `${share}/syntax-qW9LN5jaPE#invalid-forms`, expandable: 'A "quoted" title' }],
	},
	thresholds: { smallLeadingSilence: 'a warning for a first note less than 1000 ms after the start' },
	fixes: { noChart: 'changesHashes' },
}

describe('the Chart issues page', () => {
	it('lists the sections and codes, then gives each code an entry with its id, severities, messages, threshold, rules and fix', () => {
		const markdown = chartIssuesMarkdown(input)
		expect(markdown.slice(markdown.indexOf('- [Song folder]'))).toBe([
			'- [Song folder](#song-folder): [noChart](#noChart)',
			'- [Chart](#chart): [smallLeadingSilence](#smallLeadingSilence)',
			'',
			'## Song folder',
			'',
			'### <a id="noChart"></a>`noChart`',
			'',
			'Error: This chart doesn\'t have "notes.chart"/"notes.mid".',
			'',
			'How to fix it:',
			'',
			'- No page says how to fix it yet.',
			'- `fixIssues` fixes it with `changeHashes`.',
			'',
			'## Chart',
			'',
			'### <a id="smallLeadingSilence"></a>`smallLeadingSilence`',
			'',
			'Warning: This track has a note that is less than 1000ms after the start of the track.',
			'',
			'Recommendation: Put the "-" after "\\</i\\>" \\| at \\*the\\* end.',
			'',
			'Threshold: a warning for a first note less than 1000 ms after the start.',
			'',
			'How to fix it:',
			'',
			`- [](${share}/charting-guidelines-CrWvaq6nLm#leading-silence)`,
			`- [](${share}/syntax-qW9LN5jaPE#invalid-forms "A \\"quoted\\" title")`,
			'',
		].join('\n'))
	})

	it('fails for a code without a message or without an entry in the link table', () => {
		const { noChart, ...links } = input.links
		const messages = new Map([...input.messages].filter(([code]) => code !== 'smallLeadingSilence'))
		expect(noChart).toEqual([])
		expect(() => chartIssuesMarkdown({ ...input, links, messages }))
			.toThrow('No example reports these codes: smallLeadingSilence\nThe link table has no entry for these codes: noChart')
	})

	it('fails when an example folder doesn\'t report a code it\'s the example of', async () => {
		const chart = new TextEncoder().encode('[Song]\r\n{\r\n  Resolution = 192\r\n}\r\n[SyncTrack]\r\n{\r\n  0 = B 120000\r\n}\r\n[ExpertSingle]\r\n{\r\n  768 = N 0 0\r\n}\r\n')
		await expect(exampleMessages([{ codes: ['noChart'], files: [{ fileName: 'notes.chart', data: chart }] }]))
			.rejects.toThrow("Example folder 1 doesn't report noChart, which it's the example of")
	})
})
