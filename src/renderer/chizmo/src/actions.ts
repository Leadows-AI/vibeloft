import { sizingFile } from './sizing'
import { ARCHITECTURE, isCategory } from './categories'
import { switchCategory, addSheet } from './sheets'
import { allSheets, applyText, isEmpty, serializeAll, splitViews } from './sheets'
import { exampleDoc } from './examples'
import { keep } from './library'
/** What buttons, menus and keys do. */
import { create } from 'zustand'
import { apply } from './apply'
import { categoryOf } from './categories'
import { toDrawio } from './drawio'
import { embedded, embedTheme } from './mode'
import { toPng, toSvg } from './exporter'
import { download, projects, readDiagram, safeName, toFile, type Opened } from './files'
import { bounds, isGroup, type Side } from './geometry'
import { layout } from './layout'
import { emptyDoc, type Box, type Doc } from './model'
import * as ops from './ops'
import { THEMES } from './render'
import { useStore } from './store'
import { extractReply, parse, serialize } from './text'

type ThemeName = 'light' | 'dark'
export type Dialog = 'examples' | 'help' | 'discard' | 'views'
export interface Menu { x: number; y: number }
/** The small chooser for a new box: where on screen, where on the drawing, and what to connect. */
export interface Quick { x: number; y: number; at: { x: number; y: number }; from?: string }

interface UiState {
  /** The presentation is running. */
  present: boolean
  theme: ThemeName
  dialog?: Dialog
  /** What to do once the person agrees to drop unsaved work. */
  pending?: () => void
  menu?: Menu
  quick?: Quick
  tab: 'properties' | 'text' | 'ai'
  panel: boolean
  /** The hand tool: dragging anywhere moves the view instead of selecting. */
  hand: boolean
  /** The overview of the whole drawing, in the corner. */
  minimap: boolean
  set(change: Partial<Omit<UiState, 'set'>>): void
}

const startTheme = (): ThemeName => {
  const asked = embedTheme()
  if (asked) return asked
  try {
    const t = localStorage.getItem('boxweave-theme')
    if (t === 'light' || t === 'dark') return t
  } catch { /* Fall back to the system setting. */ }
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export const useUi = create<UiState>()(set => ({
  theme: startTheme(),
  tab: 'properties',
  // Inside Vibeloft the canvas starts wide: Vibeloft's own sidebar and file tree already take room.
  panel: !embedded && (typeof innerWidth === 'undefined' || innerWidth > 1000),
  present: false,
  hand: false,
  minimap: true,
  set: change => set(change),
}))

/** The canvas element, to turn screen points into drawing points. */
export const canvas: { el?: Element } = {}

const s = () => useStore.getState()
const rect = () => canvas.el?.getBoundingClientRect() ?? { left: 0, top: 0, width: 1000, height: 700 }

export function toWorld(clientX: number, clientY: number) {
  const r = rect()
  const v = s().view
  return { x: (clientX - r.left - v.x) / v.k, y: (clientY - r.top - v.y) / v.k }
}

export const centre = () => { const r = rect(); return toWorld(r.left + r.width / 2, r.top + r.height / 2) }

export function fit() {
  const { doc, setView } = s()
  const r = rect()
  const b = bounds(doc)
  // Room below for the 4+1 button of a single diagram; a project's tabs sit above the drawing.
  const tall = r.height - (document.querySelector('.views-float') ? 56 : 8)
  if (!doc.boxes.length) return setView({ x: r.width / 2 - 320, y: r.height / 2 - 200, k: 1 })
  const k = Math.max(0.15, Math.min(1.25, (r.width - 64) / b.w, (tall - 64) / b.h))
  setView({ k, x: r.width / 2 - (b.x + b.w / 2) * k, y: tall / 2 - (b.y + b.h / 2) * k })
}

export function zoomAt(factor: number, clientX?: number, clientY?: number) {
  const r = rect()
  const { view, setView } = s()
  const px = (clientX ?? r.left + r.width / 2) - r.left
  const py = (clientY ?? r.top + r.height / 2) - r.top
  const k = Math.max(0.15, Math.min(3, view.k * factor))
  setView({ k, x: px - ((px - view.x) / view.k) * k, y: py - ((py - view.y) / view.k) * k })
}

/** Zooms to a scale, about the centre of the drawing area. */
export const zoomTo = (k: number) => zoomAt(k / s().view.k)

/** Puts a drawing point in the middle of the drawing area, keeping the zoom. */
export function centreOn(x: number, y: number) {
  const r = rect()
  const { view, setView } = s()
  setView({ ...view, x: r.width / 2 - x * view.k, y: r.height / 2 - y * view.k })
}

/** Scrolls just enough to show a box. */
export function reveal(box: Box) {
  const { view, setView } = s()
  const r = rect()
  const left = box.x * view.k + view.x
  const top = box.y * view.k + view.y
  const dx = left < 40 ? 40 - left : Math.min(0, r.width - 40 - (left + box.w * view.k))
  const dy = top < 40 ? 40 - top : Math.min(0, r.height - 40 - (top + box.h * view.k))
  if (dx || dy) setView({ ...view, x: view.x + dx, y: view.y + dy })
}

/** Adds a box centred on a point, optionally with an arrow from another box, and starts naming it. */
export function addBox(kind: string, at: { x: number; y: number }, from?: string, parent?: string) {
  const { doc, commit, select, edit } = s()
  const box = ops.makeBox(doc, kind, 0, 0)
  box.x = ops.snap(at.x - box.w / 2)
  box.y = ops.snap(at.y - box.h / 2)
  box.parent = parent
  let next = ops.addBox(doc, box)
  if (from) next = ops.connect(next, from, box.id).doc
  commit(next)
  select([box.id])
  edit({ id: box.id, isNew: true })
  reveal(next.boxes.find(b => b.id === box.id)!)
}

/** Adds a box beside another, on the given side, already connected. */
export function addNext(fromId: string, side: Side, kind?: string) {
  const { doc } = s()
  const from = doc.boxes.find(b => b.id === fromId)
  if (!from) return
  const category = categoryOf(doc.category)
  const next = ops.makeBox(doc, kind ?? category.usual, 0, 0)
  const gap = side === 'left' || side === 'right' ? 88 : 64
  const at = { x: from.x + from.w / 2, y: from.y + from.h / 2 }
  if (side === 'right') at.x = from.x + from.w + gap + next.w / 2
  if (side === 'left') at.x = from.x - gap - next.w / 2
  if (side === 'bottom') at.y = from.y + from.h + gap + next.h / 2
  if (side === 'top') at.y = from.y - gap - next.h / 2
  const busy = () => doc.boxes.some(b => !isGroup(doc, b) && Math.abs(b.x + b.w / 2 - at.x) < (b.w + next.w) / 2 && Math.abs(b.y + b.h / 2 - at.y) < (b.h + next.h) / 2)
  for (let n = 0; n < 50 && busy(); n++) {
    if (side === 'left' || side === 'right') at.y += next.h + 24
    else at.x += next.w + 24
  }
  addBox(next.kind, at, fromId, from.parent)
}

export function removeSelected() {
  const { doc, selected, commit, select } = s()
  if (!selected.length) return
  commit(ops.remove(doc, new Set(selected)))
  select([])
}

export function copySelected(): ops.Clip | undefined {
  const { doc, selected } = s()
  const clip = ops.copy(doc, new Set(selected))
  if (clip) useStore.setState({ clip })
  return clip
}

export function copyButton() {
  const clip = copySelected()
  if (!clip) return
  navigator.clipboard?.writeText(JSON.stringify(clip)).catch(() => { /* It can still be pasted here. */ })
  s().say(clip.boxes.length === 1 ? 'Copied 1 box' : `Copied ${clip.boxes.length} boxes`)
}

let pastes = { key: '', n: 0 }

export function pasteClip(clip: ops.Clip | undefined, at?: { x: number; y: number }) {
  if (!clip?.boxes.length) return
  const { doc, commit, select } = s()
  // Each repeat of the same paste steps further away, so copies never hide each other.
  const key = clip.boxes.map(b => b.id).join()
  pastes = { key, n: pastes.key === key ? pastes.n + 1 : 1 }
  const step = 24 * pastes.n
  const from = { x: Math.min(...clip.boxes.map(b => b.x)) + step, y: Math.min(...clip.boxes.map(b => b.y)) + step }
  const done = ops.paste(doc, clip, at ?? from)
  commit(done.doc)
  select(done.ids)
}

export function duplicate() {
  const { doc, selected } = s()
  pasteClip(ops.copy(doc, new Set(selected)))
}

export function selectAll() {
  const { doc, select } = s()
  select([...doc.boxes.map(b => b.id), ...doc.links.map(l => l.id)])
}

export function groupSelected() {
  const { doc, selected, commit, select, edit } = s()
  const done = ops.group(doc, new Set(selected))
  if (!done.id) return
  commit(done.doc)
  select([done.id])
  edit({ id: done.id })
}

export function ungroupSelected() {
  const { doc, selected, commit } = s()
  commit(ops.ungroup(doc, new Set(selected)))
}

export function nudge(dx: number, dy: number) {
  const { doc, selected, commit } = s()
  if (doc.boxes.some(b => selected.includes(b.id))) commit(ops.rehome(ops.move(doc, new Set(selected), dx, dy), new Set(selected)), 'nudge')
}

export function align(how: 'left' | 'centre' | 'top' | 'middle' | 'across' | 'down') {
  const { doc, selected, commit } = s()
  const picked = doc.boxes.filter(b => selected.includes(b.id) && !(b.parent && selected.includes(b.parent)))
  if (picked.length < 2) return
  const to = new Map<string, { x: number; y: number }>()
  if (how === 'left') { const x = Math.min(...picked.map(b => b.x)); picked.forEach(b => to.set(b.id, { x, y: b.y })) }
  if (how === 'top') { const y = Math.min(...picked.map(b => b.y)); picked.forEach(b => to.set(b.id, { x: b.x, y })) }
  if (how === 'centre') { const c = picked[0].x + picked[0].w / 2; picked.forEach(b => to.set(b.id, { x: c - b.w / 2, y: b.y })) }
  if (how === 'middle') { const c = picked[0].y + picked[0].h / 2; picked.forEach(b => to.set(b.id, { x: b.x, y: c - b.h / 2 })) }
  if (how === 'across' || how === 'down') {
    const [p, size] = how === 'across' ? (['x', 'w'] as const) : (['y', 'h'] as const)
    const line = [...picked].sort((a, b) => a[p] - b[p])
    const last = line[line.length - 1]
    const free = (last[p] + last[size] - line[0][p] - line.reduce((t, b) => t + b[size], 0)) / (line.length - 1)
    let at = line[0][p]
    for (const b of line) { to.set(b.id, { x: b.x, y: b.y, [p]: at }); at += b[size] + free }
  }
  let next = doc
  for (const [id, at] of to) {
    const b = next.boxes.find(x => x.id === id)!
    next = ops.move(next, new Set([id]), at.x - b.x, at.y - b.y)
  }
  commit(ops.rehome(next, new Set(to.keys())))
}

export async function arrange(direction?: 'right' | 'down') {
  const before = s().doc
  try {
    const next = await layout(direction ? { ...before, direction } : before)
    if (s().doc !== before) return
    s().commit(next)
    fit()
  } catch {
    s().say('Auto-arrange could not be loaded. Check your connection and try again.')
  }
}

const unsaved = () => { const { doc, saved } = s(); return doc !== saved && !isEmpty(doc) }

/** Runs something that replaces the diagram, asking first if work would be lost. */
export function guard(then: () => void) {
  // Work the browser can keep is not lost, so only ask when it cannot.
  const { id, doc, fileName } = s()
  if (unsaved() && !keep(id, doc, fileName)) useUi.getState().set({ dialog: 'discard', pending: then })
  else then()
}

export const forgetFile = () => projects.forget()

export const newDiagram = (category?: string) => guard(() => {
  projects.forget()
  const blank = emptyDoc()
  if (category === '4plus1') {
    s().load(addSheet({ ...blank, title: 'Untitled system' }, 'logical', false))
    useUi.getState().set({ dialog: 'views' })
    fit()
    return
  }
  s().load(category && category !== blank.category && isCategory(category) ? switchCategory(blank, category) : blank)
  fit()
})

async function show(file: Opened) {
  const { doc, text } = await readDiagram(file.text, file.name)
  // Saving must not replace the text file, so a new project file is asked for.
  if (text) projects.forget()
  s().load(doc, text ? undefined : file.name)
  keep(s().id, doc, file.name)
  fit()
  s().say(text ? `Opened ${file.name}. Save keeps it as a project and leaves the text file as it is.` : `Opened ${file.name}`)
}

const failed = (e: unknown) => {
  // A browser only shows a file picker straight after a click.
  if (['SecurityError', 'NotAllowedError'].includes((e as Error).name)) return s().say('Click Open again to choose the file.')
  projects.forget()
  s().say((e as Error).message || 'The file could not be opened.')
}

export const openFile = () => guard(async () => {
  try {
    const file = await projects.open()
    if (file) await show(file)
  } catch (e) { failed(e) }
})

export const openDropped = (dropped: File) => guard(async () => {
  try {
    if (dropped.size > 2_000_000) throw new Error('That file is too large to be a diagram.')
    const content = await dropped.text()
    projects.forget()
    await show({ name: dropped.name, text: content })
  } catch (e) { failed(e) }
})

export async function save(asNew = false) {
  const { doc, fileName } = s()
  try {
    const name = await projects.save(toFile(doc), safeName(doc.title), !asNew && !!fileName)
    if (!name) return false
    useStore.setState({ saved: doc, fileName: name })
    s().say(`Saved ${name}`)
    return true
  } catch {
    s().say('The file could not be saved.')
    return false
  }
}

export const loadExample = (name: string) => new Promise<void>(done => guard(() => {
  projects.forget()
  const doc = exampleDoc(name)
  s().load(doc)
  fit()
  done()
}))

/** Draws an AI reply. "update" keeps the places of boxes with the same name; "add" puts it beside what is there. */
export async function importReply(reply: string, mode: 'update' | 'add'): Promise<string | undefined> {
  const before = s().doc
  const changed = 'The diagram changed while this was being drawn. Press the button again.'
  const none = 'No diagram was found in that. Paste the reply that has lines such as "service: Name" and "A -> B".'
  const text = extractReply(reply)
  try {
    let found: { boxes: number; links: number; views: number }
    // Views always go to their own tabs; only a single diagram can be put beside what is there.
    if (mode === 'update' || splitViews(text)) {
      const made = await applyText(before, text, true)
      if (!made.boxes) return none
      if (s().doc !== before) return changed
      s().commit(made.doc)
      found = made
    } else {
      const parsed = parse(text, before.category, true)
      if (!parsed.boxes.length) return none
      const drawn = await apply(emptyDoc(before.category), { ...parsed, title: undefined })
      if (s().doc !== before) return changed
      const b = bounds(before)
      const done = ops.paste(s().doc, { boxweave: 'clip', boxes: drawn.boxes, links: drawn.links }, { x: b.x + b.w + 96, y: b.y })
      s().commit(done.doc)
      s().select(done.ids)
      found = { boxes: parsed.boxes.length, links: parsed.links.length, views: 1 }
    }
    fit()
    s().say(`Drawn: ${found.views > 1 ? `${found.views} diagrams, ` : ''}${found.boxes} boxes and ${found.links} arrows. Undo brings back what you had.`)
  } catch {
    return 'The diagram could not be arranged. Check your connection and try again.'
  }
}

export const asText = () => serialize(s().doc)

const theme = () => THEMES[useUi.getState().theme]

export async function exportAs(kind: 'png' | 'svg' | 'copy' | 'text' | 'drawio' | 'sizing') {
  const { doc, say } = s()
  const whole = kind === 'drawio' || kind === 'text' || kind === 'sizing'
  if (whole ? isEmpty(doc) : !doc.boxes.length) return say('There is nothing to export yet.')
  const name = safeName(doc.title)
  try {
    if (kind === 'svg') download(`${name}.svg`, new Blob([toSvg(doc, theme()).svg], { type: 'image/svg+xml' }))
    if (kind === 'drawio') download(`${name}.drawio`, new Blob([toDrawio(doc)], { type: 'application/xml' }))
    if (kind === 'sizing') {
      if (!allSheets(doc).some(s => s.category === ARCHITECTURE && s.boxes.length)) return say('Server sizing works from an architecture diagram, ideally a deployment view.')
      const bytes = await sizingFile(doc)
      download(`${name} servers.xlsx`, new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      say('Spreadsheet saved. Fill in the yellow cells with your own numbers.')
    }
    if (kind === 'png') download(`${name}.png`, await toPng(doc, theme()))
    if (kind === 'text') download(`${name}.txt`, new Blob([serializeAll(doc)], { type: 'text/plain' }))
    if (kind === 'copy') {
      // The promise goes straight into the item, so the browser still sees this as the click.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': toPng(doc, theme()) })])
      say('Picture copied. Paste it into a document or a chat.')
    }
  } catch {
    say(kind === 'copy' ? 'This browser did not allow copying a picture. Use "PNG picture" instead.' : 'The export did not work.')
  }
}

export type { Doc }
