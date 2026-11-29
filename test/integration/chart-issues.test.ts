import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { issueSeverities } from 'src/issues'

import { issueLinks } from '../../tools/chart-issues/links'
import { generateChartIssuesPage } from '../../tools/chart-issues/page'
import { sourceNumbers } from '../../tools/chart-issues/thresholds'

describe('the Chart issues page', () => {
	it('has an entry for every issue code, from the example folders and the link table', async () => {
		const markdown = await generateChartIssuesPage()
		const ids = [...markdown.matchAll(/<a id="([^"]+)"><\/a>/g)].map(match => match[1])
		expect(ids).toEqual(Object.keys(issueSeverities))
		expect(Object.keys(issueLinks).sort()).toEqual(Object.keys(issueSeverities).sort())
	}, 60_000)

	it('reads a threshold only from a pattern that matches its file once', () => {
		const read = sourceNumbers(resolve(__dirname, '../..'))
		expect(read('src/assets/scan-media.ts', /const MIN_BACKGROUND = \{ width: (\d+), height: (\d+) \}/)).toEqual([1280, 720])
		expect(() => read('src/chart/chart-analysis.ts', /noteEventGroups\.length > (\d+) &&/)).toThrow('matches')
	})
})
