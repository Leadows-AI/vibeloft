/**
 * Frames in a sequence diagram: a box around some messages that says they happen only if
 * something is true (alt, opt), again and again (loop), at the same time (par), and so on.
 *
 * A frame is kept as marks on the messages where it starts and ends, so it travels with
 * the messages through undo, views, files and the clipboard. `readFrames` turns the marks
 * into frames and `writeFrames` turns frames back into marks. The marks are read leniently:
 * a frame that is never closed ends at the last message, and extra closes are ignored.
 */
import type { Link } from './model'

export const FRAME_KINDS = ['alt', 'opt', 'loop', 'par', 'break', 'critical'] as const
export type FrameKind = (typeof FRAME_KINDS)[number]

export const FRAME_NAMES: Record<FrameKind, string> = {
  alt: 'alt: if / else',
  opt: 'opt: only if',
  loop: 'loop: repeat',
  par: 'par: at the same time',
  break: 'break: stop here if',
  critical: 'critical: all or nothing',
}

/** Kinds whose parts are split by a dashed line: else in alt, and each branch in par. */
export const SPLITS: FrameKind[] = ['alt', 'par']

/** Marks on one message. Opens are listed outermost first; `close` counts frames that end after it. */
export interface SeqMark { open?: { kind: FrameKind; label: string }[]; else?: string; close?: number }

export interface Frame {
  kind: FrameKind
  label: string
  /** Index of the first and last message inside it. */
  start: number
  end: number
  /** Where each later part starts, such as an else. */
  elses: { at: number; label: string }[]
  /** 0 for a frame that no other frame holds. */
  depth: number
}

export const isFrameKind = (word: string): word is FrameKind => (FRAME_KINDS as readonly string[]).includes(word)

export function readFrames(links: Link[]): Frame[] {
  const out: Frame[] = []
  const open: Frame[] = []
  links.forEach((l, i) => {
    const mark = l.seq
    if (!mark) return
    const top = open[open.length - 1]
    if (mark.else !== undefined && top && i > top.start && !top.elses.some(e => e.at === i)) top.elses.push({ at: i, label: mark.else })
    for (const o of mark.open ?? []) {
      const f: Frame = { kind: o.kind, label: o.label, start: i, end: i, elses: [], depth: open.length }
      out.push(f)
      open.push(f)
    }
    for (let n = 0; n < (mark.close ?? 0) && open.length; n++) open.pop()!.end = i
  })
  for (const f of open) f.end = links.length - 1
  return out.filter(f => f.start < links.length)
}

/** Frames in the order their marks are written: by start, the one holding the others first. */
const ordered = (frames: Frame[]) => frames.map((f, n) => ({ f, n })).sort((p, q) => p.f.start - q.f.start || q.f.end - p.f.end || p.n - q.n).map(p => p.f)

/** Puts the frames back on the messages as marks. Each frame must hold, or stay clear of, the others. */
export function writeFrames(links: Link[], frames: Frame[]): Link[] {
  const marks: SeqMark[] = links.map(() => ({}))
  for (const f of ordered(frames)) {
    if (f.start < 0 || f.end >= links.length || f.end < f.start) continue
    ;(marks[f.start].open ??= []).push({ kind: f.kind, label: f.label })
    marks[f.end].close = (marks[f.end].close ?? 0) + 1
    for (const e of f.elses) if (e.at > f.start && e.at <= f.end) marks[e.at].else = e.label
  }
  return links.map((l, i) => {
    const m = marks[i]
    const empty = !m.open && m.else === undefined && !m.close
    if (empty) {
      if (!l.seq) return l
      const { seq: _, ...rest } = l
      return rest
    }
    return JSON.stringify(l.seq) === JSON.stringify(m) ? l : { ...l, seq: m }
  })
}

/** Keeps the messages where `keep` is true, and shrinks or drops the frames around the others. */
export function keepMessages(links: Link[], keep: (l: Link, i: number) => boolean): Link[] {
  const kept = links.map(keep)
  if (kept.every(Boolean)) return links
  const frames = readFrames(links)
  const index: number[] = []
  let n = 0
  kept.forEach((k, i) => { index[i] = k ? n++ : -1 })
  const first = (from: number, to: number) => { for (let i = from; i <= to; i++) if (kept[i]) return index[i]; return -1 }
  const last = (from: number, to: number) => { for (let i = to; i >= from; i--) if (kept[i]) return index[i]; return -1 }
  const next: Frame[] = []
  for (const f of frames) {
    const start = first(f.start, f.end)
    if (start < 0) continue
    const end = last(f.start, f.end)
    // When every message before an else is gone, that else becomes the first part and gives the frame its condition.
    let label = f.label
    const elses: Frame['elses'] = []
    for (const e of f.elses) {
      const until = f.elses.find(o => o.at > e.at)?.at ?? f.end + 1
      const at = first(e.at, until - 1)
      if (at < 0) continue
      if (at === start) { label = e.label; elses.length = 0; continue }
      if (!elses.some(o => o.at === at)) elses.push({ at, label: e.label })
    }
    next.push({ ...f, label, start, end, elses })
  }
  return writeFrames(links.filter((_, i) => kept[i]), next)
}

/** Moves a message up or down; the frames stay where they are, so the message can leave or enter one. */
export function swapMessages(links: Link[], i: number, j: number): Link[] {
  const frames = readFrames(links)
  const next = [...links]
  ;[next[i], next[j]] = [next[j], next[i]]
  return writeFrames(next, frames)
}

/** The frames a message is in, outermost first. */
export const framesAt = (frames: Frame[], i: number) => frames.filter(f => f.start <= i && i <= f.end).sort((p, q) => p.depth - q.depth)

/** Where frame `f` may end without cutting through another frame. */
export function endsFor(frames: Frame[], f: Frame, count: number): number[] {
  const out: number[] = []
  for (let k = f.start; k < count; k++) {
    const crosses = frames.some(g => {
      if (g === f) return false
      const holds = g.start < f.start || (g.start === f.start && g.depth < f.depth)
      if (holds) return g.end >= f.start && g.end < k
      return g.start <= k && g.end > k
    })
    if (!crosses) out.push(k)
  }
  return out
}

/** The frame an else added at message `i` would belong to: the innermost one that started before it. */
export const elseFrame = (frames: Frame[], i: number) =>
  frames.filter(f => f.start < i && i <= f.end).sort((p, q) => q.depth - p.depth)[0]
