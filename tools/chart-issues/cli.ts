// Writes the Chart issues page into a folder as chart-issues.md (`npm run docs:issues -- <folder>`), for the docs
// site's publisher.
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import { generateChartIssuesPage } from './page'

async function main(): Promise<void> {
	const folder = process.argv[2]
	if (!folder) throw new Error('usage: npm run docs:issues -- <folder>')
	const markdown = await generateChartIssuesPage()
	await mkdir(folder, { recursive: true })
	await writeFile(join(folder, 'chart-issues.md'), markdown)
	console.log(`Wrote the Chart issues page to ${resolve(folder, 'chart-issues.md')}.`)
}

main().catch(error => {
	console.error(error instanceof Error ? error.message : error)
	process.exitCode = 1
})
