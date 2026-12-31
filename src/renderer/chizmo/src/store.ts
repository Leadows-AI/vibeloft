/** The open diagram, what is selected, and the undo history. */
import { create } from 'zustand'
import { emptyDoc, type Doc } from './model'
import { newDocId } from './library'
import type { Clip } from './ops'
import { seqLayout } from './sequence'
import { land, showSheet } from './sheets'

const LIMIT = 200

export interface View { x: number; y: number; k: number }

export interface Editing { id: string; isNew?: boolean }

interface State {
  doc: Doc
  past: Doc[]
  future: Doc[]
  /** The document as it was when a drag started. */
  held?: Doc
  /** Changes with the same tag, close together, are one undo step. */
  tag?: { name: string; at: number }
  selected: string[]
  view: View
  editing?: Editing
  clip?: Clip
  /** The document as last saved to a file, to know if there is unsaved work. */
  saved: Doc
  fileName?: string
  /** Under which the browser keeps this diagram. */
  id: string
  message?: string

  commit(next: Doc, tag?: string): void
  begin(): void
  preview(next: Doc): void
  end(): void
  cancel(): void
  undo(): void
  redo(): void
  /** Opens another diagram and forgets the history. */
  load(doc: Doc, fileName?: string, id?: string): void
  /** Puts another view on screen. It is not an edit, so there is nothing to undo. */
  showSheet(id: string): void
  select(ids: string[]): void
  setView(view: View): void
  edit(editing?: Editing): void
  say(message?: string): void
}

const keep = (doc: Doc, ids: string[]) => {
  const all = new Set([...doc.boxes.map(b => b.id), ...doc.links.map(l => l.id)])
  return ids.filter(id => all.has(id))
}

const initial = emptyDoc()

export const useStore = create<State>()((set, get) => ({
  doc: initial,
  saved: initial,
  id: newDocId(),
  past: [],
  future: [],
  selected: [],
  view: { x: 0, y: 0, k: 1 },

  commit(next, name) {
    next = seqLayout(next)
    const { doc, past, tag, selected } = get()
    if (next === doc) return
    if (next.category === 'sequence' && JSON.stringify(next) === JSON.stringify(doc)) return
    const now = Date.now()
    const same = name !== undefined && tag?.name === name && now - tag.at < 1500
    set({
      doc: next,
      past: same ? past : [...past, doc].slice(-LIMIT),
      future: [],
      tag: name === undefined ? undefined : { name, at: now },
      selected: keep(next, selected),
    })
  },
  begin() { set({ held: get().doc }) },
  preview(next) { set({ doc: seqLayout(next) }) },
  end() {
    const { held, doc, past } = get()
    if (!held) return
    const changed = held !== doc && JSON.stringify(held) !== JSON.stringify(doc)
    set(changed ? { held: undefined, past: [...past, held].slice(-LIMIT), future: [], tag: undefined } : { held: undefined, doc: held })
  },
  cancel() {
    const { held } = get()
    if (held) set({ doc: held, held: undefined })
  },
  undo() {
    const { past, doc, future, selected, held } = get()
    if (!past.length || held) return
    const back = land(doc, past[past.length - 1])
    set({ doc: back, past: past.slice(0, -1), future: [doc, ...future], selected: keep(back, selected), tag: undefined, editing: undefined })
  },
  redo() {
    const { past, doc, future, selected, held } = get()
    if (!future.length || held) return
    const forward = land(doc, future[0])
    set({ doc: forward, past: [...past, doc], future: future.slice(1), selected: keep(forward, selected), tag: undefined, editing: undefined })
  },
  load(doc, fileName, id = newDocId()) { set({ doc, saved: doc, fileName, id, past: [], future: [], selected: [], editing: undefined, held: undefined, tag: undefined }) },
  showSheet(id) {
    const { doc, saved, held } = get()
    if (held) return
    const next = showSheet(doc, id)
    if (next === doc) return
    set({ doc: next, saved: saved === doc ? next : saved, selected: [], editing: undefined, tag: undefined })
  },
  select(ids) { set({ selected: ids }) },
  setView(view) { set({ view }) },
  edit(editing) { set({ editing }) },
  say(message) { set({ message }) },
}))
