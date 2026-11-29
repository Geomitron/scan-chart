// Writes the API reference's grouped pages into a folder (`npm run docs:api:pages -- <folder>`): a Markdown file for
// each page, and pages.json, which lists them in order with their titles, for the docs site's publisher.
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import { generateGroupedReference } from './grouped'

async function main(): Promise<void> {
	const folder = process.argv[2]
	if (!folder) throw new Error('usage: npm run docs:api:pages -- <folder>')
	const pages = await generateGroupedReference()
	await mkdir(folder, { recursive: true })
	for (const page of pages) await writeFile(join(folder, `${page.slug}.md`), page.markdown)
	const listing = pages.map(page => ({ slug: page.slug, title: page.title, file: `${page.slug}.md` }))
	await writeFile(join(folder, 'pages.json'), `${JSON.stringify(listing, null, '\t')}\n`)
	console.log(`Wrote ${pages.length} API reference pages to ${resolve(folder)}.`)
}

main().catch(error => {
	console.error(error instanceof Error ? error.message : error)
	process.exitCode = 1
})
