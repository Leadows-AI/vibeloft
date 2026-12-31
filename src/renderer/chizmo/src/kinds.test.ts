import { story } from './story'
import { describe, expect, it } from 'vitest'
import { toDrawio } from './drawio'
import { fromFile, toFile } from './files'
import { routes } from './geometry'
import { emptyDoc } from './model'
import * as ops from './ops'
import { activeId, addSheet, allSheets, applyText, editSheet, serializeAll, showSheet, switchCategory } from './sheets'
import { serialize } from './text'

const draw = async (text: string, on = emptyDoc()) => (await applyText(on, text)).doc

describe('flowcharts and networks', () => {
  it('reads each view with its own kinds, and keeps them through a file and text', async () => {
    const doc = await draw('title: T\nview: logical\nservice: Orders\n\nview: flowchart\nterminal: Start\ndecision: Paid?\nterminal: Start as again\nStart -> Paid?\nPaid? -> again: No\n\nview: network\nrouter: R\nswitch: S\nR -- S\n')
    const sheets = allSheets(doc)
    expect(sheets.map(s => [s.type, s.category, s.boxes.map(b => b.kind).join()])).toEqual([
      ['logical', 'software-architecture', 'service'],
      ['flowchart', 'flowchart', 'terminal,decision,terminal'],
      ['network', 'network', 'router,switch'],
    ])
    expect(sheets[2].links[0].arrows).toBe('none')
    const back = fromFile(toFile(doc))
    expect(allSheets(back).map(s => [s.category, s.boxes.map(b => b.kind).join()])).toEqual(sheets.map(s => [s.category, s.boxes.map(b => b.kind).join()]))
    const again = await draw(serializeAll(doc), doc)
    expect(allSheets(again).map(s => s.boxes.map(b => b.label).join())).toEqual(sheets.map(s => s.boxes.map(b => b.label).join()))
    // Two boxes may share a name in a flowchart, such as two ends.
    expect(sheets[1].boxes.filter(b => b.label === 'Start')).toHaveLength(2)
    expect(toDrawio(doc)).toContain('rhombus;')
  })

  it('only changes the type of a blank view, and otherwise adds a tab', async () => {
    const blank = switchCategory(emptyDoc(), 'flowchart')
    expect([blank.category, allSheets(blank).length, allSheets(blank)[0].type]).toEqual(['flowchart', 1, 'flowchart'])
    const drawn = await draw('service: A')
    const more = switchCategory(drawn, 'network')
    expect(allSheets(more).map(s => s.category)).toEqual(['software-architecture', 'network'])
    expect(more.category).toBe('network')
    const first = allSheets(more)[0]
    expect(editSheet(more, first.id, { type: 'flowchart' })).toEqual(more)
    // A copy of an architecture view does not go into a flowchart.
    expect(addSheet(drawn, 'flowchart', true).boxes).toEqual([])
  })

  it('makes arrows meet a diamond at a corner', async () => {
    const doc = await draw('view: flowchart\ndecision: Q\nprocess: A\nprocess: B\nprocess: C\nQ -> A: Yes\nQ -> B: No\nQ -> C: Maybe\n')
    const q = doc.boxes.find(b => b.kind === 'decision')!
    const corners = [[q.x + q.w / 2, q.y], [q.x + q.w, q.y + q.h / 2], [q.x + q.w / 2, q.y + q.h], [q.x, q.y + q.h / 2]].map(p => p.join())
    for (const r of routes(doc).values()) expect(corners).toContain([r.start.x, r.start.y].join())
  })

  it('pastes shapes as kinds of the view they land in', async () => {
    const flow = await draw('view: flowchart\ndecision: Q\n')
    const clip = ops.copy(flow, new Set(flow.boxes.map(b => b.id)))!
    const arch = emptyDoc()
    const safe = fromFile(JSON.stringify({ app: 'chizmo', version: 1, category: arch.category, boxes: clip.boxes, links: clip.links }))
    expect(safe.boxes[0].kind).toBe('box')
  })

  it('writes the type line for a single flowchart', async () => {
    const flow = await draw('view: flowchart\nprocess: A\n')
    expect(serializeAll(flow)).toContain('view: flowchart')
    expect(serialize(flow)).not.toContain('view:')
    expect(activeId(showSheet(flow, activeId(flow)))).toBe(activeId(flow))
  })
})

describe('data models', () => {
  const text = 'view: datamodel\ntable: Customers {\n  id uuid pk\n  "full name" text\n}\ntable: Orders {\n  id uuid pk\n  customer_id uuid references customers(id)\n}\nCustomers -- Orders: one to zero or many, places\n'
  it('reads columns and how many on each end, even from a lenient AI reply', async () => {
    for (const lenient of [false, true]) {
      const doc = (await applyText(emptyDoc(), (lenient ? 'Here is your model:\n' : '') + text, lenient)).doc
      const [c, o] = doc.boxes
      expect(c.columns).toEqual([{ name: 'id', type: 'uuid', pk: true }, { name: 'full name', type: 'text' }])
      expect(o.columns?.[1]).toEqual({ name: 'customer_id', type: 'uuid', fk: true })
      expect(doc.links[0]).toMatchObject({ label: 'places', ends: { from: 'one', to: 'zeromany' }, arrows: 'none' })
      expect(o.h).toBeGreaterThan(60)
    }
  })

  it('keeps columns and ends through text, a file, draw.io and an edit', async () => {
    const doc = await draw(text)
    const again = await draw(serialize(doc), doc)
    expect(again.boxes.map(b => b.columns)).toEqual(doc.boxes.map(b => b.columns))
    expect(again.links[0].ends).toEqual(doc.links[0].ends)
    expect(again.boxes.map(b => b.id)).toEqual(doc.boxes.map(b => b.id))
    const back = fromFile(toFile(doc))
    expect(back.boxes.map(b => b.columns)).toEqual(doc.boxes.map(b => b.columns))
    expect(back.links[0].ends).toEqual(doc.links[0].ends)
    expect(toDrawio(doc)).toContain('endArrow=ERzeroToMany')
    const grown = ops.updateBox(doc, doc.boxes[0].id, { columns: [...doc.boxes[0].columns!, { name: 'phone' }] })
    expect(grown.boxes[0].h).toBeGreaterThan(doc.boxes[0].h)
  })

  it('treats "1 to many" in an architecture label as a plain label', async () => {
    const doc = await draw('service: A\nservice: B\nA -> B: one to many\n')
    expect(doc.links[0]).toMatchObject({ label: 'one to many' })
    expect(doc.links[0].ends).toBeUndefined()
  })
})

describe('sequence diagrams', () => {
  const text = 'view: sequence\nactor: A\nparticipant: B\nparticipant: C\nA -> B: one\nB -> B: self\nB --> A: two\n'
  it('puts participants in a row and messages one row apart, in order', async () => {
    const doc = await draw(text)
    expect(doc.boxes.map(b => b.label)).toEqual(['A', 'B', 'C'])
    expect(doc.boxes.every(b => b.y === 0)).toBe(true)
    expect(doc.boxes[1].x).toBeGreaterThan(doc.boxes[0].x)
    expect(doc.links).toHaveLength(3)
    const ys = doc.links.map(l => routes(doc).get(l.id)!.start.y)
    expect(ys[1]).toBeGreaterThan(ys[0])
    expect(ys[2]).toBeGreaterThan(ys[1])
    expect(fromFile(toFile(doc)).links).toHaveLength(3)
  })

  it('reorders participants after a drag, and the text follows', async () => {
    const doc = await draw(text)
    const moved = ops.move(doc, new Set([doc.boxes[0].id]), 1000, 30)
    const tidy = (await import('./sequence')).seqLayout(moved)
    expect(tidy.boxes.map(b => b.label)).toEqual(['B', 'C', 'A'])
    expect(tidy.boxes.every(b => b.y === 0)).toBe(true)
    expect(serialize(tidy).indexOf('actor: A')).toBeGreaterThan(serialize(tidy).indexOf('participant: C'))
  })
})

describe('sequence details', () => {
  it('plays numbered messages once each', async () => {
    const doc = await draw('view: sequence\nparticipant: A\nparticipant: B\nA -> B: 1. ask\nB --> A: 2. answer\n')
    expect(story(doc).filter(s => s.kind === 'flow')).toHaveLength(2)
  })

  it('keeps repeated messages between the same two, with their own ids, after applying again', async () => {
    const text = 'view: sequence\nparticipant: A\nparticipant: B\nA -> B: ping\nA -> B: ping\nA -> A: think\n'
    const doc = await draw(text)
    const again = await draw(serialize(doc), doc)
    expect(again.links).toHaveLength(3)
    expect(new Set(again.links.map(l => l.id)).size).toBe(3)
    expect(fromFile(toFile(again)).links).toHaveLength(3)
    const more = ops.connect(again, again.boxes[0].id, again.boxes[1].id).doc
    expect(more.links).toHaveLength(4)
    expect(ops.connect(again, again.boxes[0].id, again.boxes[0].id).doc.links).toHaveLength(4)
  })

  it('reads one-to-many and 1:N in a data model', async () => {
    const doc = await draw('view: datamodel\ntable: A {\n  id pk\n}\ntable: B {\n  id pk\n}\ntable: C {\n  id pk\n}\nA -- B: one-to-many\nB -- C: 1:N\n')
    expect(doc.links.map(l => l.ends)).toEqual([{ from: 'one', to: 'many' }, { from: 'one', to: 'many' }])
  })
})
