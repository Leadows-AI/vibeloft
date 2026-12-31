import { describe, expect, it } from 'vitest'
import { EXAMPLES, exampleDoc } from './examples'
import { applyText, serializeAll } from './sheets'
import { emptyDoc, type Doc } from './model'
import { onScreen, story } from './story'

const build = async (text: string) => (await applyText(emptyDoc(), text)).doc
const captions = (doc: Doc) => story(doc).filter(s => s.kind === 'flow').map(s => s.caption)

describe('examples', () => {
  it('has a laid-out copy of each that matches its text (run scripts/layout-examples.mjs after a change)', async () => {
    for (const e of EXAMPLES) expect(serializeAll(exampleDoc(e.name)), e.name).toBe(serializeAll(await build(e.text)))
  })
})

describe('story', () => {
  it('tells every arrow of every example once, with its start already on screen', async () => {
    for (const example of EXAMPLES) {
      const doc = await build(example.text)
      const steps = story(doc)
      expect(steps.flatMap(s => s.links).sort(), example.name).toEqual(doc.links.map(l => l.id).sort())
      steps.forEach((s, i) => {
        const seen = onScreen(doc, steps, i)
        for (const id of s.links) {
          const link = doc.links.find(l => l.id === id)!
          expect(seen.has(link.from) && seen.has(link.to), example.name).toBe(true)
        }
      })
      expect(onScreen(doc, steps, steps.length - 2).size, example.name).toBe(doc.boxes.length)
    }
  })

  it('starts where the flow starts', async () => {
    const first: Record<string, string> = {}
    for (const e of EXAMPLES) first[e.name] = captions(await build(e.text))[0]
    expect(first['Data platform']).toContain('Sensors')
    expect(first['Secure delivery to production']).toContain('Developer')
    expect(first['Messaging with Kafka and RabbitMQ']).toContain('Order API')
  })

  it('follows numbered labels, but only when they count from 1', async () => {
    const doc = await build('service: A\nservice: B\nservice: C\nA -> B: 2 then\nC -> A: 1 first')
    expect(captions(doc)).toEqual(['C → A: 1 first', 'A → B: 2 then'])
    expect(captions(await build('service: A\nservice: B\nservice: C\nA -> B: go\nB -> C: 3 replicas'))).toEqual(['A → B: go', 'B → C: 3 replicas'])
  })

  it('manages a loop, a group at the end of an arrow, and a box on its own', async () => {
    expect(captions(await build('service: A\nservice: B\nA -> B: ask\nB -> A: answer'))).toEqual(['A → B: ask', 'B → A: answer'])
    const doc = await build('user: U\nnetwork: N {\n service: S\n}\nnote: Read me\nU -> N')
    const steps = story(doc)
    expect(steps.map(s => s.kind)).toEqual(['intro', 'flow', 'rest', 'end'])
    expect(steps[2].caption).toBe('S and Read me')
  })

  it('plays plain arrows from one box together', async () => {
    expect(captions(await build('queue: Q\nservice: A\nservice: B\nQ -> A\nQ -> B'))).toEqual(['Q → A and B'])
  })
})
