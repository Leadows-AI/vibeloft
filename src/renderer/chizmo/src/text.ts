/**
 * The text form of a diagram: what people type and what AI tools reply with.
 *
 *   title: Online shop
 *   direction: right
 *   user: Customer
 *   web: Web app [React]
 *   network: Private {
 *     database: Orders DB as orders
 *   }
 *   Customer -> Web app: HTTPS
 *
 * In a sequence diagram, messages can sit in frames:
 *
 *   alt card accepted
 *     Shop -> Bank: charge
 *   else card declined
 *     Shop -> Customer: try another card
 *   end
 */
import { categoryOf, findKind, kindOf, type Category } from './categories'
import { clip, isGroup } from './geometry'
import { isFrameKind, readFrames, type FrameKind, type SeqMark } from './frames'
import type { Arrows, Box, Card, Column, Direction, Doc, LineStyle } from './model'

const CARD_WORDS: [RegExp, Card][] = [
  [/^(zero or one|0\.\.1|optional|zero or 1)$/i, 'zeroone'],
  [/^(zero or many|zero or more|0\.\.\*|0\.\.n)$/i, 'zeromany'],
  [/^(one or many|one or more|many|1\.\.\*|1\.\.n|n|m|\*)$/i, 'many'],
  [/^(one|exactly one|1|1\.\.1)$/i, 'one'],
]
const card = (word: string) => CARD_WORDS.find(([re]) => re.test(word.trim()))?.[1]
const CARD_NAMES: Record<Card, string> = { one: 'one', many: 'many', zeroone: 'zero or one', zeromany: 'zero or many' }

/** "one to many" at the start of a label says how many on each end; the rest stays a label. */
export function cardinality(label: string): { ends?: { from: Card; to: Card }; label: string } {
  if (/^\s*,/.test(label)) return { label: label.replace(/^\s*,\s*/, '') }
  label = label.replace(/^(\s*[\w.*]+(?:[- ](?:or|to)[- ][\w.*]+)*)/, m => m.replace(/-/g, ' ')).replace(/^\s*(1|n|m|\*)\s*:\s*(1|n|m|\*)\b/i, '$1 to $2')
  const found = label.match(/^\s*(.+?)\s+to\s+(zero or one|zero or many|zero or more|one or many|one or more|exactly one|\S+)\s*(?:[,;]\s*(.*))?$/i)
  const from = found && card(found[1])
  const to = found && card(found[2])
  return from && to ? { ends: { from, to }, label: (found![3] ?? '').trim() } : { label }
}

/** A column line: name, then its type and the words pk or fk. */
function column(line: string): Column | undefined {
  const words = line.replace(/,$/, '').match(/"(?:[^"\\]|\\.)*"|\S+/g)
  if (!words) return
  const name = unquote(words[0].replace(/:$/, ''))
  const rest: string[] = []
  let pk = false
  let fk = false
  for (let i = 1; i < words.length; i++) {
    const w = words[i].toLowerCase().replace(/[(),]/g, '')
    if (w === 'pk' || w === 'primary') pk = true
    else if (w === 'fk' || w === 'foreign') fk = true
    else if (w === 'references' || w === 'ref') { fk = true; i++ }
    else if (w === 'key') continue
    else rest.push(words[i])
  }
  if (!name) return
  return { name: name.slice(0, 80), type: rest.join(' ').slice(0, 40) || undefined, pk: pk || undefined, fk: fk || undefined }
}

export interface ParsedBox {
  kind: string
  label: string
  tech?: string
  count?: number
  alias?: string
  /** Index of the group in `boxes`. */
  parent?: number
  /** True when the box was only named in an arrow. */
  implied?: boolean
  columns?: Column[]
}
export interface ParsedLink { from: number; to: number; label: string; style: LineStyle; arrows: Arrows; ends?: { from: Card; to: Card }; seq?: SeqMark; note?: string; ref?: boolean }
export interface Problem { line: number; message: string }
export interface Parsed {
  title?: string
  direction?: Direction
  /** A sequence diagram with "autonumber": its messages are numbered. */
  numbered?: boolean
  boxes: ParsedBox[]
  links: ParsedLink[]
  problems: Problem[]
}

const OPERATORS = ['<-->', '<->', '-->', '<--', '->', '<-', '⇄', '↔', '→', '←', '--'] as const

interface Token { text: string; at: number }

/** Finds an arrow or a character that is not inside quotes or [brackets]. */
function scan(line: string, from: number, wanted: (rest: string, i: number) => string | undefined): Token | undefined {
  let quoted = false
  let depth = 0
  for (let i = from; i < line.length; i++) {
    const c = line[i]
    if (quoted) { if (c === '\\') i++; else if (c === '"') quoted = false; continue }
    if (c === '"') { quoted = true; continue }
    if (c === '[') depth++
    else if (c === ']') depth = Math.max(0, depth - 1)
    if (depth) continue
    const hit = wanted(line.slice(i), i)
    if (hit !== undefined) return { text: hit, at: i }
  }
}

const findOperator = (line: string, from: number) => scan(line, from, (rest, i) =>
  OPERATORS.find(op => rest.startsWith(op) && (op !== '--' || (/\s/.test(line[i - 1] ?? '') && /\s/.test(rest[2] ?? '')))))

const findColon = (line: string, from: number) => scan(line, from, rest => (rest[0] === ':' && !rest.startsWith('://') ? ':' : undefined))

const unquote = (s: string) => {
  const t = s.trim()
  return t.length > 1 && t.startsWith('"') && t.endsWith('"') ? t.slice(1, -1).replace(/\\(.)/g, '$1') : t
}

/** Splits `"Name" [tech] as alias` into its parts. */
function nameParts(source: string): { label: string; tech?: string; alias?: string; count?: number } {
  let rest = source.trim()
  let alias: string | undefined
  const as = rest.match(/\s+as\s+([A-Za-z_][\w-]*)$/)
  if (as) { alias = as[1]; rest = rest.slice(0, as.index).trim() }
  let count: number | undefined
  const copies = () => {
    const found = rest.match(/\s+[*×]\s*(\d{1,3})$/)
    if (!found) return
    count = Number(found[1]) > 1 ? Number(found[1]) : undefined
    rest = rest.slice(0, found.index).trim()
  }
  copies()
  let tech: string | undefined
  let close = 0
  if (rest.startsWith('"')) { close = 1; while (close < rest.length && rest[close] !== '"') close += rest[close] === '\\' ? 2 : 1 }
  const open = rest.indexOf('[', close)
  if (open >= 0 && rest.endsWith(']')) { tech = rest.slice(open + 1, -1).trim() || undefined; rest = rest.slice(0, open).trim() }
  copies()
  return { label: clip(unquote(rest), 200), tech: tech && clip(tech, 200), alias, count }
}

const key = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ')

/** `lenient` is for AI replies, where lines that are only prose are skipped without complaint. */
export function parse(source: string, categoryId = 'software-architecture', lenient = false): Parsed {
  const category = categoryOf(categoryId)
  const out: Parsed = { boxes: [], links: [], problems: [] }
  const open: number[] = []
  const names = new Map<string, number>()
  const arrows: { line: number; names: string[]; ops: string[]; label: string; parent?: number; open?: { kind: FrameKind; label: string }[]; else?: string; close: number; note?: string }[] = []
  // Frames in a sequence diagram that are open, and the starts and elses waiting for their first message.
  const frames: { kind: FrameKind; label: string; used: boolean }[] = []
  let opening: { kind: FrameKind; label: string; used: boolean }[] = []
  let otherwise: string | undefined
  // The table whose columns are being read.
  let table: number | undefined

  const remember = (index: number) => {
    const box = out.boxes[index]
    if (box.alias) names.set(key(box.alias), index)
    if (!names.has(key(box.label))) names.set(key(box.label), index)
  }

  source.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim().replace(/^[-*•]\s+(?=\S)/, '').replace(/;$/, '')
    const fail = (message: string) => { if (!lenient) out.problems.push({ line: i + 1, message }) }
    if (!line || line.startsWith('#') || line.startsWith('//') || line.startsWith('```')) return
    if (table !== undefined) {
      if (line === '}') { table = undefined; return }
      const colon = line.indexOf(':')
      const next = /\s(->|-->|--|<->|<-->|<-|<--)\s/.test(line) || /^(view|title|direction)\s*:/i.test(line)
        || (line.endsWith('{') && colon > 0 && !!findKind(category, line.slice(0, colon).trim()))
      if (next) { fail('A table is missing its closing }.'); table = undefined }
    }
    if (table !== undefined) {
      const c = column(line)
      const box = out.boxes[table]
      if (c && (box.columns ??= []).length < 60) box.columns.push(c)
      return
    }
    if (line === '}') { if (open.pop() === undefined) fail('There is no group to close here.'); return }

    const meta = line.match(/^(title|direction)\s*:\s*(.*)$/i)
    if (meta) {
      if (meta[1].toLowerCase() === 'title') out.title = unquote(meta[2]) || undefined
      else if (/^(right|down)$/i.test(meta[2])) out.direction = meta[2].toLowerCase() as Direction
      else fail('direction is "right" or "down".')
      return
    }

    // In a sequence diagram, "autonumber" numbers the messages, and "ref over A, B: Name" points to another scenario.
    if (category.id === 'sequence' && /^autonumber$/i.test(line)) { out.numbered = true; return }
    const ref = category.id === 'sequence' && line.match(/^ref\s+over\b([^:]*):?\s*(.*)$/i)
    if (ref) {
      const names = ref[1].split(',').map(n => unquote(n.trim())).filter(Boolean).slice(0, 2)
      if (!names.length || !ref[2].trim()) return fail('Write a ref as: ref over A, B: Log in, naming the participants it covers and the scenario.')
      arrows.push({ line: i + 1, names, ops: ['ref'], label: clip(unquote(ref[2].trim()), 80), parent: open[open.length - 1], close: 0,
        ...(opening.length ? { open: opening.map(f => ({ kind: f.kind, label: f.label })) } : {}),
        ...(otherwise !== undefined ? { else: otherwise } : {}) })
      opening = []
      otherwise = undefined
      for (const f of frames) f.used = true
      return
    }
    // In a sequence diagram, "note: ..." under a message is a note about it.
    const note = category.id === 'sequence' && !findOperator(line, 0) && line.match(/^note\s*:\s*(.*)$/i)
    if (note) {
      const last = arrows[arrows.length - 1]
      if (!last) return fail('A note goes on the line under the message it is about.')
      const text = clip(unquote(note[1].trim()).replace(/\s+/g, ' '), 300)
      if (text) last.note = text
      return
    }

    const frameWord = category.id === 'sequence' && !findOperator(line, 0) && line.match(/^(alt|opt|loop|par|break|critical|else|and|end)(?:\s+(.*))?$/i)
    if (frameWord) {
      const word = frameWord[1].toLowerCase()
      const raw = (frameWord[2] ?? '').trim()
      const label = clip((raw.startsWith('"') ? unquote(raw) : raw.replace(/^\[(.*)\]$/, '$1').trim()).replace(/\s+/g, ' '), 80)
      const top = frames[frames.length - 1]
      if (word === 'end') {
        if (!top) return fail('There is no frame to close here.')
        frames.pop()
        otherwise = undefined
        if (top.used) arrows[arrows.length - 1].close++
        else opening = opening.filter(f => f !== top)
      } else if (word === 'else' || word === 'and') {
        if (!top) return fail(`There is no frame for this ${word}.`)
        if (top.used) otherwise = label
      } else if (isFrameKind(word)) {
        const f = { kind: word, label, used: false }
        frames.push(f)
        opening.push(f)
      }
      return
    }

    const first = findOperator(line, 0)
    if (first) {
      const parts: string[] = []
      const ops: string[] = []
      let start = 0
      let label = ''
      let op: Token | undefined = first
      while (op) {
        parts.push(line.slice(start, op.at))
        ops.push(op.text)
        start = op.at + op.text.length
        const colon = findColon(line, start)
        op = findOperator(line, start)
        if (colon && (!op || colon.at < op.at)) {
          label = unquote(line.slice(colon.at + 1))
          parts.push(line.slice(start, colon.at))
          start = -1
          break
        }
      }
      if (start >= 0) parts.push(line.slice(start))
      const clean = parts.map(unquote)
      if (clean.some(p => !p)) return fail('An arrow needs a name on both sides.')
      if (lenient && clean.some(p => p.length > 60)) return
      arrows.push({ line: i + 1, names: clean, ops, label, parent: open[open.length - 1], close: 0,
        ...(opening.length ? { open: opening.map(f => ({ kind: f.kind, label: f.label })) } : {}),
        ...(otherwise !== undefined ? { else: otherwise } : {}) })
      opening = []
      otherwise = undefined
      for (const f of frames) f.used = true
      return
    }

    const colon = findColon(line, 0)
    if (!colon) return fail('Write "kind: Name" or "Name -> Other name".')
    const word = line.slice(0, colon.at).trim()
    let rest = line.slice(colon.at + 1).trim()
    const opens = rest.endsWith('{')
    if (opens) rest = rest.slice(0, -1).trim()
    let kind = findKind(category, word)
    if (!kind) {
      // Prose such as "Here is the diagram:" is not a box.
      if (lenient && (word.split(/\s+/).length > 2 || !rest || rest.length > 60)) return
      if (word.split(/\s+/).length > 2) return fail('Write "kind: Name" or "Name -> Other name".')
      kind = kindOf(category, opens ? 'group' : category.fallback)
    }
    if (opens && !kind.group && !kind.table) kind = kindOf(category, 'group')
    const { label, tech, alias, count } = nameParts(rest)
    if (!label && !rest.startsWith('""')) return fail(`Give the ${kind.name.toLowerCase()} a name.`)
    out.boxes.push({ kind: kind.kind, label, tech, alias, count: kind.group || kind.table ? undefined : count, parent: open[open.length - 1] })
    remember(out.boxes.length - 1)
    if (opens && kind.table) table = out.boxes.length - 1
    else if (opens) open.push(out.boxes.length - 1)
  })

  if (table !== undefined && !lenient) out.problems.push({ line: source.split(/\r?\n/).length, message: 'A table is missing its closing }.' })
  if (open.length && !lenient) out.problems.push({ line: source.split(/\r?\n/).length, message: 'A group is missing its closing }.' })
  const unclosed = frames.filter(f => f.used).length
  if (unclosed) {
    arrows[arrows.length - 1].close += unclosed
    if (!lenient) out.problems.push({ line: source.split(/\r?\n/).length, message: 'A frame is missing its end.' })
  }

  // Arrows are read last, so they can name a box that is declared further down.
  for (const a of arrows) {
    const ids = a.names.map(name => {
      let index = names.get(key(name))
      if (index === undefined) {
        out.boxes.push({ kind: category.fallback, label: name, parent: a.parent, implied: true })
        index = out.boxes.length - 1
        remember(index)
      }
      return index
    })
    a.ops.forEach((op, n) => {
      const seq: SeqMark = {
        ...(n === 0 && a.open ? { open: a.open } : {}),
        ...(n === 0 && a.else !== undefined ? { else: a.else } : {}),
        ...(n === a.ops.length - 1 && a.close ? { close: a.close } : {}),
      }
      let [from, to] = [ids[n], ids[n + 1]]
      if (op === 'ref') to = ids[ids.length - 1]
      if (op === '<-' || op === '<--' || op === '←') [from, to] = [to, from]
      const counted = category.cardinality ? cardinality(a.label) : { label: a.label }
      out.links.push({
        from, to, label: counted.label, ends: counted.ends,
        style: op === '-->' || op === '<--' || op === '<-->' ? 'dashed' : 'solid',
        arrows: op === '<->' || op === '<-->' || op === '↔' || op === '⇄' ? 'both' : op === '--' || op === 'ref' ? 'none' : 'forward',
        ...(op === 'ref' ? { ref: true } : {}),
        ...(Object.keys(seq).length ? { seq } : {}),
        ...(n === a.ops.length - 1 && a.note ? { note: a.note } : {}),
      })
    })
  }
  return out
}

/** The part of an AI reply that holds the diagram: the fenced block with the most in it, or all of it. */
export function extractReply(reply: string): string {
  const blocks = [...reply.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map(m => m[1])
  if (!blocks.length) return reply
  const size = (s: string) => { const p = parse(s, undefined, true); return p.boxes.length + p.links.length }
  return blocks.reduce((best, b) => (size(b) > size(best) ? b : best))
}

const RESERVED = /["\[\]{}:]|->|<-|--|→|←|↔|⇄|^\s|\s$|\sas\s[A-Za-z_][\w-]*$|^(#|\/\/|[-*•]\s)|\s[*×]\s*\d+$|;$/
const quote = (s: string) => (!s || RESERVED.test(s) ? `"${s.replace(/[\\"]/g, '\\$&')}"` : s)
/** Titles are written plainly unless reading them back would change them. */
export const titleText = (s: string) => { const t = oneLine(s); return /^"|;$|^\s|\s$/.test(t) ? `"${t.replace(/[\\"]/g, '\\$&')}"` : t }
const oneLine = (s: string) => s.replace(/\s*\n\s*/g, ' ')

export function serialize(doc: Doc): string {
  const category: Category = categoryOf(doc.category)
  const lines = [`title: ${titleText(doc.title)}`, `direction: ${doc.direction}`, ...(doc.numbered && doc.category === 'sequence' ? ['autonumber'] : []), '']

  // A name that is used twice needs an alias for the second box.
  const ref = new Map<string, string>()
  const alias = new Map<string, string>()
  const used = new Set<string>()
  const aliases = new Set(doc.boxes.map(b => key(b.label)))
  let n = 2
  const order: Box[] = []
  const walk = (parent: string | undefined) => { for (const b of doc.boxes.filter(x => x.parent === parent)) { order.push(b); walk(b.id) } }
  walk(undefined)
  for (const b of order) {
    const label = oneLine(b.label)
    if (label && !used.has(key(label))) { used.add(key(label)); ref.set(b.id, quote(label)); continue }
    while (aliases.has(`same${n}`)) n++
    alias.set(b.id, `same${n}`)
    ref.set(b.id, `same${n++}`)
  }

  const write = (parent: string | undefined, indent: string) => {
    for (const b of doc.boxes.filter(x => x.parent === parent)) {
      const kind = kindOf(category, b.kind)
      let line = `${indent}${kind.kind}: ${quote(oneLine(b.label))}`
      if (b.tech) line += ` [${oneLine(b.tech).replace(/[\[\]]/g, '')}]`
      if (b.count && !isGroup(doc, b)) line += ` *${b.count}`
      if (alias.has(b.id)) line += ` as ${alias.get(b.id)}`
      if (isGroup(doc, b)) { lines.push(`${line} {`); write(b.id, `${indent}  `); lines.push(`${indent}}`) }
      else if (kind.table && b.columns?.length) {
        lines.push(`${line} {`)
        for (const c of b.columns) lines.push(`${indent}  ${/[\s"{}]|^(#|\/\/)|[:;]$/.test(c.name) ? `"${c.name.replace(/[\\"]/g, '\\$&')}"` : c.name}${c.type ? ` ${c.type.replace(/\s*\b(pk|fk)\b/gi, '')}` : ''}${c.pk ? ' pk' : ''}${c.fk ? ' fk' : ''}`)
        lines.push(`${indent}}`)
      }
      else lines.push(line)
    }
  }
  write(undefined, '')

  if (doc.links.length) lines.push('')
  const frames = doc.category === 'sequence' ? readFrames(doc.links) : []
  const frameLabel = (s: string) => { const t = oneLine(s); return /^["\[]|^\s|\s$|;$/.test(t) ? `"${t.replace(/[\\"]/g, '\\$&')}"` : t }
  doc.links.forEach((l, i) => {
    const pad = (depth: number) => '  '.repeat(depth)
    for (const f of frames) for (const e of f.elses) if (e.at === i) lines.push(`${pad(f.depth)}else${e.label ? ` ${frameLabel(e.label)}` : ''}`)
    for (const f of frames.filter(f => f.start === i).sort((p, q) => p.depth - q.depth)) lines.push(`${pad(f.depth)}${f.kind}${f.label ? ` ${frameLabel(f.label)}` : ''}`)
    const indent = pad(frames.filter(f => f.start <= i && i <= f.end).length)
    message(l, indent)
    for (const f of frames.filter(f => f.end === i).sort((p, q) => q.depth - p.depth)) lines.push(`${pad(f.depth)}end`)
  })
  return lines.join('\n') + '\n'

  function message(l: Doc['links'][number], indent: string) {
    const from = ref.get(l.from)
    const to = ref.get(l.to)
    if (!from || !to) return
    if (l.ref && doc.category === 'sequence') {
      lines.push(`${indent}ref over ${from}${l.to !== l.from ? `, ${to}` : ''}: ${quote(oneLine(l.label) || 'Another scenario')}`)
      if (l.note) lines.push(`${indent}note: ${oneLine(l.note)}`)
      return
    }
    const op = l.arrows === 'none' ? '--' : l.arrows === 'both' ? (l.style === 'dashed' ? '<-->' : '<->') : l.style === 'dashed' ? '-->' : '->'
    const words = l.ends ? `${CARD_NAMES[l.ends.from]} to ${CARD_NAMES[l.ends.to]}${l.label ? `, ${oneLine(l.label)}` : ''}` : l.label && cardinality(l.label).ends && category.cardinality ? `, ${oneLine(l.label)}` : oneLine(l.label)
    lines.push(`${indent}${from} ${op} ${to}${words ? `: ${quote(words)}` : ''}`)
    if (l.note && doc.category === 'sequence') lines.push(`${indent}note: ${oneLine(l.note)}`)
  }
}
