import { clip } from './geometry'
/**
 * Project files: reading them safely, writing them, and opening and saving them through
 * ProjectStore, so another store (Google Drive, a server) can replace the file picker without
 * touching the editor. The copies kept in the browser between visits are separate: see library.ts.
 */
import { categoryOf, isCategory, kindOf } from './categories'
import { isFrameKind, type SeqMark } from './frames'
import { CARDS, emptyDoc, type Box, type Doc, type Drawn, type Link } from './model'
import { applyText, build, isEmpty, isPart, MAX_SHEETS, typeOf, type Sheet } from './sheets'
import { extractReply } from './text'

export const EXT = '.chizmo'
/** Files saved before the rename. */
export const OLD_EXT = '.boxweave'

export function toFile(doc: Doc): string {
  return JSON.stringify(doc, null, 2)
}

/** Reads a project file, keeping only what is known to be safe to draw. */
export function fromFile(text: string): Doc {
  let data: any
  try { data = JSON.parse(text) } catch { throw new Error('This file is not a Chizmo project.') }
  if ((data?.app !== 'chizmo' && data?.app !== 'boxweave') || !Array.isArray(data.boxes) || !Array.isArray(data.links)) throw new Error('This file is not a Chizmo project.')
  if (data.version !== 1) throw new Error('This project was saved by a newer version of Chizmo.')
  const base = emptyDoc(isCategory(data.category) ? data.category : undefined)
  const str = (v: unknown, max = 200) => (typeof v === 'string' ? clip(v, max) : '')
  const active = drawnFrom(data, base.category)
  const doc: Doc = { ...base, title: str(data.title) || base.title, ...active }
  if (!Array.isArray(data.sheets)) return doc
  const seen = new Set<string>()
  const sheets: Sheet[] = data.sheets.slice(0, MAX_SHEETS).flatMap((t: any) => {
    const id = str(t?.id, 80)
    const here = id === data.sheet
    if (!id || seen.has(id) || (!here && !(Array.isArray(t.parked?.boxes) && Array.isArray(t.parked?.links)))) return []
    seen.add(id)
    return [{ id, name: str(t.name, 60) || 'View', type: typeOf(t.type)?.id ?? '', ...(isPart(t.part) ? { part: t.part } : {}), ...(here ? active : drawnFrom(t.parked, isCategory(t.parked.category) ? t.parked.category : base.category)) }]
  })
  return seen.has(data.sheet) ? build(doc, sheets, data.sheet) : doc
}

/** The boxes and arrows of one drawing, keeping only what is safe to draw. */
function drawnFrom(data: any, categoryId: string): Drawn {
  const category = categoryOf(categoryId)
  const str = (v: unknown, max = 200) => (typeof v === 'string' ? clip(v, max) : '')
  const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-1e5, Math.min(1e5, v)) : fallback)
  const ids = new Set<string>()
  const boxes: Box[] = []
  for (const b of data.boxes.slice(0, 2000)) {
    const id = str(b?.id, 80)
    if (!id || ids.has(id)) continue
    ids.add(id)
    boxes.push({
      id, kind: kindOf(category, str(b.kind)).kind, label: str(b.label), tech: str(b.tech) || undefined,
      count: Number.isInteger(b.count) && b.count > 1 ? Math.min(999, b.count) : undefined,
      x: num(b.x, 0), y: num(b.y, 0), w: Math.max(40, num(b.w, 176)), h: Math.max(32, num(b.h, 68)),
      parent: str(b.parent, 80) || undefined,
      color: typeof b.color === 'string' && /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : undefined,
      columns: Array.isArray(b.columns) && kindOf(category, str(b.kind)).table ? b.columns.slice(0, 60).flatMap((c: any) => str(c?.name, 80) ? [{ name: str(c.name, 80), type: str(c.type, 40) || undefined, pk: c.pk === true || undefined, fk: c.fk === true || undefined }] : []) : undefined,
    })
  }
  const byId = new Map(boxes.map(b => [b.id, b]))
  for (const b of boxes) {
    // Drop a parent that is missing, not a group, or part of a loop.
    const seen = new Set([b.id])
    for (let p = b.parent; p; p = byId.get(p)?.parent) {
      const up = byId.get(p)
      if (!up || !kindOf(category, up.kind).group || seen.has(p)) { b.parent = undefined; break }
      seen.add(p)
    }
  }
  const links: Link[] = []
  for (const l of data.links.slice(0, 4000)) {
    const id = str(l?.id, 80)
    if (!id || ids.has(id) || !byId.has(l.from) || !byId.has(l.to) || (l.from === l.to && category.id !== 'sequence')) continue
    ids.add(id)
    links.push({
      id, from: l.from, to: l.to, label: str(l.label),
      style: l.style === 'dashed' ? 'dashed' : 'solid',
      arrows: l.arrows === 'both' || l.arrows === 'none' ? l.arrows : 'forward',
      ...(CARDS.includes(l.ends?.from) && CARDS.includes(l.ends?.to) ? { ends: { from: l.ends.from, to: l.ends.to } } : {}),
      ...(category.id === 'sequence' ? seqMark(l.seq) : {}),
      ...(category.id === 'sequence' && typeof l.note === 'string' && l.note.trim() ? { note: str(l.note, 300) } : {}),
      ...(category.id === 'sequence' && l.ref === true ? { ref: true, arrows: 'none' as const, style: 'solid' as const } : {}),
    })
  }
  return { category: category.id, direction: data.direction === 'down' ? 'down' : 'right', boxes, links, ...(category.id === 'sequence' && data.numbered === true ? { numbered: true } : {}) }
}

/**
 * Reads a project file, or a diagram written as text, which is what coding agents produce.
 * `text` says it was the second kind, which must never be written over with a project.
 */
export async function readDiagram(content: string, name: string): Promise<{ doc: Doc; text: boolean }> {
  if (content.replace(/^\uFEFF/, '').trimStart().startsWith('{')) return { doc: fromFile(content.replace(/^\uFEFF/, '')), text: false }
  const fallback = name.replace(/(\.chizmo|\.boxweave)?\.(txt|md)$|\.(chizmo|boxweave)$/i, '') || undefined
  const { doc } = await applyText({ ...emptyDoc(), title: fallback ?? emptyDoc().title }, extractReply(content), true)
  if (isEmpty(doc)) throw new Error('No diagram was found in that file.')
  return { doc, text: true }
}

export const safeName = (title: string) => title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'diagram'

export function download(name: string, blob: Blob) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000)
}

export interface Opened { text: string; name: string }

export interface ProjectStore {
  /** Undefined when the person closes the picker. */
  open(): Promise<Opened | undefined>
  /** Saves and returns the file name. `again` writes to the file already in use without asking. */
  save(text: string, suggested: string, again: boolean): Promise<string | undefined>
  forget(): void
}

const types = [{ description: 'Chizmo project', accept: { 'application/json': [EXT] } }]
const openTypes = [{ description: 'Chizmo project or diagram text', accept: { 'application/json': [EXT, OLD_EXT], 'text/plain': ['.txt', '.md'] } }]
const stopped = (e: unknown) => (e as Error)?.name === 'AbortError'

function thisComputer(): ProjectStore {
  let handle: any
  const picker = () => window as any
  return {
    async open() {
      if (picker().showOpenFilePicker) {
        try {
          const [h] = await picker().showOpenFilePicker({ types: openTypes })
          const file: File = await h.getFile()
          handle = h
          return { text: await file.text(), name: file.name }
        } catch (e) { if (stopped(e)) return; throw e }
      }
      return new Promise(resolve => {
        const input = document.createElement('input')
        input.type = 'file'
        input.accept = `${EXT},${OLD_EXT},.json,.txt,.md,application/json,text/plain`
        input.onchange = async () => {
          const file = input.files?.[0]
          resolve(file ? { text: await file.text(), name: file.name } : undefined)
        }
        input.oncancel = () => resolve(undefined)
        input.click()
      })
    },
    async save(text, suggested, again) {
      if (picker().showSaveFilePicker) {
        try {
          if (!handle || !again) handle = await picker().showSaveFilePicker({ suggestedName: suggested + EXT, types })
          const out = await handle.createWritable()
          await out.write(text)
          await out.close()
          return handle.name
        } catch (e) { if (stopped(e)) return; throw e }
      }
      download(suggested + EXT, new Blob([text], { type: 'application/json' }))
      return suggested + EXT
    },
    forget() { handle = undefined },
  }
}

export const projects: ProjectStore = thisComputer()

/** The frame marks on a message, keeping only what is well formed. */
function seqMark(raw: unknown): { seq?: SeqMark } {
  if (!raw || typeof raw !== 'object') return {}
  const m = raw as Record<string, unknown>
  const seq: SeqMark = {}
  if (Array.isArray(m.open)) {
    const open = m.open.slice(0, 8).filter(o => o && isFrameKind(o.kind)).map(o => ({ kind: o.kind, label: typeof o.label === 'string' ? clip(o.label, 80) : '' }))
    if (open.length) seq.open = open
  }
  if (typeof m.else === 'string') seq.else = clip(m.else, 80)
  if (typeof m.close === 'number' && m.close >= 1) seq.close = Math.min(8, Math.floor(m.close))
  return Object.keys(seq).length ? { seq } : {}
}
