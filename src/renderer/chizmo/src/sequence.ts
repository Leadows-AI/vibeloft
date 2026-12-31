/**
 * Sequence diagrams have a fixed layout: participants side by side along the top, and each
 * message one row lower than the one before, in the order the messages are listed.
 */
import { readFrames, writeFrames } from './frames'
import { seqRows, sizeFor } from './geometry'
import type { Doc, Link } from './model'

export const SEQUENCE = 'sequence'
const GAP = 56

/**
 * Puts the participants in a row. `by` says what decides their order: where they are now
 * (after a drag) or the order they are listed in (after text). The list is put in the same
 * order, so the text follows what is on screen.
 */
export function seqLayout(doc: Doc, by: 'x' | 'list' = 'x'): Doc {
  if (doc.category !== SEQUENCE) return doc
  const order = doc.boxes.map((b, i) => ({ b, i })).sort((p, q) => (by === 'x' ? p.b.x + p.b.w / 2 - (q.b.x + q.b.w / 2) : 0) || p.i - q.i)
  const h = Math.max(0, ...doc.boxes.map(b => sizeFor(b.label, b.tech, false).h))
  let x = 0
  let same = true
  const boxes = order.map(({ b }, i) => {
    const next = { ...b, x, y: 0, w: Math.max(150, sizeFor(b.label, b.tech, false).w), h, parent: undefined }
    x += next.w + GAP
    if (next.x !== b.x || next.y !== b.y || next.w !== b.w || next.h !== b.h || b.parent !== undefined || doc.boxes[i] !== b) same = false
    return next
  })
  return same ? doc : { ...doc, boxes }
}

/** Where a new message goes when it is drawn at height y: its place in the list and the frames it is in. */
export interface Slot { index: number; inside: Set<string>; elseStays: Set<string> }

export const frameKey = (f: { start: number; depth: number }) => `${f.start}:${f.depth}`

export function messageSlot(doc: Doc, y: number): Slot {
  const { ys, frames } = seqRows(doc)
  const index = ys.filter(v => v < y).length
  const inside = new Set<string>()
  const elseStays = new Set<string>()
  for (const f of frames) {
    if (y <= f.y + 20 || y >= f.y + f.h) continue
    inside.add(frameKey(f.frame))
    // Below an else line, the new message is the first of that branch.
    f.splits.forEach((s, k) => { const e = f.frame.elses[k]; if (e && e.at === index && y > s.y) elseStays.add(`${frameKey(f.frame)}@${e.at}`) })
  }
  return { index, inside, elseStays }
}

/** Puts a message in at a slot, growing the frames it lands in and moving the others down. */
export function insertMessage(doc: Doc, link: Link, slot: Slot): Doc {
  const { index } = slot
  const frames = readFrames(doc.links)
  for (const f of frames) {
    const key = frameKey(f)
    if (slot.inside.has(key)) {
      f.start = Math.min(f.start, index)
      f.end = f.end >= index ? f.end + 1 : index
    } else {
      if (f.start >= index) f.start++
      if (f.end >= index) f.end++
    }
    for (const e of f.elses) if (e.at > index || (e.at === index && !slot.elseStays.has(`${key}@${e.at}`))) e.at++
  }
  const links = [...doc.links.slice(0, index), link, ...doc.links.slice(index)]
  return { ...doc, links: writeFrames(links, frames) }
}

/** The participant whose box or lifeline is at a point, within `reach` of the line; `below` also takes the space under its end. */
export function laneAt(doc: Doc, p: { x: number; y: number }, reach: number, below = false): string | undefined {
  if (doc.category !== SEQUENCE) return
  const { end } = seqRows(doc)
  const hit = doc.boxes.find(b => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h)
  if (hit) return hit.id
  const near = doc.boxes
    .filter(b => p.y > b.y + b.h && (below || p.y < end + 24) && Math.abs(b.x + b.w / 2 - p.x) <= reach)
    .sort((a, b) => Math.abs(a.x + a.w / 2 - p.x) - Math.abs(b.x + b.w / 2 - p.x))
  return near[0]?.id
}
