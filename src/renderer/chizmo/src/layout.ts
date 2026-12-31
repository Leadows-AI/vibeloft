/** Arranges the diagram with elkjs, which is loaded only when it is first needed. */
import type { ElkNode } from 'elkjs/lib/elk-api'
import { GROUP_HEAD, GROUP_PAD, isGroup, textWidth } from './geometry'
import type { Box, Doc } from './model'
import { seqLayout, SEQUENCE } from './sequence'

let engine: Promise<{ layout(graph: ElkNode): Promise<ElkNode> }> | undefined

const SPACING = {
  // A labelled arrow gets extra room for its label on top of this.
  'elk.layered.spacing.nodeNodeBetweenLayers': '44',
  'elk.layered.spacing.edgeNodeBetweenLayers': '24',
  'elk.spacing.nodeNode': '40',
  'elk.spacing.edgeNode': '24',
}

const load = () => (engine ??= import('elkjs/lib/elk.bundled.js').then(m => new m.default()))

export async function layout(doc: Doc): Promise<Doc> {
  if (!doc.boxes.length) return doc
  if (doc.category === SEQUENCE) return seqLayout(doc)
  const elk = await load()
  const ids = new Set(doc.boxes.map(b => b.id))

  const node = (b: Box): ElkNode => {
    if (!isGroup(doc, b)) return { id: b.id, width: b.w, height: b.h }
    const children = doc.boxes.filter(c => c.parent === b.id).map(node)
    const minW = Math.max(200, textWidth(b.label, 13, 600) + 64)
    return children.length
      ? {
          id: b.id, children,
          layoutOptions: {
            // Spacing is not passed down into groups, so each one asks for it.
            ...SPACING,
            'elk.padding': `[top=${GROUP_HEAD + 14},left=${GROUP_PAD},bottom=${GROUP_PAD},right=${GROUP_PAD}]`,
            'elk.nodeSize.constraints': 'MINIMUM_SIZE', 'elk.nodeSize.minimum': `(${minW}, 100)`,
          },
        }
      : { id: b.id, width: 240, height: 140 }
  }

  const result = await elk.layout({
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': doc.direction === 'right' ? 'RIGHT' : 'DOWN',
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      ...SPACING,
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      'elk.json.edgeCoords': 'ROOT',
    },
    children: doc.boxes.filter(b => !b.parent || !ids.has(b.parent)).map(node),
    // Labels are given to the layout so that it leaves room for them.
    edges: doc.links.map(l => ({
      id: l.id, sources: [l.from], targets: [l.to],
      labels: l.label ? [{ text: l.label, width: textWidth(l.label, 12) + 12, height: 18 }] : [],
    })),
  })

  const at = new Map<string, { x: number; y: number; w: number; h: number }>()
  const walk = (n: ElkNode, x: number, y: number) => {
    for (const c of n.children ?? []) {
      at.set(c.id, { x: Math.round(x + c.x!), y: Math.round(y + c.y!), w: Math.ceil(c.width!), h: Math.ceil(c.height!) })
      walk(c, x + c.x!, y + c.y!)
    }
  }
  walk(result, 0, 0)
  return { ...doc, boxes: doc.boxes.map(b => ({ ...b, ...at.get(b.id) })) }
}
