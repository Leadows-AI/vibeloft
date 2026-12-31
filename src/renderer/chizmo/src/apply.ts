/**
 * Turns parsed text into a document. Boxes that were already there keep their place,
 * colour and id, so editing the text does not undo the layout made by hand.
 */
import { fitGroups, isGroup, isTable, shapeOf, sizeFor, tableSize } from './geometry'
import { layout } from './layout'
import { seqLayout, SEQUENCE } from './sequence'
import { newId, type Box, type Doc, type Link } from './model'
import { key } from './ops'
import type { Parsed } from './text'

export function match(old: Doc, parsed: Parsed): (Box | undefined)[] {
  const free = new Map<string, Box[]>()
  for (const b of old.boxes) free.set(key(b.label), [...(free.get(key(b.label)) ?? []), b])
  const found = parsed.boxes.map(p => free.get(key(p.label))?.shift())

  // A renamed box: same kind, and the same neighbours as a box that is no longer named.
  const taken = new Set(found.filter(Boolean).map(b => b!.id))
  const left = old.boxes.filter(b => !taken.has(b.id))
  parsed.boxes.forEach((p, i) => {
    if (found[i]) return
    const near = new Set<string>()
    for (const l of parsed.links) {
      if (l.from === i && found[l.to]) near.add(found[l.to]!.id)
      if (l.to === i && found[l.from]) near.add(found[l.from]!.id)
    }
    const fits = left.filter(b => (p.implied || b.kind === p.kind) && !taken.has(b.id))
    const neighbours = (b: Box) => old.links.flatMap(l => (l.from === b.id ? [l.to] : l.to === b.id ? [l.from] : []))
    const by = near.size ? fits.filter(b => neighbours(b).some(n => near.has(n))) : []
    const unmatched = parsed.boxes.filter((q, j) => !found[j] && q.kind === p.kind).length
    const only = fits.length === 1 && unmatched === 1 ? fits : []
    const pick = by.length === 1 ? by[0] : only[0]
    if (pick) { found[i] = pick; taken.add(pick.id) }
  })
  return found
}

export async function apply(old: Doc, parsed: Parsed): Promise<Doc> {
  const found = match(old, parsed)
  const ids = parsed.boxes.map((_, i) => found[i]?.id ?? newId('b'))
  const direction = parsed.direction ?? old.direction
  const boxes: Box[] = parsed.boxes.map((p, i) => {
    const was = found[i]
    const kind = p.implied && was ? was.kind : p.kind
    const box: Box = {
      id: ids[i], kind, label: p.label, tech: p.implied ? was?.tech : p.tech, color: was?.color, count: p.implied ? was?.count : p.count,
      parent: p.parent === undefined ? undefined : ids[p.parent],
      x: was?.x ?? 0, y: was?.y ?? 0, w: 0, h: 0,
    }
    if (isTable(old, box)) {
      box.columns = p.implied ? was?.columns : p.columns
      Object.assign(box, tableSize(box.label, box.columns))
      return box
    }
    const group = isGroup(old, box)
    const size = sizeFor(box.label, box.tech, group, shapeOf(old, box))
    box.w = group && was ? was.w : size.w
    box.h = group && was ? was.h : size.h
    return box
  })
  const links: Link[] = []
  const used = new Set<string>()
  for (const l of parsed.links) {
    const from = ids[l.from]
    const to = ids[l.to]
    if (from === to && old.category !== SEQUENCE) continue
    const was = old.links.find(o => o.from === from && o.to === to && !used.has(o.id))
    if (was) used.add(was.id)
    links.push({ id: was?.id ?? newId('l'), from, to, label: l.label, style: l.style, arrows: l.arrows, ...(l.ends ? { ends: l.ends } : {}), ...(l.seq && old.category === SEQUENCE ? { seq: l.seq } : {}), ...(l.note && old.category === SEQUENCE ? { note: l.note } : {}), ...(l.ref && old.category === SEQUENCE ? { ref: true } : {}) })
  }
  const next: Doc = { ...old, title: parsed.title ?? old.title, direction, boxes, links, numbered: old.category === SEQUENCE && parsed.numbered ? true : undefined }
  if (next.category === SEQUENCE) return seqLayout(next, 'list')

  const fresh = new Set(boxes.filter((_, i) => !found[i]).map(b => b.id))
  if (!fresh.size && direction === old.direction) return fitGroups(next)
  const arranged = await layout(next)
  if (fresh.size === boxes.length || direction !== old.direction) return arranged
  return placeNew(next, arranged, fresh)
}

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w + 16 && b.x < a.x + a.w + 16 && a.y < b.y + b.h + 16 && b.y < a.y + a.h + 16

/** Puts new boxes next to the ones they connect to, without moving anything that was already placed. */
function placeNew(doc: Doc, arranged: Doc, fresh: Set<string>): Doc {
  const boxes = doc.boxes.map(b => ({ ...b }))
  const byId = new Map(boxes.map(b => [b.id, b]))
  const ideal = new Map(arranged.boxes.map(b => [b.id, b]))
  const placed = new Set(boxes.filter(b => !fresh.has(b.id)).map(b => b.id))
  const right = doc.direction === 'right'
  const view = { ...doc, boxes }

  for (const b of boxes) {
    if (!fresh.has(b.id) || isGroup(view, b)) continue
    const link = doc.links.find(l => (l.from === b.id && placed.has(l.to)) || (l.to === b.id && placed.has(l.from)))
    const near = link ? byId.get(link.from === b.id ? link.to : link.from) : undefined
    const sibling = boxes.find(o => o !== b && placed.has(o.id) && o.parent === b.parent && !isGroup(view, o))
    if (near) {
      const after = link!.to === b.id ? 1 : -1
      b.x = near.x + (right ? after * (near.w + 96) : 0)
      b.y = near.y + (right ? 0 : after * (near.h + 80))
    } else if (sibling) {
      b.x = sibling.x + (right ? 0 : sibling.w + 32)
      b.y = sibling.y + (right ? sibling.h + 32 : 0)
    } else {
      b.x = ideal.get(b.id)!.x
      b.y = ideal.get(b.id)!.y
    }
    // Step sideways until the spot is free.
    for (let n = 0; n < 200 && boxes.some(o => o !== b && placed.has(o.id) && !isGroup(view, o) && overlaps(b, o)); n++) {
      if (right) b.y += 24
      else b.x += 24
    }
    placed.add(b.id)
  }
  // A new group wraps its children.
  for (const g of [...boxes].reverse()) {
    if (!fresh.has(g.id) || !isGroup(view, g)) continue
    const kids = boxes.filter(b => b.parent === g.id)
    if (kids.length) Object.assign(g, { x: Math.min(...kids.map(k => k.x)) - 24, y: Math.min(...kids.map(k => k.y)) - 42, w: 0, h: 0 })
    else Object.assign(g, { x: ideal.get(g.id)!.x, y: ideal.get(g.id)!.y })
  }
  return fitGroups(view)
}
