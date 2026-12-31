import { describe, expect, it } from 'vitest'
import { exampleDoc } from './examples'
import { fromFile, toFile } from './files'
import { seqRows } from './geometry'
import { instructions } from './guide'
import { emptyDoc, type Doc } from './model'
import { activeId, allSheets, applyText, partOf, scenarioCheck, serializeAll, showSheet } from './sheets'
import { parse, serialize } from './text'

const draw = async (text: string, on: Doc = emptyDoc()) => (await applyText(on, text)).doc
const show = (doc: Doc, name: string) => showSheet(doc, allSheets(doc).find(s => s.name === name)!.id)

describe('notes under sequence messages', () => {
  const text = 'title: T\nview: sequence\nactor: A\nparticipant: B\nA -> B: ask\nnote: retries 3 times\nB --> A: answer\n'

  it('reads a note line as a note on the message above, not as a participant', async () => {
    const doc = await draw(text)
    expect(doc.boxes.map(b => b.label)).toEqual(['A', 'B'])
    expect(doc.links.map(l => l.note)).toEqual(['retries 3 times', undefined])
  })

  it('writes it back, and keeps it through a file and through drawing the text again', async () => {
    const doc = await draw(text)
    expect(serializeAll(doc)).toContain('A -> B: ask\nnote: retries 3 times\nB --> A: answer')
    expect(fromFile(toFile(doc)).links[0].note).toBe('retries 3 times')
    const again = await draw(serializeAll(doc), doc)
    expect(again.links[0].note).toBe('retries 3 times')
  })

  it('makes room under the message and keeps the note inside a frame around it', async () => {
    const plain = await draw('title: T\nview: sequence\nactor: A\nparticipant: B\nloop each\n  A -> B: ask\nend\nB --> A: answer\n')
    const noted = await draw('title: T\nview: sequence\nactor: A\nparticipant: B\nloop each\n  A -> B: ask\n  note: a longer note that takes some room\nend\nB --> A: answer\n')
    const p = seqRows(plain)
    const n = seqRows(noted)
    expect(n.notes).toHaveLength(1)
    const note = n.notes[0]
    expect(n.ys[1] - n.ys[0]).toBeGreaterThan(p.ys[1] - p.ys[0] + note.h)
    const frame = n.frames[0]
    expect(note.y + note.h).toBeLessThan(frame.y + frame.h)
    expect(note.x + note.w).toBeLessThanOrEqual(frame.x + frame.w)
  })

  it('says so when a note has no message above it', () => {
    expect(parse('actor: A\nnote: lost', 'sequence').problems).toHaveLength(1)
  })

  it('leaves "note:" a box in other kinds of diagram', () => {
    expect(parse('note: hello').boxes.map(b => b.kind)).toEqual(['note'])
  })
})

describe('use case diagrams', () => {
  it('reads actors, use cases in a boundary and include lines, and writes them back the same', async () => {
    const text = 'title: Shop\nview: usecase\nactor: Customer\ngroup: Shop {\n  usecase: Place an order\n  usecase: Pay\n}\nCustomer -- Place an order\nPlace an order --> Pay: include\n'
    const doc = await draw(text)
    expect(doc.category).toBe('usecase')
    expect(doc.boxes.map(b => b.kind)).toEqual(['actor', 'group', 'usecase', 'usecase'])
    expect(serialize(doc)).toMatch(/usecase: "?Place an order/)
    expect(serializeAll(await draw(serializeAll(doc)))).toBe(serializeAll(doc))
  })

  it('sits in the scenarios', async () => {
    const doc = await draw('title: T\nview: usecase\nusecase: Buy\nview: logical\nservice: A')
    expect(allSheets(doc).map(partOf)).toEqual(['scenarios', 'logical'])
  })

  it('has a guide example that parses', () => {
    const guide = instructions()
    const sample = guide.slice(guide.indexOf('title: Shop use cases')).split('\n\n')[0].split('\n').map(l => l.replace(/^ {6}/, '')).join('\n')
    expect(parse(sample, 'usecase').problems).toEqual([])
  })
})

describe('checking the scenarios against the other views', () => {
  const project = `title: T
view: logical
service: Orders
database: Orders DB
view: usecase Key use cases
actor: Customer
usecase: Place an order
usecase: Refund
Customer -- Place an order
view: sequence Place an order
actor: Customer
participant: Orders
participant: Billing
Customer -> Orders: buy
Orders -> Billing: charge
`

  it('names what a scenario uses that no other view has', async () => {
    const doc = show(await draw(project), 'Place an order')
    expect(scenarioCheck(doc)?.missing.map(m => m.label)).toEqual(['Customer', 'Billing'])
  })

  it('matches names however they are spaced or capitalised', async () => {
    const doc = show(await draw(project.replace('service: Orders', 'service: Billing\nservice: orders\nuser: CUSTOMER')), 'Place an order')
    expect(scenarioCheck(doc)?.missing).toEqual([])
  })

  it('lists the use cases with no scenario diagram of their own', async () => {
    const doc = show(await draw(project), 'Key use cases')
    expect(scenarioCheck(doc)).toEqual({ kind: 'cases', missing: [expect.objectContaining({ label: 'Refund' })] })
  })

  it('checks nothing outside the scenarios, or in a project with no views', async () => {
    const doc = await draw(project)
    expect(allSheets(doc).find(s => s.id === activeId(doc))!.name).toBe('Logical')
    expect(scenarioCheck(doc)).toBeUndefined()
    expect(scenarioCheck(await draw('title: T\nview: sequence\nactor: A\nparticipant: B\nA -> B'))).toBeUndefined()
  })

  it('finds the 4+1 example scenario matches its views', () => {
    const doc = show(exampleDoc('One system in 4+1 views'), 'Place an order')
    expect(scenarioCheck(doc)?.missing).toEqual([])
    expect(seqRows(doc).notes).toHaveLength(1)
  })
})
