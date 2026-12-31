import { describe, expect, it } from 'vitest'
import { readFrames } from './frames'
import { BAR_W, routes, seqRows } from './geometry'
import { emptyDoc, type Doc, type Link } from './model'
import { insertMessage, laneAt, messageSlot } from './sequence'
import { applyText } from './sheets'
import { serialize } from './text'

const draw = async (text: string) => (await applyText(emptyDoc(), `view: sequence\nparticipant: A\nparticipant: B\nparticipant: C\n${text}`)).doc
const id = (doc: Doc, label: string) => doc.boxes.find(b => b.label === label)!.id
const msg = (doc: Doc, from: string, to: string): Link => ({ id: 'new', from: id(doc, from), to: id(doc, to), label: 'NEW', style: 'solid', arrows: 'forward' })
const body = (doc: Doc) => serialize(doc).split('\n\n').slice(-1)[0].trim()

describe('adding messages on the lifelines', () => {
  it('puts a message between the two it is drawn between', async () => {
    const doc = await draw('A -> B: one\nB -> C: two')
    const { ys } = seqRows(doc)
    const next = insertMessage(doc, msg(doc, 'A', 'C'), messageSlot(doc, (ys[0] + ys[1]) / 2))
    expect(next.links.map(l => l.label)).toEqual(['one', 'NEW', 'two'])
    expect(insertMessage(doc, msg(doc, 'A', 'C'), messageSlot(doc, ys[1] + 40)).links.map(l => l.label)).toEqual(['one', 'two', 'NEW'])
    expect(insertMessage(doc, msg(doc, 'A', 'C'), messageSlot(doc, ys[0] - 30)).links.map(l => l.label)).toEqual(['NEW', 'one', 'two'])
  })

  it('lands inside a frame when drawn inside it, and outside when drawn below it', async () => {
    const doc = await draw('A -> B: one\nloop again\n  B -> C: two\nend\nA -> C: three')
    const { ys, frames } = seqRows(doc)
    const [loop] = frames
    const inside = insertMessage(doc, msg(doc, 'A', 'B'), messageSlot(doc, ys[1] + 24))
    expect(body(inside)).toBe('A -> B: one\nloop again\n  B -> C: two\n  A -> B: NEW\nend\nA -> C: three')
    const below = insertMessage(doc, msg(doc, 'A', 'B'), messageSlot(doc, loop.y + loop.h + 4))
    expect(body(below)).toBe('A -> B: one\nloop again\n  B -> C: two\nend\nA -> B: NEW\nA -> C: three')
    const above = insertMessage(doc, msg(doc, 'A', 'B'), messageSlot(doc, loop.y - 4))
    expect(body(above)).toBe('A -> B: one\nA -> B: NEW\nloop again\n  B -> C: two\nend\nA -> C: three')
    const top = insertMessage(doc, msg(doc, 'A', 'B'), messageSlot(doc, loop.y + 26))
    expect(body(top)).toBe('A -> B: one\nloop again\n  A -> B: NEW\n  B -> C: two\nend\nA -> C: three')
  })

  it('picks the branch of an alt by which side of the else line it is drawn on', async () => {
    const doc = await draw('alt yes\n  A -> B: one\nelse no\n  A -> C: two\nend')
    const { frames } = seqRows(doc)
    const split = frames[0].splits[0].y
    const first = insertMessage(doc, msg(doc, 'B', 'C'), messageSlot(doc, split - 6))
    expect(body(first)).toBe('alt yes\n  A -> B: one\n  B -> C: NEW\nelse no\n  A -> C: two\nend')
    const second = insertMessage(doc, msg(doc, 'B', 'C'), messageSlot(doc, split + 6))
    expect(body(second)).toBe('alt yes\n  A -> B: one\nelse no\n  B -> C: NEW\n  A -> C: two\nend')
    expect(readFrames(second.links)).toHaveLength(1)
  })

  it('finds a lifeline near the pointer, below its box', async () => {
    const doc = await draw('A -> B: one')
    const b = doc.boxes.find(x => x.label === 'B')!
    const { ys } = seqRows(doc)
    expect(laneAt(doc, { x: b.x + b.w / 2 + 8, y: ys[0] + 20 }, 14)).toBe(b.id)
    expect(laneAt(doc, { x: b.x + b.w / 2 + 30, y: ys[0] + 20 }, 14)).toBeUndefined()
    expect(laneAt(doc, { x: b.x + 4, y: b.y + 4 }, 14)).toBe(b.id)
  })

  it('draws a call to itself on a bar even when nobody called first', async () => {
    const doc = await draw('A -> A: tidy up')
    const [bar] = seqRows(doc).bars
    const loop = routes(doc).get(doc.links[0].id)!
    expect(bar.y).toBe(loop.start.y)
    expect(loop.start.x).toBe(bar.x + BAR_W)
    expect(loop.end.x).toBe(bar.x + BAR_W)
  })
})
