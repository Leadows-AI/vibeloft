import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type MouseEvent as ReactMouseEvent } from 'react'
import { addBox, addNext, canvas, fit, reveal, toWorld, useUi, zoomAt } from '../actions'
import { Navigator } from './Navigator'
import { embedded } from '../mode'
import { categoryOf, kindOf } from '../categories'
import { depthOf, GROUP_HEAD, isGroup, isTable, routes, shapeOf, sizeFor, tableSize, type Side } from '../geometry'
import type { Box, Doc } from '../model'
import * as ops from '../ops'
import { BoxShape, Frames, Lifelines, Stack, LinkLabel, LinkLine, Markers, THEMES } from '../render'
import { insertMessage, laneAt, messageSlot } from '../sequence'
import { activeId, allSheets, partInfo, partOf } from '../sheets'
import { newId, type Link } from '../model'
import { useStore } from '../store'
import { Icon } from './Icon'

type Point = { x: number; y: number }
type Drag =
  | { mode: 'pan'; x: number; y: number; vx: number; vy: number }
  | { mode: 'move'; start: Point; ids: Set<string>; main: Box; base: Doc; click: string }
  | { mode: 'resize'; start: Point; box: Box; base: Doc }
  | { mode: 'marquee'; start: Point; keep: string[] }
  | { mode: 'connect'; from: string; side: Side }
  | { mode: 'end'; link: string; end: 'from' | 'to' }
  | { mode: 'message'; from: string; y: number }

/** The box under a point: a plain box first, then the smallest group. */
function boxAt(doc: Doc, p: Point, not?: string): Box | undefined {
  const inside = (b: Box) => b.id !== not && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h
  return [...doc.boxes].reverse().find(b => !isGroup(doc, b) && inside(b)) ?? ops.groupAt(doc, p.x, p.y, new Set(not ? [not] : []))
}

/** Lines a moved box up with the others, or with the grid. */
function snapMove(doc: Doc, main: Box, moving: Set<string>, dx: number, dy: number, reach: number) {
  const guides: { x?: number; y?: number } = {}
  const others = doc.boxes.filter(b => !moving.has(b.id) && !isGroup(doc, b))
  const best = (mine: number[], theirs: number[]) => {
    let found: { d: number; at: number } | undefined
    for (const m of mine) for (const t of theirs) if (Math.abs(t - m) <= reach && (!found || Math.abs(t - m) < Math.abs(found.d))) found = { d: t - m, at: t }
    return found
  }
  const x = best([main.x + dx, main.x + main.w / 2 + dx, main.x + main.w + dx], others.flatMap(b => [b.x, b.x + b.w / 2, b.x + b.w]))
  const y = best([main.y + dy, main.y + main.h / 2 + dy, main.y + main.h + dy], others.flatMap(b => [b.y, b.y + b.h / 2, b.y + b.h]))
  if (x) { dx += x.d; guides.x = x.at } else dx = ops.snap(main.x + dx) - main.x
  if (y) { dy += y.d; guides.y = y.at } else dy = ops.snap(main.y + dy) - main.y
  return { dx, dy, guides }
}

export function Canvas() {
  const { doc, selected, view, editing } = useStore()
  const themeName = useUi(u => u.theme)
  const theme = THEMES[themeName]
  const svg = useRef<SVGSVGElement>(null)
  const drag = useRef<Drag | undefined>(undefined)
  const pointers = useRef(new Map<number, Point>())
  const press = useRef<{ x: number; y: number; moved: boolean } | undefined>(undefined)
  const [hover, setHover] = useState<string>()
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number }>()
  const [rubber, setRubber] = useState<{ from: Point; to: Point; over?: string }>()
  const [guides, setGuides] = useState<{ x?: number; y?: number }>({})
  const hand = useUi(s => s.hand)
  const [space, setSpace] = useState(false)
  // In a sequence diagram: the lifeline under the pointer, and how far down it.
  const [lane, setLane] = useState<{ id: string; y: number }>()

  const paths = useMemo(() => routes(doc), [doc])
  const groups = useMemo(() => doc.boxes.filter(b => isGroup(doc, b)).sort((a, b) => depthOf(doc, a) - depthOf(doc, b)), [doc])
  const plain = useMemo(() => doc.boxes.filter(b => !isGroup(doc, b)), [doc])
  const chosen = new Set(selected)

  useEffect(() => {
    canvas.el = svg.current!
    fit()
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const step = e.deltaMode === 1 ? 16 : 1
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * step * 0.0022), e.clientX, e.clientY)
      else {
        const v = useStore.getState().view
        const [dx, dy] = e.shiftKey && !e.deltaX ? [e.deltaY, 0] : [e.deltaX, e.deltaY]
        useStore.getState().setView({ ...v, x: v.x - dx * step, y: v.y - dy * step })
      }
    }
    const key = (e: KeyboardEvent) => {
      // Letting go of space always ends panning, wherever the focus went meanwhile.
      if (e.type === 'keyup' && e.code === 'Space') { setSpace(false); return }
      if (e.code !== 'Space' || /INPUT|TEXTAREA|SELECT|BUTTON/.test((e.target as Element).tagName)) return
      e.preventDefault()
      setSpace(e.type === 'keydown')
    }
    // Safari and the macOS app (WebKit) report a trackpad pinch as gesture events, not ctrl + wheel.
    let scale = 1
    const gesture = (e: Event) => {
      e.preventDefault()
      const g = e as Event & { scale: number; clientX: number; clientY: number }
      if (e.type === 'gesturestart') scale = 1
      // A touch pinch also sends these; the pointer handlers already zoom for it.
      if (!pointers.current.size) zoomAt(g.scale / scale, g.clientX, g.clientY)
      scale = g.scale
    }
    const el = svg.current!
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('gesturestart', gesture)
    el.addEventListener('gesturechange', gesture)
    addEventListener('keydown', key)
    addEventListener('keyup', key)
    // Switching away from the window drops space and any drag that lost its pointer.
    const away = () => { setSpace(false); if (drag.current) stop(false) }
    addEventListener('blur', away)
    // A release outside the drawing, before the drag took the pointer, still ends it.
    const release = () => setTimeout(() => { if (drag.current && !pointers.current.size) stop(false) })
    addEventListener('pointerup', release)
    return () => { el.removeEventListener('wheel', wheel); el.removeEventListener('gesturestart', gesture); el.removeEventListener('gesturechange', gesture); removeEventListener('keydown', key); removeEventListener('keyup', key); removeEventListener('blur', away); removeEventListener('pointerup', release) }
  }, [])

  const stop = (cancel: boolean) => {
    const d = drag.current
    drag.current = undefined
    press.current = undefined
    setMarquee(undefined); setRubber(undefined); setGuides({})
    if (d?.mode === 'move' || d?.mode === 'resize') cancel ? useStore.getState().cancel() : useStore.getState().end()
  }

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && drag.current) { e.stopImmediatePropagation(); stop(true) } }
    addEventListener('keydown', esc, true)
    return () => removeEventListener('keydown', esc, true)
  }, [])

  const down = (e: ReactPointerEvent) => {
    useUi.getState().set({ menu: undefined, quick: undefined })
    if (e.button === 2) return
    // Leaving the name box saves the name, so the drawing is read only after that.
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    const st = useStore.getState()
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size > 1) { stop(true); return }
    press.current = { x: e.clientX, y: e.clientY, moved: false }
    const p = toWorld(e.clientX, e.clientY)
    const target = e.target as Element
    const pan = () => { drag.current = { mode: 'pan', x: e.clientX, y: e.clientY, vx: st.view.x, vy: st.view.y } }
    if (e.button === 1 || space || useUi.getState().hand) { e.preventDefault(); return pan() }

    const handle = target.closest('[data-lane]')
    if (handle) { drag.current = { mode: 'message', from: handle.getAttribute('data-lane')!, y: Number(handle.getAttribute('data-y')) }; return }
    const port = target.closest('[data-port]')
    if (port) { drag.current = { mode: 'connect', from: port.getAttribute('data-id')!, side: port.getAttribute('data-port') as Side }; return }
    const end = target.closest('[data-end]')
    if (end) { drag.current = { mode: 'end', link: end.getAttribute('data-id')!, end: end.getAttribute('data-end') as 'from' | 'to' }; return }
    const grip = target.closest('[data-resize]')
    if (grip) {
      const box = st.doc.boxes.find(b => b.id === grip.getAttribute('data-resize'))!
      st.begin()
      drag.current = { mode: 'resize', start: p, box, base: st.doc }
      return
    }
    const link = target.closest('[data-link]')
    if (link) {
      const id = link.getAttribute('data-link')!
      st.select(e.shiftKey ? (st.selected.includes(id) ? st.selected.filter(x => x !== id) : [...st.selected, id]) : [id])
      return
    }
    const hit = boxAt(st.doc, p)
    const touch = e.pointerType === 'touch'
    // Shift-dragging inside a group selects what is in it instead of moving the group.
    if (hit && !(e.shiftKey && isGroup(st.doc, hit))) {
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        st.select(st.selected.includes(hit.id) ? st.selected.filter(x => x !== hit.id) : [...st.selected, hit.id])
        return
      }
      const ids = st.selected.includes(hit.id) ? st.selected : [hit.id]
      st.select(ids)
      st.begin()
      drag.current = { mode: 'move', start: p, ids: new Set(ids), main: hit, base: st.doc, click: hit.id }
      return
    }
    if (touch) { st.select([]); return pan() }
    drag.current = { mode: 'marquee', start: p, keep: e.shiftKey ? st.selected : [] }
    if (!e.shiftKey) st.select([])
  }

  const move = (e: ReactPointerEvent) => {
    const before = pointers.current.get(e.pointerId)
    if (before && pointers.current.size === 2) {
      // Two fingers: pan and zoom.
      const [a, b] = [...pointers.current.values()]
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
      const [c, d] = [...pointers.current.values()]
      const st = useStore.getState()
      st.setView({ ...st.view, x: st.view.x + (c.x + d.x - a.x - b.x) / 2, y: st.view.y + (c.y + d.y - a.y - b.y) / 2 })
      const was = Math.hypot(a.x - b.x, a.y - b.y)
      if (was > 0) zoomAt(Math.hypot(c.x - d.x, c.y - d.y) / was, (c.x + d.x) / 2, (c.y + d.y) / 2)
      return
    }
    if (before) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const st = useStore.getState()
    const p = toWorld(e.clientX, e.clientY)
    const d = drag.current
    if (!d) {
      const over = (e.target as Element).closest('[data-id]')?.getAttribute('data-id') ?? boxAt(st.doc, p)?.id
      // Keeps the + handles in reach while the pointer travels to them.
      const near = hover && st.doc.boxes.find(b => b.id === hover && p.x > b.x - 26 && p.x < b.x + b.w + 26 && p.y > b.y - 26 && p.y < b.y + b.h + 26)
      setHover(near && (!over || isGroup(st.doc, st.doc.boxes.find(b => b.id === over) ?? near)) ? hover : over)
      if (st.doc.category === 'sequence' && !(e.target as Element).closest('[data-lane]')) {
        // A + follows the pointer along a lifeline, but not over a box or a message.
        const id = !over && !(e.target as Element).closest('[data-link],[data-port],[data-end]') ? laneAt(st.doc, p, 14 / st.view.k) : undefined
        setLane(id ? { id, y: p.y } : undefined)
      }
      return
    }
    const start = press.current
    if (start && !start.moved) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4) return
      start.moved = true
      // Capture only once it is a drag, so that clicks and double clicks still reach their target.
      try { svg.current!.setPointerCapture(e.pointerId) } catch { /* The pointer is already gone. */ }
    }
    if (d.mode === 'pan') st.setView({ ...st.view, x: d.vx + e.clientX - d.x, y: d.vy + e.clientY - d.y })
    else if (d.mode === 'move') {
      const moving = ops.withChildren(d.base, d.ids)
      const raw = { dx: p.x - d.start.x, dy: p.y - d.start.y }
      const s = e.altKey ? { ...raw, guides: {} } : snapMove(d.base, d.main, moving, raw.dx, raw.dy, 6 / st.view.k)
      st.preview(ops.rehome(ops.move(d.base, d.ids, s.dx, s.dy), d.ids))
      setGuides(s.guides)
    } else if (d.mode === 'resize') {
      const group = isGroup(d.base, d.box)
      const kids = d.base.boxes.filter(b => b.parent === d.box.id)
      const minW = Math.max(group ? 120 : 120, ...kids.map(k => k.x + k.w + 16 - d.box.x))
      const minH = Math.max(group ? GROUP_HEAD + 30 : isTable(d.base, d.box) ? tableSize(d.box.label, d.box.columns).h : sizeFor(d.box.label, d.box.tech, false, shapeOf(d.base, d.box)).h, ...kids.map(k => k.y + k.h + 16 - d.box.y))
      st.preview(ops.updateBox(d.base, d.box.id, {
        w: Math.max(minW, ops.snap(d.box.w + p.x - d.start.x)), h: Math.max(minH, ops.snap(d.box.h + p.y - d.start.y)),
      }))
    } else if (d.mode === 'marquee') {
      const r = { x: Math.min(p.x, d.start.x), y: Math.min(p.y, d.start.y), w: Math.abs(p.x - d.start.x), h: Math.abs(p.y - d.start.y) }
      setMarquee(r)
      // A box is picked when it is wholly inside, so a surrounding group is not picked by mistake.
      const inside = st.doc.boxes.filter(b => b.x >= r.x && b.y >= r.y && b.x + b.w <= r.x + r.w && b.y + b.h <= r.y + r.h).map(b => b.id)
      const set = new Set([...d.keep, ...inside])
      for (const l of st.doc.links) if (set.has(l.from) && set.has(l.to)) set.add(l.id)
      st.select([...set])
    } else if (d.mode === 'message') {
      const from = st.doc.boxes.find(b => b.id === d.from)!
      const over = laneAt(st.doc, p, 40 / st.view.k, true)
      setRubber({ from: { x: from.x + from.w / 2, y: d.y }, to: { x: p.x, y: over && over !== d.from ? d.y : p.y }, over })
    } else if (d.mode === 'connect') {
      const from = st.doc.boxes.find(b => b.id === d.from)!
      const over = boxAt(st.doc, p, d.from) ?? (st.doc.category === 'sequence' ? st.doc.boxes.find(b => b.id === laneAt(st.doc, p, 40 / st.view.k, true) && b.id !== d.from) : undefined)
      const at = { left: [0, 0.5], right: [1, 0.5], top: [0.5, 0], bottom: [0.5, 1] }[d.side]
      setRubber({ from: { x: from.x + from.w * at[0], y: from.y + from.h * at[1] }, to: p, over: over && over.id !== from.parent ? over.id : undefined })
    } else {
      const link = st.doc.links.find(l => l.id === d.link)!
      const fixed = paths.get(link.id)!
      const over = boxAt(st.doc, p, d.end === 'from' ? link.to : link.from)?.id ?? laneAt(st.doc, p, 40 / st.view.k, true)
      setRubber({ from: d.end === 'from' ? fixed.end : fixed.start, to: p, over })
    }
  }

  const up = (e: ReactPointerEvent) => {
    pointers.current.delete(e.pointerId)
    const d = drag.current
    if (!d) return
    const moved = press.current?.moved
    const st = useStore.getState()
    const p = toWorld(e.clientX, e.clientY)
    if (d.mode === 'message') {
      if (!moved) st.say('Drag the + to another lifeline to add a message there, or back to this one for a call to itself.')
      else {
        const doc = st.doc
        const to = laneAt(doc, p, 40 / st.view.k, true)
        const slot = messageSlot(doc, d.y)
        const link: Link = { id: newId('l'), from: d.from, to: to ?? '', label: '', style: 'solid', arrows: 'forward' }
        if (to) {
          st.commit(insertMessage(doc, link, slot))
          st.select([link.id])
          st.edit({ id: link.id })
        } else {
          // Dropped on empty space: a new participant there, with the message going to it.
          const box = ops.makeBox(doc, categoryOf(doc.category).usual, p.x, 0)
          box.x = ops.snap(p.x - box.w / 2)
          link.to = box.id
          st.commit(insertMessage({ ...doc, boxes: [...doc.boxes, box] }, link, slot))
          st.select([box.id])
          st.edit({ id: box.id, isNew: true })
          const placed = useStore.getState().doc.boxes.find(b => b.id === box.id)
          if (placed) reveal(placed)
        }
      }
    } else if (d.mode === 'connect') {
      if (!moved) addNext(d.from, d.side)
      else {
        const from = st.doc.boxes.find(b => b.id === d.from)!
        const over = boxAt(st.doc, p, d.from) ?? (st.doc.category === 'sequence' ? st.doc.boxes.find(b => b.id === laneAt(st.doc, p, 40 / st.view.k, true) && b.id !== d.from) : undefined)
        if (over && over.id !== from.parent) {
          const done = ops.connect(st.doc, d.from, over.id)
          st.commit(done.doc)
          if (done.id) st.select([done.id])
        } else useUi.getState().set({ quick: { x: e.clientX, y: e.clientY, at: p, from: d.from } })
      }
    } else if (d.mode === 'end' && moved) {
      const link = st.doc.links.find(l => l.id === d.link)!
      const other = d.end === 'from' ? link.to : link.from
      const over = boxAt(st.doc, p, other)?.id ?? laneAt(st.doc, p, 40 / st.view.k, true)
      if (over && (over !== other || st.doc.category === 'sequence')) st.commit(ops.updateLink(st.doc, link.id, { [d.end]: over }))
    } else if (d.mode === 'move' && !moved && st.selected.length > 1) st.select([d.click])
    stop(false)
  }

  const doubleClick = (e: ReactMouseEvent) => {
    const st = useStore.getState()
    const target = e.target as Element
    if (target.closest('[data-port],[data-end],[data-resize]')) return
    const link = target.closest('[data-link]')
    if (link) return st.edit({ id: link.getAttribute('data-link')! })
    const p = toWorld(e.clientX, e.clientY)
    const hit = boxAt(st.doc, p)
    if (hit && (!isGroup(st.doc, hit) || p.y < hit.y + GROUP_HEAD)) return st.edit({ id: hit.id })
    useUi.getState().set({ quick: { x: e.clientX, y: e.clientY, at: p } })
  }

  const context = (e: ReactMouseEvent) => {
    e.preventDefault()
    const st = useStore.getState()
    const link = (e.target as Element).closest('[data-link]')?.getAttribute('data-link')
    const id = link ?? boxAt(st.doc, toWorld(e.clientX, e.clientY))?.id
    if (id && !st.selected.includes(id)) st.select([id])
    if (!id) st.select([])
    useUi.getState().set({ menu: { x: e.clientX, y: e.clientY }, quick: undefined })
  }

  const k = view.k
  const one = selected.length === 1 ? selected[0] : undefined
  const oneBox = one ? doc.boxes.find(b => b.id === one) : undefined
  const oneLink = one ? paths.get(one) : undefined
  const busy = !!drag.current && press.current?.moved
  const portsOn = !busy && !editing ? doc.boxes.find(b => b.id === (hover ?? one)) : undefined

  return (
    <div className="stage">
      <Navigator />
      <svg ref={svg} className={`canvas${space || hand ? ' panning' : ''}`} onPointerDown={down} onPointerMove={move} onPointerUp={up}
        onPointerCancel={e => { pointers.current.delete(e.pointerId); stop(true) }} onPointerLeave={() => { if (!drag.current) { setHover(undefined); setLane(undefined) } }}
        onDoubleClick={doubleClick} onContextMenu={context} role="application" aria-label="Drawing area" style={{ background: theme.bg }}>
        <defs>
          <Markers theme={theme} />
          <pattern id="bw-grid" width={24} height={24} patternUnits="userSpaceOnUse" patternTransform={`translate(${view.x} ${view.y}) scale(${k < 0.45 ? k * 2 : k})`}>
            <circle cx={1} cy={1} r={1} fill={theme.grid} />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#bw-grid)" />
        <g transform={`translate(${view.x} ${view.y}) scale(${k})`}>
          {groups.map(b => (
            <g key={b.id} data-id={b.id} className="box group"><BoxShape doc={doc} box={b} theme={theme} /></g>
          ))}
          <Lifelines doc={doc} theme={theme} />
          <Frames doc={doc} theme={theme} />
          {plain.map(b => <Stack key={b.id} doc={doc} box={b} theme={theme} />)}
          {doc.links.map(l => paths.has(l.id) && (
            <g key={l.id} data-link={l.id} className="link">
              <path d={paths.get(l.id)!.d} fill={l.ref ? 'transparent' : 'none'} stroke="transparent" strokeWidth={14 / k} />
              <LinkLine link={l} route={paths.get(l.id)!} theme={theme} selected={chosen.has(l.id)} />
            </g>
          ))}
          {plain.map(b => (
            <g key={b.id} data-id={b.id} data-label={b.label} className="box"><BoxShape doc={doc} box={b} theme={theme} /></g>
          ))}
          {doc.links.map(l => paths.has(l.id) && (
            <g key={l.id} data-link={l.id} className="link"><LinkLabel link={l} route={paths.get(l.id)!} theme={theme} selected={chosen.has(l.id)} /></g>
          ))}

          {doc.boxes.filter(b => chosen.has(b.id) || rubber?.over === b.id).map(b => (
            <rect key={b.id} x={b.x - 4} y={b.y - 4} width={b.w + 8} height={b.h + 8} rx={15} fill="none" stroke={theme.accent}
              strokeWidth={(rubber?.over === b.id ? 3 : 1.8) / k} pointerEvents="none" />
          ))}
          {oneBox && !editing && doc.category !== 'sequence' && (
            <rect data-resize={oneBox.id} className="grip" x={oneBox.x + oneBox.w - 3 / k} y={oneBox.y + oneBox.h - 3 / k} width={11 / k} height={11 / k}
              rx={2 / k} fill={theme.card} stroke={theme.accent} strokeWidth={1.6 / k} />
          )}
          {oneLink && !editing && (['from', 'to'] as const).map(end => {
            const p = end === 'from' ? oneLink.start : oneLink.end
            return <circle key={end} data-end={end} data-id={one} className="end" cx={p.x} cy={p.y} r={6 / k} fill={theme.card} stroke={theme.accent} strokeWidth={2 / k} />
          })}
          {lane && !busy && !editing && (() => {
            const b = doc.boxes.find(x => x.id === lane.id)
            if (!b) return null
            return (
              <g data-lane={lane.id} data-y={lane.y} className="port lane" transform={`translate(${b.x + b.w / 2} ${lane.y}) scale(${1 / k})`}>
                <title>Drag to another lifeline to add a message here</title>
                <circle r={13} fill="transparent" />
                <circle className="dot" r={8} fill={theme.accent} />
                <path d="M-4 0H4M0-4V4" stroke="#fff" strokeWidth={1.8} strokeLinecap="round" />
              </g>
            )
          })()}
          {portsOn && ((doc.category === 'sequence' ? ['right'] : ['top', 'right', 'bottom', 'left']) as Side[]).map(side => {
            const off = 15 / k
            const x = portsOn.x + (side === 'left' ? -off : side === 'right' ? portsOn.w + off : portsOn.w / 2)
            const y = portsOn.y + (side === 'top' ? -off : side === 'bottom' ? portsOn.h + off : portsOn.h / 2)
            return (
              <g key={side} data-port={side} data-id={portsOn.id} className="port" transform={`translate(${x} ${y}) scale(${1 / k})`}>
                <title>{doc.category === 'sequence' ? 'Click to add the next participant' : 'Drag to connect, or click to add a connected box'}</title>
                <circle r={13} fill="transparent" />
                <circle className="dot" r={8} fill={theme.accent} />
                <path d="M-4 0H4M0-4V4" stroke="#fff" strokeWidth={1.8} strokeLinecap="round" />
              </g>
            )
          })}
          {rubber && <path d={`M${rubber.from.x} ${rubber.from.y}L${rubber.to.x} ${rubber.to.y}`} stroke={theme.accent} strokeWidth={2 / k} strokeDasharray={`${6 / k} ${4 / k}`} fill="none" pointerEvents="none" />}
          {guides.x !== undefined && <line x1={guides.x} x2={guides.x} y1={-1e5} y2={1e5} stroke="#f43f5e" strokeWidth={1 / k} pointerEvents="none" />}
          {guides.y !== undefined && <line y1={guides.y} y2={guides.y} x1={-1e5} x2={1e5} stroke="#f43f5e" strokeWidth={1 / k} pointerEvents="none" />}
          {marquee && <rect x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} fill={theme.accent} fillOpacity={0.1} stroke={theme.accent} strokeWidth={1 / k} pointerEvents="none" />}
        </g>
      </svg>
      {editing && <NameEditor key={editing.id} id={editing.id} isNew={editing.isNew} />}
      {!doc.boxes.length && <Welcome />}
    </div>
  )
}

/** Renames a box or labels an arrow, in place. Tab names this box and starts the next one. */
function NameEditor({ id, isNew }: { id: string; isNew?: boolean }) {
  const { doc, view } = useStore()
  const box = doc.boxes.find(b => b.id === id)
  const link = doc.links.find(l => l.id === id)
  const route = link ? routes(doc).get(id) : undefined
  const [value, setValue] = useState(box?.label ?? link?.label ?? '')
  const done = useRef(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => { input.current?.focus(); input.current?.select() }, [])

  const finish = (keep: boolean) => {
    if (done.current) return
    done.current = true
    const st = useStore.getState()
    const text = value.trim()
    if (keep && box && text && text !== box.label) st.commit(ops.updateBox(st.doc, id, { label: text }), isNew ? undefined : 'name')
    if (keep && link && text !== link.label) st.commit(ops.updateLink(st.doc, id, { label: text }))
    st.edit(undefined)
  }

  if (!box && !route) return null
  const at = box
    ? { x: box.x, y: box.y + (isGroup(doc, box) || isTable(doc, box) ? 4 : box.h / 2 - 17), w: box.w }
    : { x: route!.mid.x - 80, y: route!.mid.y - 17, w: 160 }
  return (
    <input ref={input} className="name-editor" value={value} maxLength={200}
      aria-label={box ? `Name of the ${kindOf(categoryOf(doc.category), box.kind).name.toLowerCase()}` : 'Label of the arrow'}
      placeholder={box ? 'Name' : 'Label'} enterKeyHint="done"
      style={{ left: at.x * view.k + view.x, top: at.y * view.k + view.y, width: Math.max(140, at.w * view.k) }}
      onChange={e => setValue(e.target.value)} onBlur={() => finish(true)}
      onKeyDown={e => {
        // Ctrl+S and Ctrl+O still work while naming.
        if (e.ctrlKey || e.metaKey) return
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Enter') { e.preventDefault(); finish(true) }
        if (e.key === 'Escape') { e.preventDefault(); finish(false) }
        if (e.key === 'Tab' && box) {
          e.preventDefault()
          finish(true)
          addNext(id, e.shiftKey ? (doc.direction === 'right' ? 'bottom' : 'right') : doc.direction === 'right' ? 'right' : 'bottom')
        }
      }} />
  )
}

/** What an empty view asks for, and the box it starts with. */
const WELCOME: Record<string, [string, string]> = {
  flowchart: ['Draw your flowchart', 'terminal'],
  network: ['Draw your network', 'internet'],
  datamodel: ['Draw your data model', 'table'],
  sequence: ['Draw your sequence', 'actor'],
  usecase: ['Draw your use cases', 'actor'],
}

function Welcome() {
  const set = useUi(u => u.set)
  const doc = useStore(s => s.doc)
  const category = doc.category
  const [title, first] = WELCOME[category] ?? ['Draw your architecture', 'user']
  const sheet = doc.sheets ? allSheets(doc).find(s => s.id === activeId(doc)) : undefined
  const part = sheet && partInfo(partOf(sheet))
  return (
    <div className="welcome">
      {part && <p className="part-name">{part.name}</p>}
      <h1>{part ? part.question : title}</h1>
      {part && <p><b>Put here:</b> {part.put}</p>}
      {category === 'sequence'
        ? <p>Add the participants from the left. Then drag the <b>+</b> on a dashed lifeline to another lifeline to add a message.</p>
        : <p>Drag a box from the left, or double-click anywhere. Then pull the <b>+</b> on a box to connect the next one.</p>}
      <div>
        <button className="primary" onClick={() => addBox(first, toWorld(innerWidth / 2, innerHeight / 2))}><Icon name="plus" /> Add the first box</button>
        {part
          ? <button onClick={() => set({ dialog: 'views' })}><Icon name="views" /> All views</button>
          : !embedded && <button onClick={() => set({ dialog: 'examples' })}><Icon name="examples" /> Start from an example</button>}
        <button onClick={() => set({ tab: 'ai', panel: true })}><Icon name="ai" /> Draw with AI</button>
      </div>
    </div>
  )
}
