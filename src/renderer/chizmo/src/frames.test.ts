import { describe, expect, it } from 'vitest'
import { toDrawio } from './drawio'
import { fromFile, toFile } from './files'
import { endsFor, keepMessages, readFrames, swapMessages, writeFrames } from './frames'
import { routes, seqRows, bounds } from './geometry'
import { emptyDoc, type Doc } from './model'
import * as ops from './ops'
import { applyText, serializeAll } from './sheets'
import { parse, serialize } from './text'

const draw = async (text: string) => (await applyText(emptyDoc(), `view: sequence\n${text}`)).doc
const shape = (doc: Doc) => readFrames(doc.links).map(f => `${f.kind}:${f.label}:${f.start}-${f.end}:${f.depth}${f.elses.map(e => `|${e.at}:${e.label}`).join('')}`)

const CHECKOUT = `participant: Shop
participant: Bank
participant: Mail
Shop -> Bank: start
loop up to 3 tries
  Shop -> Bank: charge
  alt approved
    Bank --> Shop: ok
    Shop -> Mail: receipt
  else declined
    Bank --> Shop: no
  end
end
Shop -> Shop: done`

describe('frames in sequence diagrams', () => {
  it('reads nested frames with an else, and writes the same text back', async () => {
    const doc = await draw(CHECKOUT)
    expect(shape(doc)).toEqual(['loop:up to 3 tries:1-4:0', 'alt:approved:2-4:1|4:declined'])
    const text = serialize(doc)
    expect(text).toContain('loop up to 3 tries\n  Shop -> Bank: charge\n  alt approved\n    Bank --> Shop: ok\n    Shop -> Mail: receipt\n  else declined\n    Bank --> Shop: no\n  end\nend\nShop -> Shop: done')
    const again = await draw(text)
    expect(shape(again)).toEqual(shape(doc))
    // And through a project file.
    expect(shape(fromFile(toFile(doc)))).toEqual(shape(doc))
  })

  it('reports frames that are not closed or not open, in strict mode only', () => {
    expect(parse('A -> B\nend', 'sequence').problems[0].message).toMatch(/no frame to close/)
    expect(parse('else\nA -> B', 'sequence').problems[0].message).toMatch(/no frame for this else/)
    const open = parse('loop forever\nA -> B', 'sequence')
    expect(open.problems[0].message).toMatch(/missing its end/)
    expect(open.links[0].seq).toEqual({ open: [{ kind: 'loop', label: 'forever' }], close: 1 })
    expect(parse('A -> B\nend\nloop x', 'sequence', true).problems).toEqual([])
    // In other kinds of diagram these words are not frames.
    expect(parse('loop forever', 'flowchart').problems).toHaveLength(1)
  })

  it('drops an empty frame and an else with nothing after it', async () => {
    const doc = await draw('A -> B: one\nopt never\nend\nalt x\n  A -> B: two\nelse y\nend')
    expect(shape(doc)).toEqual(['alt:x:1-1:0'])
  })

  it('accepts brackets, quotes, and "and" between parallel branches', async () => {
    const doc = await draw('par [both]\n  A -> B: one\nand\n  A -> C: two\nend\nalt "[odd]"\n  A -> B\nend')
    expect(shape(doc)).toEqual(['par:both:0-1:0|1:', 'alt:[odd]:2-2:0'])
    expect(shape(await draw(serialize(doc)))).toEqual(shape(doc))
  })

  it('keeps a frame label that ends in a semicolon', async () => {
    const doc = await draw('alt a\n  A -> B\nend')
    const frames = readFrames(doc.links)
    frames[0].label = 'a;'
    const text = serialize({ ...doc, links: writeFrames(doc.links, frames) })
    expect(text).toContain('alt "a;"')
    expect(shape(await draw(text))).toEqual(['alt:a;:0-0:0'])
  })

  it('shrinks frames when messages are deleted, and drops a frame left empty', async () => {
    const doc = await draw(CHECKOUT)
    const without = (n: number[]) => shape({ ...doc, links: keepMessages(doc.links, (_, i) => !n.includes(i)) })
    expect(without([1])).toEqual(['loop:up to 3 tries:1-3:0', 'alt:approved:1-3:1|3:declined'])
    expect(without([4])).toEqual(['loop:up to 3 tries:1-3:0', 'alt:approved:2-3:1'])
    expect(without([2, 3, 4])).toEqual(['loop:up to 3 tries:1-1:0'])
    // With the first branch gone, the else takes its place.
    expect(without([2, 3])).toEqual(['loop:up to 3 tries:1-2:0', 'alt:declined:2-2:1'])
    // Deleting through ops keeps the frames too.
    const removed = ops.remove(doc, new Set([doc.links[2].id]))
    expect(shape(removed)).toEqual(['loop:up to 3 tries:1-3:0', 'alt:approved:2-3:1|3:declined'])
  })

  it('moves a message in or out of a frame, while the frame stays put', async () => {
    const doc = await draw(CHECKOUT)
    const moved = { ...doc, links: swapMessages(doc.links, 4, 5) }
    expect(shape(moved)).toEqual(shape(doc))
    expect(moved.links[5].label).toBe('no')
    expect(moved.links[4].label).toBe('done')
  })

  it('only lets a frame end where it does not cut through another', async () => {
    const doc = await draw(CHECKOUT)
    const frames = readFrames(doc.links)
    // Ending at 1 leaves the alt outside the loop, which is allowed; 2 and 3 would cut it.
    expect(endsFor(frames, frames[0], doc.links.length)).toEqual([1, 4, 5])
    expect(endsFor(frames, frames[1], doc.links.length)).toEqual([2, 3, 4])
    frames[0].end = 5
    expect(shape({ ...doc, links: writeFrames(doc.links, frames) })[0]).toBe('loop:up to 3 tries:1-5:0')
  })

  it('makes room for frames and draws each inside the one around it', async () => {
    const doc = await draw(CHECKOUT)
    const plain = await draw(CHECKOUT.replace(/^\s*(loop|alt|else|end).*$/gm, ''))
    const { ys, frames, end } = seqRows(doc)
    expect(end).toBeGreaterThan(seqRows(plain).end)
    const [loop, alt] = frames
    expect(alt.x).toBeGreaterThan(loop.x)
    expect(alt.x + alt.w).toBeLessThan(loop.x + loop.w)
    expect(alt.y).toBeGreaterThan(loop.y)
    expect(alt.y + alt.h).toBeLessThan(loop.y + loop.h)
    for (let i = 1; i <= 4; i++) expect(ys[i]).toBeGreaterThan(loop.y + 20)
    expect(alt.splits[0].y).toBeGreaterThan(ys[3])
    expect(alt.splits[0].y).toBeLessThan(ys[4] - 20)
    expect(routes(doc).get(doc.links[4].id)!.start.y).toBe(ys[4])
    const b = bounds(doc)
    expect(b.x).toBeLessThanOrEqual(loop.x)
    expect(b.x + b.w).toBeGreaterThanOrEqual(loop.x + loop.w)
  })

  it('exports frames to draw.io, and does not paste frame marks', async () => {
    const doc = await draw(CHECKOUT)
    const xml = toDrawio(doc)
    expect(xml.match(/shape=umlFrame/g)).toHaveLength(2)
    expect(xml).toContain('[declined]')
    const clip = ops.copy(doc, new Set(doc.boxes.map(b => b.id)))!
    const pasted = ops.paste(doc, clip, { x: 0, y: 400 }).doc
    expect(pasted.links.slice(doc.links.length).every(l => !l.seq)).toBe(true)
    expect(serializeAll(pasted)).toContain('else declined')
  })

  it('cleans frame marks read from a file', () => {
    const doc = fromFile(JSON.stringify({
      app: 'chizmo', version: 1, category: 'sequence', title: 'T', direction: 'right',
      boxes: [{ id: 'a', kind: 'participant', label: 'A', x: 0, y: 0, w: 150, h: 60 }],
      links: [
        { id: 'l1', from: 'a', to: 'a', label: '', seq: { open: [{ kind: 'loop', label: 7 }, { kind: 'nope' }], close: 99 } },
        { id: 'l2', from: 'a', to: 'a', label: '', seq: 'junk' },
      ],
    }))
    expect(doc.links[0].seq).toEqual({ open: [{ kind: 'loop', label: '' }], close: 8 })
    expect(doc.links[1].seq).toBeUndefined()
    expect(shape(doc)).toEqual(['loop::0-0:0'])
  })
})
