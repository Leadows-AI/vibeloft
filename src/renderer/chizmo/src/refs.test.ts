import { describe, expect, it } from 'vitest'
import { toDrawio } from './drawio'
import { fromFile, toFile } from './files'
import { routes, seqRows, shownLabel } from './geometry'
import type { Doc } from './model'
import { emptyDoc } from './model'
import { allSheets, applyText, serializeAll, showSheet } from './sheets'
import { parse } from './text'

const draw = async (text: string, on: Doc = emptyDoc()) => (await applyText(on, text)).doc

const checkout = `title: Shop
view: sequence Checkout
autonumber
actor: Customer
web: Shop
participant: Orders
ref over Customer, Shop: Sign in
Customer -> Shop: place order
Shop -> Orders: save
Orders --> Shop: saved
`

describe('ref frames in sequence diagrams', () => {
  it('reads "ref over A, B: Name" as a ref box over those lifelines, not as a message', async () => {
    const doc = await draw(checkout)
    const ref = doc.links[0]
    expect(ref).toMatchObject({ ref: true, label: 'Sign in', arrows: 'none' })
    expect([ref.from, ref.to].map(id => doc.boxes.find(b => b.id === id)!.label)).toEqual(['Customer', 'Shop'])
    expect(doc.boxes).toHaveLength(3)
  })

  it('writes it back the same, and keeps it through a file', async () => {
    const doc = await draw(checkout)
    expect(serializeAll(doc)).toContain('autonumber\n')
    expect(serializeAll(doc)).toContain('ref over Customer, Shop: Sign in\nCustomer -> Shop: place order')
    expect(serializeAll(await draw(serializeAll(doc)))).toBe(serializeAll(doc))
    const back = fromFile(toFile(doc))
    expect(back.links[0].ref).toBe(true)
    expect(back.numbered).toBe(true)
  })

  it('takes one lifeline too', async () => {
    const doc = await draw('title: T\nview: sequence\nactor: A\nparticipant: B\nref over B: Retry\nA -> B: go\n')
    expect(doc.links[0].from).toBe(doc.links[0].to)
    expect(serializeAll(doc)).toContain('ref over B: Retry')
  })

  it('draws a box wider than the lifelines it covers, and makes no busy bar', async () => {
    const doc = await draw(checkout)
    const box = routes(doc).get(doc.links[0].id)!
    const [a, b] = doc.boxes.slice(0, 2).map(x => x.x + x.w / 2)
    expect(box.points[0].x).toBeLessThan(a)
    expect(box.points[1].x).toBeGreaterThan(b)
    // The first busy bar starts with the call after the ref, not at the ref.
    const rows = seqRows(doc)
    expect(Math.min(...rows.bars.map(x => x.y))).toBeGreaterThanOrEqual(rows.ys[1] - 1)
  })

  it('goes to draw.io as a frame', async () => {
    expect(toDrawio(await draw(checkout))).toContain('shape=umlFrame')
  })

  it('says what is missing', () => {
    expect(parse('actor: A\nref over : X', 'sequence').problems).toHaveLength(1)
    expect(parse('actor: A\nref over A', 'sequence').problems).toHaveLength(1)
  })

  it('means nothing special in other kinds of diagram', () => {
    expect(parse('ref over A, B: X').links).toEqual([])
  })
})

describe('numbered messages', () => {
  it('numbers the messages 1, 2, 3, leaving out ref boxes', async () => {
    const doc = await draw(checkout)
    const paths = routes(doc)
    expect(doc.links.map(l => shownLabel(l, paths.get(l.id)))).toEqual(['Sign in', '1. place order', '2. save', '3. saved'])
  })

  it('shows plain labels without "autonumber", and drops it when the line goes', async () => {
    const doc = await draw(checkout.replace('autonumber\n', ''))
    const paths = routes(doc)
    expect(shownLabel(doc.links[1], paths.get(doc.links[1].id))).toBe('place order')
    expect(serializeAll(doc)).not.toContain('autonumber')
    const on = await draw(checkout)
    expect((await draw(checkout.replace('autonumber\n', ''), on)).numbered).toBeUndefined()
  })

  it('belongs to its own diagram in a project', async () => {
    let doc = await draw(checkout + 'view: sequence Refund\nactor: Customer\nparticipant: Orders\nCustomer -> Orders: refund\n')
    expect(allSheets(doc).map(s => !!s.numbered)).toEqual([true, false])
    doc = showSheet(doc, allSheets(doc)[1].id)
    expect(doc.numbered).toBeFalsy()
    doc = showSheet(doc, allSheets(doc)[0].id)
    expect(doc.numbered).toBe(true)
    expect(serializeAll(doc).match(/autonumber/g)).toHaveLength(1)
  })
})
