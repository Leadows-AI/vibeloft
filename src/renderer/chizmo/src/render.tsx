/**
 * Draws boxes, groups and arrows as plain SVG with every colour written on the element,
 * so the canvas and an exported file are the same drawing.
 */
import { categoryOf, kindOf, type Shape } from './categories'
import { BAR_W, clip, FONT, shownLabel, frameText, isGroup, isTable, labelSize, seqRows, textWidth, shapeOf, TABLE_HEAD, TABLE_ROW, textRoom, wrap, type Route } from './geometry'
import { ICONS, type IconName } from './icons'
import { CARDS, type Box, type Card, type Doc, type Link } from './model'

export interface Theme { name: 'light' | 'dark'; bg: string; card: string; ink: string; muted: string; line: string; grid: string; accent: string; note: string }

export const THEMES: Record<'light' | 'dark', Theme> = {
  light: { name: 'light', bg: '#f7f8fb', card: '#ffffff', ink: '#172033', muted: '#5b6578', line: '#64708a', grid: '#d9dde7', accent: '#4f46e5', note: '#fef9c3' },
  dark: { name: 'dark', bg: '#0f131c', card: '#1a2030', ink: '#eef1f8', muted: '#9aa5bb', line: '#8b96ae', grid: '#242b3b', accent: '#8b85ff', note: '#3b3413' },
}

export function Glyph({ icon, x, y, size, color }: { icon: IconName; x: number; y: number; size: number; color: string }) {
  return (
    <path d={ICONS[icon]} transform={`translate(${x} ${y}) scale(${size / 24})`}
      fill="none" stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
  )
}

/** The copies behind a box. Drawn before the arrows, so they never hide an arrowhead. */
export function Stack({ doc, box, theme }: { doc: Doc; box: Box; theme: Theme }) {
  if (!box.count || isGroup(doc, box) || shapeOf(doc, box) || isTable(doc, box)) return null
  const color = box.color ?? kindOf(categoryOf(doc.category), box.kind).color
  return <>{[8, 4].map(d => <rect key={d} x={box.x + d} y={box.y - d} width={box.w} height={box.h} rx={12} fill={theme.card} stroke={color} strokeOpacity={0.6} strokeWidth={1.2} />)}</>
}

/** The outline of a flowchart box, as a path. */
export function outline(shape: Shape, x: number, y: number, w: number, h: number): string {
  const r = (rx: number) => `M${x + rx} ${y}H${x + w - rx}A${rx} ${rx} 0 0 1 ${x + w} ${y + rx}V${y + h - rx}A${rx} ${rx} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${rx} 0 0 1 ${x} ${y + h - rx}V${y + rx}A${rx} ${rx} 0 0 1 ${x + rx} ${y}Z`
  if (shape === 'pill') return r(Math.min(h, w) / 2)
  if (shape === 'diamond') return `M${x + w / 2} ${y}L${x + w} ${y + h / 2}L${x + w / 2} ${y + h}L${x} ${y + h / 2}Z`
  if (shape === 'slant') return `M${x + 16} ${y}H${x + w}L${x + w - 16} ${y + h}H${x}Z`
  if (shape === 'doc') return `M${x} ${y}H${x + w}V${y + h - 8}C${x + w * 0.75} ${y + h - 22} ${x + w * 0.5} ${y + h + 4} ${x + w * 0.25} ${y + h - 4}S${x} ${y + h - 8} ${x} ${y + h - 8}Z`
  if (shape === 'cylinder') return `M${x} ${y + 9}A${w / 2} 9 0 0 1 ${x + w} ${y + 9}V${y + h - 9}A${w / 2} 9 0 0 1 ${x} ${y + h - 9}Z`
  if (shape === 'hexagon') { const s = Math.min(22, w * 0.14); return `M${x + s} ${y}H${x + w - s}L${x + w} ${y + h / 2}L${x + w - s} ${y + h}H${x + s}L${x} ${y + h / 2}Z` }
  if (shape === 'manual') return `M${x} ${y + 12}L${x + w} ${y}V${y + h}H${x}Z`
  if (shape === 'offpage') return `M${x} ${y}H${x + w}V${y + h - 16}L${x + w / 2} ${y + h}L${x} ${y + h - 16}Z`
  if (shape === 'delay') { const r = h / 2; return `M${x} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x}Z` }
  if (shape === 'docs') return outline('doc', x, y + 8, w - 8, h - 8)
  if (shape === 'circle' || shape === 'oval') return `M${x} ${y + h / 2}A${w / 2} ${h / 2} 0 1 0 ${x + w} ${y + h / 2}A${w / 2} ${h / 2} 0 1 0 ${x} ${y + h / 2}Z`
  return r(6)
}

function ShapedBox({ box, shape, color, theme }: { box: Box; shape: Shape; color: string; theme: Theme }) {
  const room = textRoom(shape, box.w)
  const name = wrap(box.label, room, 13.5, 600, shape === 'circle' ? 2 : 4)
  const tech = box.tech ? wrap(box.tech, room, 11.5, 400, 2) : []
  const shift = shape === 'doc' ? -5 : shape === 'cylinder' || shape === 'manual' ? 5 : shape === 'offpage' ? -6 : shape === 'docs' ? -1 : 0
  const cx0 = shape === 'docs' ? -4 : shape === 'delay' ? -box.h / 8 : 0
  const top = box.y + shift + (box.h - name.length * 17 - tech.length * 15) / 2
  const cx = box.x + box.w / 2 + cx0
  const path = outline(shape, box.x, box.y, box.w, box.h)
  return (
    <g>
      {shape === 'docs' && [8, 4].map(d => (
        <path key={d} d={outline('doc', box.x + d, box.y + 8 - d, box.w - 8, box.h - 8)} fill={theme.card} stroke={color} strokeOpacity={0.7} strokeWidth={1.3} strokeLinejoin="round" />
      ))}
      <path d={path} transform="translate(0 2)" fill="#0b1020" fillOpacity={theme.name === 'dark' ? 0.35 : 0.07} />
      <path d={path} fill={theme.card} />
      <path d={path} fill={color} fillOpacity={theme.name === 'dark' ? 0.16 : 0.07} stroke={color} strokeWidth={1.6} strokeLinejoin="round" />
      {shape === 'sub' && <path d={`M${box.x + 12} ${box.y}V${box.y + box.h}M${box.x + box.w - 12} ${box.y}V${box.y + box.h}`} stroke={color} strokeWidth={1.4} />}
      {shape === 'cylinder' && <path d={`M${box.x} ${box.y + 9}A${box.w / 2} 9 0 0 0 ${box.x + box.w} ${box.y + 9}`} fill="none" stroke={color} strokeWidth={1.4} />}
      {name.map((line, i) => (
        <text key={i} x={cx} y={top + 13 + i * 17} textAnchor="middle" fontFamily={FONT} fontSize={13.5} fontWeight={600} fill={theme.ink}>{line}</text>
      ))}
      {tech.map((line, i) => (
        <text key={i} x={cx} y={top + name.length * 17 + 11 + i * 15} textAnchor="middle" fontFamily={FONT} fontSize={11.5} fill={theme.muted}>{line}</text>
      ))}
    </g>
  )
}

function TableBox({ box, color, theme }: { box: Box; color: string; theme: Theme }) {
  const columns = box.columns ?? []
  const name = wrap(box.label, box.w - 40, 13.5, 700, 1)[0]
  return (
    <g>
      <rect x={box.x} y={box.y + 2} width={box.w} height={box.h} rx={10} fill="#0b1020" fillOpacity={theme.name === 'dark' ? 0.35 : 0.07} />
      <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={10} fill={theme.card} stroke={color} strokeWidth={1.5} />
      <path d={`M${box.x + 0.75} ${box.y + TABLE_HEAD}V${box.y + 10}a9.250 9.250 0 0 1 9.250-9.250H${box.x + box.w - 10}a9.250 9.250 0 0 1 9.250 9.250V${box.y + TABLE_HEAD}Z`}
        fill={color} fillOpacity={theme.name === 'dark' ? 0.3 : 0.14} />
      <line x1={box.x} x2={box.x + box.w} y1={box.y + TABLE_HEAD} y2={box.y + TABLE_HEAD} stroke={color} strokeOpacity={0.6} />
      <Glyph icon="table" x={box.x + 10} y={box.y + 10} size={16} color={color} />
      <text x={box.x + 32} y={box.y + 23} fontFamily={FONT} fontSize={13.5} fontWeight={700} fill={theme.ink}>{name}</text>
      {columns.map((c, i) => {
        const y = box.y + TABLE_HEAD + 4 + i * TABLE_ROW
        const mark = c.pk && c.fk ? 'PF' : c.pk ? 'PK' : c.fk ? 'FK' : ''
        const typeW = c.type ? Math.min(textWidth(c.type, 12), box.w * 0.55) : 0
        const nameW = box.w - 34 - 10 - (typeW ? typeW + 12 : 0)
        return (
          <g key={i}>
            {mark && <text x={box.x + 10} y={y + 15} fontFamily={FONT} fontSize={9.5} fontWeight={700} fill={c.pk ? '#ca8a04' : color}>{mark}</text>}
            <text x={box.x + 34} y={y + 15} fontFamily={FONT} fontSize={12.5} fontWeight={c.pk ? 700 : 400} fill={theme.ink}
              textDecoration={c.pk ? 'underline' : undefined}>{wrap(c.name, nameW, 12.5, c.pk ? 700 : 400, 1)[0]}</text>
            {c.type && <text x={box.x + box.w - 10} y={y + 15} textAnchor="end" fontFamily={FONT} fontSize={12} fill={theme.muted}>{wrap(c.type, typeW + 1, 12, 400, 1)[0]}</text>}
          </g>
        )
      })}
    </g>
  )
}

export function BoxShape({ doc, box, theme }: { doc: Doc; box: Box; theme: Theme }) {
  const kind = kindOf(categoryOf(doc.category), box.kind)
  const color = box.color ?? kind.color
  if (kind.table) return <TableBox box={box} color={color} theme={theme} />
  if (kind.shape && !kind.group) return <ShapedBox box={box} shape={kind.shape} color={color} theme={theme} />
  if (isGroup(doc, box)) {
    const name = wrap(box.label, Math.max(40, box.w - 56), 13, 600, 1)[0]
    return (
      <g>
        <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={16} fill={color} fillOpacity={theme.name === 'dark' ? 0.09 : 0.055}
          stroke={color} strokeOpacity={0.75} strokeWidth={1.4} strokeDasharray="7 5" />
        <Glyph icon={kind.icon} x={box.x + 12} y={box.y + 9} size={18} color={color} />
        <text x={box.x + 38} y={box.y + 23} fontFamily={FONT} fontSize={13} fontWeight={600} fill={theme.ink}>{name}</text>
      </g>
    )
  }
  const room = Math.max(40, box.w - 60)
  const name = wrap(box.label, room, 13.5, 600)
  const tech = box.tech ? wrap(box.tech, room, 11.5, 400, 2) : []
  const top = box.y + (box.h - name.length * 17 - tech.length * 15) / 2
  return (
    <g>
      <rect x={box.x} y={box.y + 2} width={box.w} height={box.h} rx={12} fill="#0b1020" fillOpacity={theme.name === 'dark' ? 0.35 : 0.07} />
      <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={12} fill={box.kind === 'note' ? theme.note : theme.card}
        stroke={color} strokeWidth={1.5} />
      <rect x={box.x + 9} y={box.y + box.h / 2 - 18} width={36} height={36} rx={10} fill={color} fillOpacity={theme.name === 'dark' ? 0.24 : 0.12} />
      <Glyph icon={kind.icon} x={box.x + 16} y={box.y + box.h / 2 - 11} size={22} color={theme.name === 'dark' && !box.color ? '#e6e9f5' : color} />
      {name.map((line, i) => (
        <text key={i} x={box.x + 53} y={top + 13 + i * 17} fontFamily={FONT} fontSize={13.5} fontWeight={600} fill={theme.ink}>{line}</text>
      ))}
      {box.count && (
        <g>
          <rect x={box.x + 20} y={box.y + box.h / 2 + 8} width={29} height={16} rx={8} fill={color} />
          <text x={box.x + 34.5} y={box.y + box.h / 2 + 20} textAnchor="middle" fontFamily={FONT} fontSize={11} fontWeight={700} fill="#ffffff">×{box.count}</text>
        </g>
      )}
      {tech.map((line, i) => (
        <text key={i} x={box.x + 53} y={top + name.length * 17 + 11 + i * 15} fontFamily={FONT} fontSize={11.5} fill={theme.muted}>{line}</text>
      ))}
    </g>
  )
}

const FEET: Record<Card, string> = {
  one: 'M12 3v14M16 3v14',
  many: 'M20 2 9 10l11 8M9 10h11M6 3v14',
  zeroone: 'M15 3v14',
  zeromany: 'M20 2 11 10l11 8M11 10h9',
}
const RING: Partial<Record<Card, number>> = { zeroone: 8, zeromany: 6 }

/** The dashed line down from each participant of a sequence diagram. */
export function Lifelines({ doc, theme }: { doc: Doc; theme: Theme }) {
  if (doc.category !== 'sequence') return null
  const { end, bars } = seqRows(doc)
  return (
    <>
      {doc.boxes.map(b => <line key={b.id} x1={b.x + b.w / 2} x2={b.x + b.w / 2} y1={b.y + b.h} y2={end} stroke={theme.line} strokeOpacity={0.55} strokeWidth={1.3} strokeDasharray="5 5" />)}
      {[...bars].sort((p, q) => p.depth - q.depth).map(bar => (
        <rect key={`${bar.who}-${bar.y}-${bar.depth}`} className="bar" x={bar.x} y={bar.y} width={BAR_W} height={bar.h} rx={2} fill={theme.card} stroke={theme.line} strokeWidth={1.2} pointerEvents="none" />
      ))}
    </>
  )
}

/** The frames around messages in a sequence diagram: alt, loop and the rest. */
export function Frames({ doc, theme }: { doc: Doc; theme: Theme }) {
  if (doc.category !== 'sequence') return null
  return (
    <g pointerEvents="none">
      {seqRows(doc).frames.map(({ frame: f, x, y, w, h, tag, splits }) => (
        <g key={`${f.start}-${f.depth}`}>
          <rect x={x} y={y} width={w} height={h} rx={4} fill="none" stroke={theme.line} strokeWidth={1.3} />
          <path d={`M${x} ${y + 4}A4 4 0 0 1 ${x + 4} ${y}H${x + tag}V${y + 14}L${x + tag - 6} ${y + 20}H${x}Z`} fill={theme.card} stroke={theme.line} strokeWidth={1.3} />
          <text x={x + 7} y={y + 14} fontFamily={FONT} fontSize={11} fontWeight={700} fill={theme.ink}>{f.kind}</text>
          {f.label && <text x={x + tag + 8} y={y + 15} fontFamily={FONT} fontSize={12} fill={theme.ink} stroke={theme.bg} strokeWidth={4} strokeLinejoin="round" paintOrder="stroke">{frameText(f)}</text>}
          {splits.map(s => (
            <g key={s.y}>
              <line x1={x} x2={x + w} y1={s.y} y2={s.y} stroke={theme.line} strokeWidth={1.2} strokeDasharray="6 4" />
              {s.label && <text x={x + 8} y={s.y + 15} fontFamily={FONT} fontSize={12} fill={theme.ink} stroke={theme.bg} strokeWidth={4} strokeLinejoin="round" paintOrder="stroke">[{s.label}]</text>}
            </g>
          ))}
        </g>
      ))}
      {seqRows(doc).notes.map(n => (
        <g key={n.id} className="seq-note">
          <path d={`M${n.x} ${n.y}H${n.x + n.w - 10}L${n.x + n.w} ${n.y + 10}V${n.y + n.h}H${n.x}Z`} fill={theme.card} stroke="#ca8a04" strokeWidth={1.2} />
          <path d={`M${n.x} ${n.y}H${n.x + n.w - 10}L${n.x + n.w} ${n.y + 10}V${n.y + n.h}H${n.x}Z`} fill="#ca8a04" fillOpacity={0.12} />
          <path d={`M${n.x + n.w - 10} ${n.y}V${n.y + 10}H${n.x + n.w}`} fill="none" stroke="#ca8a04" strokeWidth={1.2} />
          {n.lines.map((t, k) => <text key={k} x={n.x + 8} y={n.y + 18 + k * 16} fontFamily={FONT} fontSize={12} fill={theme.ink}>{t}</text>)}
        </g>
      ))}
    </g>
  )
}

export function Markers({ theme }: { theme: Theme }) {
  return (
    <>
      {([['', theme.line], ['-on', theme.accent]] as const).flatMap(([on, color]) => CARDS.map(c => (
        <marker key={c + on} id={`cf-${c}${on}`} viewBox="0 0 22 20" refX={21} refY={10} markerWidth={22} markerHeight={20} markerUnits="userSpaceOnUse" orient="auto-start-reverse">
          <path d={FEET[c]} fill="none" stroke={color} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
          {RING[c] && <circle cx={RING[c]} cy={10} r={3.5} fill={theme.bg} stroke={color} strokeWidth={1.5} />}
        </marker>
      )))}
      {([['bw-arrow', theme.line], ['bw-arrow-on', theme.accent]] as const).map(([id, color]) => (
        <marker key={id} id={id} viewBox="0 0 10 10" refX={9} refY={5} markerWidth={9} markerHeight={9} markerUnits="userSpaceOnUse" orient="auto-start-reverse">
          <path d="M0 0.8 10 5 0 9.2Z" fill={color} />
        </marker>
      ))}
    </>
  )
}

export function LinkLine({ link, route, theme, selected }: { link: Link; route: Route; theme: Theme; selected?: boolean }) {
  const marker = `url(#${selected ? 'bw-arrow-on' : 'bw-arrow'})`
  const foot = (c: Card) => `url(#cf-${c}${selected ? '-on' : ''})`
  const ends = link.ends
  if (link.ref) {
    const { x, y } = route.points[0]
    const tag = 34
    return (
      <g>
        <path d={route.d} fill={theme.card} stroke={selected ? theme.accent : theme.line} strokeWidth={selected ? 2.4 : 1.5} />
        <path d={`M${x} ${y + 4}A4 4 0 0 1 ${x + 4} ${y}H${x + tag}V${y + 12}L${x + tag - 6} ${y + 18}H${x}Z`} fill={theme.card} stroke={selected ? theme.accent : theme.line} strokeWidth={1.3} />
        <text x={x + 7} y={y + 13} fontFamily={FONT} fontSize={11} fontWeight={700} fill={theme.ink}>ref</text>
      </g>
    )
  }
  return (
    <path d={route.d} fill="none" stroke={selected ? theme.accent : theme.line} strokeWidth={selected ? 2.4 : 1.6}
      strokeLinejoin="round" strokeDasharray={link.style === 'dashed' ? '6 5' : undefined}
      markerEnd={ends ? foot(ends.to) : link.arrows === 'none' ? undefined : marker} markerStart={ends ? foot(ends.from) : link.arrows === 'both' ? marker : undefined} />
  )
}

export function LinkLabel({ link, route, theme, selected }: { link: Link; route: Route; theme: Theme; selected?: boolean }) {
  if (link.ref) {
    return (
      <text x={route.mid.x} y={route.mid.y + 4} textAnchor="middle" fontFamily={FONT} fontSize={13} fontWeight={600} fill={selected ? theme.accent : theme.ink}>
        {clip(link.label || 'Another scenario', 60)}
      </text>
    )
  }
  const words = shownLabel(link, route)
  if (!words) return null
  const { lines, w, h } = labelSize(words)
  return (
    <g>
      <rect x={route.mid.x - w / 2} y={route.mid.y - h / 2} width={w} height={h} rx={7} fill={theme.bg} fillOpacity={0.94}
        stroke={selected ? theme.accent : theme.grid} />
      {lines.map((line, i) => (
        <text key={i} x={route.mid.x} y={route.mid.y - h / 2 + 15 + i * 15} textAnchor="middle" fontFamily={FONT} fontSize={12}
          fill={selected ? theme.accent : theme.muted}>{line}</text>
      ))}
    </g>
  )
}
