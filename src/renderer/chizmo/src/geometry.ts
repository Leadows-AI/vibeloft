/** Box sizes, text wrapping, groups and the paths that arrows take. */
import { categoryOf, kindOf, type Shape } from './categories'
import type { Box, Column, Doc, Link } from './model'
import { readFrames, SPLITS, type Frame } from './frames'

export const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
export const BOX_W = 176
export const BOX_H = 68
export const GROUP_PAD = 24
export const GROUP_HEAD = 34
export const GRID = 8

let measurer: CanvasRenderingContext2D | null | undefined

export function textWidth(text: string, size: number, weight = 400): number {
  if (measurer === undefined) measurer = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  if (!measurer) return text.length * size * 0.56
  measurer.font = `${weight} ${size}px ${FONT}`
  return measurer.measureText(text).width
}

/** Breaks text into lines no wider than `width`, cutting words that are longer than a line. */
export function wrap(text: string, width: number, size: number, weight = 400, maxLines = 4): string[] {
  const lines: string[] = []
  let line = ''
  for (let word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word
    if (textWidth(next, size, weight) <= width) { line = next; continue }
    if (line) lines.push(line)
    let chars = Array.from(word)
    while (textWidth(chars.join(''), size, weight) > width && chars.length > 1) {
      let n = chars.length - 1
      while (n > 1 && textWidth(chars.slice(0, n).join(''), size, weight) > width) n--
      lines.push(chars.slice(0, n).join(''))
      chars = chars.slice(n)
    }
    word = chars.join('')
    line = word
  }
  if (line) lines.push(line)
  if (lines.length > maxLines) {
    lines.length = maxLines
    lines[maxLines - 1] = Array.from(lines[maxLines - 1]).slice(0, -1).join('') + '…'
  }
  return lines.length ? lines : ['']
}

export const isGroup = (doc: Doc, box: Box) => !!kindOf(categoryOf(doc.category), box.kind).group

export const shapeOf = (doc: Doc, box: Box): Shape | undefined => kindOf(categoryOf(doc.category), box.kind).shape

/** How wide the text of a box may be. */
export function textRoom(shape: Shape | undefined, w: number): number {
  if (!shape) return Math.max(40, w - 60)
  if (shape === 'diamond') return Math.max(40, w * 0.52)
  if (shape === 'circle') return Math.max(30, w - 16)
  if (shape === 'oval') return Math.max(40, w * 0.72)
  if (shape === 'slant') return Math.max(40, w - 52)
  if (shape === 'sub') return Math.max(40, w - 40)
  if (shape === 'hexagon') return Math.max(40, w - 56)
  if (shape === 'delay') return Math.max(40, w - 64)
  if (shape === 'docs') return Math.max(40, w - 40)
  return Math.max(40, w - 28)
}

export const TABLE_HEAD = 36
export const TABLE_ROW = 22

export function tableSize(label: string, columns: Column[] = []): { w: number; h: number } {
  const widest = Math.max(textWidth(label, 13.5, 700) + 44, ...columns.map(c => 34 + textWidth(c.name, 12.5, c.pk ? 700 : 400) + 18 + textWidth(c.type ?? '', 12) + 12))
  return { w: Math.min(360, Math.max(200, Math.ceil(widest / 8) * 8)), h: TABLE_HEAD + Math.max(1, columns.length) * TABLE_ROW + 8 }
}

export const isTable = (doc: Doc, box: Box) => !!kindOf(categoryOf(doc.category), box.kind).table

export function sizeFor(label: string, tech: string | undefined, group: boolean, shape?: Shape): { w: number; h: number } {
  if (group) return { w: 280, h: 180 }
  if (shape) {
    const w = shape === 'diamond' ? 208 : shape === 'circle' ? 72 : shape === 'oval' ? 200 : BOX_W
    const lines = wrap(label, textRoom(shape, w), 13.5, 600, shape === 'circle' ? 2 : 4).length * 17 + (tech ? wrap(tech, textRoom(shape, w), 11.5, 400, 2).length * 15 : 0)
    const h = shape === 'diamond' ? Math.max(104, lines * 1.9 + 24) : shape === 'circle' ? w : shape === 'oval' ? Math.max(64, lines + 30) : shape === 'pill' ? Math.max(52, lines + 22) : shape === 'cylinder' ? Math.max(80, lines + 44) : Math.max(60, lines + 28 + (shape === 'doc' ? 10 : shape === 'manual' ? 10 : shape === 'offpage' ? 18 : shape === 'docs' ? 20 : 0))
    return { w, h: Math.ceil(h / 4) * 4 }
  }
  const name = wrap(label, BOX_W - 60, 13.5, 600).length
  const note = tech ? wrap(tech, BOX_W - 60, 11.5, 400, 2).length : 0
  return { w: BOX_W, h: Math.max(BOX_H, Math.ceil((28 + name * 17 + note * 15) / 4) * 4) }
}

/** Every box inside the group, however deep. */
export function descendants(doc: Doc, id: string): Box[] {
  const out: Box[] = []
  const seen = new Set([id])
  const walk = (parent: string) => {
    for (const b of doc.boxes) if (b.parent === parent && !seen.has(b.id)) { seen.add(b.id); out.push(b); walk(b.id) }
  }
  walk(id)
  return out
}

export const depthOf = (doc: Doc, box: Box): number => {
  let d = 0
  const seen = new Set<string>()
  for (let p = box.parent; p && !seen.has(p); p = doc.boxes.find(b => b.id === p)?.parent) { seen.add(p); d++ }
  return d
}

/** Grows groups so that they contain their children. */
export function fitGroups(doc: Doc): Doc {
  const boxes = doc.boxes.map(b => ({ ...b }))
  const copy = { ...doc, boxes }
  const groups = boxes.filter(b => isGroup(copy, b)).sort((a, b) => depthOf(copy, b) - depthOf(copy, a))
  for (const g of groups) {
    const kids = boxes.filter(b => b.parent === g.id)
    if (!kids.length) continue
    const left = Math.min(g.x, ...kids.map(b => b.x - GROUP_PAD))
    const top = Math.min(g.y, ...kids.map(b => b.y - GROUP_HEAD - 8))
    const right = Math.max(g.x + g.w, ...kids.map(b => b.x + b.w + GROUP_PAD))
    const bottom = Math.max(g.y + g.h, ...kids.map(b => b.y + b.h + GROUP_PAD))
    Object.assign(g, { x: left, y: top, w: right - left, h: bottom - top })
  }
  return copy
}

export interface Point { x: number; y: number }
export type Side = 'left' | 'right' | 'top' | 'bottom'
export interface Route { id: string; d: string; points: Point[]; start: Point; end: Point; mid: Point; /** Its number, in a numbered sequence diagram. */ num?: number }

/** The words shown on a line: its label, after its number when the messages are numbered. */
export const shownLabel = (link: Link, route?: Route) => (route?.num ? `${route.num}. ${link.label}`.trim() : link.label)
/** How far a ref box reaches past the lifelines it covers. */
export const REF_PAD = 70

function sides(a: Box, b: Box): [Side, Side] {
  const gapX = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w))
  const gapY = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h))
  const sideways = gapX >= 24 ? true : gapY >= 24 ? false : Math.abs(b.x + b.w / 2 - a.x - a.w / 2) > Math.abs(b.y + b.h / 2 - a.y - a.h / 2)
  if (sideways) return b.x + b.w / 2 >= a.x + a.w / 2 ? ['right', 'left'] : ['left', 'right']
  return b.y + b.h / 2 >= a.y + a.h / 2 ? ['bottom', 'top'] : ['top', 'bottom']
}

export function anchor(box: Box, side: Side, at = 0.5): Point {
  if (side === 'left') return { x: box.x, y: box.y + box.h * at }
  if (side === 'right') return { x: box.x + box.w, y: box.y + box.h * at }
  if (side === 'top') return { x: box.x + box.w * at, y: box.y }
  return { x: box.x + box.w * at, y: box.y + box.h }
}

/** A right-angled path with rounded corners through the points. */
export function roundedPath(points: Point[], radius = 10): string {
  const pts = tidy(points)
  if (pts.length < 2) return ''
  let d = `M${pts[0].x} ${pts[0].y}`
  for (let i = 1; i < pts.length - 1; i++) {
    const [p, c, n] = [pts[i - 1], pts[i], pts[i + 1]]
    const a = Math.hypot(c.x - p.x, c.y - p.y)
    const b = Math.hypot(n.x - c.x, n.y - c.y)
    const r = Math.min(radius, a / 2, b / 2)
    d += `L${c.x - ((c.x - p.x) / a) * r} ${c.y - ((c.y - p.y) / a) * r}Q${c.x} ${c.y} ${c.x + ((n.x - c.x) / b) * r} ${c.y + ((n.y - c.y) / b) * r}`
  }
  const last = pts[pts.length - 1]
  return `${d}L${last.x} ${last.y}`
}

const tidy = (points: Point[]) => points.filter((p, i) => !i || Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) > 0.5)

const OUT: Record<Side, Point> = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 } }
const flat = (s: Side) => s === 'left' || s === 'right'

/** How many of the boxes a right-angled line runs across. */
export function crossings(points: Point[], boxes: Box[]): Box[] {
  return boxes.filter(b => points.some((p, i) => {
    if (!i) return false
    const q = points[i - 1]
    return Math.max(p.x, q.x) > b.x + 1 && Math.min(p.x, q.x) < b.x + b.w - 1 && Math.max(p.y, q.y) > b.y + 1 && Math.min(p.y, q.y) < b.y + b.h - 1
  }))
}

/** Ways to join two anchors. `lanes` are places just beside boxes that are in the way. */
function ways(s: Point, sa: Side, e: Point, sb: Side, lanes: { x: number[]; y: number[] }): Point[][] {
  const a = { x: s.x + OUT[sa].x * 18, y: s.y + OUT[sa].y * 18 }
  const b = { x: e.x + OUT[sb].x * 18, y: e.y + OUT[sb].y * 18 }
  const out: Point[][] = []
  const xs = [(s.x + e.x) / 2, a.x, b.x, ...lanes.x]
  const ys = [(s.y + e.y) / 2, a.y, b.y, ...lanes.y]
  if (flat(sa) && flat(sb)) {
    for (const x of xs) out.push([s, { x, y: s.y }, { x, y: e.y }, e])
    for (const y of lanes.y) out.push([s, a, { x: a.x, y }, { x: b.x, y }, b, e])
  } else if (!flat(sa) && !flat(sb)) {
    for (const y of ys) out.push([s, { x: s.x, y }, { x: e.x, y }, e])
    for (const x of lanes.x) out.push([s, a, { x, y: a.y }, { x, y: b.y }, b, e])
  } else {
    out.push([s, flat(sa) ? { x: e.x, y: s.y } : { x: s.x, y: e.y }, e])
    out.push([s, a, flat(sa) ? { x: a.x, y: b.y } : { x: b.x, y: a.y }, b, e])
  }
  // A line must leave one box and enter the other from outside.
  return out.map(tidy).filter(p => p.length > 1
    && (p[1].x - p[0].x) * OUT[sa].x + (p[1].y - p[0].y) * OUT[sa].y > 0
    && (p[p.length - 2].x - e.x) * OUT[sb].x + (p[p.length - 2].y - e.y) * OUT[sb].y > 0)
}

const lengthOf = (p: Point[]) => p.reduce((t, q, i) => (i ? t + Math.abs(q.x - p[i - 1].x) + Math.abs(q.y - p[i - 1].y) : 0), 0)

function along(p: Point[], part: number): Point {
  let left = lengthOf(p) * part
  for (let i = 1; i < p.length; i++) {
    const step = Math.abs(p[i].x - p[i - 1].x) + Math.abs(p[i].y - p[i - 1].y)
    if (step >= left && step > 0) return { x: p[i - 1].x + ((p[i].x - p[i - 1].x) * left) / step, y: p[i - 1].y + ((p[i].y - p[i - 1].y) * left) / step }
    left -= step
  }
  return p[p.length - 1]
}

export function labelSize(label: string) {
  const lines = wrap(label, BOX_W - 16, 12, 400, 3)
  return { lines, w: Math.max(...lines.map(l => textWidth(l, 12))) + 14, h: lines.length * 15 + 6 }
}

export const SEQ_ROW = 52
const SEQ_SELF = 34
const FRAME_HEAD = 34
const FRAME_ELSE = 28
const FRAME_END = 12

/** An activation bar: the time a participant is busy with a call. */
export interface Bar { who: string; x: number; y: number; h: number; depth: number }
export const BAR_W = 10
const BAR_STEP = 5
const SELF_BAR = 18

export interface FrameBox { frame: Frame; x: number; y: number; w: number; h: number; tag: number; splits: { y: number; label: string }[] }

/** Frame header: the kind in a tab at the top left, then the condition in brackets. */
export const frameTag = (f: Frame) => textWidth(f.kind, 11, 700) + 18
export const frameText = (f: Frame) => (f.label ? `[${clip(f.label, 80)}]` : '')

/**
 * Where each message of a sequence diagram goes, top to bottom, with room for the frames
 * around them, and where the lifelines end.
 */
/** A note under a message of a sequence diagram. */
export interface NoteBox { id: string; x: number; y: number; w: number; h: number; lines: string[] }
const NOTE_ROOM = 240
const noteLines = (text: string) => wrap(text, NOTE_ROOM, 12, 400, 6)

export function seqRows(doc: Doc): { first: number; end: number; ys: number[]; frames: FrameBox[]; bars: Bar[]; notes: NoteBox[] } {
  const top = Math.min(0, ...doc.boxes.map(b => b.y))
  const head = top + Math.max(0, ...doc.boxes.map(b => b.h))
  const first = head + 44
  const frames = readFrames(doc.links)
  const tops = new Map<Frame, number>()
  const bottoms = new Map<Frame, number>()
  const splits = new Map<Frame, { y: number; label: string }[]>()
  const ys: number[] = []
  const elseY = new Map<number, number>()
  let y = first
  const noteAt: { i: number; y: number; h: number; lines: string[] }[] = []
  doc.links.forEach((link, i) => {
    for (const f of frames) for (const e of f.elses) if (e.at === i) { splits.set(f, [...(splits.get(f) ?? []), { y: y - 20, label: e.label }]); elseY.set(i, y - 20); y += FRAME_ELSE }
    for (const f of frames.filter(f => f.start === i).sort((p, q) => p.depth - q.depth)) { tops.set(f, y - 24); y += FRAME_HEAD }
    ys.push(y)
    let extra = 0
    if (link.note) {
      const lines = noteLines(link.note)
      const h = lines.length * 16 + 12
      noteAt.push({ i, y: y + (link.from === link.to ? 32 : 12), h, lines })
      extra = h + 8
    }
    const closing = frames.filter(f => f.end === i).sort((p, q) => q.depth - p.depth)
    closing.forEach((f, k) => bottoms.set(f, y + 30 + extra + FRAME_END * k))
    y += SEQ_ROW + extra + FRAME_END * closing.length
  })
  const byId = new Map(doc.boxes.map(b => [b.id, b]))
  const centre = (id: string) => { const b = byId.get(id); return b ? b.x + b.w / 2 : undefined }
  const notes: NoteBox[] = []
  for (const n of noteAt) {
    const l = doc.links[n.i]
    const a = centre(l.from)
    const b = centre(l.to)
    if (a === undefined || b === undefined) continue
    const w = Math.max(80, ...n.lines.map(t => textWidth(t, 12))) + 18
    notes.push({ id: l.id, x: Math.min(a, b) + (l.from === l.to ? 18 : 14), y: n.y, w, h: n.h, lines: n.lines })
  }
  const noteRight = (i: number) => { const n = notes.find(x => x.id === doc.links[i].id); return n ? n.x + n.w : -Infinity }
  const boxes = new Map<Frame, FrameBox>()
  // Inner frames first, so the ones around them can make room.
  for (const f of [...frames].sort((p, q) => q.depth - p.depth)) {
    let x1 = Infinity
    let x2 = -Infinity
    for (let i = f.start; i <= f.end; i++) {
      const l = doc.links[i]
      const a = centre(l.from)
      const b = centre(l.to)
      if (a === undefined || b === undefined) continue
      x1 = Math.min(x1, a, b)
      if (l.ref) { x1 = Math.min(x1, Math.min(a, b) - REF_PAD + 32); x2 = Math.max(x2, Math.max(a, b) + REF_PAD - 32) }
      x2 = Math.max(x2, a, b, l.from === l.to && !l.ref ? a + SEQ_SELF + BAR_W + 16 + (l.label ? labelSize(l.label).w : 0) : -Infinity, noteRight(i) - 30)
    }
    if (x1 === Infinity) continue
    x1 -= 44
    x2 += 44
    for (const inner of boxes.values()) {
      if (inner.frame.depth <= f.depth || inner.frame.start < f.start || inner.frame.end > f.end) continue
      x1 = Math.min(x1, inner.x - 12)
      x2 = Math.max(x2, inner.x + inner.w + 12)
    }
    const tag = frameTag(f)
    const words = Math.max(textWidth(frameText(f), 12), ...(splits.get(f) ?? []).map(s => textWidth(`[${s.label}]`, 12)))
    x2 = Math.max(x2, x1 + tag + words + 24)
    const y1 = tops.get(f)!
    boxes.set(f, { frame: f, x: x1, y: y1, w: x2 - x1, h: bottoms.get(f)! - y1, tag, splits: splits.get(f) ?? [] })
  }
  // With few messages the lifelines still reach far enough down to start a message on.
  return { first, notes, end: Math.max(y, first + 2 * SEQ_ROW), ys, frames: [...boxes.values()].sort((p, q) => p.frame.depth - q.frame.depth), bars: activations(doc, frames, ys, elseY, centre, Math.max(y, first + 2 * SEQ_ROW)) }
}

/**
 * Works out the activation bars from the messages: a call (solid arrow) starts a bar on the
 * one it reaches, and the reply (dashed arrow) back to the caller ends it. A call to itself
 * adds a short bar on top. A call with no reply ends shortly after the last message its
 * participant takes part in, or when the same caller calls it again.
 * Each branch of an alt or par starts again from how things were when the frame began.
 */
function activations(doc: Doc, frames: Frame[], ys: number[], elseY: Map<number, number>, centre: (id: string) => number | undefined, end: number): Bar[] {
  interface Act { who: string; caller: string; start: number; end?: number; depth: number; busy: number }
  const settle = (a: Act, before = Infinity) => { a.end = Math.min(before, Math.max(a.start + 24, a.busy + 14)) }
  const acts: Act[] = []
  const open = new Map<string, Act[]>()
  const stack = (who: string) => { let s = open.get(who); if (!s) open.set(who, (s = [])); return s }
  const snaps = new Map<Frame, Act[]>()
  doc.links.forEach((l, i) => {
    const y = ys[i]
    for (const f of frames) {
      if (f.start === i && SPLITS.includes(f.kind)) snaps.set(f, [...open.values()].flat())
      if (!f.elses.some(e => e.at === i)) continue
      // A new branch: the bars that were open when the frame began are open again.
      for (const a of snaps.get(f) ?? []) {
        const s = stack(a.who)
        if (s.some(b => b.caller === a.caller)) continue
        const again: Act = { who: a.who, caller: a.caller, start: elseY.get(i) ?? y, depth: s.length, busy: elseY.get(i) ?? y }
        s.push(again)
        acts.push(again)
      }
    }
    if (l.style === 'solid' && l.from !== l.to) {
      // Called again by the same caller with no reply in between: the earlier call is over.
      const s = stack(l.to)
      const k = s.map(a => a.caller).lastIndexOf(l.from)
      if (k >= 0) for (const a of s.splice(k)) settle(a, y - 6)
    }
    if (l.ref) return
    for (const who of [l.from, l.to]) for (const a of open.get(who) ?? []) a.busy = l.from === l.to ? y + 20 + SELF_BAR : y
    if (l.from === l.to) {
      const depth = stack(l.from).length
      if (l.style === 'solid') acts.push({ who: l.from, caller: l.from, start: depth ? y + 20 : y, end: y + 20 + SELF_BAR, depth, busy: y })
      return
    }
    if (l.style === 'solid') {
      const s = stack(l.to)
      const a: Act = { who: l.to, caller: l.from, start: y, depth: s.length, busy: y }
      s.push(a)
      acts.push(a)
    } else {
      const s = stack(l.from)
      const k = s.map(a => a.caller).lastIndexOf(l.to)
      if (k >= 0) for (const a of s.splice(k)) a.end = y
    }
  })
  const bars: Bar[] = []
  for (const a of acts) {
    const c = centre(a.who)
    if (c === undefined) continue
    if (a.end === undefined) settle(a, end)
    const stop = a.end!
    bars.push({ who: a.who, x: c - BAR_W / 2 + a.depth * BAR_STEP, y: a.start, h: Math.max(8, stop - a.start), depth: a.depth })
  }
  return bars
}

/** Where an arrow meets a lifeline at height y: the edge of the bar there, or the line itself. */
function barEdge(bars: Bar[], who: string, centre: number, y: number, side: 'left' | 'right'): number {
  const here = bars.filter(b => b.who === who && b.y - 0.5 <= y && y <= b.y + b.h + 0.5)
  if (!here.length) return centre
  const top = here.reduce((p, q) => (q.depth > p.depth ? q : p))
  return side === 'left' ? top.x : top.x + BAR_W
}

function seqRoutes(doc: Doc): Map<string, Route> {
  const byId = new Map(doc.boxes.map(b => [b.id, b]))
  const { ys, bars } = seqRows(doc)
  const out = new Map<string, Route>()
  let count = 0
  doc.links.forEach((link, i) => {
    const a = byId.get(link.from)
    const b = byId.get(link.to)
    if (!a || !b) return
    const y = ys[i]
    const ca = a.x + a.w / 2
    const cb = b.x + b.w / 2
    if (link.ref) {
      const x1 = Math.min(ca, cb) - REF_PAD
      const x2 = Math.max(ca, cb) + REF_PAD
      const [top, bottom] = [y - 18, y + 20]
      const points = [{ x: x1, y: top }, { x: x2, y: top }, { x: x2, y: bottom }, { x: x1, y: bottom }]
      out.set(link.id, { id: link.id, d: `M${x1 + 4} ${top}H${x2 - 4}A4 4 0 0 1 ${x2} ${top + 4}V${bottom - 4}A4 4 0 0 1 ${x2 - 4} ${bottom}H${x1 + 4}A4 4 0 0 1 ${x1} ${bottom - 4}V${top + 4}A4 4 0 0 1 ${x1 + 4} ${top}Z`, points, start: { x: x1, y }, end: { x: x2, y }, mid: { x: (x1 + x2) / 2, y: y + 2 } })
      return
    }
    const num = doc.numbered ? ++count : undefined
    const right = cb >= ca
    const xa = a === b ? barEdge(bars, a.id, ca, y, 'right') : barEdge(bars, a.id, ca, y, right ? 'right' : 'left')
    const xb = a === b ? barEdge(bars, a.id, ca, y + 20, 'right') : barEdge(bars, b.id, cb, y, right ? 'left' : 'right')
    const loop = ca + SEQ_SELF + BAR_W
    const points = a === b
      ? [{ x: xa, y }, { x: loop, y }, { x: loop, y: y + 20 }, { x: xb, y: y + 20 }]
      : [{ x: xa, y }, { x: xb, y }]
    const words = num ? `${num}. ${link.label}`.trim() : link.label
    const { w } = words ? labelSize(words) : { w: 0 }
    const mid = a === b ? { x: loop + 8 + w / 2, y: y + 10 } : { x: (xa + xb) / 2, y: y - 13 }
    out.set(link.id, { id: link.id, d: a === b ? roundedPath(points, 6) : `M${xa} ${y}L${xb} ${y}`, points, start: points[0], end: points[points.length - 1], mid, ...(num ? { num } : {}) })
  })
  return out
}

/** Routes all links at once: around other boxes, and spread out where they share a side. */
export function routes(doc: Doc): Map<string, Route> {
  if (doc.category === 'sequence') return seqRoutes(doc)
  const byId = new Map(doc.boxes.map(b => [b.id, b]))
  const plain = doc.boxes.filter(b => !isGroup(doc, b))
  const ends = new Map<string, { link: Link; end: 0 | 1; order: number }[]>()
  const chosen = new Map<string, [Side, Side]>()
  for (const link of doc.links) {
    const a = byId.get(link.from)
    const b = byId.get(link.to)
    if (!a || !b) continue
    const s = sides(a, b)
    chosen.set(link.id, s)
    for (const end of [0, 1] as const) {
      const side = s[end]
      const other = end ? a : b
      const key = `${end ? link.to : link.from}:${side}`
      const list = ends.get(key) ?? []
      list.push({ link, end, order: flat(side) ? other.y + other.h / 2 : other.x + other.w / 2 })
      ends.set(key, list)
    }
  }
  const at = new Map<string, number>()
  for (const list of ends.values()) {
    list.sort((p, q) => p.order - q.order)
    list.forEach((e, i) => at.set(`${e.link.id}:${e.end}`, list.length === 1 ? 0.5 : 0.2 + (0.6 * i) / (list.length - 1)))
  }
  const out = new Map<string, Route>()
  const labels: { x: number; y: number; w: number; h: number }[] = []
  for (const link of doc.links) {
    const usual = chosen.get(link.id)
    if (!usual) continue
    const a = byId.get(link.from)!
    const b = byId.get(link.to)!
    const obstacles = [...plain.filter(x => x !== a && x !== b), ...[a, b].filter(x => !isGroup(doc, x))]
    // Arrows meet a diamond, a circle or a slanted side at its middle, which is on the outline.
    const fixed = (box: Box, side: Side) => { const s = shapeOf(doc, box); return s === 'diamond' || s === 'circle' || s === 'oval' || (s === 'slant' && flat(side)) || (s === 'cylinder' && side === 'top') || (s === 'hexagon' && flat(side)) || (s === 'delay' && side === 'right') || (s === 'offpage' && side === 'bottom') || (s === 'manual' && side === 'top') }
    const atA = at.get(`${link.id}:0`)!
    const atB = at.get(`${link.id}:1`)!
    let best: { points: Point[]; score: number } | undefined
    const lanes = { x: [] as number[], y: [] as number[] }
    const consider = (sa: Side, sb: Side) => {
      const same = sa === usual[0] && sb === usual[1]
      for (const points of ways(anchor(a, sa, same && !fixed(a, sa) ? atA : 0.5), sa, anchor(b, sb, same && !fixed(b, sb) ? atB : 0.5), sb, lanes)) {
        const score = crossings(points, obstacles).length * 100_000 + lengthOf(points) + points.length * 12 + (same ? 0 : 80)
        if (!best || score < best.score) best = { points, score }
      }
    }
    consider(...usual)
    // Only look further when the usual way runs across a box.
    const first = best as { points: Point[]; score: number } | undefined
    if (!first || first.score >= 100_000) {
      const blocking = first ? crossings(first.points, obstacles) : obstacles
      for (const o of [a, b, ...blocking.slice(0, 8)]) { lanes.x.push(o.x - 16, o.x + o.w + 16); lanes.y.push(o.y - 16, o.y + o.h + 16) }
      const all: Side[] = ['left', 'right', 'top', 'bottom']
      for (const sa of all) for (const sb of all) consider(sa, sb)
    }
    const routed = best?.points ?? [anchor(a, usual[0], fixed(a, usual[0]) ? 0.5 : atA), anchor(b, usual[1], fixed(b, usual[1]) ? 0.5 : atB)]
    // A manual input box has a sloping top: an arrow there goes on down to meet it.
    const slope = (box: Box, p: Point) => (shapeOf(doc, box) === 'manual' && Math.abs(p.y - box.y) < 0.5 && p.x >= box.x && p.x <= box.x + box.w ? { x: p.x, y: p.y + 12 * (1 - (p.x - box.x) / box.w) } : p)
    const points = [slope(a, routed[0]), ...routed.slice(1, -1), slope(b, routed[routed.length - 1])]
    let mid = along(points, 0.5)
    if (link.label) {
      const { w, h } = labelSize(link.label)
      const free = (p: Point) => {
        const r = { x: p.x - w / 2, y: p.y - h / 2, w, h }
        return ![...labels, ...plain].some(o => r.x < o.x + o.w && o.x < r.x + r.w && r.y < o.y + o.h && o.y < r.y + r.h)
      }
      mid = [0.5, 0.35, 0.65, 0.25, 0.75, 0.15, 0.85].map(part => along(points, part)).find(free) ?? mid
      labels.push({ x: mid.x - w / 2, y: mid.y - h / 2, w, h })
    }
    out.set(link.id, { id: link.id, d: roundedPath(points), points, start: points[0], end: points[points.length - 1], mid })
  }
  return out
}

/** Cuts text to a number of characters without splitting one in two. */
export const clip = (text: string, max: number) => (text.length <= max ? text : Array.from(text).slice(0, max).join(''))

export function bounds(doc: Doc): { x: number; y: number; w: number; h: number } {
  if (!doc.boxes.length) return { x: 0, y: 0, w: 640, h: 400 }
  const x = Math.min(...doc.boxes.map(b => b.x))
  const y = Math.min(...doc.boxes.map(b => b.y))
  // A sequence diagram reaches down to the end of its lifelines, right to its loops, and out to its frames.
  const seq = doc.category === 'sequence' ? seqRows(doc) : undefined
  const bottom = seq ? seq.end + 16 : 0
  const right = seq && doc.links.some(l => l.from === l.to) ? 120 : 0
  const x1 = Math.min(x, ...(seq?.frames.map(f => f.x) ?? []))
  const x2 = Math.max(...doc.boxes.map(b => b.x + b.w + (seq ? right : 0)), ...(seq?.frames.map(f => f.x + f.w) ?? []), ...(seq?.notes.map(n => n.x + n.w) ?? []))
  return { x: x1, y, w: x2 - x1, h: Math.max(bottom, ...doc.boxes.map(b => b.y + b.h)) - y }
}
