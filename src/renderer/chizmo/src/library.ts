/** The diagrams Chizmo keeps in this browser, one storage entry each. */
import { fromFile, toFile } from './files'
import type { Doc } from './model'
import { isEmpty } from './sheets'

const PREFIX = 'boxweave-d-'
const OLD_DRAFT = 'boxweave-autosave'

export interface Kept { id: string; changed: number; fileName?: string; doc: Doc }

export const newDocId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7)

export function kept(id: string): Kept | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(PREFIX + id)!)
    return { id, changed: value.changed, fileName: value.fileName, doc: fromFile(value.project) }
  } catch { return undefined }
}

/** False when the browser would not store it. A diagram with nothing in it is only kept if it was kept before. */
export function keep(id: string, doc: Doc, fileName?: string, changed = Date.now()): boolean {
  try {
    const was = kept(id)
    if (!was && isEmpty(doc)) return true
    localStorage.setItem(PREFIX + id, JSON.stringify({ changed, fileName: fileName ?? was?.fileName, project: toFile(doc) }))
    return true
  } catch { return false }
}

export function keptList(): Kept[] {
  try {
    return Object.keys(localStorage).filter(k => k.startsWith(PREFIX))
      .flatMap(k => kept(k.slice(PREFIX.length)) ?? [])
      .sort((a, b) => b.changed - a.changed)
  } catch { return [] }
}

export function discardKept(id: string) {
  try { localStorage.removeItem(PREFIX + id) } catch { /* Nothing was stored. */ }
}

/** Earlier versions kept only the diagram being worked on; it becomes the first one in the list. */
export function adoptDraft() {
  try {
    const text = localStorage.getItem(OLD_DRAFT)
    if (!text) return
    if (keep(newDocId(), fromFile(text))) localStorage.removeItem(OLD_DRAFT)
  } catch { /* Unreadable: it is left where it is. */ }
}
