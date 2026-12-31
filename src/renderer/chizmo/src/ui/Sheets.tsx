/**
 * The tab bar over the drawing. The first row has a tab for each of the 4+1 views; the second
 * has the diagrams of the view chosen, where they are renamed, moved and added. The window
 * that explains the views is here too.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { fit, useUi } from '../actions'
import { ARCHITECTURE } from '../categories'
import type { IconName } from '../icons'
import type { Part } from '../model'
import {
  activeId, addSheet, allSheets, canRetype, duplicateSheet, editSheet, MAX_SHEETS, moveSheet, OVERVIEW, partInfo, partOf, PARTS,
  removeSheet, SHEET_TYPES, typeOf, type PartInfo, type Sheet,
} from '../sheets'
import { useStore } from '../store'
import { Icon } from './Icon'
import { Modal } from './Popups'

const settle = () => (document.activeElement as HTMLElement | null)?.blur()

/** Short names for the bar. */
const SHORT: Record<Part, string> = { overview: 'Overview', logical: 'Logical', process: 'Process', development: 'Development', physical: 'Physical', scenarios: 'Scenarios' }
const BAR_ORDER: Part[] = ['logical', 'process', 'development', 'physical', 'scenarios', 'overview']
export const VIEW_ICON: Record<Part, IconName> = { logical: 'service', process: 'threadpool', development: 'repository', physical: 'server', scenarios: 'usecase', overview: 'internet' }
const TYPE_ICON: Record<string, IconName> = {
  '': 'service', context: 'internet', logical: 'service', execution: 'threadpool', development: 'repository', deployment: 'container',
  scenario: 'play', datamodel: 'table', sequence: 'lane', flowchart: 'fdecision', network: 'router', usecase: 'usecase',
}

/** How each diagram type is offered inside a view. */
const OFFER: Record<string, string> = {
  context: 'Context diagram', logical: 'Architecture diagram', execution: 'Architecture diagram', development: 'Architecture diagram',
  deployment: 'Architecture diagram', scenario: 'Numbered architecture flow', datamodel: 'Data model', sequence: 'Sequence diagram',
  flowchart: 'Flowchart', network: 'Network diagram', usecase: 'Use case diagram',
}
const viewName = (p: Part) => partInfo(p).name.replace(' (+1)', '')

type Anchor = { left: number; top: number }
const below = (el: HTMLElement, width = 260): Anchor => {
  const r = el.getBoundingClientRect()
  return { left: Math.max(8, Math.min(r.left, innerWidth - width - 8)), top: r.bottom + 6 }
}

/** A small menu under a button; a click outside or Escape closes it. */
function Popup({ at, onClose, label, children }: { at: Anchor; onClose: () => void; label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { ref.current?.querySelector<HTMLElement>('button:not(:disabled), input')?.focus() }, [])
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose() }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role=menuitem]:not(:disabled)') ?? [])]
    const i = items.indexOf(document.activeElement as HTMLElement)
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
  }
  return (
    <>
      <div className="menu-scrim" onPointerDown={onClose} onContextMenu={e => { e.preventDefault(); onClose() }} />
      <div ref={ref} className="menu tab-menu" role="menu" aria-label={label} style={at} onKeyDown={keys}>{children}</div>
    </>
  )
}

export function Sheets() {
  const doc = useStore(s => s.doc)
  const { dialog, set } = useUi()
  const [editing, setEditing] = useState<string>()
  const [renaming, setRenaming] = useState<string>()
  const [menu, setMenu] = useState<{ kind: 'add'; part: Part; at: Anchor } | { kind: 'tab'; id: string; at: Anchor }>()
  const sheets = allSheets(doc)
  const active = activeId(doc)
  const target = sheets.find(s => s.id === editing)
  const commit = (next: typeof doc) => useStore.getState().commit(next)
  const here = sheets.find(s => s.id === active)
  const herePart = here ? partOf(here) : 'logical'
  // The diagram last looked at in each view, so going back to a view goes back to it.
  const last = useRef(new Map<Part, string>())
  useEffect(() => { last.current.set(herePart, active) }, [herePart, active])
  const rows = useRef<HTMLElement>(null)
  // On a narrow screen the rows scroll sideways: keep what is on screen in sight.
  useEffect(() => { rows.current?.querySelectorAll('[aria-selected=true], [aria-current]').forEach(e => e.scrollIntoView({ block: 'nearest', inline: 'nearest' })) }, [active])

  if (!doc.sheets) {
    return (
      <>
        <button className="views-float views" onClick={() => { settle(); set({ dialog: 'views' }) }} title="Describe the whole system in the 4+1 views">
          <Icon name="views" /> 4+1 views
        </button>
        {dialog === 'views' && <Views close={() => set({ dialog: undefined })} />}
      </>
    )
  }

  const show = (id: string) => { settle(); if (id !== active) useStore.getState().showSheet(id) }
  const full = sheets.length >= MAX_SHEETS
  const add = (type: string, part: Part) => {
    setMenu(undefined)
    commit(addSheet(useStore.getState().doc, type, false, part))
    fit()
  }
  const askAdd = (part: Part, el: HTMLElement) => {
    settle()
    if (full) return useStore.getState().say(`This project has the most diagrams it can hold (${MAX_SHEETS}).`)
    setMenu({ kind: 'add', part, at: below(el) })
  }
  const pickView = (part: Part, el: HTMLElement) => {
    const list = sheets.filter(s => partOf(s) === part)
    if (!list.length) return askAdd(part, el)
    const back = last.current.get(part)
    show(list.some(s => s.id === back) ? back! : list[0].id)
  }
  const viewKeys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    const tabs = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=tab]')]
    const i = tabs.indexOf(document.activeElement as HTMLElement)
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
    tabs[next]?.focus()
  }
  const list = sheets.filter(s => partOf(s) === herePart)
  const tabMenu = menu?.kind === 'tab' ? sheets.find(s => s.id === menu.id) : undefined

  return (
    <>
      <nav className="sheets viewbar" aria-label="Views and diagrams" ref={rows}>
        <div className="view-row">
          <div className="view-tabs" role="tablist" aria-label="The 4+1 views" onKeyDown={viewKeys}>
            {BAR_ORDER.map(p => {
              const count = sheets.filter(s => partOf(s) === p).length
              const on = p === herePart
              return (
                <button key={p} role="tab" aria-selected={on} tabIndex={on ? 0 : -1} aria-controls="diagram-row"
                  className={`view-tab${count ? '' : ' empty'}${p === 'overview' ? ' optional' : ''}`}
                  title={count ? partInfo(p).question : `Add a diagram to the ${viewName(p)}: ${partInfo(p).question}`}
                  onClick={e => pickView(p, e.currentTarget)}>
                  <Icon name={VIEW_ICON[p]} size={16} />
                  <span className="view-name">{SHORT[p]}</span>
                  {count ? <span className="count" aria-label={`${count} diagram${count > 1 ? 's' : ''}`}>{count}</span> : <span className="count add" aria-label="none yet"><Icon name="plus" size={12} /></span>}
                </button>
              )
            })}
          </div>
          <button className="about views" aria-label="About the 4+1 views" onClick={() => { settle(); set({ dialog: 'views' }) }} title="What goes in each of the 4+1 views">
            <Icon name="help" size={16} /><span>About the views</span>
          </button>
        </div>
        <div className="diagram-row" id="diagram-row" role="tabpanel" aria-label={`Diagrams in the ${viewName(herePart)}`}>
          {list.map(s => (
            <DiagramTab key={s.id} sheet={s} on={s.id === active} renaming={renaming === s.id}
              onShow={() => show(s.id)}
              onRename={() => { show(s.id); setRenaming(s.id) }}
              onRenamed={name => { setRenaming(undefined); if (name.trim() && name !== s.name) commit(editSheet(useStore.getState().doc, s.id, { name: name.trim().slice(0, 60) })) }}
              onMenu={el => { setMenu({ kind: 'tab', id: s.id, at: below(el, 240) }) }} />
          ))}
          <button className="add-diagram" disabled={full} onClick={e => askAdd(herePart, e.currentTarget)} title={full ? `A project holds up to ${MAX_SHEETS} diagrams` : `Add a diagram to the ${viewName(herePart)}`}>
            <Icon name="plus" size={15} /><span>Add diagram</span>
          </button>
          <p className="view-question" title={partInfo(herePart).put}>{partInfo(herePart).question}</p>
        </div>
      </nav>

      {menu?.kind === 'add' && (
        <Popup at={menu.at} label={`Add to the ${viewName(menu.part)}`} onClose={() => setMenu(undefined)}>
          <p className="menu-head">Add to the {viewName(menu.part)}</p>
          <p className="menu-sub">{partInfo(menu.part).question}</p>
          {partInfo(menu.part).types.map(t => (
            <button key={t} role="menuitem" onClick={() => add(t, menu.part)}><Icon name={TYPE_ICON[t] ?? 'plus'} /><span>{OFFER[t]}</span></button>
          ))}
        </Popup>
      )}
      {tabMenu && menu?.kind === 'tab' && (() => {
        const mine = sheets.filter(s => partOf(s) === partOf(tabMenu))
        const i = mine.findIndex(s => s.id === tabMenu.id)
        const close = () => setMenu(undefined)
        const run = (f: () => void) => () => { close(); f() }
        return (
          <Popup at={menu.at} label={`${tabMenu.name} options`} onClose={close}>
            <button role="menuitem" onClick={run(() => { show(tabMenu.id); setRenaming(tabMenu.id) })}><Icon name="text" /><span>Rename</span><kbd>Double-click</kbd></button>
            <button role="menuitem" onClick={run(() => setEditing(tabMenu.id))}><Icon name="layout" /><span>Kind and view…</span></button>
            <button role="menuitem" disabled={full} onClick={run(() => { commit(duplicateSheet(useStore.getState().doc, tabMenu.id)); fit() })}><Icon name="duplicate" /><span>Duplicate</span></button>
            <hr />
            <button role="menuitem" disabled={i <= 0} onClick={run(() => commit(moveSheet(useStore.getState().doc, tabMenu.id, -1)))}><Icon name="prev" /><span>Move left</span></button>
            <button role="menuitem" disabled={i >= mine.length - 1} onClick={run(() => commit(moveSheet(useStore.getState().doc, tabMenu.id, 1)))}><Icon name="next" /><span>Move right</span></button>
            {tabMenu.category !== ARCHITECTURE && <>
              <hr />
              <p className="menu-head">Move to another view</p>
              {PARTS.filter(p => p.id !== partOf(tabMenu)).map(p => (
                <button key={p.id} role="menuitem" onClick={run(() => {
                  commit(editSheet(useStore.getState().doc, tabMenu.id, { part: p.id }))
                  useStore.getState().say(`Moved to the ${viewName(p.id)}.`)
                })}><Icon name={VIEW_ICON[p.id]} /><span>{p.name}</span></button>
              ))}
            </>}
            <hr />
            <button role="menuitem" className="danger" disabled={sheets.length < 2} onClick={run(() => {
              commit(removeSheet(useStore.getState().doc, tabMenu.id))
              useStore.getState().say('Diagram deleted. Undo brings it back.')
              fit()
            })}><Icon name="trash" /><span>Delete diagram</span></button>
          </Popup>
        )
      })()}

      {dialog === 'views' && <Views close={() => set({ dialog: undefined })} />}
      {target && (
        <Modal title="This diagram" onClose={() => setEditing(undefined)}>
          <label className="field"><span>Name</span>
            <input autoFocus value={target.name} maxLength={60} onChange={e => useStore.getState().commit(editSheet(doc, target.id, { name: e.target.value }), `sheet:${target.id}`)} />
          </label>
          <label className="field"><span>Kind of diagram</span>
            <select value={target.type} onChange={e => commit(editSheet(doc, target.id, { type: e.target.value }))}>
              {target.category === ARCHITECTURE && <option value="">Not set</option>}
              {SHEET_TYPES.filter(t => canRetype(target, t.id)).map(t => <option key={t.id} value={t.id}>{t.name} ({t.standard})</option>)}
            </select>
          </label>
          {target.category !== ARCHITECTURE && (
            <label className="field"><span>Part of</span>
              <select value={partOf(target)} onChange={e => commit(editSheet(doc, target.id, { part: e.target.value as Part }))}>
                {PARTS.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          )}
          {target.category === ARCHITECTURE && <p className="hint">Part of the {partInfo(partOf(target)).name.toLowerCase().replace(' (+1)', '')}, because of its kind.</p>}
          <div className="row end">
            <button className="primary" onClick={() => setEditing(undefined)}>Done</button>
          </div>
        </Modal>
      )}
    </>
  )
}

/** One diagram in the second row: click shows it, double-click renames it, the arrow or a right-click opens its menu. */
function DiagramTab({ sheet, on, renaming, onShow, onRename, onRenamed, onMenu }: {
  sheet: Sheet; on: boolean; renaming: boolean; onShow: () => void; onRename: () => void; onRenamed: (name: string) => void; onMenu: (el: HTMLElement) => void
}) {
  const [name, setName] = useState(sheet.name)
  useEffect(() => { if (renaming) setName(sheet.name) }, [renaming, sheet.name])
  const icon = <Icon name={TYPE_ICON[sheet.type] ?? 'service'} size={15} />
  if (renaming) {
    return (
      <span className="tab renaming" aria-current={on ? 'page' : undefined}>
        {icon}
        <input autoFocus aria-label="Name of the diagram" value={name} maxLength={60} size={Math.max(6, name.length)}
          onFocus={e => e.currentTarget.select()}
          onChange={e => setName(e.target.value)}
          onBlur={() => onRenamed(name)}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setName(sheet.name); onRenamed(sheet.name) } }} />
      </span>
    )
  }
  return (
    <span className="tab-wrap" onContextMenu={e => { e.preventDefault(); onMenu(e.currentTarget) }}>
      <button className="tab" aria-current={on ? 'page' : undefined} onClick={onShow} onDoubleClick={onRename}
        title={`${typeOf(sheet.type)?.name ?? 'Architecture'} diagram. Double-click to rename, right-click for more.`}>
        {icon}<span className="tab-name">{sheet.name}</span>
      </button>
      {on && (
        <button className="tab-more" aria-label={`${sheet.name} options`} title="Rename, move, duplicate or delete" onClick={e => onMenu(e.currentTarget.parentElement!)}>
          <Icon name="down" size={14} />
        </button>
      )}
    </span>
  )
}

/** The 4+1 views of this system: what goes in each, the diagrams it has, and buttons to add more. */
function Views({ close }: { close: () => void }) {
  const doc = useStore(s => s.doc)
  const sheets = allSheets(doc)
  const full = sheets.length >= MAX_SHEETS
  const [copy, setCopy] = useState(false)
  const add = (type: string, part: Part) => {
    settle()
    useStore.getState().commit(addSheet(useStore.getState().doc, type, copy, part))
    close()
    fit()
  }
  const show = (id: string) => { useStore.getState().showSheet(id); close(); fit() }
  const card = (p: PartInfo, optional?: boolean) => {
    // A lone diagram that is not yet part of views is shown in its place too.
    const mine = sheets.filter(s => partOf(s) === p.id && (doc.sheets || s.boxes.length))
    return (
      <section key={p.id} className={`part-card${optional ? ' optional' : ''}`} aria-labelledby={`part-${p.id}`}>
        <h3 id={`part-${p.id}`}>{p.name}{optional && <small> optional</small>}</h3>
        <p className="question">{p.question}</p>
        <p><b>Put here:</b> {p.put}</p>
        <p className="hint"><b>Leave out:</b> {p.leave} <b>For:</b> {p.readers}</p>
        {mine.length > 0 && (
          <div className="row">
            {mine.map(s => <button key={s.id} aria-current={s.id === activeId(doc) ? 'page' : undefined} onClick={() => show(s.id)}><Icon name="open" /> {s.name}</button>)}
          </div>
        )}
        <div className="row">
          {p.types.map(t => <button key={t} disabled={full} onClick={() => add(t, p.id)}><Icon name="plus" /> {OFFER[t]}</button>)}
        </div>
      </section>
    )
  }
  return (
    <Modal title="The 4+1 views of this system" onClose={close}>
      <p className="hint">
        Philippe Kruchten's 4+1 view model (1995) describes one system from four sides, each for different readers,
        and ties them together with a few scenarios: the +1. Each view can hold several diagrams, and they are all
        saved together in one file. Start with the scenarios and the logical view; skip a view that adds nothing for a small system.
      </p>
      {doc.boxes.length > 0 && (
        <label className="check"><input type="checkbox" checked={copy} onChange={e => setCopy(e.target.checked)} /> Start a new diagram as a copy of the one on screen, when it is the same kind</label>
      )}
      <div className="parts">{PARTS.map(p => card(p))}{card(OVERVIEW, true)}</div>
      {full && <p className="hint">This project has the most diagrams it can hold ({MAX_SHEETS}).</p>}
    </Modal>
  )
}
