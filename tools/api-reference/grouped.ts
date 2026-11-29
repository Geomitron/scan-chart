// Generates the API reference as one Markdown page for each group of exported names, each name a heading on its page
// (Geo, inbox request 1392 Q18 B), for the docs site in Docmost. The groups are the code's own: each section of
// src/index.ts, opened by a doc comment on an export statement, and the whole of src/competitive.ts. Each name's text
// is TypeDoc's page for it (options in typedoc.json), with its headings one level down and its links going to the
// name's heading on its group's page.
import { spawnSync } from 'node:child_process'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, posix, resolve } from 'node:path'

import ts from 'typescript'

const repositoryRoot = resolve(__dirname, '../..')

/** A page of the reference: its file name without `.md`, its title, and its Markdown. */
export interface GroupedPage {
	readonly slug: string
	readonly title: string
	readonly markdown: string
}

/** The exported names of an entry point in source order, in sections: each opened by the doc comment of an export statement. */
export interface ExportSection {
	readonly comment: string | null
	readonly names: readonly string[]
}

/** Each section of src/index.ts, by the doc comment that opens it, as a page. */
const indexPages = [
	{ comment: "Inputs: a song folder's files, as bytes or byte sources.", slug: 'inputs', title: 'Inputs' },
	{ comment: 'Reading a song folder.', slug: 'reading', title: 'Reading a song folder' },
	{ comment: 'The chart as Clone Hero plays it, its issues and its statistics.', slug: 'gameplay-chart', title: 'Gameplay chart, issues and statistics' },
	{ comment: 'Everything in one call.', slug: 'scanning', title: 'Scanning in one call' },
	{ comment: 'Editing: the chart as written, one batch of edits at a time.', slug: 'editing', title: 'Editing' },
	{ comment: 'Saving and creating songs.', slug: 'saving', title: 'Saving and creating songs' },
	{ comment: "Fixing a song's issues.", slug: 'fixing', title: 'Fixing issues' },
	{ comment: "Converting a song's chart to the other format.", slug: 'converting', title: 'Converting' },
	{ comment: 'Names and constants shared by every part of the API.', slug: 'names-and-constants', title: 'Names and constants' },
]
/** src/competitive.ts, which has no sections, as one page that its module comment opens. */
const competitivePage = { slug: 'competitive', title: 'scan-chart/competitive' }

export async function generateGroupedReference(): Promise<GroupedPage[]> {
	const source = async (file: string) => (await readFile(join(repositoryRoot, file), 'utf8')).replace(/\r\n/g, '\n')
	return groupedReference(await typedocPages(), await source('src/index.ts'), await source('src/competitive.ts'))
}

/**
 * TypeDoc's Markdown page for each exported name (options in typedoc.json), by its path relative to TypeDoc's output
 * folder, such as `index/functions/parseSong.mdx`, with LF line endings. TypeDoc fails, and so does this, when an
 * exported name's type refers to a type that the package doesn't export (`treatWarningsAsErrors` in typedoc.json).
 */
export async function typedocPages(): Promise<ReadonlyMap<string, string>> {
	const typedocOutput = await mkdtemp(join(tmpdir(), 'scan-chart-typedoc-'))
	try {
		const typedoc = spawnSync(process.execPath, [join(repositoryRoot, 'node_modules/typedoc/bin/typedoc'), '--out', typedocOutput], {
			cwd: repositoryRoot,
			encoding: 'utf8',
		})
		if (typedoc.status !== 0) throw new Error(`TypeDoc failed:\n${typedoc.stdout}${typedoc.stderr}`)
		const pages = new Map<string, string>()
		for (const file of await filesUnder(typedocOutput)) pages.set(file, (await readFile(join(typedocOutput, file), 'utf8')).replace(/\r\n/g, '\n'))
		return pages
	} finally {
		await rm(typedocOutput, { recursive: true, force: true })
	}
}

/** The paths of the files under `folder`, relative to it, with `/` between their parts on every platform. */
async function filesUnder(folder: string): Promise<string[]> {
	return (await readdir(folder, { recursive: true, withFileTypes: true }))
		.filter(entry => entry.isFile())
		.map(entry => posix.join(...join(entry.parentPath, entry.name).slice(folder.length + 1).split(/[\\/]/)))
}

/** The reference's pages from TypeDoc's pages and the two entry points' source. */
export function groupedReference(typedoc: ReadonlyMap<string, string>, indexSource: string, competitiveSource: string): GroupedPage[] {
	const groups: { slug: string; title: string; intro: string; folder: string; names: readonly string[] }[] = []
	const sections = exportSections('index.ts', indexSource)
	for (const section of sections) {
		const page = indexPages.find(candidate => candidate.comment === section.comment)
		if (!page) throw new Error(`src/index.ts has a section the API reference has no page for: ${section.comment ?? '(the names before the first section)'}`)
		groups.push({ ...page, intro: section.comment!, folder: 'index', names: section.names })
	}
	const missing = indexPages.filter(page => !sections.some(section => section.comment === page.comment))
	if (missing.length > 0) throw new Error(`src/index.ts no longer has the sections ${missing.map(page => page.comment).join(' | ')}`)
	const competitiveComment = moduleComment(competitiveSource)
	if (!competitiveComment) throw new Error('src/competitive.ts has no module comment to open its page')
	groups.push({
		...competitivePage,
		intro: competitiveComment,
		folder: 'competitive',
		names: exportSections('competitive.ts', competitiveSource).flatMap(section => section.names),
	})

	// Every name TypeDoc documents is on exactly one page, under a heading made from its page title.
	const files = [...typedoc.keys()].filter(file => posix.basename(file) !== 'README.mdx')
	// The ids are made in the order the headings come on the page, as the docs site makes them.
	const placed = new Map<string, { slug: string; anchor: string }>()
	const order = new Map<string, string[]>()
	for (const group of groups) {
		const slugger = new Slugger()
		const groupFiles: string[] = []
		for (const name of group.names) {
			const file = files.find(candidate => candidate.startsWith(`${group.folder}/`) && posix.basename(candidate, '.mdx') === name)
			if (!file) throw new Error(`TypeDoc wrote no page for ${group.folder === 'index' ? '' : `${group.folder} `}export ${name}`)
			const page = typedoc.get(file)!
			placed.set(file, { slug: group.slug, anchor: slugger.slug(headingText(pageTitle(file, page))) })
			for (const heading of bodyHeadings(file, page)) slugger.slug(headingText(heading))
			groupFiles.push(file)
		}
		order.set(group.slug, groupFiles)
	}
	const unplaced = files.filter(file => !placed.has(file))
	if (unplaced.length > 0) throw new Error(`TypeDoc wrote pages for names no entry point exports: ${unplaced.join(', ')}`)

	const pages = groups.map(group => {
		const parts = [group.intro, ...order.get(group.slug)!.map(file => namePart(file, typedoc.get(file)!, placed))]
		return { slug: group.slug, title: group.title, markdown: `${parts.join('\n\n')}\n` }
	})
	checkLinks(pages)
	return pages
}

/** The doc comment that opens the file, before its first statement. */
function moduleComment(text: string): string | null {
	const source = ts.createSourceFile('module.ts', text, ts.ScriptTarget.Latest, true)
	const first = source.statements[0]
	return first ? docComment(text, first) : null
}

/** The entry point's exported names in source order, in sections: a doc comment on an export statement opens one. */
export function exportSections(fileName: string, text: string): ExportSection[] {
	const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true)
	const sections: { comment: string | null; names: string[] }[] = [{ comment: null, names: [] }]
	for (const statement of source.statements) {
		const names = exportedNames(statement)
		if (names.length === 0) continue
		const comment = ts.isExportDeclaration(statement) ? docComment(text, statement) : null
		if (comment !== null) sections.push({ comment, names: [] })
		sections[sections.length - 1].names.push(...names)
	}
	return sections.filter(section => section.names.length > 0)
}

function exportedNames(statement: ts.Statement): string[] {
	if (ts.isExportDeclaration(statement)) {
		if (!statement.exportClause || !ts.isNamedExports(statement.exportClause)) throw new Error('An `export *` hides which names it exports')
		return statement.exportClause.elements.map(element => element.name.text)
	}
	const exported = ts.canHaveModifiers(statement) && ts.getModifiers(statement)?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword)
	if (!exported) return []
	if (ts.isVariableStatement(statement)) return statement.declarationList.declarations.map(declaration => declaration.name.getText())
	const named = statement as ts.Statement & { name?: ts.Identifier }
	if (!named.name) throw new Error(`An unnamed export: ${statement.getText().slice(0, 60)}`)
	return [named.name.text]
}

/** The text of the doc comment right before the statement, joined into one line, or null when it has none. */
function docComment(text: string, statement: ts.Statement): string | null {
	const ranges = ts.getLeadingCommentRanges(text, statement.getFullStart()) ?? []
	const last = ranges[ranges.length - 1]
	const comment = last ? text.slice(last.pos, last.end) : ''
	if (!comment.startsWith('/**')) return null
	return comment
		.replace(/^\/\*\*|\*\/$/g, '')
		.split('\n')
		.map(line => line.replace(/^\s*\* ?/, '').trim())
		.join(' ')
		.trim()
}

function pageTitle(file: string, page: string): string {
	const heading = /^# (.+)\n\n/.exec(page)
	if (!heading) throw new Error(`${file}: TypeDoc's page doesn't start with a heading`)
	return heading[1]
}

/** A heading's words, as Markdown shows them: its escapes and code spans undone. */
function headingText(markdown: string): string {
	if (/[*[<]/.test(markdown.replace(/\\./g, ''))) throw new Error(`A heading the generator can't make an id for: ${markdown}`)
	return markdown.replace(/`/g, '').replace(/\\(.)/g, '$1')
}

/** The ids a page's headings get, as GitHub and the Docmost publisher make them: unique on the page. */
export class Slugger {
	private readonly used = new Map<string, number>()

	slug(text: string): string {
		// GitHub's slugs, for headings of ASCII words, which are all TypeDoc writes for scan-chart.
		if (/[^\x20-\x7e]/.test(text)) throw new Error(`A heading that isn't ASCII: ${text}`)
		const base = text.toLowerCase().replace(/[^a-z0-9 _-]/g, '').replace(/ /g, '-')
		let slug = base
		while (this.used.has(slug)) {
			const n = this.used.get(base)! + 1
			this.used.set(base, n)
			slug = `${base}-${n}`
		}
		this.used.set(slug, 0)
		return slug
	}
}

const linkPattern = /\]\(([^)\s:]+)\.mdx(#[^)\s]*)?\)/g
const anchorPattern = /<a id="([^"]+)"><\/a>/g

function pageBody(file: string, page: string): string {
	return page.slice(`# ${pageTitle(file, page)}\n\n`.length).trimEnd()
}

/** The headings of a name's TypeDoc page below its title, in order. */
function bodyHeadings(file: string, page: string): string[] {
	let fenced = false
	return pageBody(file, page)
		.split('\n')
		.flatMap(line => {
			if (/^(```|~~~)/.test(line)) fenced = !fenced
			const heading = fenced ? null : /^#{1,6} (.+)$/.exec(line)
			return heading ? [heading[1]] : []
		})
}

/** A name's TypeDoc page as a part of its group's page: a heading, then its text one heading level down. */
function namePart(file: string, page: string, placed: ReadonlyMap<string, { slug: string; anchor: string }>): string {
	const here = placed.get(file)!
	let fenced = false
	const lines = pageBody(file, page).split('\n').map(line => {
		if (/^(```|~~~)/.test(line)) fenced = !fenced
		if (fenced) return line
		if (/^#{6} /.test(line)) throw new Error(`${file}: a heading too deep to move down a level: ${line}`)
		if (/^#{1,5} /.test(line)) return `#${line}`
		return line
			.replace(anchorPattern, (_anchor, id: string) => `<a id="${here.anchor}-${id}"></a>`)
			.replace(linkPattern, (_link, target: string, anchor = '') => {
				const targetFile = posix.join(posix.dirname(file), `${target}.mdx`)
				const to = placed.get(targetFile)
				if (!to) throw new Error(`${file}: a link to ${targetFile}, which is on no page`)
				const id = anchor ? `${to.anchor}-${anchor.slice(1)}` : to.anchor
				return `](${to.slug === here.slug ? '' : `./${to.slug}.md`}#${id})`
			})
	})
	return `## ${pageTitle(file, page)}\n\n${lines.join('\n')}`
}

/** Fails when a link goes to a page or an id the reference doesn't have. */
function checkLinks(pages: readonly GroupedPage[]): void {
	const ids = new Map(
		pages.map(page => {
			const slugger = new Slugger()
			const found = new Set<string>()
			let fenced = false
			for (const line of page.markdown.split('\n')) {
				if (/^(```|~~~)/.test(line)) fenced = !fenced
				const heading = fenced ? null : /^#{1,6} (.+)$/.exec(line)
				if (heading) found.add(slugger.slug(headingText(heading[1])))
				for (const anchor of line.matchAll(anchorPattern)) found.add(anchor[1])
			}
			return [page.slug, found]
		}),
	)
	for (const page of pages) {
		for (const link of page.markdown.matchAll(/\]\((?:\.\/([^)#]+)\.md)?#([^)]+)\)/g)) {
			const target = link[1] ?? page.slug
			if (!ids.get(target)?.has(link[2])) throw new Error(`${page.slug}: a link to ${target}#${link[2]}, which the reference doesn't have`)
		}
	}
}
