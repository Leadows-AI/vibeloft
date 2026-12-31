import { describe, expect, it } from 'vitest'
import { toDrawio } from './drawio'
import { BAR_W, routes, seqRows } from './geometry'
import { emptyDoc, type Doc } from './model'
import { applyText } from './sheets'

const draw = async (text: string) => (await applyText(emptyDoc(), `view: sequence\nparticipant: A\nparticipant: B\nparticipant: C\n${text}`)).doc
const id = (doc: Doc, label: string) => doc.boxes.find(b => b.label === label)!.id
/** Each bar as who:first message row-last message row:depth, in rows of the messages. */
const bars = (doc: Doc) => {
  const { ys, bars } = seqRows(doc)
  const row = (y: number) => { const k = ys.findIndex(v => Math.abs(v - y) < 0.5); return k >= 0 ? String(k) : `~${Math.round(y)}` }
  return bars.map(b => `${doc.boxes.find(x => x.id === b.who)!.label}:${row(b.y)}-${row(b.y + b.h)}:${b.depth}`)
}

describe('activation bars', () => {
  it('starts a bar with a call and ends it with the reply', async () => {
    const doc = await draw('A -> B: ask\nB --> A: answer')
    expect(bars(doc)).toEqual(['B:0-1:0'])
    const [bar] = seqRows(doc).bars
    const r = routes(doc)
    // The call reaches the left edge of the bar; the reply leaves from it.
    expect(r.get(doc.links[0].id)!.end.x).toBe(bar.x)
    expect(r.get(doc.links[1].id)!.start.x).toBe(bar.x)
    // A has no bar, so its arrows meet its lifeline.
    const a = doc.boxes.find(b => b.label === 'A')!
    expect(r.get(doc.links[0].id)!.start.x).toBe(a.x + a.w / 2)
  })

  it('nests calls, and a reply ends only the bar of the one it answers', async () => {
    const doc = await draw('A -> B: one\nB -> C: two\nC --> B: two done\nB --> A: one done')
    expect(bars(doc)).toEqual(['B:0-3:0', 'C:1-2:0'])
  })

  it('stacks a short bar for a call to itself, and the loop comes back to it', async () => {
    const doc = await draw('A -> B: go\nB -> B: think\nB --> A: done')
    const out = bars(doc)
    expect(out[0]).toBe('B:0-2:0')
    expect(out[1]).toMatch(/^B:~\d+-~\d+:1$/)
    const inner = seqRows(doc).bars[1]
    const loop = routes(doc).get(doc.links[1].id)!
    expect(loop.end.x).toBe(inner.x + BAR_W)
    expect(loop.end.y).toBe(inner.y)
  })

  it('ends a bar with no reply after the last message of its participant', async () => {
    const doc = await draw('A -> B: start\nB -> C: tell\nA -> C: other')
    const { ys, bars: all } = seqRows(doc)
    const b = all.find(x => x.who === id(doc, 'B'))!
    expect(b.y).toBe(ys[0])
    expect(b.y + b.h).toBeGreaterThan(ys[1])
    expect(b.y + b.h).toBeLessThan(ys[2])
  })

  it('ends an unanswered call when the same caller calls again', async () => {
    const doc = await draw('A -> B: start\nB -> C: save\nB -> A: note\nB -> C: update\nC --> B: ok')
    const { ys, bars: all } = seqRows(doc)
    const c = all.filter(x => x.who === id(doc, 'C'))
    expect(c).toHaveLength(2)
    expect(c[0].y + c[0].h).toBeLessThan(ys[2])
    expect(c[1].depth).toBe(0)
    expect(c[1].y + c[1].h).toBe(ys[4])
  })

  it('gives no bar to an asynchronous message that answers nothing', async () => {
    expect(bars(await draw('A --> B: event'))).toEqual([])
  })

  it('opens the bar again in an else branch', async () => {
    const doc = await draw('A -> B: pay\nalt ok\n  B --> A: done\nelse failed\n  B --> A: error\nend')
    const { frames } = seqRows(doc)
    const split = frames[0].splits[0].y
    const out = seqRows(doc).bars
    expect(out).toHaveLength(2)
    expect(out[1].y).toBe(split)
    expect(bars(doc)[1]).toMatch(/-2:0$/)
  })

  it('meets the right edge of a bar when the arrow comes from the right', async () => {
    const doc = await draw('C -> A: ask\nA --> C: answer')
    const [bar] = seqRows(doc).bars
    expect(routes(doc).get(doc.links[0].id)!.end.x).toBe(bar.x + BAR_W)
  })

  it('exports the bars to draw.io', async () => {
    const doc = await draw('A -> B: ask\nB --> A: answer')
    expect(toDrawio(doc)).toContain('id="bar0"')
  })
})
