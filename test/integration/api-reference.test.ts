import { posix } from 'node:path'

import { describe, expect, it } from 'vitest'

import { generateGroupedReference, typedocPages } from '../../tools/api-reference/grouped'

describe('API reference', () => {
	it('puts every name TypeDoc documents under one heading on one of its pages', async () => {
		const [pages, typedoc] = await Promise.all([generateGroupedReference(), typedocPages()])
		expect(pages.map(page => page.slug)).toEqual([
			'inputs',
			'reading',
			'gameplay-chart',
			'scanning',
			'editing',
			'saving',
			'fixing',
			'converting',
			'names-and-constants',
			'competitive',
		])
		const names = [...typedoc.keys()].filter(file => posix.basename(file) !== 'README.mdx')
		const headings = pages.flatMap(page => [...page.markdown.matchAll(/^## (.+)$/gm)].map(heading => heading[1]))
		expect(headings).toHaveLength(names.length)
	}, 120_000)
})
