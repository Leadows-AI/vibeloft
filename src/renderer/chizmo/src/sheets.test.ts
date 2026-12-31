import { describe, expect, it } from 'vitest'
import { toDrawio } from './drawio'
import { fromFile, readDiagram, toFile } from './files'
import { emptyDoc } from './model'
import { activeId, addSheet, allSheets, applyText, applyTextTo, isEmpty, land, removeSheet, serializeAll, showSheet } from './sheets'

const draw = async (text: string, on = emptyDoc()) => (await applyText(on, text)).doc
const names = (doc: ReturnType<typeof emptyDoc>) => allSheets(doc).map(s => `${s.name}:${s.boxes.map(b => b.label).join(',')}`)

describe('views', () => {
  it('leaves a one-view project as it was before views', async () => {
    const doc = await draw('service: A')
    expect(doc.sheets).toBeUndefined()
    expect(toFile(doc)).not.toContain('sheet')
    expect(fromFile(toFile(doc)).boxes).toHaveLength(1)
  })

  it('adds, switches and deletes views without losing any drawing', async () => {
    let doc = await draw('service: A')
    doc = addSheet(doc, 'deployment', false)
    expect(names(doc)).toEqual(['Main view:A', 'Deployment:'])
    expect(isEmpty(doc)).toBe(false)
    const first = allSheets(doc)[0].id
    expect(names(showSheet(doc, first))).toEqual(names(doc))
    expect(showSheet(doc, first).boxes).toHaveLength(1)
    expect(names(fromFile(toFile(doc)))).toEqual(names(doc))
    expect(activeId(fromFile(toFile(doc)))).toBe(activeId(doc))
    expect(removeSheet(doc, activeId(doc)).sheets).toBeUndefined()
  })

  it('shows the view that undo or redo changed', async () => {
    const one = addSheet(await draw('service: A'), 'deployment', false)
    const edited = await draw('vm: V', one)
    const elsewhere = showSheet(edited, allSheets(edited)[0].id)
    const undone = land(elsewhere, one)
    expect(undone.boxes).toHaveLength(0)
    expect(activeId(undone)).toBe(activeId(one))
    expect(land(undone, elsewhere).boxes.map(b => b.label)).toEqual(['V'])
  })

  it('draws typed text into the view it was typed in, not the one on screen', async () => {
    const doc = await draw('view: logical\nservice: A\n\nview: deployment\nvm: V\n')
    const [logical, deployment] = allSheets(doc)
    const onDeployment = showSheet(doc, deployment.id)
    const made = await applyTextTo(onDeployment, logical.id, 'service: A\nservice: B')
    expect(names(made.doc)).toEqual(['Logical:A,B', 'Deployment:V'])
    expect(activeId(made.doc)).toBe(deployment.id)
    expect((await applyTextTo(onDeployment, 'gone', 'service: X')).doc).toBe(onDeployment)
  })

  it('reads views from text, updates those named and leaves the others', async () => {
    const doc = await draw('title: T\n\nview: logical\nservice: A\n\nview: deployment\nvm: V *3\n')
    expect(names(doc)).toEqual(['Logical:A', 'Deployment:V'])
    expect(doc.title).toBe('T')
    const again = await draw(serializeAll(doc), doc)
    expect(names(again)).toEqual(names(doc))
    const one = await draw('view: deployment\nvm: V *3\nvm: W', doc)
    expect(names(one)).toEqual(['Logical:A', 'Deployment:V,W'])
    // A reply without a "view:" line changes only the view on screen.
    expect(names(await draw('service: B', doc))).toEqual(['Logical:B', 'Deployment:V'])
    expect((await readDiagram(serializeAll(doc), 'x.txt')).doc.sheets).toHaveLength(2)
    expect(toDrawio(doc).match(/<diagram /g)).toHaveLength(2)
  })
})
