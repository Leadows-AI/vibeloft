/** The diagram as a draw.io (diagrams.net) file, with boxes, groups and arrows that stay editable there. */
import { categoryOf, kindOf } from './categories'
import { bounds, depthOf, frameText, isGroup, routes, seqRows, shownLabel } from './geometry'
import { ICONS } from './icons'
import { allSheets, only } from './sheets'
import type { Box, Doc } from './model'

const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;')
/** Labels are HTML to draw.io, so they are escaped once as HTML and again as XML. */
const html = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** draw.io separates styles with ";", so the picture is given without the ";base64" mark. */
const icon = (path: string, color: string) =>
  `data:image/svg+xml,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`)}`

const ER = { one: 'ERmandOne', many: 'ERoneToMany', zeroone: 'ERzeroToOne', zeromany: 'ERzeroToMany' }

const pale = (hex: string) => '#' + [1, 3, 5].map(i => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * 0.06).toString(16).padStart(2, '0')).join('')

/** Each view becomes a page. */
export function toDrawio(doc: Doc): string {
  const pages = allSheets(doc).map((s, i) => page(only(doc, s), i ? `chizmo${i + 1}` : 'chizmo', doc.sheets ? s.name : doc.title.slice(0, 80)))
  return `<?xml version="1.0" encoding="UTF-8"?>\n<mxfile host="Chizmo">\n${pages.join('\n')}\n</mxfile>\n`
}

function page(doc: Doc, id: string, name: string): string {
  const category = categoryOf(doc.category)
  const byId = new Map(doc.boxes.map(b => [b.id, b]))
  const cells: string[] = []
  const rect = (x: number, y: number, w: number, h: number) => `<mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry"/>`

  const vertex = (b: Box) => {
    const kind = kindOf(category, b.kind)
    const color = b.color ?? kind.color
    const group = isGroup(doc, b)
    const parent = b.parent ? byId.get(b.parent) : undefined
    let value = `<b>${html(b.label)}</b>`
    if (b.count) value += ` ×${b.count}`
    if (b.tech) value += `<br><font color="#5b6578" style="font-size: 11px">${html(b.tech)}</font>`
    const picture = `shape=label;image=${icon(ICONS[kind.icon], color)};imageAlign=left;`
    const outline: Record<string, string> = { pill: 'rounded=1;arcSize=50;', rect: 'rounded=1;arcSize=8;', diamond: 'rhombus;', slant: 'shape=parallelogram;perimeter=parallelogramPerimeter;size=0.09;', doc: 'shape=document;size=0.15;', sub: 'shape=process;size=0.07;', cylinder: 'shape=cylinder3;size=9;', circle: 'ellipse;', oval: 'ellipse;', hexagon: 'shape=hexagon;perimeter=hexagonPerimeter2;size=0.12;', manual: 'shape=manualInput;size=12;', offpage: 'shape=offPageConnector;size=0.2;', delay: 'shape=delay;', docs: 'shape=mxgraph.flowchart.multi-document;' }
    if (kind.table) {
      const rows = (b.columns ?? []).map(c => `${c.pk ? '<u><b>' : ''}${html(c.name)}${c.pk ? '</b></u>' : ''}${c.type ? ` <font color="#5b6578">${html(c.type)}</font>` : ''}${c.pk ? ' <font color="#ca8a04">PK</font>' : ''}${c.fk ? ' <font color="#2563eb">FK</font>' : ''}`)
      value = `<b>${html(b.label)}</b><hr size="1">${rows.join('<br>')}`
    }
    const style = kind.table
      ? `rounded=1;arcSize=4;whiteSpace=wrap;html=1;align=left;verticalAlign=top;spacing=8;fillColor=#ffffff;strokeColor=${color};fontColor=#172033;`
      : kind.shape && !group
      ? `${outline[kind.shape]}whiteSpace=wrap;html=1;align=center;verticalAlign=middle;fillColor=${pale(color)};strokeColor=${color};fontColor=#172033;`
      : group
      ? `${picture}imageVerticalAlign=top;imageWidth=18;imageHeight=18;spacing=8;spacingLeft=30;align=left;verticalAlign=top;rounded=1;arcSize=6;dashed=1;fillColor=${pale(color)};strokeColor=${color};container=1;collapsible=0;html=1;`
      : `${picture}imageVerticalAlign=middle;imageWidth=24;imageHeight=24;spacing=10;spacingLeft=44;align=left;verticalAlign=middle;rounded=1;arcSize=16;whiteSpace=wrap;html=1;fillColor=${b.kind === 'note' ? '#fef9c3' : '#ffffff'};strokeColor=${color};fontColor=#172033;${b.count ? 'shadow=1;' : ''}`
    cells.push(`<mxCell id="${xml(b.id)}" value="${xml(value)}" style="${style}" vertex="1" parent="${parent ? xml(parent.id) : '1'}">${rect(b.x - (parent?.x ?? 0), b.y - (parent?.y ?? 0), b.w, b.h)}</mxCell>`)
  }

  const area = bounds(doc)
  cells.push(`<mxCell id="title" value="${xml(html(doc.title))}" style="text;html=1;align=left;fontSize=18;fontStyle=1;" vertex="1" parent="1">${rect(area.x, area.y - 44, Math.max(320, area.w), 30)}</mxCell>`)
  // A group must come before what is inside it.
  ;[...doc.boxes].sort((a, b) => depthOf(doc, a) - depthOf(doc, b)).forEach(vertex)

  const paths = routes(doc)
  if (doc.category === 'sequence') {
    const { end, frames, bars, notes } = seqRows(doc)
    notes.forEach((n, k) => cells.push(`<mxCell id="note${k}" value="${xml(html(n.lines.join(' ')))}" style="shape=note;whiteSpace=wrap;html=1;size=10;align=left;spacingLeft=6;fontSize=12;fillColor=#fef9c3;strokeColor=#ca8a04;fontColor=#172033;" vertex="1" parent="1">${rect(n.x, n.y, n.w, n.h)}</mxCell>`))
    frames.forEach((f, n) => {
      cells.push(`<mxCell id="frame${n}" value="${xml(html(f.frame.kind))}" style="shape=umlFrame;whiteSpace=wrap;html=1;width=${Math.round(f.tag)};height=20;boundedLbl=1;verticalAlign=top;align=left;spacingLeft=6;fontStyle=1;fontSize=11;fillColor=none;strokeColor=#64708a;fontColor=#172033;" vertex="1" parent="1">${rect(f.x, f.y, f.w, f.h)}</mxCell>`)
      if (f.frame.label) cells.push(`<mxCell id="frame${n}-if" value="${xml(html(frameText(f.frame)))}" style="text;html=1;align=left;verticalAlign=middle;fontSize=12;fontColor=#172033;" vertex="1" parent="1">${rect(f.x + f.tag + 6, f.y, Math.max(40, f.w - f.tag - 12), 20)}</mxCell>`)
      f.splits.forEach((s, m) => {
        cells.push(`<mxCell id="frame${n}-else${m}" style="endArrow=none;dashed=1;html=1;strokeColor=#64708a;" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="${f.x}" y="${s.y}" as="sourcePoint"/><mxPoint x="${f.x + f.w}" y="${s.y}" as="targetPoint"/></mxGeometry></mxCell>`)
        if (s.label) cells.push(`<mxCell id="frame${n}-else${m}-if" value="${xml(html(`[${s.label}]`))}" style="text;html=1;align=left;verticalAlign=middle;fontSize=12;fontColor=#172033;" vertex="1" parent="1">${rect(f.x + 6, s.y + 2, Math.max(40, f.w - 12), 20)}</mxCell>`)
      })
    })
    for (const b of doc.boxes) cells.push(`<mxCell id="${xml(b.id)}-life" style="endArrow=none;dashed=1;html=1;strokeColor=#64708a;" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="${b.x + b.w / 2}" y="${b.y + b.h}" as="sourcePoint"/><mxPoint x="${b.x + b.w / 2}" y="${end}" as="targetPoint"/></mxGeometry></mxCell>`)
    bars.forEach((bar, n) => cells.push(`<mxCell id="bar${n}" value="" style="rounded=0;html=1;fillColor=#ffffff;strokeColor=#64708a;" vertex="1" parent="1">${rect(bar.x, bar.y, 10, bar.h)}</mxCell>`))
    for (const l of doc.links) {
      const route = paths.get(l.id)
      if (!route) continue
      if (l.ref) {
        const [tl, , br] = route.points
        cells.push(`<mxCell id="${xml(l.id)}" value="${xml(html(l.label))}" style="shape=umlFrame;whiteSpace=wrap;html=1;width=34;height=18;boundedLbl=1;fontStyle=1;fontSize=13;fillColor=#ffffff;strokeColor=#64708a;fontColor=#172033;" vertex="1" parent="1">${rect(tl.x, tl.y, br.x - tl.x, br.y - tl.y)}</mxCell>`)
        continue
      }
      const via = route.points.slice(1, -1).map(p => `<mxPoint x="${p.x}" y="${p.y}"/>`).join('')
      cells.push(`<mxCell id="${xml(l.id)}" value="${xml(html(shownLabel(l, route)))}" style="html=1;rounded=0;strokeColor=#64708a;fontColor=#172033;fontSize=12;labelBackgroundColor=#ffffff;verticalAlign=bottom;dashed=${l.style === 'dashed' ? 1 : 0};endArrow=${l.style === 'dashed' ? 'open' : 'block'};endFill=1;" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="${route.start.x}" y="${route.start.y}" as="sourcePoint"/><mxPoint x="${route.end.x}" y="${route.end.y}" as="targetPoint"/>${via ? `<Array as="points">${via}</Array>` : ''}</mxGeometry></mxCell>`)
    }
  }
  for (const l of doc.category === 'sequence' ? [] : doc.links) {
    const route = paths.get(l.id)
    const a = byId.get(l.from)
    const b = byId.get(l.to)
    if (!route || !a || !b) continue
    const part = (v: number) => Math.round(v * 1000) / 1000
    const style = `edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;strokeColor=#64708a;fontColor=#5b6578;fontSize=12;labelBackgroundColor=#ffffff;`
      + `exitX=${part((route.start.x - a.x) / a.w)};exitY=${part((route.start.y - a.y) / a.h)};exitDx=0;exitDy=0;`
      + `entryX=${part((route.end.x - b.x) / b.w)};entryY=${part((route.end.y - b.y) / b.h)};entryDx=0;entryDy=0;`
      + `dashed=${l.style === 'dashed' ? 1 : 0};`
      + (l.ends ? `endArrow=${ER[l.ends.to]};startArrow=${ER[l.ends.from]};endFill=0;startFill=0;` : `endArrow=${l.arrows === 'none' ? 'none' : 'block'};startArrow=${l.arrows === 'both' ? 'block' : 'none'};endFill=1;startFill=1;`)
    const via = route.points.slice(1, -1).map(p => `<mxPoint x="${p.x}" y="${p.y}"/>`).join('')
    cells.push(`<mxCell id="${xml(l.id)}" value="${xml(html(l.label))}" style="${style}" edge="1" parent="1" source="${xml(l.from)}" target="${xml(l.to)}"><mxGeometry relative="1" as="geometry">${via ? `<Array as="points">${via}</Array>` : ''}</mxGeometry></mxCell>`)
  }

  return `  <diagram id="${id}" name="${xml(name)}">
    <mxGraphModel grid="1" gridSize="8" page="0" math="0">
      <root>
        <mxCell id="0"/>
        <mxCell id="1" parent="0"/>
        ${cells.join('\n        ')}
      </root>
    </mxGraphModel>
  </diagram>`
}
