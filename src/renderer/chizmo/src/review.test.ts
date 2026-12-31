/** One test for each problem found in the full review, so none comes back. */
import { describe, expect, it } from 'vitest'
import { fromFile, toFile } from './files'
import { textWidth, wrap } from './geometry'
import { emptyDoc, type Doc } from './model'
import * as ops from './ops'
import { activeId, addSheet, allSheets, applyText, applyTextTo, serializeAll } from './sheets'
import { plan, sizingSheet } from './sizing'
import { parse, serialize } from './text'
import { frame } from './ui/Drawing'

const draw = async (text: string, on: Doc = emptyDoc()) => {
  const r = await applyText(on, text)
  expect(r.problems).toEqual([])
  return r.doc
}
const again = async (doc: Doc) => draw(serialize(doc), doc)

describe('text round trips', () => {
  it('a data model view named like a view type stays a box', async () => {
    const doc = await draw('view: datamodel\ntable: Orders {\n  id pk\n}\ndbview: Activity\n')
    const r = await applyTextTo(doc, activeId(doc), serialize(doc))
    expect(r.problems).toEqual([])
    expect(r.doc.boxes.map(b => b.label)).toEqual(['Orders', 'Activity'])
  })

  it('a group that becomes a box lets go of what was in it', async () => {
    const doc = await draw('group: G {\n  service: C\n}\n')
    const g = doc.boxes.find(b => b.label === 'G')!
    const changed = ops.updateBox(doc, g.id, { kind: 'service' })
    expect(changed.boxes.find(b => b.label === 'C')!.parent).toBeUndefined()
    expect(serialize(changed)).toContain('service: C')
  })

  it('arrows keep their boxes when names repeat inside groups', async () => {
    const doc = await draw('group: G {\n  service: X\n}\nservice: X as other\nservice: Y\nX -> Y\n')
    const inGroup = doc.boxes.find(b => b.label === 'X' && b.parent)!
    expect(doc.links[0].from).toBe(inGroup.id)
    const back = await again(doc)
    expect(back.boxes.find(b => b.id === back.links[0].from)!.parent).toBeDefined()
  })

  it('the unnamed main view is not doubled when the whole project is applied again', async () => {
    const start = await draw('service: A\n')
    const two = addSheet(start, 'flowchart', false)
    const r = await applyText(two, serializeAll(two), true)
    expect(allSheets(r.doc)).toHaveLength(2)
  })

  it('a box without a name survives', async () => {
    const doc = await draw('service: A\nservice: B\nA -> B\n')
    const blank = ops.updateBox(doc, doc.boxes[0].id, { label: '' })
    const back = await again(blank)
    expect(back.boxes.map(b => b.label)).toEqual(['', 'B'])
    expect(back.links).toHaveLength(1)
  })

  it('a quoted name with a quote in its tech', () => {
    const p = parse('service: "A:B" [6" pipe]\n')
    expect(p.boxes[0]).toMatchObject({ label: 'A:B', tech: '6" pipe' })
  })

  it('column names that look like comments or end in a colon', async () => {
    const doc = await draw('view: datamodel\ntable: T {\n  id pk\n}\n')
    const t = ops.updateBox(doc, doc.boxes[0].id, { columns: [{ name: '#tag' }, { name: 'id:' }, { name: '//x' }] })
    expect((await again(t)).boxes[0].columns?.map(c => c.name)).toEqual(['#tag', 'id:', '//x'])
  })

  it('a data model label that reads as a count keeps its words', async () => {
    const doc = await draw('view: datamodel\ntable: A {\n  id pk\n}\ntable: B {\n  id pk\n}\nA -- B\n')
    const labelled = ops.updateLink(doc, doc.links[0].id, { label: 'one to many' })
    const back = await again(await again(labelled))
    expect(back.links[0]).toMatchObject({ label: 'one to many' })
    expect(back.links[0].ends).toBeUndefined()
  })

  it('a table left open does not swallow the next one', () => {
    const p = parse('table: A {\n  id pk\ntable: B {\n  id\n}\nA -- B: one to many\n', 'datamodel', true)
    expect(p.boxes.map(b => [b.label, b.columns?.map(c => c.name)])).toEqual([['A', ['id']], ['B', ['id']]])
    expect(p.links).toHaveLength(1)
    expect(parse('table: A {\n  id pk\ntable: B {\n  id\n}\n', 'datamodel').problems[0].message).toMatch(/closing/)
  })

  it('typed text is not cut when saved', async () => {
    const long = 'x'.repeat(300)
    const doc = await draw(`service: ${long}\n`)
    expect(fromFile(toFile(doc)).boxes[0].label).toBe(doc.boxes[0].label)
  })

  it('a title with quotes and a semicolon', async () => {
    const doc = { ...(await draw('service: A\n')), title: '"Q3" plan;' }
    expect((await again(doc)).title).toBe('"Q3" plan;')
  })

  it('a colour that is not text is dropped', () => {
    const file = JSON.parse(toFile({ ...emptyDoc(), boxes: [{ id: 'b1', kind: 'service', label: 'A', x: 0, y: 0, w: 176, h: 64 }] }))
    file.boxes[0].color = ['#aaaaaa']
    expect(fromFile(JSON.stringify(file)).boxes[0].color).toBeUndefined()
  })
})

describe('drawing and export', () => {
  it('the exported picture is wide enough for the title', async () => {
    const doc = { ...(await draw('service: A\n')), title: 'Order service, production deployment' }
    const f = frame(doc, true)
    expect(f.width).toBeGreaterThanOrEqual(textWidth(doc.title, 18, 700) + 80)
  })

  it('emoji are never split', () => {
    for (const line of wrap('🚀'.repeat(40), 100, 13.5, 600)) expect(() => encodeURIComponent(line)).not.toThrow()
  })

  it('server sizing reads the deployment view while a flowchart is open', async () => {
    const doc = await draw('view: deployment\nregion: EU {\n  service: Orders *3\n  database: DB\n}\nview: flowchart\nterminal: Start\nprocess: Go\nStart -> Go\n')
    expect(doc.sheet).toBeDefined()
    const p = plan(doc)
    expect(p.rows.map(r => r.type)).toEqual(['Service', 'Database'])
    expect(p.skipped).toEqual([])
  })

  it('the sizing sheet keeps emoji', async () => {
    const doc = await draw('view: deployment\nservice: 🚀 Orders\n')
    expect(sizingSheet(plan(doc), 'T')).toContain('🚀')
  })
})
