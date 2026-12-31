/** Turns a diagram into the order in which to tell it: what starts, what follows, what is left. */
import { categoryOf, kindOf } from './categories'
import { isGroup } from './geometry'
import type { Box, Doc, Link } from './model'

export interface Step {
  kind: 'intro' | 'flow' | 'rest' | 'end'
  /** Arrows drawn in this step. */
  links: string[]
  /** Boxes that appear for the first time. */
  boxes: string[]
  /** Boxes this step is about. */
  focus: string[]
  caption: string
  note: string
}

const numberOf = (l: Link) => {
  const found = l.label.match(/^\s*(\d{1,2})(?:[.):]|\s|$)/)
  return found ? Number(found[1]) : 0
}

/** Labels set the order only when they count 1, 2, 3…, so that "3 replicas" is not read as a step. */
function numbered(links: Link[]): Link[][] {
  const found = [...new Set(links.map(numberOf).filter(Boolean))].sort((a, b) => a - b)
  if (found.length < 2 || found.some((n, i) => n !== i + 1)) return []
  return found.map(n => links.filter(l => numberOf(l) === n))
}

const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)
const SIGN = { forward: '→', both: '↔', none: '—' }

export function story(doc: Doc): Step[] {
  const byId = new Map(doc.boxes.map(b => [b.id, b]))
  const links = doc.links.filter(l => byId.has(l.from) && byId.has(l.to))
  const shown = new Set<string>()
  const played = new Set<string>()
  const steps: Step[] = []
  const name = (id: string) => byId.get(id)!.label
  const describe = (b: Box) => {
    const kind = kindOf(categoryOf(doc.category), b.kind).name
    const more = [kind.toLowerCase() === b.label.toLowerCase() ? '' : kind, b.tech, b.count ? `×${b.count}` : ''].filter(Boolean).join(', ')
    return more ? `${b.label} (${more})` : b.label
  }

  const play = (group: Link[]) => {
    const ends = [...new Set(group.flatMap(l => [l.from, l.to]))]
    const fresh = ends.filter(id => !shown.has(id))
    fresh.forEach(id => shown.add(id))
    group.forEach(l => played.add(l.id))
    const [first] = group
    const together = group.every(l => l.from === first.from && l.arrows === first.arrows && l.label === first.label)
    const say = (from: string, l: Link, to: string) => `${from} ${SIGN[l.arrows]} ${to}${l.label ? `: ${l.label}` : ''}`
    steps.push({
      kind: 'flow', links: group.map(l => l.id), boxes: fresh, focus: ends,
      caption: together ? say(name(first.from), first, list(group.map(l => name(l.to)))) : group.map(l => say(name(l.from), l, name(l.to))).join('  •  '),
      note: fresh.map(id => describe(byId.get(id)!)).join('  •  '),
    })
  }

  if (doc.category === 'sequence') links.forEach(l => play([l]))
  else numbered(links).forEach(play)

  const out = new Map<string, Link[]>()
  for (const l of links) out.set(l.from, [...(out.get(l.from) ?? []), l])
  const reach = (id: string) => {
    const seen = new Set([id])
    for (const at of seen) for (const l of out.get(at) ?? []) seen.add(l.to)
    return seen.size
  }
  // Where a flow starts: nothing points at it. The one that leads furthest goes first.
  const rank = doc.boxes.map((b, i) => ({ id: b.id, i, reach: reach(b.id), source: !links.some(l => l.to === b.id) }))
    .sort((a, b) => b.reach - a.reach || a.i - b.i)
  const waiting = (id: string) => (out.get(id) ?? []).filter(l => !played.has(l.id))

  const queue: string[] = []
  const queued = new Set<string>()
  const enqueue = (id: string) => { if (!queued.has(id)) { queued.add(id); queue.push(id) } }
  while (played.size < links.length) {
    if (!queue.length) {
      // A source not yet told; failing that (a loop), something already on screen.
      const next = rank.find(r => r.source && !queued.has(r.id) && waiting(r.id).length)
        ?? rank.find(r => shown.has(r.id) && waiting(r.id).length)
        ?? rank.find(r => waiting(r.id).length)!
      queued.delete(next.id)
      enqueue(next.id)
    }
    const rest = waiting(queue.shift()!)
    // Plain arrows leaving one box play together; each labelled one gets its own moment.
    const plain = rest.filter(l => !l.label)
    for (const l of rest) {
      if (l.label) play([l])
      else if (l === plain[0]) play(plain)
    }
    rest.forEach(l => enqueue(l.to))
  }

  // Boxes with no arrows, and groups with nothing inside, come last.
  const holds = new Set(doc.boxes.map(b => b.parent))
  const alone = doc.boxes.filter(b => !shown.has(b.id) && !(isGroup(doc, b) && holds.has(b.id)))
  if (alone.length) {
    const ids = alone.map(b => b.id)
    steps.push({ kind: 'rest', links: [], boxes: ids, focus: ids, caption: list(alone.map(b => b.label)), note: '' })
  }

  const still = { links: [], boxes: [], focus: [], note: '' }
  return [{ kind: 'intro', ...still, caption: doc.title }, ...steps, { kind: 'end', ...still, caption: 'The whole picture' }]
}

/** Every box on screen at a step, with the groups around it. */
export function onScreen(doc: Doc, steps: Step[], at: number): Set<string> {
  if (steps[at].kind === 'intro' || steps[at].kind === 'end') return new Set(doc.boxes.map(b => b.id))
  const byId = new Map(doc.boxes.map(b => [b.id, b]))
  const seen = new Set<string>()
  for (const step of steps.slice(0, at + 1)) for (let id of step.boxes) {
    for (let box = byId.get(id); box && !seen.has(box.id); box = box.parent ? byId.get(box.parent) : undefined) seen.add(box.id)
  }
  return seen
}
