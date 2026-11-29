import { describe, expect, it } from 'vitest'

import { exportSections, groupedReference, Slugger } from '../../tools/api-reference/grouped'

const sectionComments = [
	"Inputs: a song folder's files, as bytes or byte sources.",
	'Reading a song folder.',
	'The chart as Clone Hero plays it, its issues and its statistics.',
	'Everything in one call.',
	'Editing: the chart as written, one batch of edits at a time.',
	'Saving and creating songs.',
	"Fixing a song's issues.",
	"Converting a song's chart to the other format.",
	'Names and constants shared by every part of the API.',
]

/** An index.ts with every section, and in them the names given, one export statement each; `name0` and so on elsewhere. */
function indexSource(names: Record<number, string[]> = {}): string {
	return [
		'/** scan-chart: the module. */',
		"import { x } from './x'",
		...sectionComments.map((comment, i) => `/** ${comment} */\nexport { ${(names[i] ?? [`name${i}`]).join(', ')} } from './section${i}'`),
	].join('\n')
}
const competitiveSource = [
	'/** scan-chart/competitive: the hashes. */',
	"import { y } from './y'",
	'/** Its own doc comment. */',
	'export type Hashes = { readonly hash: string }',
	"export { calculate } from './calculate'",
].join('\n')

/** TypeDoc's pages for the names, each with a title, a property table and a link. */
function typedoc(pages: Record<string, string>): Map<string, string> {
	return new Map(Object.entries(pages))
}
const plainPages = (count: number) =>
	Object.fromEntries(Array.from({ length: count }, (_, i) => [`index/functions/name${i}.mdx`, `# name${i}()\n\nDoes ${i}.\n`]))

describe('the export sections of an entry point', () => {
	it('starts a section at each doc comment on an export statement, keeping other doc comments with their names', () => {
		const source = [
			'/** The module. */',
			"import { a } from './a'",
			'/** First. */',
			"export { one, two } from './one'",
			"export type { Three } from './three'",
			'/**',
			' * Its own doc comment, which starts no section.',
			' */',
			'export const four = 4',
			'/** Second. */',
			"export { five } from './five'",
			'export function six(): void {}',
		].join('\n')
		expect(exportSections('index.ts', source)).toEqual([
			{ comment: 'First.', names: ['one', 'two', 'Three', 'four'] },
			{ comment: 'Second.', names: ['five', 'six'] },
		])
	})

	it('refuses an export * statement, which hides its names', () => {
		expect(() => exportSections('index.ts', "export * from './all'")).toThrow('export *')
	})
})

describe('the grouped API reference', () => {
	it('puts each section on a page, each name a heading with its text one level down, and links to the name', () => {
		const pages = groupedReference(
			typedoc({
				...plainPages(9),
				'index/functions/name0.mdx': [
					'# name0()',
					'',
					'```ts',
					'# not a heading',
					'```',
					'',
					'## Returns',
					'',
					'[`Thing`](../interfaces/Thing.mdx) and [`size`](../interfaces/Thing.mdx#property-size), [`name1`](name1.mdx)',
					'',
				].join('\n'),
				'index/interfaces/Thing.mdx': '# Thing\n\n| Property |\n| ------ |\n| <a id="property-size"></a> `size` |\n',
				'index/functions/name1.mdx': '# name1()\n\nOne.\n\n## Returns\n\nNothing.\n',
				'competitive/type-aliases/Hashes.mdx': '# Hashes\n\nSee [`Thing`](../../index/interfaces/Thing.mdx).\n',
				'competitive/functions/calculate.mdx': '# calculate()\n\nCalculates.\n',
				'index/README.mdx': '# scan-chart\n',
			}),
			indexSource({ 0: ['name0', 'name1'], 1: ['Thing'] }),
			competitiveSource,
		)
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
		expect(pages[0]).toEqual({
			slug: 'inputs',
			title: 'Inputs',
			markdown: [
				"Inputs: a song folder's files, as bytes or byte sources.",
				'',
				'## name0()',
				'',
				'```ts',
				'# not a heading',
				'```',
				'',
				'### Returns',
				'',
				'[`Thing`](./reading.md#thing) and [`size`](./reading.md#thing-property-size), [`name1`](#name1)',
				'',
				'## name1()',
				'',
				'One.',
				'',
				'### Returns',
				'',
				'Nothing.',
				'',
			].join('\n'),
		})
		expect(pages[1].markdown).toContain('## Thing\n\n| Property |\n| ------ |\n| <a id="thing-property-size"></a> `size` |\n')
		expect(pages[9]).toEqual({
			slug: 'competitive',
			title: 'scan-chart/competitive',
			markdown: 'scan-chart/competitive: the hashes.\n\n## Hashes\n\nSee [`Thing`](./reading.md#thing).\n\n## calculate()\n\nCalculates.\n',
		})
	})

	it('refuses a section it has no page for, and a name TypeDoc documents that no section exports', () => {
		expect(() => groupedReference(typedoc(plainPages(9)), `${indexSource()}\n/** A new section. */\nexport { more } from './more'`, competitiveSource)).toThrow(
			'a section the API reference has no page for: A new section.',
		)
		const extra = {
			...plainPages(9),
			'index/functions/stray.mdx': '# stray()\n\nStray.\n',
			'competitive/type-aliases/Hashes.mdx': '# Hashes\n\nHashes.\n',
			'competitive/functions/calculate.mdx': '# calculate()\n\nCalculates.\n',
		}
		expect(() => groupedReference(typedoc(extra), indexSource(), competitiveSource)).toThrow('names no entry point exports: index/functions/stray.mdx')
	})

	it('makes heading ids as GitHub does, unique on the page', () => {
		const slugger = new Slugger()
		expect(['Returns', 'Returns', 'Returns-1', 'Type Parameters', 'parseSong()'].map(heading => slugger.slug(heading))).toEqual([
			'returns',
			'returns-1',
			'returns-1-1',
			'type-parameters',
			'parsesong',
		])
	})
})
