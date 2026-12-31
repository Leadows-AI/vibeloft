/** The context menu, the new-box chooser and the dialogs. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { addBox, copyButton, duplicate, groupSelected, loadExample, pasteClip, removeSelected, save, selectAll, toWorld, ungroupSelected, useUi } from '../actions'
import { embedded } from '../mode'
import { categoryOf } from '../categories'
import { EXAMPLES } from '../examples'
import { isGroup } from '../geometry'
import * as ops from '../ops'
import { useStore } from '../store'
import { Icon, mod } from './Icon'
import { matching } from './Palette'

/** Keeps a floating box inside the window. */
function useInside(x: number, y: number) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    el.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`
    el.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`
  }, [x, y])
  return ref
}

export function ContextMenu() {
  const { menu, set } = useUi()
  const { doc, selected, clip, edit } = useStore()
  const ref = useInside(menu?.x ?? 0, menu?.y ?? 0)
  if (!menu) return null
  const boxes = doc.boxes.filter(b => selected.includes(b.id))
  const one = selected.length === 1 ? selected[0] : undefined
  const at = toWorld(menu.x, menu.y)
  const item = (label: string, key: string, icon: Parameters<typeof Icon>[0]['name'], run: () => void, off = false) => (
    <button role="menuitem" disabled={off} onClick={() => { set({ menu: undefined }); run() }}>
      <Icon name={icon} /><span>{label}</span><kbd>{key}</kbd>
    </button>
  )
  return (
    <div ref={ref} className="menu" role="menu" onContextMenu={e => e.preventDefault()}>
      {!selected.length && item('Add a box here…', '', 'plus', () => set({ quick: { x: menu.x, y: menu.y, at } }))}
      {one && item(boxes.length ? 'Rename' : 'Edit label', 'Enter', 'text', () => edit({ id: one }))}
      {item('Copy', `${mod}C`, 'copy', copyButton, !boxes.length)}
      {item('Paste', `${mod}V`, 'paste', () => pasteClip(clip, at), !clip)}
      {item('Duplicate', `${mod}D`, 'duplicate', duplicate, !boxes.length)}
      {!selected.length && item('Select all', `${mod}A`, 'fit', selectAll)}
      {boxes.length > 0 && item('Group', `${mod}G`, 'group', groupSelected)}
      {boxes.some(b => isGroup(doc, b)) && item('Ungroup', `${mod}Shift+G`, 'group', ungroupSelected)}
      {selected.length > 0 && item('Delete', 'Del', 'trash', removeSelected)}
    </div>
  )
}

export function QuickAdd() {
  const { quick, set } = useUi()
  if (!quick) return null
  return <QuickList key={`${quick.x},${quick.y}`} {...quick} close={() => set({ quick: undefined })} />
}

function QuickList({ x, y, at, from, close }: { x: number; y: number; at: { x: number; y: number }; from?: string; close: () => void }) {
  const doc = useStore(s => s.doc)
  const category = categoryOf(doc.category)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const ref = useInside(x, y)
  const usual = category.quick
  const all = [...category.kinds].sort((a, b) => (usual.indexOf(a.kind) + 1 || 99) - (usual.indexOf(b.kind) + 1 || 99))
  const list = matching(all, query)
  const current = list[Math.min(index, list.length - 1)]

  useEffect(() => { document.querySelector('.quick [aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [current])

  const pick = (kind: string) => {
    close()
    const group = from ? doc.boxes.find(b => b.id === from) : undefined
    // Dropped in empty space: the new box joins whatever group is there.
    addBox(kind, at, from, group ? ops.groupAt(doc, at.x, at.y)?.id : undefined)
  }

  return (
    <div ref={ref} className="quick" role="dialog" aria-label="Add a box">
      <input autoFocus placeholder={from ? 'Connect to a new…' : 'Add a…'} value={query} aria-label="Type of box"
        onChange={e => { setQuery(e.target.value); setIndex(0) }}
        onKeyDown={e => {
          if (e.key === 'Escape') { e.stopPropagation(); close() }
          if (e.key === 'ArrowDown') { e.preventDefault(); setIndex(i => Math.min(i + 1, list.length - 1)) }
          if (e.key === 'ArrowUp') { e.preventDefault(); setIndex(i => Math.max(i - 1, 0)) }
          if (e.key === 'Enter' && current) { e.preventDefault(); pick(current.kind) }
        }} />
      <div role="listbox">
        {list.map(k => (
          <button key={k.kind} role="option" aria-selected={k === current} data-kind={k.kind} onClick={() => pick(k.kind)}>
            <span style={{ color: k.color }}><Icon name={k.icon} /></span> {k.name}
          </button>
        ))}
        {!list.length && <p className="hint">Nothing matches.</p>}
      </div>
    </div>
  )
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (!ref.current!.open) ref.current!.showModal() }, [])
  return (
    <dialog ref={ref} aria-label={title} onClose={onClose} onClick={e => { if (e.target === ref.current) onClose() }}>
      <div className="modal">
        <header><h2>{title}</h2><button aria-label="Close" onClick={onClose}><Icon name="close" /></button></header>
        {children}
      </div>
    </dialog>
  )
}

export const SHORTCUTS: [string, string][] = ([
  ['Undo / redo', `${mod}Z  /  ${mod}Y`], ['Copy, cut, paste', `${mod}C  ${mod}X  ${mod}V`], ['Duplicate', `${mod}D`],
  ['Delete', 'Del or Backspace'], ['Rename', 'Enter or double-click'], ['Next connected box', 'Tab (Esc first to move on to the panel)'], ['Move a little / more', 'Arrows  /  Shift+arrows'],
  ['Select all', `${mod}A`], ['Group / ungroup', `${mod}G  /  ${mod}Shift+G`], ['Save / save as', `${mod}S  /  ${mod}Shift+S`], ['Open', `${mod}O`],
  ['Present', 'P'], ['Fit to screen', 'F'], ['Zoom to 100%', '0'], ['Hand tool (drag to move around)', 'H'], ['Arrange neatly', 'L'], ['Zoom', `+  −  or ${mod}scroll`], ['Pan', 'Space+drag or scroll'], ['Drag without snapping', 'Alt+drag'],
  // Inside Vibeloft there is no Save or Open: every change goes to the repository.
] as [string, string][]).filter(([name]) => !embedded || (name !== 'Open' && !name.startsWith('Save')))

export function Dialogs() {
  const { dialog, pending, set } = useUi()
  const close = () => set({ dialog: undefined, pending: undefined })
  if (dialog === 'help') {
    return (
      <Modal title="Shortcuts" onClose={close}>
        <dl className="shortcuts">{SHORTCUTS.map(([what, keys]) => <div key={what}><dt>{what}</dt><dd>{keys}</dd></div>)}</dl>
        <p className="hint">Present follows the arrows from where they start. To choose the order yourself, number the labels: 1, 2, 3. Your work stays on this device. It is kept in the browser while you work; use Save to keep it as a file. <a href="licenses.txt" target="_blank" rel="noopener">Open-source licences</a></p>
      </Modal>
    )
  }
  if (dialog === 'examples') {
    return (
      <Modal title="Start from an example" onClose={close}>
        <div className="cards">
          {EXAMPLES.map(e => (
            <button key={e.name} onClick={() => { close(); loadExample(e.name) }}>
              <Icon name="examples" size={22} /><b>{e.name}</b><span>{e.about}</span>
            </button>
          ))}
        </div>
      </Modal>
    )
  }
  if (dialog === 'discard') {
    const go = () => { const then = pending; close(); then?.() }
    return (
      <Modal title="Save your work first?" onClose={close}>
        <p>This diagram has changes that are not saved to a file.</p>
        <div className="row end">
          <button onClick={close}>Cancel</button>
          <button className="danger" onClick={go}>Don’t save</button>
          <button className="primary" autoFocus onClick={async () => { if (await save()) go() }}><Icon name="save" /> Save</button>
        </div>
      </Modal>
    )
  }
  return null
}

