import { useEffect, useState, type ReactNode } from 'react'
import {
  addNext, arrange, copyButton, copySelected, duplicate, exportAs, fit, groupSelected, importReply, newDiagram, nudge, forgetFile, guard, openDropped, openFile,
  pasteClip, removeSelected, save, selectAll, ungroupSelected, useUi, zoomAt,
} from '../actions'
import { fromFile } from '../files'
import { adoptDraft, keep, kept } from '../library'
import * as ops from '../ops'
import { isEmpty } from '../sheets'
import { useStore } from '../store'
import { parse } from '../text'
import { Canvas } from './Canvas'
import { Home } from './Home'
import { Icon, mod } from './Icon'
import type { IconName } from '../icons'
import { Palette } from './Palette'
import { Present } from './Present'
import { ContextMenu, Dialogs, QuickAdd } from './Popups'
import { Sheets } from './Sheets'
import { embedded } from '../mode'
import { Side } from './Side'

// Inside Vibeloft the diagram lives in the repository, not in the browser.
if (!embedded) adoptDraft()

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
const modal = () => !!document.querySelector('dialog[open]')

function present() {
  // A name being typed is saved first.
  ;(document.activeElement as HTMLElement | null)?.blur()
  const { doc, edit } = useStore.getState()
  if (!doc.boxes.length) return
  edit(undefined)
  useUi.getState().set({ present: true, menu: undefined, quick: undefined })
}

function useKeys() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const st = useStore.getState()
      const ui = useUi.getState()
      const command = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()
      // Inside Vibeloft every change is already written to the repository.
      if (command && key === 's') { e.preventDefault(); (document.activeElement as HTMLElement)?.blur(); if (!modal() && !embedded) save(e.shiftKey); return }
      if (command && key === 'o') { e.preventDefault(); if (!modal() && !embedded) openFile(); return }
      if (modal() || typing(e.target)) return
      if (st.held) return
      if (command) {
        const run = key === 'z' ? (e.shiftKey ? st.redo : st.undo) : key === 'y' ? st.redo : key === 'd' ? duplicate : key === 'a' ? selectAll
          : key === 'g' ? (e.shiftKey ? ungroupSelected : groupSelected) : undefined
        if (run) { e.preventDefault(); run() }
        return
      }
      if (e.altKey) return
      const one = st.selected.length === 1 ? st.selected[0] : undefined
      const onButton = e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement
      if (key === 'delete' || key === 'backspace') { e.preventDefault(); removeSelected() }
      else if (key === 'escape') { if (ui.menu || ui.quick) ui.set({ menu: undefined, quick: undefined }); else st.select([]) }
      else if ((key === 'enter' || key === 'f2') && one && !onButton) { e.preventDefault(); st.edit({ id: one }) }
      else if (key === 'tab' && one && e.target === document.body && st.doc.boxes.some(b => b.id === one)) {
        e.preventDefault()
        addNext(one, st.doc.direction === 'right' ? (e.shiftKey ? 'bottom' : 'right') : e.shiftKey ? 'right' : 'bottom')
      } else if (key.startsWith('arrow')) {
        e.preventDefault()
        const d = e.shiftKey ? 40 : 8
        if (st.selected.length) nudge(key === 'arrowleft' ? -d : key === 'arrowright' ? d : 0, key === 'arrowup' ? -d : key === 'arrowdown' ? d : 0)
        else st.setView({ ...st.view, x: st.view.x + (key === 'arrowleft' ? 40 : key === 'arrowright' ? -40 : 0), y: st.view.y + (key === 'arrowup' ? 40 : key === 'arrowdown' ? -40 : 0) })
      } else if (key === 'f') fit()
      else if (key === 'l') arrange()
      else if (key === 'p') present()
      else if (key === '+' || key === '=') zoomAt(1.2)
      else if (key === '-') zoomAt(1 / 1.2)
      else if (key === '?') ui.set({ dialog: 'help' })
    }

    const busy = (e: Event) => modal() || typing(e.target) || typing(document.activeElement) || !!getSelection()?.toString()
    const copy = (e: ClipboardEvent) => {
      if (busy(e)) return
      const clip = copySelected()
      if (!clip) return
      e.preventDefault()
      e.clipboardData!.setData('text/plain', JSON.stringify(clip))
      if (e.type === 'cut') removeSelected()
    }
    const paste = (e: ClipboardEvent) => {
      if (modal() || typing(e.target) || typing(document.activeElement)) return
      const text = e.clipboardData?.getData('text/plain') ?? ''
      e.preventDefault()
      try {
        const clip = JSON.parse(text) as ops.Clip
        if (clip?.boxweave === 'clip' && Array.isArray(clip.boxes) && Array.isArray(clip.links)) {
          // Checked like an opened file, because anything can be on the clipboard.
          const safe = fromFile(JSON.stringify({ app: 'chizmo', version: 1, category: useStore.getState().doc.category, boxes: clip.boxes, links: clip.links }))
          return pasteClip({ boxweave: 'clip', boxes: safe.boxes, links: safe.links })
        }
      } catch { /* Not copied boxes. */ }
      const parsed = parse(text, useStore.getState().doc.category, true)
      if (parsed.links.length) importReply(text, useStore.getState().doc.boxes.length ? 'add' : 'update')
      else pasteClip(useStore.getState().clip)
    }

    addEventListener('keydown', down)
    document.addEventListener('copy', copy)
    document.addEventListener('cut', copy)
    document.addEventListener('paste', paste)
    return () => {
      removeEventListener('keydown', down)
      document.removeEventListener('copy', copy)
      document.removeEventListener('cut', copy)
      document.removeEventListener('paste', paste)
    }
  }, [])
}

/** A project or diagram text file can be dropped anywhere on the window. */
function useDrop() {
  useEffect(() => {
    if (embedded) return
    const files = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
    const over = (e: DragEvent) => { if (files(e)) e.preventDefault() }
    const drop = (e: DragEvent) => {
      if (!files(e)) return
      e.preventDefault()
      const file = e.dataTransfer!.files[0]
      if (file && !modal()) openDropped(file)
    }
    addEventListener('dragover', over)
    addEventListener('drop', drop)
    return () => { removeEventListener('dragover', over); removeEventListener('drop', drop) }
  }, [])
}

/** Keeps a copy in the browser of every diagram that was changed, saved or opened. */
function useAutosave() {
  useEffect(() => {
    if (embedded) return
    type State = ReturnType<typeof useStore.getState>
    let timer: ReturnType<typeof setTimeout> | undefined
    let waiting: State | undefined
    // True while taking in what another tab saved, so it is not written back, which would start the tabs echoing.
    let adopting = false
    const flush = () => {
      clearTimeout(timer)
      const now = waiting
      waiting = undefined
      if (now && !keep(now.id, now.doc, now.fileName)) now.say('This browser could not keep a copy. Save the diagram as a file.')
    }
    const off = useStore.subscribe((s, before) => {
      // The diagram being left is written before another takes its place.
      if (adopting) return
      if (s.id !== before.id) return flush()
      const dropped = before.held && !s.held
      if (s.held || (s.doc === before.doc && s.fileName === before.fileName && !dropped)) return
      if (s.doc === s.saved && !s.fileName && !kept(s.id)) return
      waiting = s
      clearTimeout(timer)
      timer = setTimeout(flush, 400)
    })
    addEventListener('pagehide', flush)
    addEventListener('hashchange', flush)
    // The same diagram changed in another browser tab: follow it when nothing is waiting here, else warn.
    const other = (e: StorageEvent) => {
      const st = useStore.getState()
      if (e.key !== `boxweave-d-${st.id}` || !e.newValue) return
      const found = kept(st.id)
      if (!found) return
      if (!waiting && !st.held) { adopting = true; try { st.load(found.doc, st.fileName, st.id) } finally { adopting = false }; st.say('Updated with the changes made in another tab.') }
      else st.say('This diagram is also open in another tab. The tab that saves last wins.')
    }
    addEventListener('storage', other)
    return () => { off(); removeEventListener('pagehide', flush); removeEventListener('hashchange', flush); removeEventListener('storage', other); flush() }
  }, [])
}

const onDiagram = () => location.hash === '#new' || location.hash.startsWith('#d/')

/** The home page has no hash; "#new" is a blank diagram and "#d/…" one that is kept or open. */
function useRoute(): boolean {
  const [editing, setEditing] = useState(embedded)
  useEffect(() => {
    if (embedded) return
    const follow = () => {
      const fresh = location.hash.match(/^#new(?:\/([\w-]+))?$/)
      if (fresh) return newDiagram(fresh[1])
      const id = location.hash.match(/^#d\/(\w+)$/)?.[1]
      const st = useStore.getState()
      if (id && id !== st.id) {
        const found = kept(id)
        if (found) {
          // Without a file name, so that saving asks which file and never writes over another one.
          guard(() => { forgetFile(); useStore.getState().load(found.doc, undefined, id) })
        } else history.replaceState(null, '', location.pathname + location.search)
      }
      setEditing(onDiagram())
    }
    // Whatever opens a diagram, the address and the page follow it.
    const off = useStore.subscribe((s, before) => {
      if (s.id === before.id) return
      if (onDiagram()) history.replaceState(null, '', `#d/${s.id}`)
      else history.pushState(null, '', `#d/${s.id}`)
      setEditing(true)
    })
    addEventListener('hashchange', follow)
    follow()
    return () => { off(); removeEventListener('hashchange', follow) }
  }, [])
  return editing
}

function Tool({ icon, label, keys, onClick, disabled, text, className }: { icon: IconName; label: string; keys?: string; onClick: () => void; disabled?: boolean; text?: string | boolean; className?: string }) {
  return (
    <button className={`tool ${className ?? ''}`} aria-label={label} title={keys ? `${label} (${keys})` : label} disabled={disabled} onClick={onClick}>
      <Icon name={icon} />{text && <span>{text === true ? label : text}</span>}
    </button>
  )
}

/** Copy, paste, duplicate and delete are also on the right-click menu and the keys, so a mouse does not need them here. */
const Gap = ({ edit }: { edit?: boolean }): ReactNode => <span className={edit ? 'gap edit' : 'gap'} />

/** True on a narrow screen, where the toolbar keeps its main actions beside the title. */
function usePhone() {
  const query = '(max-width: 760px)'
  const [phone, setPhone] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const m = matchMedia(query)
    const on = () => setPhone(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return phone
}

function Toolbar() {
  const { doc, saved, past, future, selected, view, clip, fileName, commit, undo, redo } = useStore()
  const { theme, panel, set } = useUi()
  const picked = selected.length > 0
  const boxes = doc.boxes.some(b => selected.includes(b.id))
  const unsaved = doc !== saved && !isEmpty(doc)
  const hide = () => document.getElementById('export-menu')?.hidePopover()
  const phone = usePhone()
  return (
    <header className="toolbar">
      {!embedded && <a className="brand" href="#" title="Chizmo home">
        <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={26} height={26} /><b>Chizmo</b>
      </a>}
      <div className="title">
        <input value={doc.title} aria-label={doc.sheets ? 'Name of the project' : 'Title of the diagram'} maxLength={200} onChange={e => commit({ ...doc, title: e.target.value }, 'title')} />
        {!embedded && <span role="status">{unsaved ? 'Not saved to a file' : fileName ? `Saved: ${fileName}` : ''}</span>}
      </div>
      {phone && <div className="quick-actions">
        <Tool icon="play" label="Present" className="show" disabled={!doc.boxes.length} onClick={present} />
        <button className="tool" popoverTarget="export-menu" aria-label="Export"><Icon name="export" /></button>
        <Tool icon="panel" label={panel ? 'Hide panel' : 'Show panel'} onClick={() => set({ panel: !panel })} />
      </div>}
      <div className="tools" role="toolbar" aria-label="Tools">
        {!embedded && <>
          <Tool icon="new" label="Start a new project or diagram" text="New" onClick={() => newDiagram()} />
          <Tool icon="open" label="Open a file" keys={`${mod}O`} text="Open" onClick={openFile} />
          <Tool icon="save" label="Save" keys={`${mod}S`} onClick={() => save()} text />
          <Gap />
        </>}
        <Tool icon="undo" label="Undo" keys={`${mod}Z`} onClick={undo} disabled={!past.length} />
        <Tool icon="redo" label="Redo" keys={`${mod}Y`} onClick={redo} disabled={!future.length} />
        <Gap edit />
        <Tool icon="copy" label="Copy" keys={`${mod}C`} onClick={copyButton} disabled={!boxes} className="edit" />
        <Tool icon="paste" label="Paste" keys={`${mod}V`} onClick={() => pasteClip(clip)} disabled={!clip} className="edit" />
        <Tool icon="duplicate" label="Duplicate" keys={`${mod}D`} onClick={duplicate} disabled={!boxes} className="edit" />
        <Tool icon="trash" label="Delete" keys="Del" onClick={removeSelected} disabled={!picked} className="edit" />
        <Gap />
        <Tool icon="layout" label="Arrange" keys="L" onClick={() => arrange()} disabled={!doc.boxes.length} text />
        <Tool icon="minus" label="Zoom out" onClick={() => zoomAt(1 / 1.2)} />
        <button className="tool zoom" title="Fit to screen (F)" onClick={fit}>{Math.round(view.k * 100)}%</button>
        <Tool icon="plus" label="Zoom in" onClick={() => zoomAt(1.2)} />
        <Gap />
        {!embedded && <Tool icon="examples" label="Examples" onClick={() => set({ dialog: 'examples' })} text />}
        <button className="tool wide" popoverTarget="export-menu" title="Export"><Icon name="export" /><span>Export</span></button>
        {!embedded && <Tool icon={theme === 'dark' ? 'sun' : 'moon'} label={theme === 'dark' ? 'Light theme' : 'Dark theme'} onClick={() => {
          const next = theme === 'dark' ? 'light' : 'dark'
          try { localStorage.setItem('boxweave-theme', next) } catch { /* Kept for this visit only. */ }
          set({ theme: next })
        }} />}
        <Tool icon="help" label="Shortcuts" keys="?" onClick={() => set({ dialog: 'help' })} />
        <Tool icon="panel" label={panel ? 'Hide panel' : 'Show panel'} onClick={() => set({ panel: !panel })} className="wide" />
        <Gap />
        <Tool icon="play" label="Present" keys="P" className="show wide" text disabled={!doc.boxes.length} onClick={present} />
      </div>
      <div id="export-menu" popover="auto" className="menu export">
        <p className="menu-head">Picture</p>
        <button onClick={() => { hide(); exportAs('png') }}><Icon name="image" /><span>PNG picture</span><small>for slides and docs</small></button>
        <button onClick={() => { hide(); exportAs('svg') }}><Icon name="svgfile" /><span>SVG drawing</span><small>sharp at any size</small></button>
        <button onClick={() => { hide(); exportAs('copy') }}><Icon name="copy" /><span>Copy as picture</span><small>to paste anywhere</small></button>
        <p className="menu-head">Other tools</p>
        <button onClick={() => { hide(); exportAs('drawio') }}><Icon name="export" /><span>draw.io file</span></button>
        <button onClick={() => { hide(); exportAs('sizing') }}><Icon name="table" /><span>Server sizing (Excel)</span></button>
        <p className="menu-head">Chizmo</p>
        <button onClick={() => { hide(); exportAs('text') }}><Icon name="text" /><span>Text file</span><small>for AI and Git</small></button>
        {!embedded && <button onClick={() => { hide(); save(true) }}><Icon name="save" /><span>Save project as…</span></button>}
      </div>
    </header>
  )
}

function Toast() {
  const { message, say } = useStore()
  useEffect(() => {
    if (!message) return
    const t = setTimeout(() => say(undefined), 4000)
    return () => clearTimeout(t)
  }, [message, say])
  return <div className="toast" role="status" aria-live="polite">{message && <p>{message}</p>}</div>
}

function Editor() {
  const showing = useUi(s => s.present)
  const panel = useUi(s => s.panel)
  const id = useStore(s => s.id)
  const sheet = useStore(s => s.doc.sheet)
  useKeys()
  useEffect(() => { fit() }, [id, sheet])
  return (
    <div className={`app${panel ? ' with-panel' : ''}`}>
      <Toolbar />
      <Palette />
      <main><Canvas /><Sheets /></main>
      {panel && <Side />}
      <ContextMenu />
      <QuickAdd />
      {showing && <Present />}
    </div>
  )
}

export function App() {
  const theme = useUi(s => s.theme)
  // Before the route, so that nothing opened by the address goes unkept.
  useAutosave()
  const editing = useRoute()
  useDrop()
  useEffect(() => { document.documentElement.dataset.theme = theme }, [theme])
  return (
    <>
      {editing ? <Editor /> : <Home />}
      <Dialogs />
      <Toast />
    </>
  )
}
