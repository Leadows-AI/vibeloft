import { switchCategory } from '../sheets'
import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { addBox, canvas, centre, fit, toWorld } from '../actions'
import { categoryOf, CATEGORIES, findKind, type Kind } from '../categories'
import { useStore } from '../store'
import { Icon } from './Icon'

export const matching = (kinds: Kind[], query: string) => {
  const q = query.trim().toLowerCase()
  if (!q) return kinds
  return kinds.filter(k => [k.name, k.kind, k.hint, ...k.aliases].some(t => t.toLowerCase().includes(q)))
}

export function Palette() {
  const categoryId = useStore(s => s.doc.category)
  const drawn = useStore(s => s.doc.boxes.length > 0)
  const project = useStore(s => !!s.doc.sheets)
  const category = categoryOf(categoryId)
  const [query, setQuery] = useState('')
  const [ghost, setGhost] = useState<{ x: number; y: number; kind: Kind }>()
  const dragged = useRef(false)
  const kinds = matching(category.kinds, query)
  const sections = [...new Set(kinds.map(k => k.section))]

  const over = (x: number, y: number) => document.elementFromPoint(x, y)?.closest('.stage') != null

  const press = (e: ReactPointerEvent, kind: Kind) => {
    if (e.button !== 0) return
    dragged.current = false
    // On a touch screen the list scrolls, so a box is added with a tap instead.
    if (e.pointerType === 'touch') return
    const start = { x: e.clientX, y: e.clientY }
    const move = (ev: PointerEvent) => {
      if (!dragged.current && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 5) return
      dragged.current = true
      setGhost({ x: ev.clientX, y: ev.clientY, kind })
    }
    const end = (ev: PointerEvent) => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', end)
      removeEventListener('pointercancel', end)
      setGhost(undefined)
      if (dragged.current && ev.type === 'pointerup' && canvas.el && over(ev.clientX, ev.clientY)) addBox(kind.kind, toWorld(ev.clientX, ev.clientY))
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', end)
    addEventListener('pointercancel', end)
  }

  const click = (kind: Kind) => {
    if (dragged.current) return
    const st = useStore.getState()
    const c = centre()
    // Step aside from boxes already in the middle.
    let { x, y } = c
    for (let n = 0; n < 40 && st.doc.boxes.some(b => !findKind(category, b.kind)?.group && Math.abs(b.x + b.w / 2 - x) < 150 && Math.abs(b.y + b.h / 2 - y) < 64); n++) {
      y += 88
      if (n % 5 === 4) { y = c.y; x += 200 }
    }
    addBox(kind.kind, { x, y })
  }

  return (
    <aside className="palette" aria-label="Boxes">
      {drawn ? (
        <div className="category">
          <span>Diagram type</span>
          <p>{category.name}</p>
          <small>{project ? 'Add more diagrams with + in the tabs above the drawing.' : 'To describe a whole system, press 4+1 views under the drawing.'}</small>
        </div>
      ) : <label className="category">
        <span>Diagram type</span>
        <select value={category.id} disabled={CATEGORIES.length < 2} onChange={e => {
          const st = useStore.getState()
          const next = switchCategory(st.doc, e.target.value)
          if (next === st.doc) return
          st.commit(next)
          if (st.doc.boxes.length) st.say(`${categoryOf(e.target.value).name} added as a new tab. Undo takes it away.`)
          fit()
        }}>
          {CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>}
      <input type="search" placeholder="Find a box…" aria-label="Find a box" value={query} onChange={e => setQuery(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && kinds[0]) { click(kinds[0]); setQuery('') } }} />
      <div className="shapes">
        {sections.map(section => (
          <details key={section} open>
            <summary>{section}</summary>
            <div className="grid">
              {kinds.filter(k => k.section === section).map(k => (
                <button key={k.kind} data-kind={k.kind} title={`${k.name}: ${k.hint}. Click or drag to add.`} onPointerDown={e => press(e, k)} onClick={() => click(k)}>
                  <span className="tile" style={{ color: k.color }}><Icon name={k.icon} size={22} /></span>
                  <span>{k.name}</span>
                </button>
              ))}
            </div>
          </details>
        ))}
        {!kinds.length && <p className="hint">Nothing matches. Use “Box” and give it any name.</p>}
      </div>
      {ghost && <div className="ghost" style={{ left: ghost.x, top: ghost.y, color: ghost.kind.color }}><Icon name={ghost.kind.icon} size={20} /> {ghost.kind.name}</div>}
    </aside>
  )
}
