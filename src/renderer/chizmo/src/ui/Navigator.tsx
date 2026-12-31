import { useEffect, useReducer, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { canvas, centreOn, fit, useUi, zoomAt, zoomTo } from '../actions'
import { bounds, isGroup } from '../geometry'
import { MaterialIcon, type MaterialName } from './MaterialIcon'
import { useStore } from '../store'

type Box = { x: number; y: number; w: number; h: number }

const MAP_W = 200
const MAP_H = 128

/** The drawing area's size, in screen pixels. */
const area = () => canvas.el?.getBoundingClientRect() ?? { width: 0, height: 0 }

/** Moving around a drawing: the tools, zoom and an overview, in the corner of the drawing area. */
export function Navigator() {
  const hand = useUi(s => s.hand)
  const minimap = useUi(s => s.minimap)
  const set = useUi(s => s.set)
  const k = useStore(s => s.view.k)
  const empty = useStore(s => !s.doc.boxes.length)
  return (
    <div className="navigator">
      {minimap && !empty && <Minimap />}
      <div className="nav-bar" role="toolbar" aria-label="Move around the drawing">
        <div className="nav-tools" role="radiogroup" aria-label="Tool">
          <NavButton icon="arrow_selector_tool" label="Select" keys="Esc" on={!hand} role="radio" onClick={() => set({ hand: false })} />
          <NavButton icon="pan_tool" label="Hand: drag to move around" keys="H, or hold Space" on={hand} role="radio" onClick={() => set({ hand: true })} />
        </div>
        <span className="nav-gap" />
        <NavButton icon="zoom_out" label="Zoom out" keys="−" onClick={() => zoomAt(1 / 1.2)} disabled={k <= 0.15} />
        <button className="nav-zoom" title="Zoom to 100% (0)" aria-label={`Zoom ${Math.round(k * 100)} percent. Press for 100 percent`} onClick={() => zoomTo(1)}>
          {Math.round(k * 100)}%
        </button>
        <NavButton icon="zoom_in" label="Zoom in" keys="+" onClick={() => zoomAt(1.2)} disabled={k >= 3} />
        <span className="nav-gap" />
        <NavButton icon="fit_screen" label="Fit to screen" keys="F" onClick={fit} disabled={empty} />
        <NavButton icon="map" label={minimap ? 'Hide the overview' : 'Show the overview'} on={minimap} pressed onClick={() => set({ minimap: !minimap })} disabled={empty} />
      </div>
    </div>
  )
}

function NavButton(props: { icon: MaterialName; label: string; keys?: string; on?: boolean; role?: 'radio'; pressed?: boolean; disabled?: boolean; onClick: () => void }) {
  const state = props.role === 'radio' ? { 'aria-checked': !!props.on } : props.pressed ? { 'aria-pressed': !!props.on } : {}
  return (
    <button className={`nav-btn${props.on ? ' on' : ''}`} role={props.role} {...state} aria-label={props.label} title={props.keys ? `${props.label} (${props.keys})` : props.label} disabled={props.disabled} onClick={props.onClick}>
      <MaterialIcon name={props.icon} />
    </button>
  )
}

/** The whole drawing, small, with the part on screen marked. Press or drag on it to go there. */
function Minimap() {
  const doc = useStore(s => s.doc)
  const view = useStore(s => s.view)
  // The drawing area changes size with the window (or the frame around it).
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    const el = canvas.el
    if (!el) return
    const watch = new ResizeObserver(redraw)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  // While dragging, the map keeps its frame, so the drawing doesn't slide under the pointer.
  const held = useRef<{ frame: Box; id: number }>(undefined)

  const r = area()
  const seen: Box = { x: -view.x / view.k, y: -view.y / view.k, w: r.width / view.k, h: r.height / view.k }
  const frame = held.current?.frame ?? frameOf(bounds(doc), seen)
  // As tall as the drawing's shape needs, so a wide drawing doesn't sit in an empty box.
  const height = Math.round(Math.max(56, Math.min(MAP_H, (MAP_W * frame.h) / frame.w)))
  const scale = Math.min(MAP_W / frame.w, height / frame.h)
  const ox = (MAP_W - frame.w * scale) / 2 - frame.x * scale
  const oy = (height - frame.h * scale) / 2 - frame.y * scale
  const at = (b: Box) => ({ x: b.x * scale + ox, y: b.y * scale + oy, width: Math.max(b.w * scale, 1.5), height: Math.max(b.h * scale, 1.5) })

  const go = (e: ReactPointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    centreOn((e.clientX - box.left - ox) / scale, (e.clientY - box.top - oy) / scale)
  }
  const down = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    held.current = { frame, id: e.pointerId }
    go(e)
  }
  const move = (e: ReactPointerEvent<SVGSVGElement>) => { if (held.current?.id === e.pointerId) go(e) }
  const up = (e: ReactPointerEvent<SVGSVGElement>) => { if (held.current?.id === e.pointerId) { held.current = undefined; redraw() } }

  const v = at(seen)
  return (
    <svg className="minimap" width={MAP_W} height={height} role="img" aria-label="Overview of the whole drawing; press to go there"
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {doc.boxes.map(b => {
        const group = isGroup(doc, b)
        return <rect key={b.id} {...at(b)} rx={group ? 2 : 1.5} className={group ? 'mm-group' : 'mm-box'} />
      })}
      <rect {...v} rx={2} className="mm-seen" />
    </svg>
  )
}

/** What the map shows: the drawing and the part on screen, with a margin. */
function frameOf(drawing: Box, seen: Box): Box {
  const x = Math.min(drawing.x, seen.x)
  const y = Math.min(drawing.y, seen.y)
  const w = Math.max(drawing.x + drawing.w, seen.x + seen.w) - x
  const h = Math.max(drawing.y + drawing.h, seen.y + seen.h) - y
  const pad = Math.max(w, h) * 0.04
  return { x: x - pad, y: y - pad, w: w + pad * 2, h: h + pad * 2 }
}
