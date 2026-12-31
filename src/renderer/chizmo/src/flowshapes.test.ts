import { describe, expect, it } from 'vitest'
import { categoryOf, findKind, kindOf } from './categories'
import { toDrawio } from './drawio'
import { fromFile, toFile } from './files'
import { routes, sizeFor } from './geometry'
import { instructions } from './guide'
import { emptyDoc } from './model'
import { outline } from './render'
import { applyText, serializeAll } from './sheets'

const chart = `title: Monthly invoices
view: flowchart
terminal: Start
loop: For each customer
manual: Enter extra charges
documents: Invoices
delay: Wait 7 days
offpage: Reminders
Start -> For each customer
For each customer -> Enter extra charges
Enter extra charges -> Invoices
Invoices -> Wait 7 days
Wait 7 days -> Reminders
`

const NEW = [['loop', 'hexagon'], ['manual', 'manual'], ['documents', 'docs'], ['delay', 'delay'], ['offpage', 'offpage']] as const

describe('more flowchart shapes', () => {
  const flow = categoryOf('flowchart')

  it('has loop, manual input, documents, delay and off-page connector', () => {
    for (const [kind, shape] of NEW) expect(kindOf(flow, kind)).toMatchObject({ kind, shape })
  })

  it('knows them by their other names', () => {
    expect(findKind(flow, 'wait')?.kind).toBe('delay')
    expect(findKind(flow, 'repeat')?.kind).toBe('loop')
    expect(findKind(flow, 'continue')?.kind).toBe('offpage')
    expect(findKind(flow, 'manualinput')?.kind).toBe('manual')
    expect(findKind(flow, 'reports')?.kind).toBe('documents')
  })

  it('reads and writes them as text, and keeps them in a file', async () => {
    const doc = (await applyText(emptyDoc(), chart)).doc
    expect(doc.boxes.map(b => b.kind)).toEqual(['terminal', 'loop', 'manual', 'documents', 'delay', 'offpage'])
    for (const [kind] of NEW) expect(serializeAll(doc)).toMatch(new RegExp(`^${kind}: `, 'm'))
    expect(fromFile(toFile(doc)).boxes.map(b => b.kind)).toEqual(doc.boxes.map(b => b.kind))
  })

  it('draws each as a closed outline inside its box', () => {
    for (const [, shape] of NEW) {
      const d = outline(shape, 10, 20, 180, 70)
      expect(d).toMatch(/Z$/)
      const xs = [...d.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map(m => [+m[1], +m[2]])
      for (const [x, y] of xs) { expect(x).toBeGreaterThanOrEqual(10); expect(x).toBeLessThanOrEqual(190); expect(y).toBeGreaterThanOrEqual(20); expect(y).toBeLessThanOrEqual(90) }
    }
  })

  it('makes room for the folded and stacked shapes', () => {
    expect(sizeFor('Invoices', undefined, false, 'docs').h).toBeGreaterThan(sizeFor('Invoices', undefined, false, 'rect').h)
    expect(sizeFor('Reminders', undefined, false, 'offpage').h).toBeGreaterThan(sizeFor('Reminders', undefined, false, 'rect').h)
  })

  it('brings an arrow down onto the sloping top of a manual input', async () => {
    const doc = (await applyText(emptyDoc(), chart)).doc
    const manual = doc.boxes.find(b => b.kind === 'manual')!
    const into = doc.links.find(l => l.to === manual.id)!
    const end = routes(doc).get(into.id)!.end
    expect(end.y).toBeGreaterThan(manual.y)
    expect(end.y).toBeLessThanOrEqual(manual.y + 12)
  })

  it('exports them to draw.io with matching shapes', async () => {
    const xml = toDrawio((await applyText(emptyDoc(), chart)).doc)
    for (const style of ['shape=hexagon', 'shape=manualInput', 'shape=mxgraph.flowchart.multi-document', 'shape=delay', 'shape=offPageConnector']) expect(xml).toContain(style)
  })

  it('tells AI assistants about them', () => {
    const guide = instructions()
    for (const [kind] of NEW) expect(guide).toMatch(new RegExp(`\\b${kind}\\b`))
  })
})
