import { categoryOfType, splitViews } from './sheets'
import { beforeEach, describe, expect, it } from 'vitest'
import { apply } from './apply'
import { CATEGORIES } from './categories'
import { toDrawio } from './drawio'
import { EXAMPLES } from './examples'
import { fromFile, readDiagram, toFile } from './files'
import { crossings, isGroup, routes } from './geometry'
import { instructions } from './guide'
import { emptyDoc, type Doc } from './model'
import * as ops from './ops'
import { useStore } from './store'
import { extractReply, parse, serialize } from './text'

const build = (text: string) => apply(emptyDoc(), parse(text))
const named = (doc: Doc, label: string) => doc.boxes.find(b => b.label === label)!
const shape = (doc: Doc) => ({
  title: doc.title,
  boxes: doc.boxes.map(b => [b.kind, b.label, b.tech, doc.boxes.find(p => p.id === b.parent)?.label]).sort(),
  links: doc.links.map(l => [doc.boxes.find(b => b.id === l.from)!.label, doc.boxes.find(b => b.id === l.to)!.label, l.label, l.style, l.arrows]).sort(),
})

describe('text format', () => {
  it('reads every example without a problem, and every kind in them is known', async () => {
    for (const e of EXAMPLES) {
      // Each view is read as its own kind of diagram.
      for (const part of splitViews(e.text) ?? [{ type: 'logical', text: e.text }]) {
        const p = parse(part.text, categoryOfType(part.type))
        expect(p.problems, e.name).toEqual([])
        expect(p.boxes.filter(b => b.implied), e.name).toEqual([])
        expect((await apply(emptyDoc(categoryOfType(part.type)), p)).links.length, e.name).toBeGreaterThan(2)
      }
    }
  })

  it('has an example in the guide that parses, and lists every kind', () => {
    const guide = instructions()
    expect(parse(extractReply(guide)).problems).toEqual([])
    for (const k of CATEGORIES[0].kinds) expect(guide).toContain(`    ${k.kind.padEnd(10)}`)
  })

  it('writes what it reads, with hard names, repeated names and every arrow', async () => {
    const doc = await build(`title: T
network: Net {
  service: "Auth: v2 -> next" [Go]
  cache: Cache
}
cache: Cache as other
"Auth: v2 -> next" --> Cache: "a: b"
"Auth: v2 -> next" <-> other
other -- Net
Cache <--> Net
`)
    expect(doc.boxes).toHaveLength(4)
    expect(doc.links.map(l => l.arrows)).toEqual(['forward', 'both', 'none', 'both'])
    expect(shape(await build(serialize(doc)))).toEqual(shape(doc))
  })

  it('understands aliases for kinds, arrows written by AI tools, chains and addresses', () => {
    const p = parse('db: D\nclient: C\nC → S → D: https://x.test/a\nD <- S')
    expect(p.problems).toEqual([])
    expect(p.boxes.map(b => b.kind)).toEqual(['database', 'user', 'box'])
    expect(p.links).toHaveLength(3)
    expect(p.links[0].label).toBe('https://x.test/a')
    expect(p.links[2]).toMatchObject({ from: 2, to: 0 })
  })

  it('reports a half-typed line', () => {
    expect(parse('service: A\nserv').problems).toEqual([{ line: 2, message: expect.any(String) }])
  })

  it('takes the diagram out of a chatty AI reply', () => {
    const reply = 'Sure! Here is your diagram:\n\n```\nuser: Me\nweb: Site\nMe -> Site\n```\n\nLet me know: should I add a cache?'
    expect(parse(extractReply(reply), undefined, true).boxes).toHaveLength(2)
    const bare = parse('Here is the diagram you asked for:\n- user: Me\n- web: Site\n- Me -> Site\nI hope this helps.', undefined, true)
    expect(bare.boxes.map(b => b.label)).toEqual(['Me', 'Site'])
    expect(bare.links).toHaveLength(1)
  })
})

describe('keeping the layout when the text changes', () => {
  it('keeps places, colours and ids, and through a rename', async () => {
    let doc = await build('user: A\nservice: B\ndatabase: C\nA -> B\nB -> C')
    doc = ops.updateBox(doc, named(doc, 'B').id, { x: 900, y: 500, color: '#112233' })
    const b = named(doc, 'B')
    const renamed = await apply(doc, parse('user: A\nservice: Orders\ndatabase: C\nA -> Orders\nOrders -> C'))
    expect(named(renamed, 'Orders')).toMatchObject({ id: b.id, x: 900, y: 500, color: '#112233' })
    const more = await apply(renamed, parse(serialize(renamed) + 'queue: Q\nOrders --> Q'))
    expect(named(more, 'Orders')).toMatchObject({ x: 900, y: 500 })
    expect(named(more, 'Q').x).toBeGreaterThan(900)
  })
})

describe('copies and draw.io', () => {
  it('keeps copies through text and files, and does not mistake names for them', async () => {
    const doc = await build('service: Orders [Java] *3\nservice: Windows x64\nservice: "Stars *5"\nvm: V *1')
    expect(doc.boxes.map(b => [b.label, b.tech, b.count])).toEqual([['Orders', 'Java', 3], ['Windows x64', undefined, undefined], ['Stars *5', undefined, undefined], ['V', undefined, undefined]])
    expect(shape(await build(serialize(doc)))).toEqual(shape(doc))
    expect((await build(serialize(doc))).boxes[0].count).toBe(3)
    expect(fromFile(toFile(doc)).boxes[0].count).toBe(3)
  })

  it('reads copies on either side of the note, with an alias', async () => {
    const doc = await build('service: Orders *3 [Java] as o\nservice: Pay [Go] *2 as p\no -> p\nOrders -> Pay: again')
    expect(doc.boxes.map(b => [b.label, b.tech, b.count])).toEqual([['Orders', 'Java', 3], ['Pay', 'Go', 2]])
    expect((await build(serialize(doc))).boxes.map(b => [b.label, b.count])).toEqual([['Orders', 3], ['Pay', 2]])
  })

  it('has no word that means two kinds of box in one type of diagram', () => {
    for (const c of CATEGORIES) {
      const words = c.kinds.flatMap(k => [k.kind, ...(k.aliases ?? [])].map(w => w.toLowerCase()))
      expect(words.filter((w, i) => words.indexOf(w) !== i), c.name).toEqual([])
      // Sequence diagrams have no groups.
      if (c.id !== 'sequence') expect(c.kinds.some(k => k.kind === 'group' && k.group), c.name).toBe(true)
      expect(c.kinds.some(k => k.kind === c.fallback), c.name).toBe(true)
    }
  })

  it('keeps a broker written without braces', async () => {
    const doc = await build('broker: Kafka\nservice: A\nA -> Kafka')
    expect(doc.boxes.map(b => b.kind)).toEqual(['broker', 'service'])
    expect(doc.links).toHaveLength(1)
  })

  it('writes boxes inside their groups, and arrows between them, for draw.io', async () => {
    const doc = await build('network: N {\n service: "A <b> & \\"q\\""\n database: D\n}\nuser: U\nU -> D: x < y\nD <-> N')
    const out = toDrawio(doc)
    const g = doc.boxes[0]
    const d = named(doc, 'D')
    expect(out).toContain(`parent="${g.id}"><mxGeometry x="${d.x - g.x}" y="${d.y - g.y}"`)
    expect(out).toContain('A &amp;lt;b&amp;gt; &amp;amp; &quot;q&quot;')
    expect(out).toContain(`source="${named(doc, 'U').id}" target="${d.id}"`)
    expect(out.indexOf(`id="${g.id}"`)).toBeLessThan(out.indexOf(`id="${d.id}"`))
  })
})

describe('files', () => {
  it('opens a diagram written as text, and names it after the file when it has no title', async () => {
    const one = await readDiagram('\uFEFFuser: A\nservice: B\nA -> B\n', 'architecture.chizmo.txt')
    expect(one).toMatchObject({ text: true, doc: { title: 'architecture' } })
    expect(one.doc.links).toHaveLength(1)
    const fenced = await readDiagram('# Notes\n\nSome words.\n\n```\ntitle: T\nuser: A\nweb: W\nA -> W\n```\n', 'x.md')
    expect(fenced.doc.boxes).toHaveLength(2)
    expect((await readDiagram(toFile(one.doc), 'p.chizmo')).text).toBe(false)
    await expect(readDiagram('nothing to see here', 'a.txt')).rejects.toThrow()
  })
})

describe('arrows', () => {
  const reply = `user: P\nweb: W\nweb: A\nnetwork: N {\n gateway: G\n service: B\n service: S\n database: BDB\n database: SDB\n queue: Q\n service: NW\n agent: AI\n search: D\n}\nmodel: M\nemail: SMS\nP -> W\nP -> A\nW -> G\nA -> G\nG -> B\nG -> S\nB -> BDB: reads and writes\nS -> SDB\nB --> Q: events\nQ --> NW\nNW -> SMS\nG -> AI\nAI -> D\nAI -> M: question`

  it('never run across a box they do not join', async () => {
    for (const text of [...EXAMPLES.map(e => e.text), reply, reply.replace(/^/, 'direction: down\n')]) {
      const doc = await build(text)
      const found = routes(doc)
      for (const l of doc.links) {
        const others = doc.boxes.filter(b => !isGroup(doc, b) && b.id !== l.from && b.id !== l.to)
        const names = [l.from, l.to].map(id => doc.boxes.find(b => b.id === id)!.label)
        expect(crossings(found.get(l.id)!.points, others).map(b => b.label), `${doc.title}: ${names.join(' -> ')}`).toEqual([])
      }
    }
  })
})

describe('editing', () => {
  let doc: Doc
  beforeEach(async () => { doc = await build('network: N {\n service: A\n service: B\n}\nuser: U\nU -> A\nA -> B') })

  it('keeps a group around its boxes after arranging', () => {
    const g = named(doc, 'N')
    for (const b of [named(doc, 'A'), named(doc, 'B')]) {
      expect(b.x).toBeGreaterThan(g.x)
      expect(b.x + b.w).toBeLessThan(g.x + g.w)
      expect(b.y).toBeGreaterThan(g.y)
    }
    expect(routes(doc).size).toBe(2)
  })

  it('removes arrows with their boxes, and a group with what is in it', () => {
    expect(ops.remove(doc, new Set([named(doc, 'A').id])).links).toHaveLength(0)
    const left = ops.remove(doc, new Set([named(doc, 'N').id]))
    expect(left.boxes.map(b => b.label)).toEqual(['U'])
  })

  it('copies a group with its boxes and inner arrows, under new ids', () => {
    const clip = ops.copy(doc, new Set([named(doc, 'N').id]))!
    const { doc: next, ids } = ops.paste(doc, clip, { x: 2000, y: 2000 })
    expect(next.boxes).toHaveLength(7)
    expect(next.links).toHaveLength(3)
    expect(new Set(next.boxes.map(b => b.id)).size).toBe(7)
    expect(next.boxes.filter(b => b.parent === ids[0])).toHaveLength(2)
  })

  it('groups and ungroups', () => {
    const g = ops.group(doc, new Set([named(doc, 'U').id]))
    expect(named(g.doc, 'U').parent).toBe(g.id)
    const back = ops.ungroup(g.doc, new Set([g.id!]))
    expect(named(back, 'U').parent).toBeUndefined()
    expect(back.boxes.filter(b => isGroup(back, b))).toHaveLength(1)
  })

  it('moves a box into and out of a group by where it is dropped', () => {
    const u = named(doc, 'U')
    const g = named(doc, 'N')
    const inside = ops.rehome(ops.move(doc, new Set([u.id]), g.x + 30 - u.x, g.y + 40 - u.y), new Set([u.id]))
    expect(named(inside, 'U').parent).toBe(g.id)
    const out = ops.rehome(ops.move(inside, new Set([u.id]), -2000, 0), new Set([u.id]))
    expect(named(out, 'U').parent).toBeUndefined()
  })

  it('undoes and redoes one step at a time, and a drag is one step', () => {
    const s = () => useStore.getState()
    s().load(doc)
    const a = named(doc, 'A').id
    s().begin()
    s().preview(ops.move(s().doc, new Set([a]), 8, 0))
    s().preview(ops.move(s().doc, new Set([a]), 8, 0))
    s().end()
    s().commit(ops.remove(s().doc, new Set([a])))
    expect(s().past).toHaveLength(2)
    s().undo()
    s().undo()
    expect(s().doc).toBe(doc)
    s().redo()
    expect(named(s().doc, 'A').x).toBe(named(doc, 'A').x + 16)
  })

  it('opens what it saves, and refuses or cleans other files', () => {
    expect(fromFile(toFile(doc))).toEqual(JSON.parse(toFile(doc)))
    expect(() => fromFile('{"a":1}')).toThrow()
    expect(() => fromFile('nonsense')).toThrow()
    const bad = JSON.parse(toFile(doc))
    bad.boxes[0].parent = bad.boxes[0].id
    bad.boxes[1].color = 'url(javascript:1)'
    bad.links.push({ id: 'x', from: 'missing', to: 'gone' })
    const clean = fromFile(JSON.stringify(bad))
    expect(clean.boxes[0].parent).toBeUndefined()
    expect(clean.boxes[1].color).toBeUndefined()
    expect(clean.links).toHaveLength(2)
  })
})

describe('agent and API shapes', () => {
  it('keeps the kinds that saved files already use, and moves words to the new ones', async () => {
    const doc = await build('api: A\nmodel: B\ntool: C\nguardrail: D\nagent: E\nworkflow: F')
    expect(fromFile(toFile(doc)).boxes.map(b => b.kind)).toEqual(['api', 'model', 'tool', 'guardrail', 'agent', 'workflow'])
    const moved = await build('llm: A\nmcp: B\napproval: C\nrag: D\nreasoning: E\nunsecureapi: F\nrest: G\nopenapi: H')
    expect(moved.boxes.map(b => b.kind).slice(0, 7)).toEqual(['llm', 'mcp', 'human', 'knowledge', 'thinking', 'unsecuredapi', 'api'])
    expect(moved.boxes[7].kind).not.toBe('unsecuredapi')
  })
})

describe('after the rename to Chizmo', () => {
  it('still opens projects saved by BoxWeave', async () => {
    const old = JSON.stringify({ app: 'boxweave', version: 1, category: 'software-architecture', title: 'Old', direction: 'right', boxes: [{ id: 'b1', kind: 'service', label: 'A', x: 0, y: 0, w: 176, h: 68 }], links: [] })
    const { doc, text } = await readDiagram(old, 'old.boxweave')
    expect([doc.title, doc.boxes.length, text]).toEqual(['Old', 1, false])
    expect(JSON.parse(toFile(doc)).app).toBe('chizmo')
    expect((await readDiagram('service: A', 'architecture.boxweave.txt')).doc.title).toBe('architecture')
  })
})
