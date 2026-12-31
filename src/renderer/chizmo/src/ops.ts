/** Changes to a document. Each one returns a new document and leaves the old one alone. */
import { categoryOf, kindOf } from './categories'
import { descendants, fitGroups, GRID, isGroup, isTable, shapeOf, sizeFor, tableSize } from './geometry'
import { keepMessages } from './frames'
import { newId, type Box, type Doc, type Link } from './model'

export const snap = (v: number) => Math.round(v / GRID) * GRID

export function makeBox(doc: Doc, kind: string, x: number, y: number, label?: string): Box {
  const info = kindOf(categoryOf(doc.category), kind)
  const name = label ?? info.name
  if (info.table) {
    const columns = info.kind === 'enum' ? [{ name: 'value' }] : [{ name: 'id', type: 'uuid', pk: true }]
    return { id: newId('b'), kind: info.kind, label: name, x: snap(x), y: snap(y), ...tableSize(name, columns), columns }
  }
  const { w, h } = sizeFor(name, undefined, !!info.group, info.shape)
  return { id: newId('b'), kind: info.kind, label: name, x: snap(x), y: snap(y), w, h }
}

/** The smallest group under a point, skipping the boxes in `not`. */
export function groupAt(doc: Doc, x: number, y: number, not = new Set<string>()): Box | undefined {
  return doc.boxes
    .filter(b => !not.has(b.id) && isGroup(doc, b) && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)
    .sort((a, b) => a.w * a.h - b.w * b.h)[0]
}

export function addBox(doc: Doc, box: Box): Doc {
  const home = box.parent ?? groupAt(doc, box.x + box.w / 2, box.y + box.h / 2)?.id
  return fitGroups({ ...doc, boxes: [...doc.boxes, { ...box, parent: home }] })
}

export function connect(doc: Doc, from: string, to: string): { doc: Doc; id?: string } {
  // In a sequence diagram the same two can talk many times, and one can call itself.
  const sequence = doc.category === 'sequence'
  if (from === to && !sequence) return { doc }
  const there = !sequence && doc.links.find(l => l.from === from && l.to === to)
  if (there) return { doc, id: there.id }
  const link: Link = { id: newId('l'), from, to, label: '', style: 'solid', arrows: categoryOf(doc.category).arrows }
  return { doc: { ...doc, links: [...doc.links, link] }, id: link.id }
}

export function updateBox(doc: Doc, id: string, change: Partial<Box>): Doc {
  const old = doc.boxes.find(b => b.id === id)
  if (old && 'kind' in change && isGroup(doc, old) && !isGroup(doc, { ...old, kind: change.kind! })) {
    doc = { ...doc, boxes: doc.boxes.map(b => (b.parent === id ? { ...b, parent: old.parent } : b)) }
  }
  const boxes = doc.boxes.map(b => {
    if (b.id !== id) return b
    const next = { ...b, ...change }
    const shape = shapeOf(doc, next)
    if (isTable(doc, next)) {
      if ('kind' in change && !next.columns) next.columns = [{ name: 'id', type: 'uuid', pk: true }]
      return { ...next, ...tableSize(next.label, next.columns) }
    }
    if ('kind' in change && isTable(doc, b)) next.columns = undefined
    if (!isGroup(doc, next) && ('label' in change || 'tech' in change)) next.h = Math.max(shape === 'circle' ? next.w : 0, sizeFor(next.label, next.tech, false, shape).h)
    if ('kind' in change) {
      const group = isGroup(doc, next)
      if (group !== isGroup(doc, b) || shape !== shapeOf(doc, b)) Object.assign(next, sizeFor(next.label, next.tech, group, shape))
    }
    return next
  })
  return fitGroups({ ...doc, boxes })
}

export const updateLink = (doc: Doc, id: string, change: Partial<Link>): Doc =>
  ({ ...doc, links: doc.links.map(l => (l.id === id ? { ...l, ...change } : l)) })

/** The picked boxes and everything inside the picked groups. */
export function withChildren(doc: Doc, ids: Iterable<string>): Set<string> {
  const out = new Set<string>()
  for (const id of ids) {
    if (!doc.boxes.some(b => b.id === id)) continue
    out.add(id)
    for (const d of descendants(doc, id)) out.add(d.id)
  }
  return out
}

export function remove(doc: Doc, ids: Set<string>): Doc {
  const gone = withChildren(doc, ids)
  return {
    ...doc,
    boxes: doc.boxes.filter(b => !gone.has(b.id)),
    // In a sequence diagram, the frames around deleted messages shrink or go with them.
    links: keepMessages(doc.links, l => !ids.has(l.id) && !gone.has(l.from) && !gone.has(l.to)),
  }
}

export function move(doc: Doc, ids: Set<string>, dx: number, dy: number): Doc {
  const moving = withChildren(doc, ids)
  return { ...doc, boxes: doc.boxes.map(b => (moving.has(b.id) ? { ...b, x: b.x + dx, y: b.y + dy } : b)) }
}

/** After a drag, puts each moved box in the group it was dropped on. */
export function rehome(doc: Doc, ids: Set<string>): Doc {
  const moving = withChildren(doc, ids)
  const boxes = doc.boxes.map(b => {
    // Boxes inside a moved group stay with it.
    if (!ids.has(b.id) || (b.parent && moving.has(b.parent))) return b
    return { ...b, parent: groupAt(doc, b.x + b.w / 2, b.y + b.h / 2, moving)?.id }
  })
  return fitGroups({ ...doc, boxes })
}

export interface Clip { boxweave: 'clip'; boxes: Box[]; links: Link[] }

export function copy(doc: Doc, ids: Set<string>): Clip | undefined {
  const chosen = withChildren(doc, ids)
  if (!chosen.size) return
  return {
    boxweave: 'clip',
    boxes: doc.boxes.filter(b => chosen.has(b.id)),
    links: doc.links.filter(l => chosen.has(l.from) && chosen.has(l.to)),
  }
}

/** Pastes with new ids. `at` is where the top left corner goes. */
export function paste(doc: Doc, clip: Clip, at: { x: number; y: number }): { doc: Doc; ids: string[] } {
  const ids = new Map(clip.boxes.map(b => [b.id, newId('b')]))
  const dx = snap(at.x - Math.min(...clip.boxes.map(b => b.x)))
  const dy = snap(at.y - Math.min(...clip.boxes.map(b => b.y)))
  const boxes = clip.boxes.map(b => {
    const inside = b.parent !== undefined && ids.has(b.parent)
    const next: Box = { ...b, id: ids.get(b.id)!, x: b.x + dx, y: b.y + dy, parent: inside ? ids.get(b.parent!) : undefined }
    if (!inside) next.parent = groupAt(doc, next.x + next.w / 2, next.y + next.h / 2)?.id
    return next
  })
  const links = clip.links.map(({ seq: _, ...l }) => ({ ...l, id: newId('l'), from: ids.get(l.from)!, to: ids.get(l.to)! }))
  return {
    doc: fitGroups({ ...doc, boxes: [...doc.boxes, ...boxes], links: [...doc.links, ...links] }),
    ids: clip.boxes.filter(b => !b.parent || !ids.has(b.parent)).map(b => ids.get(b.id)!),
  }
}

export function group(doc: Doc, ids: Set<string>): { doc: Doc; id?: string } {
  const top = doc.boxes.filter(b => ids.has(b.id) && !(b.parent && ids.has(b.parent)))
  if (!top.length) return { doc }
  const box = makeBox(doc, 'group', 0, 0)
  const x = Math.min(...top.map(b => b.x)) - 24
  const y = Math.min(...top.map(b => b.y)) - 42
  Object.assign(box, {
    x, y,
    w: Math.max(...top.map(b => b.x + b.w)) + 24 - x,
    h: Math.max(...top.map(b => b.y + b.h)) + 24 - y,
    parent: top.every(b => b.parent === top[0].parent) ? top[0].parent : undefined,
  })
  const inside = new Set(top.map(b => b.id))
  return { doc: fitGroups({ ...doc, boxes: [box, ...doc.boxes.map(b => (inside.has(b.id) ? { ...b, parent: box.id } : b))] }), id: box.id }
}

/** Removes the picked groups and keeps what was inside them. */
export function ungroup(doc: Doc, ids: Set<string>): Doc {
  let next = doc
  for (const id of ids) {
    const g = next.boxes.find(b => b.id === id)
    if (!g || !isGroup(next, g)) continue
    next = {
      ...next,
      boxes: next.boxes.filter(b => b.id !== id).map(b => (b.parent === id ? { ...b, parent: g.parent } : b)),
      links: next.links.filter(l => l.from !== id && l.to !== id),
    }
  }
  return next
}

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
export { key }
