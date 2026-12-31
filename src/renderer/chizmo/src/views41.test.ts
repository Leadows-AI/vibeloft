import { describe, expect, it } from 'vitest'
import { EXAMPLES, exampleDoc } from './examples'
import { fromFile, toFile } from './files'
import { emptyDoc, type Doc } from './model'
import { activeId, addSheet, allSheets, applyText, duplicateSheet, editSheet, moveSheet, partOf, PARTS, serializeAll, showSheet } from './sheets'

const draw = async (text: string, on: Doc = emptyDoc()) => (await applyText(on, text)).doc
const parts = (doc: Doc) => allSheets(doc).map(s => `${s.name}:${partOf(s)}`)

describe('the 4+1 views', () => {
  it('puts each diagram in a view: architecture by its type, others by choice or by default', async () => {
    const doc = await draw('title: T\nview: logical\nservice: A\nview: execution\nservice: A\nview: datamodel\ntable: X\nview: sequence\nactor: P\nview: flowchart\npart of: scenarios\nterminal: Start\nview: network\nrouter: R\nview: context\nuser: U')
    expect(parts(doc)).toEqual(['Logical:logical', 'Execution:process', 'Data model:logical', 'Sequence:scenarios', 'Flowchart:scenarios', 'Network:physical', 'Context:overview'])
  })

  it('writes "part of" only when it is not the usual view, and reads it back', async () => {
    const text = 'title: T\n\nview: sequence Busy path\npart of: process\nactor: P\n\nview: datamodel\ntable: X\n'
    const doc = await draw(text)
    const out = serializeAll(doc)
    expect(out).toContain('view: sequence Busy path\npart of: process\n')
    expect(out).not.toContain('part of: logical')
    expect(parts(await draw(out))).toEqual(['Busy path:process', 'Data model:logical'])
    // The line is not read as a box.
    expect(allSheets(doc)[0].boxes.map(b => b.label)).toEqual(['P'])
  })

  it('keeps the view through a file, duplicating, switching and undo-style rebuilding', async () => {
    let doc = await draw('title: T\nview: sequence\npart of: process\nactor: P\nview: logical\nservice: A')
    expect(parts(fromFile(toFile(doc)))).toEqual(parts(doc))
    doc = duplicateSheet(doc, allSheets(doc)[0].id)
    expect(parts(doc)).toEqual(['Sequence:process', 'Sequence 2:process', 'Logical:logical'])
    doc = showSheet(doc, allSheets(doc)[2].id)
    doc = showSheet(doc, allSheets(doc)[0].id)
    expect(parts(doc)[1]).toBe('Sequence 2:process')
  })

  it('lets a diagram move to another view, but not an architecture diagram, whose type decides', async () => {
    let doc = await draw('title: T\nview: datamodel\ntable: X\nview: logical\nservice: A')
    const [data, logical] = allSheets(doc)
    doc = editSheet(doc, data.id, { part: 'physical' })
    doc = editSheet(doc, logical.id, { part: 'physical' })
    expect(parts(doc)).toEqual(['Data model:physical', 'Logical:logical'])
    expect(toFile(doc)).not.toMatch(/"part":"logical"/)
  })

  it('adds a diagram straight into a view', () => {
    let doc = addSheet(emptyDoc(), 'logical', false)
    doc = addSheet(doc, 'sequence', false, 'process')
    doc = addSheet(doc, 'deployment', false, 'scenarios')
    expect(parts(doc)).toEqual(['Logical:logical', 'Sequence:process', 'Deployment:physical'])
    expect(activeId(doc)).toBe(allSheets(doc)[2].id)
  })

  it('keeps two sequences in different views apart when text is drawn again', async () => {
    const text = 'title: T\nview: sequence Flow\npart of: process\nactor: P\nview: sequence Flow\nactor: Q\n'
    const doc = await draw(text)
    expect(parts(doc)).toEqual(['Flow:process', 'Flow 2:scenarios'])
    const again = await draw(serializeAll(doc), doc)
    expect(allSheets(again).map(s => s.boxes.map(b => b.label).join())).toEqual(['P', 'Q'])
    // A reply that leaves the line out keeps the view the diagram had.
    const reply = await draw('title: T\nview: sequence Flow\nactor: P2\n', again)
    expect(parts(reply)).toEqual(['Flow:process', 'Flow 2:scenarios'])
  })

  it('opens old projects and text exactly as before', async () => {
    const old = 'title: Old\n\nview: logical\ndirection: right\n\nservice: A\n\nview: deployment\ndirection: down\n\nvm: B\n'
    const doc = await draw(old)
    expect(serializeAll(doc)).toBe(old)
    expect(toFile(doc)).not.toContain('"part"')
  })

  it('has an example with every one of the five views', () => {
    const doc = exampleDoc('One system in 4+1 views')
    expect(EXAMPLES.some(e => e.name === 'One system in 4+1 views')).toBe(true)
    expect(new Set(allSheets(doc).map(partOf))).toEqual(new Set(PARTS.map(p => p.id)))
  })

  it('drops a view it does not know when reading a file', () => {
    const doc = fromFile(JSON.stringify({
      app: 'chizmo', version: 1, category: 'sequence', title: 'T', direction: 'right', boxes: [], links: [], sheet: 'a',
      sheets: [{ id: 'a', name: 'S', type: 'sequence', part: 'nowhere' }, { id: 'b', name: 'D', type: 'datamodel', part: 'physical', parked: { category: 'datamodel', boxes: [], links: [] } }],
    }))
    expect(parts(doc)).toEqual(['S:scenarios', 'D:physical'])
  })

  it('moves a diagram left or right among the diagrams of its own view only', async () => {
    const doc = await draw('title: T\nview: logical A\nservice: A\nview: execution P\nservice: P\nview: datamodel B\ntable: B\nview: logical C\nservice: C')
    const id = (n: string) => allSheets(doc).find(s => s.name === n)!.id
    const names = (d: Doc) => allSheets(d).filter(s => partOf(s) === 'logical').map(s => s.name).join()
    expect(names(doc)).toBe('A,B,C')
    expect(names(moveSheet(doc, id('C'), -1))).toBe('A,C,B')
    expect(names(moveSheet(doc, id('A'), 1))).toBe('B,A,C')
    expect(moveSheet(doc, id('A'), -1)).toBe(doc)
    expect(moveSheet(doc, id('P'), 1)).toBe(doc)
    expect(serializeAll(moveSheet(doc, id('C'), -1))).toMatch(/view: logical C[\s\S]*view: datamodel B/)
  })
})
