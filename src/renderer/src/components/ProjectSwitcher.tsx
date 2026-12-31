import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AppCtx, Route } from '../App'
import type { ProjectTab } from './ProjectView'
import { useWaitingProjects } from '../attention'
import { pendingForProject, useLinkStatuses } from '../links'
import { markDone } from '../help/progress'
import { customerName, KindBadge } from '../ui'

// Ctrl+K: jump to any project by typing part of its name. Each project opens
// on the tab you last used there (Terminal the first time). Typing also finds
// a project's tabs ("shop git") and the app's pages and actions.

const TAB_NAMES: [ProjectTab, string][] = [
  ['terminal', 'Terminal'],
  ['files', 'Files'],
  ['git', 'Git'],
  ['board', 'Features & bugs'],
  ['overview', 'Overview'],
  ['architecture', 'Architecture'],
  ['preview', 'Preview'],
  ['timeline', 'Deliveries'],
  ['time', 'Time'],
  ['env', 'Environment']
]

type Item = { key: string; label: string; sub?: string; run: () => void; projectId?: string }

export function ProjectSwitcher(props: { ctx: AppCtx; currentId: string | null; onClose: () => void }): ReactNode {
  const { db } = props.ctx
  const [q, setQ] = useState('')
  const [index, setIndex] = useState(0)
  const waiting = useWaitingProjects()
  const linkMap = useLinkStatuses()
  const box = useRef<HTMLInputElement>(null)

  const goTo = (r: Route): void => {
    props.onClose()
    props.ctx.go(r)
  }
  const list = useMemo((): Item[] => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    const hit = (hay: string): boolean => words.every((w) => hay.toLowerCase().includes(w))
    const live = db.projects.filter((p) => !p.archivedAt)
    const projects: Item[] = live
      .filter((p) => hit(`${p.name} ${customerName(db, p)} ${p.repo ?? ''}`))
      .sort((a, b) => Number(b.id !== props.currentId) - Number(a.id !== props.currentId) || a.name.localeCompare(b.name))
      .map((p) => ({ key: p.id, label: p.name, sub: customerName(db, p), projectId: p.id, run: () => open(p.id) }))
    if (words.length === 0) return projects
    const tabs: Item[] = live.flatMap((p) =>
      TAB_NAMES.filter(([, name]) => hit(`${p.name} ${name}`) && !hit(p.name)).map(([tab, name]) => ({
        key: `${p.id}-${tab}`,
        label: `${p.name} › ${name}`,
        sub: customerName(db, p),
        run: () => goTo({ view: 'project', id: p.id, tab })
      }))
    )
    const pages: Item[] = [
      { key: 'new', label: 'New project…', run: () => (props.onClose(), props.ctx.newProject()) },
      { key: 'dashboard', label: 'Dashboard', run: () => goTo({ view: 'dashboard' }) },
      { key: 'deliveries', label: 'Deliveries (all customers)', run: () => goTo({ view: 'timeline' }) },
      { key: 'customers', label: 'Customers', run: () => goTo({ view: 'customers' }) },
      { key: 'plugins', label: 'Claude Code plugins', run: () => goTo({ view: 'plugins' }) },
      { key: 'settings', label: 'Settings', run: () => goTo({ view: 'settings' }) }
    ].filter((x) => hit(x.label))
    return [...projects, ...tabs.slice(0, 12), ...pages]
  }, [q, db, props.currentId])

  useEffect(() => setIndex(0), [q])
  useEffect(() => box.current?.focus(), [])

  const open = (id: string): void => {
    markDone('switched')
    props.onClose()
    props.ctx.go({ view: 'project', id })
  }

  return (
    <div className="modal-backdrop switcher-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="switcher" role="dialog" aria-label="Switch project">
        <input
          ref={box}
          className="input switcher-input"
          placeholder="Go to a project, tab or page…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') props.onClose()
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setIndex((i) => Math.min(list.length - 1, i + 1))
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault()
              setIndex((i) => Math.max(0, i - 1))
            }
            if (e.key === 'Enter' && list[index]) list[index].run()
          }}
        />
        <div className="switcher-list" role="listbox">
          {list.length === 0 && <div className="muted small switcher-empty">Nothing matches.</div>}
          {list.map((item, i) => {
            const p = item.projectId ? db.projects.find((x) => x.id === item.projectId) : undefined
            const pending = p ? pendingForProject(db, p.id, linkMap) : 0
            return (
              <button
                key={item.key}
                role="option"
                aria-selected={i === index}
                className={`switcher-item ${i === index ? 'on' : ''}`}
                onMouseEnter={() => setIndex(i)}
                onClick={item.run}
              >
                {p && <KindBadge kind={p.kind} />}
                <span className="switcher-name">{item.label}</span>
                {item.sub && <span className="muted small">{item.sub}</span>}
                <span className="grow" />
                {pending > 0 && (
                  <span className="link-chip-count" title="Its linked API changed">
                    API {pending}
                  </span>
                )}
                {p && waiting.has(p.id) && <span className="waiting-dot" title="Claude Code is waiting for you" />}
                {p && p.id === props.currentId && <span className="muted small">current</span>}
              </button>
            )
          })}
        </div>
        <div className="switcher-foot muted small">↑↓ to choose · Enter to open · Esc to close</div>
      </div>
    </div>
  )
}
