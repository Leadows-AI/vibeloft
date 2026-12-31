/** The whole diagram as one SVG: for exported files and for the pictures on the home page. */
import { bounds, depthOf, FONT, isGroup, labelSize, routes, shownLabel, textWidth } from '../geometry'
import type { Doc } from '../model'
import { BoxShape, Frames, Lifelines, Stack, LinkLabel, LinkLine, Markers, type Theme } from '../render'

export const PAD = 40

export function frame(doc: Doc, titled: boolean) {
  const box = bounds(doc)
  let [x1, y1, x2, y2] = [box.x, box.y, box.x + box.w, box.y + box.h]
  const paths = routes(doc)
  for (const l of doc.links) {
    const r = paths.get(l.id)
    if (!r) continue
    for (const p of r.points) { x1 = Math.min(x1, p.x); x2 = Math.max(x2, p.x); y1 = Math.min(y1, p.y); y2 = Math.max(y2, p.y) }
    if (shownLabel(l, r) && !l.ref) {
      const s = labelSize(shownLabel(l, r))
      x1 = Math.min(x1, r.mid.x - s.w / 2); x2 = Math.max(x2, r.mid.x + s.w / 2)
      y1 = Math.min(y1, r.mid.y - s.h / 2); y2 = Math.max(y2, r.mid.y + s.h / 2)
    }
  }
  if (titled && doc.title) x2 = Math.max(x2, x1 + textWidth(doc.title, 18, 700))
  const b = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }
  const head = titled ? 30 : 0
  return { b, head, width: Math.ceil(b.w + PAD * 2), height: Math.ceil(b.h + PAD * 2 + head) }
}

export function Drawing({ doc, theme, titled, thumbnail, lit }: { doc: Doc; theme: Theme; titled?: boolean; thumbnail?: boolean; lit?: { boxes: string[]; links: string[] } }) {
  const { b, head, width, height } = frame(doc, !!titled)
  const paths = routes(doc)
  const groups = doc.boxes.filter(x => isGroup(doc, x)).sort((p, q) => depthOf(doc, p) - depthOf(doc, q))
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={`${b.x - PAD} ${b.y - PAD - head} ${width} ${height}`}
      {...(thumbnail ? { width: '100%', height: '100%', 'aria-hidden': true } : { width, height })}>
      <defs><Markers theme={theme} /></defs>
      <rect x={b.x - PAD} y={b.y - PAD - head} width={width} height={height} fill={theme.bg} />
      {titled && <text x={b.x} y={b.y - 30} fontFamily={FONT} fontSize={18} fontWeight={700} fill={theme.ink}>{doc.title}</text>}
      {groups.map(g => <BoxShape key={g.id} doc={doc} box={g} theme={theme} />)}
      {doc.boxes.filter(x => lit?.boxes.includes(x.id)).map(x => (
        <rect key={x.id} x={x.x - 6} y={x.y - 6} width={x.w + 12} height={x.h + 12} rx={17} fill="none" stroke={theme.accent} strokeWidth={9} strokeOpacity={0.35} />
      ))}
      <Lifelines doc={doc} theme={theme} />
      <Frames doc={doc} theme={theme} />
      {doc.boxes.map(x => <Stack key={x.id} doc={doc} box={x} theme={theme} />)}
      {doc.links.map(l => paths.has(l.id) && <LinkLine key={l.id} link={l} route={paths.get(l.id)!} theme={theme} selected={lit?.links.includes(l.id)} />)}
      {doc.boxes.filter(x => !isGroup(doc, x)).map(x => <BoxShape key={x.id} doc={doc} box={x} theme={theme} />)}
      {doc.links.map(l => paths.has(l.id) && <LinkLabel key={l.id} link={l} route={paths.get(l.id)!} theme={theme} />)}
    </svg>
  )
}
