/**
 * Views of one system. A project holds several drawings ("sheets"); the one on screen lives in
 * doc.boxes and doc.links as always, and the others are parked inside doc.sheets.
 * (The word "view" means the camera elsewhere.)
 */
import { apply } from './apply'
import { ARCHITECTURE, categoryOf, kindOf } from './categories'
import { emptyDoc, type Doc, type Drawn, type Part, type SheetTab } from './model'
import { newId } from './model'
import { parse, serialize, type Problem, titleText } from './text'

export interface SheetType { id: string; name: string; standard: string; hint: string; words: string[]; category: string }

export const SHEET_TYPES: SheetType[] = [
  { id: 'context', name: 'Context', standard: 'C4 system context', hint: 'Your system as one box, with the people and outside systems around it.', words: ['systemcontext'], category: ARCHITECTURE },
  { id: 'logical', name: 'Logical', standard: '4+1 logical', hint: 'The main parts, what each is responsible for and how they depend on each other.', words: ['container', 'component'], category: ARCHITECTURE },
  { id: 'execution', name: 'Execution', standard: '4+1 process, arc42 runtime', hint: 'What runs at the same time: processes, threads, queues and calls, in the order they happen.', words: ['process', 'runtime', 'concurrency'], category: ARCHITECTURE },
  { id: 'development', name: 'Development', standard: '4+1 development', hint: 'Code repositories, modules, builds and what gets released.', words: ['implementation', 'code'], category: ARCHITECTURE },
  { id: 'deployment', name: 'Deployment', standard: '4+1 physical', hint: 'Where it runs: regions, networks, servers, containers and how many of each.', words: ['physical', 'infrastructure'], category: ARCHITECTURE },
  { id: 'scenario', name: 'Scenario', standard: '4+1 scenarios', hint: 'One use case followed from start to end. Number the arrows 1, 2, 3.', words: ['flow', 'walkthrough'], category: ARCHITECTURE },
  { id: 'flowchart', name: 'Flowchart', standard: 'ISO 5807 symbols', hint: 'Steps, decisions, and where a process starts and ends.', words: ['flowdiagram', 'processflow', 'activity'], category: 'flowchart' },
  { id: 'network', name: 'Network', standard: 'network topology', hint: 'Routers, switches, firewalls, servers and how they are wired.', words: ['topology', 'networkdiagram', 'lan'], category: 'network' },
  { id: 'datamodel', name: 'Data model', standard: 'entity relationship, crow\'s foot', hint: 'Tables, their columns and keys, and how they relate: one to many and so on.', words: ['erd', 'er', 'entityrelationship', 'schema', 'database'], category: 'datamodel' },
  { id: 'usecase', name: 'Use cases', standard: 'UML use case diagram', hint: 'Who uses the system, and the key things they do with it.', words: ['usecasediagram', 'usecases', 'cases'], category: 'usecase' },
  { id: 'sequence', name: 'Sequence', standard: 'UML sequence diagram', hint: 'Messages between parts of a system, in time order from top to bottom.', words: ['sequencediagram', 'interaction', 'messages'], category: 'sequence' },
]

/**
 * The 4+1 view model of Philippe Kruchten (IEEE Software, 1995): four views of one system,
 * each for different readers, tied together by scenarios, the "+1". Each view can hold
 * several diagrams. A C4 context diagram sits in front of them as an overview.
 */
export interface PartInfo {
  id: Part
  name: string
  /** The question the view answers. */
  question: string
  readers: string
  put: string
  leave: string
  /** Diagram types that suit it, best first. */
  types: string[]
}

export const PARTS: PartInfo[] = [
  {
    id: 'logical', name: 'Logical view', question: 'What are the main parts, and what is each one responsible for?',
    readers: 'Developers, architects and anyone new to the system.',
    put: 'Services, modules and the important outside systems, with the dependencies between them. Add a data model for the things the system stores.',
    leave: 'Servers, threads and code folders: they go in the other views.',
    types: ['logical', 'datamodel'],
  },
  {
    id: 'process', name: 'Process view', question: 'What runs at the same time, and how do the parts talk while it runs?',
    readers: 'Developers and people who tune performance and reliability.',
    put: 'Processes, threads, workers, queues and the calls and events between them. Use a sequence diagram or a flowchart for a busy path.',
    leave: 'How many servers: that is the physical view.',
    types: ['execution', 'sequence', 'flowchart'],
  },
  {
    id: 'development', name: 'Development view', question: 'How is the code organised, built and released?',
    readers: 'Developers, team leads and release managers.',
    put: 'Repositories, modules, libraries, build pipelines and the packages or images they produce.',
    leave: 'What runs where at run time.',
    types: ['development'],
  },
  {
    id: 'physical', name: 'Physical view', question: 'Where does it run, and how many of each?',
    readers: 'Operations, infrastructure and security teams.',
    put: 'Regions, networks, servers, containers and databases, with copies (*3) and load balancers. Add a network diagram for the wiring.',
    leave: 'Business logic and code structure.',
    types: ['deployment', 'network'],
  },
  {
    id: 'scenarios', name: 'Scenarios (+1)', question: 'Does the design work for the things people actually do?',
    readers: 'Everyone, and especially whoever checks the design.',
    put: 'A use case diagram naming the key scenarios and who takes part, then each one followed from start to end through the parts above, best as a sequence diagram. Use the names from the other views: Chizmo points out any that are missing.',
    leave: 'Every use case: pick the two or three that test the design.',
    types: ['usecase', 'sequence', 'scenario', 'flowchart'],
  },
]

export const OVERVIEW: PartInfo = {
  id: 'overview', name: 'Overview', question: 'What is the system, who uses it, and what does it talk to?',
  readers: 'Everyone, including people who are not technical.',
  put: 'Your system as one box, with the people and outside systems around it (a C4 context diagram).',
  leave: 'What is inside the system.', types: ['context'],
}

export const partInfo = (id: Part) => (id === 'overview' ? OVERVIEW : PARTS.find(p => p.id === id)!)

/** Architecture views say their part by their type; other diagrams can sit in any part, starting here. */
const TYPE_PART: Record<string, Part> = { '': 'logical', context: 'overview', logical: 'logical', execution: 'process', development: 'development', deployment: 'physical', scenario: 'scenarios' }
const CATEGORY_PART: Record<string, Part> = { datamodel: 'logical', flowchart: 'process', network: 'physical', sequence: 'scenarios', usecase: 'scenarios' }
export const ALL_PARTS: Part[] = ['overview', 'logical', 'process', 'development', 'physical', 'scenarios']
export const isPart = (v: unknown): v is Part => typeof v === 'string' && (ALL_PARTS as string[]).includes(v)

/** Which of the 4+1 views a diagram belongs to. */
export function partOf(sheet: { type: string; category: string; part?: Part }): Part {
  if (sheet.category === ARCHITECTURE) return TYPE_PART[sheet.type] ?? 'logical'
  return sheet.part && sheet.part !== 'overview' ? sheet.part : CATEGORY_PART[sheet.category] ?? 'logical'
}
/** The part to store: only for diagrams whose type does not decide it, and only when it is not the usual one. */
const keptPart = (s: { type: string; category: string; part?: Part }): Part | undefined => {
  if (s.category === ARCHITECTURE) return undefined
  const p = partOf(s)
  return p === CATEGORY_PART[s.category] ? undefined : p
}

/** The view a new drawing of this category starts as. */
export const firstType = (category: string) => SHEET_TYPES.find(t => t.category === category && t.id === category)?.id
  ?? SHEET_TYPES.find(t => t.category === category)!.id
export const categoryOfType = (type: string) => typeOf(type)?.category ?? ARCHITECTURE
export const typeOf = (id: string) => SHEET_TYPES.find(t => t.id === id)
const findType = (word: string) => { const w = word.toLowerCase().replace(/[\s_-]/g, ''); return SHEET_TYPES.find(t => t.id === w || t.words.includes(w)) }

export interface Sheet extends Drawn { id: string; name: string; type: string; part?: Part }

const drawn = (d: Drawn): Drawn => ({ category: d.category, direction: d.direction, boxes: d.boxes, links: d.links, numbered: d.numbered })

/** Every view with its drawing, in tab order. A project without views has one. */
export function allSheets(doc: Doc): Sheet[] {
  if (!doc.sheets) return [{ id: 'main', name: 'Main view', type: '', ...drawn(doc) }]
  return doc.sheets.map(t => ({ id: t.id, name: t.name, type: t.type, ...(t.part ? { part: t.part } : {}), ...drawn(t.id === doc.sheet || !t.parked ? doc : t.parked) }))
}

export const activeId = (doc: Doc) => doc.sheet ?? 'main'

const nameKey = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/**
 * The scenarios (+1) test the other four views, so they should use the same names. For a
 * sequence or numbered flow in the scenarios: the boxes no other view has. For a use case
 * diagram: the use cases no scenario diagram is named after yet. Nothing to check gives undefined.
 */
export function scenarioCheck(doc: Doc): { kind: 'names' | 'cases'; missing: { id: string; label: string }[] } | undefined {
  if (!doc.sheets) return undefined
  const sheets = allSheets(doc)
  const here = sheets.find(s => s.id === activeId(doc))
  if (!here || partOf(here) !== 'scenarios' || !doc.boxes.length) return undefined
  const category = categoryOf(here.category)
  const plain = (b: Doc['boxes'][number]) => { const k = kindOf(category, b.kind); return !k.group && k.kind !== 'note' && !!b.label.trim() }
  if (here.category === 'usecase') {
    const named = new Set(sheets.filter(s => s.id !== here.id && partOf(s) === 'scenarios').map(s => nameKey(s.name)))
    return { kind: 'cases', missing: doc.boxes.filter(b => b.kind === 'usecase' && plain(b) && !named.has(nameKey(b.label))).map(b => ({ id: b.id, label: b.label })) }
  }
  if (here.category !== 'sequence' && here.category !== ARCHITECTURE) return undefined
  const others = sheets.filter(s => partOf(s) !== 'scenarios' && s.boxes.length)
  if (!others.length) return undefined
  const known = new Set(others.flatMap(s => s.boxes.map(b => nameKey(b.label))))
  return { kind: 'names', missing: doc.boxes.filter(b => plain(b) && !known.has(nameKey(b.label))).map(b => ({ id: b.id, label: b.label })) }
}
export const isEmpty = (doc: Doc) => allSheets(doc).every(s => !s.boxes.length)

/** The project with these views, showing one of them. A single untyped view is an ordinary diagram again. */
export function build(doc: Doc, sheets: Sheet[], active: string): Doc {
  const now = sheets.find(s => s.id === active) ?? sheets[0]
  const { sheets: _tabs, sheet: _active, ...base } = doc
  if (sheets.length === 1 && !now.type) return { ...base, ...drawn(now) }
  const tabs: SheetTab[] = sheets.map(s => { const part = keptPart(s); return { id: s.id, name: s.name, type: s.type, ...(part ? { part } : {}), parked: s.id === now.id ? undefined : drawn(s) } })
  return { ...base, ...drawn(now), sheets: tabs, sheet: now.id }
}

export const showSheet = (doc: Doc, id: string): Doc => (id === activeId(doc) ? doc : build(doc, allSheets(doc), id))

/** The project as if it were only this view, for exporting one. */
export const only = (doc: Doc, sheet: Sheet): Doc => {
  const { sheets: _tabs, sheet: _active, ...base } = doc
  return { ...base, ...drawn(sheet) }
}

export function uniqueName(sheets: { name: string }[], name: string): string {
  let out = name
  for (let n = 2; sheets.some(s => s.name.toLowerCase() === out.toLowerCase()); n++) out = `${name} ${n}`
  return out
}

export const MAX_SHEETS = 24

export function addSheet(doc: Doc, type: string, copy: boolean, part?: Part): Doc {
  const sheets = allSheets(doc)
  if (sheets.length >= MAX_SHEETS) return doc
  const name = uniqueName(sheets, typeOf(type)?.name ?? 'View')
  const category = categoryOfType(type)
  const blank: Drawn = { category, direction: categoryOf(category).direction, boxes: [], links: [] }
  // The first drawing of a new project takes the type itself, rather than leaving an empty tab behind.
  if (!doc.sheets && !doc.boxes.length) return build(doc, [{ ...sheets[0], ...blank, name, type, part }], sheets[0].id)
  const id = newId('s')
  // A drawing is never turned into another kind of diagram.
  const content = copy && category === doc.category ? drawn(doc) : blank
  return build(doc, [...sheets, { id, name, type, part, ...content }], id)
}

export function duplicateSheet(doc: Doc, id: string): Doc {
  const sheets = allSheets(doc)
  const i = sheets.findIndex(s => s.id === id)
  if (i < 0 || sheets.length >= MAX_SHEETS) return doc
  const copy = { ...sheets[i], id: newId('s'), name: uniqueName(sheets, sheets[i].name) }
  return build(doc, [...sheets.slice(0, i + 1), copy, ...sheets.slice(i + 1)], copy.id)
}

/** Moves a diagram one place left or right among the diagrams of its view. */
export function moveSheet(doc: Doc, id: string, step: -1 | 1): Doc {
  if (!doc.sheets) return doc
  const all = allSheets(doc)
  const me = all.findIndex(s => s.id === id)
  if (me < 0) return doc
  const part = partOf(all[me])
  let j = me + step
  while (j >= 0 && j < all.length && partOf(all[j]) !== part) j += step
  if (j < 0 || j >= all.length) return doc
  const tabs = [...doc.sheets]
  ;[tabs[me], tabs[j]] = [tabs[j], tabs[me]]
  return { ...doc, sheets: tabs }
}

export function removeSheet(doc: Doc, id: string): Doc {
  const sheets = allSheets(doc)
  const i = sheets.findIndex(s => s.id === id)
  if (i < 0 || sheets.length < 2) return doc
  const rest = sheets.filter(s => s.id !== id)
  return build(doc, rest, activeId(doc) === id ? rest[Math.min(i, rest.length - 1)].id : activeId(doc))
}

/** A view can become another kind of diagram only while it is blank. */
export function editSheet(doc: Doc, id: string, change: { name?: string; type?: string; part?: Part }): Doc {
  return build(doc, allSheets(doc).map(s => {
    if (s.id !== id) return s
    if (change.type === undefined) return { ...s, ...change }
    const category = categoryOfType(change.type)
    if (category === s.category) return { ...s, ...change }
    if (s.boxes.length) return s
    return { ...s, ...change, category, direction: categoryOf(category).direction }
  }), activeId(doc))
}

/** May this view be given that type? */
export const canRetype = (sheet: Sheet, type: string) => !sheet.boxes.length || categoryOfType(type) === sheet.category

const VIEW_LINE = /^\s*view\s*:\s*([A-Za-z0-9-]+)(?:\s+(.*?))?\s*$/i
/** Under a view line: which of the 4+1 views the diagram belongs to, such as "part of: process". */
const PART_LINE = /^\s*part\s+of\s*:\s*(.+?)\s*$/i
const findPart = (word: string): Part | undefined => {
  const w = word.toLowerCase().replace(/\s*view$|[()+1]/g, '').trim()
  return w === 'scenario' || w === 'scenarios' ? 'scenarios' : w === 'deployment' ? 'physical' : w === 'execution' || w === 'runtime' ? 'process' : w === 'implementation' ? 'development' : isPart(w) ? w : undefined
}

/** Splits text at its "view:" lines. Undefined when it has none. */
export function splitViews(source: string): { type: string; name?: string; part?: Part; text: string }[] | undefined {
  const head: string[] = []
  const parts: { type: string; name?: string; part?: Part; lines: string[] }[] = []
  for (const line of source.split(/\r?\n/)) {
    const found = line.match(VIEW_LINE)
    const type = found && findType(found[1])
    const partLine = parts.length && line.match(PART_LINE)
    if (found && type) parts.push({ type: type.id, name: found[2]?.replace(/^"(.*)"$/, '$1').slice(0, 60) || undefined, lines: [] })
    else if (partLine) { const p = findPart(partLine[1]); if (p) parts.at(-1)!.part = p }
    else if (parts.length) parts.at(-1)!.lines.push(line)
    else head.push(line)
  }
  if (!parts.length) return
  // What comes before the first view, such as the title, belongs to all of them.
  return parts.map(p => ({ type: p.type, name: p.name, part: p.part, text: [...head, ...p.lines].join('\n') }))
}

export interface Applied { doc: Doc; problems: Problem[]; boxes: number; links: number; views: number }

/** Draws text that may hold one diagram or several views. Views that the text does not name are left alone. */
export async function applyText(old: Doc, source: string, lenient = false): Promise<Applied> {
  const parts = splitViews(source)
  const counts = { boxes: 0, links: 0 }
  if (!parts) {
    const parsed = parse(source, old.category, lenient)
    const doc = parsed.problems.length ? old : await apply(old, parsed)
    return { doc, problems: parsed.problems, boxes: parsed.boxes.length, links: parsed.links.length, views: parsed.boxes.length ? 1 : 0 }
  }
  let sheets = allSheets(old)
  // An untouched drawing has nothing to keep beside the new views.
  if (!old.sheets && !old.boxes.length) sheets = []
  const problems: Problem[] = []
  const used = new Set<string>()
  let first: string | undefined
  let title = old.title
  for (const part of parts.slice(0, MAX_SHEETS)) {
    const category = categoryOfType(part.type)
    const parsed = parse(part.text, category, lenient)
    problems.push(...parsed.problems)
    counts.boxes += parsed.boxes.length
    counts.links += parsed.links.length
    // Two diagrams of one type in different parts, such as two sequences, are told apart by their part.
    const same = sheets.filter(s => (s.type === part.type || (part.type === 'logical' && s.type === '')) && !used.has(s.id)
      && (!part.part || category === ARCHITECTURE || partOf(s) === part.part))
    const at = part.name ? same.find(s => s.name.toLowerCase() === part.name!.toLowerCase()) : same[0]
    if (!at && sheets.length >= MAX_SHEETS) continue
    const id = at?.id ?? newId('s')
    const base = { ...emptyDoc(category), title, direction: categoryOf(category).direction, ...(at && at.category === category ? drawn(at) : {}) }
    const made = await apply(base, parsed)
    title = made.title
    const kept = part.part ?? at?.part
    const sheet: Sheet = { id, type: at?.type ?? part.type, name: at?.name ?? uniqueName(sheets, part.name ?? typeOf(part.type)!.name), ...(kept ? { part: kept } : {}), ...drawn(made) }
    sheets = at ? sheets.map(s => (s.id === id ? sheet : s)) : [...sheets, sheet]
    used.add(id)
    first ??= id
  }
  if (problems.length || !first) return { doc: old, problems, ...counts, views: 0 }
  const active = sheets.some(s => s.id === old.sheet) && used.has(old.sheet!) ? old.sheet! : first
  return { doc: { ...build(old, sheets, active), title }, problems, ...counts, views: used.size }
}

/** The whole project as text; with one plain view it is the same as before. */
export function serializeAll(doc: Doc): string {
  if (!doc.sheets) return serialize(doc)
  const body = (s: Sheet) => serialize(only(doc, s)).split('\n').filter(l => !l.startsWith('title:')).join('\n').trim()
  const views = allSheets(doc).map(s => { const part = keptPart(s); return `view: ${s.type || 'logical'}${s.name === typeOf(s.type)?.name ? '' : ` ${s.name}`}${part ? `\npart of: ${part}` : ''}\n${body(s)}` })
  return `title: ${titleText(doc.title)}\n\n${views.join('\n\n')}\n`
}

/** After undo or redo: the view that was changed is the one to look at, else stay where you are. */
export function land(from: Doc, to: Doc): Doc {
  if (!to.sheets) return to
  const before = allSheets(from)
  const after = allSheets(to)
  const changed = after.find(s => {
    const was = before.find(x => x.id === s.id)
    return !was || was.boxes !== s.boxes || was.links !== s.links
  })
  const stay = after.find(s => s.id === activeId(from))
  const show = changed ?? stay
  return show ? showSheet(to, show.id) : to
}

/** Draws text into the view with this id, leaving the view on screen where it is. */
export async function applyTextTo(doc: Doc, id: string, source: string): Promise<{ doc: Doc; problems: Problem[] }> {
  if (!allSheets(doc).some(s => s.id === id)) return { doc, problems: [] }
  const shown = showSheet(doc, id)
  const made = await applyText(shown, source)
  return { doc: made.doc === shown ? doc : showSheet(made.doc, activeId(doc)), problems: made.problems }
}

/** Draw this kind of diagram: in the view on screen when it is blank, otherwise in a new tab. */
export function switchCategory(doc: Doc, category: string): Doc {
  if (category === doc.category) return doc
  const type = firstType(category)
  if (!doc.boxes.length) return doc.sheets ? editSheet(doc, activeId(doc), { type, name: uniqueName(allSheets(doc).filter(s => s.id !== activeId(doc)), typeOf(type)!.name) }) : addSheet(doc, type, false)
  return addSheet(doc, type, false)
}
