import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { kindInfo } from './kinds'
import { Icon } from './icons'
import type { Database, Milestone, Project, WorkItem } from '../../shared/types'
import type { AppCtx } from './App'

export const api = window.vibe

/** Ask OK/Cancel. tauri-plugin-dialog swaps window.confirm for an async native dialog, so a bare `if (!confirm())` never waits. */
export const confirmed = (message: string): Promise<boolean> =>
  Promise.resolve(confirm(message) as boolean | Promise<boolean>).then((ok) => ok === true, () => false)

/** True while the window is at least `px` CSS pixels wide. */
export function useWide(px: number): boolean {
  const q = `(min-width: ${px}px)`
  return useSyncExternalStore(
    (cb) => {
      const m = matchMedia(q)
      m.addEventListener('change', cb)
      return () => m.removeEventListener('change', cb)
    },
    () => matchMedia(q).matches
  )
}

export const uid = (): string => crypto.randomUUID()
export const nowIso = (): string => new Date().toISOString()
export const today = (): string => new Date().toISOString().slice(0, 10)

export function daysUntil(date: string): number {
  const d = new Date(`${date}T00:00:00`)
  const t = new Date()
  t.setHours(0, 0, 0, 0)
  return Math.round((d.getTime() - t.getTime()) / 86_400_000)
}

export function dueLabel(date: string): { text: string; tone: 'bad' | 'warn' | 'ok' } {
  const d = daysUntil(date)
  if (d < 0) return { text: `${-d}d overdue`, tone: 'bad' }
  if (d === 0) return { text: 'Due today', tone: 'bad' }
  if (d <= 7) return { text: `${d}d left`, tone: 'warn' }
  return { text: `${d}d left`, tone: 'ok' }
}

export function relTime(iso: string | null): string {
  if (!iso) return '—'
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`
  return new Date(iso).toLocaleDateString()
}

export function fmtDate(date: string): string {
  return new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

export interface ProjectStats {
  openBugs: number
  criticalBugs: number
  featuresInProgress: number
  openFeatures: number
  doneItems: number
  totalItems: number
  nextMilestone: Milestone | null
}

export function projectStats(db: Database, projectId: string): ProjectStats {
  const items = db.workItems.filter((w) => w.projectId === projectId)
  const open = (w: WorkItem): boolean => w.status !== 'done'
  const next =
    db.milestones
      .filter((m) => m.projectId === projectId && m.status !== 'delivered')
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0] ?? null
  return {
    openBugs: items.filter((w) => w.kind === 'bug' && open(w)).length,
    criticalBugs: items.filter((w) => w.kind === 'bug' && open(w) && (w.priority === 'critical' || w.priority === 'high')).length,
    featuresInProgress: items.filter((w) => w.kind === 'feature' && (w.status === 'in_progress' || w.status === 'review')).length,
    openFeatures: items.filter((w) => w.kind === 'feature' && open(w)).length,
    doneItems: items.filter((w) => !open(w)).length,
    totalItems: items.length,
    nextMilestone: next
  }
}

export function customerName(db: Database, p: Project): string {
  return db.customers.find((c) => c.id === p.customerId)?.name ?? 'No customer'
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
/** Open modals, newest last: only the top one answers Esc. */
const openModals: object[] = []

/** A dialog that keeps focus inside, gives it back when it closes, and asks before
 *  Esc, the close button or a click outside throws away something the user typed. */
export function Modal(props: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }): ReactNode {
  const box = useRef<HTMLDivElement>(null)
  const dirty = useRef(false)
  const close = useRef(props.onClose)
  close.current = props.onClose
  // Read while rendering, before an autoFocus inside the dialog moves focus.
  const [opener] = useState(() => document.activeElement as HTMLElement | null)

  useEffect(() => {
    const me = {}
    openModals.push(me)
    const el = box.current
    if (el && !el.contains(document.activeElement)) {
      const first = el.querySelector<HTMLElement>('.modal-body ' + FOCUSABLE.split(', ').join(', .modal-body ')) ?? el
      first.focus()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (openModals[openModals.length - 1] !== me || !el) return
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault()
        void tryClose()
      } else if (e.key === 'Tab') {
        const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null)
        if (items.length === 0) return
        const [first, last] = [items[0], items[items.length - 1]]
        if (!el.contains(document.activeElement)) {
          e.preventDefault()
          first.focus()
        } else if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      openModals.splice(openModals.indexOf(me), 1)
      if (opener?.isConnected) opener.focus()
    }
  }, [])

  async function tryClose(): Promise<void> {
    if (dirty.current && !(await confirmed('Close without saving? What you typed will be lost.'))) return
    close.current()
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && void tryClose()}>
      <div
        ref={box}
        className={`modal ${props.wide ? 'wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
        tabIndex={-1}
        onInput={() => (dirty.current = true)}
        onChange={() => (dirty.current = true)}
      >
        <div className="modal-head">
          <h2>{props.title}</h2>
          <button className="icon-btn" onClick={() => void tryClose()} aria-label="Close">
            <Icon name="close" size={16} />
          </button>
        </div>
        <div className="modal-body">{props.children}</div>
        {props.footer && <div className="modal-foot">{props.footer}</div>}
      </div>
    </div>
  )
}

export function Field(props: { label: string; children: ReactNode; hint?: string }): ReactNode {
  return (
    <label className="field">
      <span className="field-label">{props.label}</span>
      {props.children}
      {props.hint && <span className="field-hint">{props.hint}</span>}
    </label>
  )
}

export function KindBadge({ kind }: { kind: Project['kind'] }): ReactNode {
  const k = kindInfo(kind)
  return (
    <span className={`badge kind kind-${k.id}`} title={k.label}>
      {k.short}
    </span>
  )
}

export function Empty(props: { title: string; text?: string; action?: ReactNode }): ReactNode {
  return (
    <div className="empty">
      <h3>{props.title}</h3>
      {props.text && <p>{props.text}</p>}
      {props.action}
    </div>
  )
}

/** Pick the project's code folder and save it. */
export async function chooseFolder(ctx: AppCtx, project: Project): Promise<void> {
  const folder = await api.pickFolder()
  if (!folder) return
  // The same detection as the project form: repository, type and tech stack.
  const info = await api.inspectFolder(folder).catch(() => null)
  ctx.setDb(
    await api.saveProject({
      ...project,
      localPath: folder,
      repo: project.repo ?? info?.repo ?? null,
      kind: info?.kind ?? project.kind,
      techStack: project.techStack.length ? project.techStack : (info?.techStack ?? [])
    })
  )
}

/** The empty state of a tab that needs the project's folder, with the button that fixes it. */
export function NoFolder(props: { ctx: AppCtx; project: Project; text: string }): ReactNode {
  return (
    <Empty
      title="No folder yet"
      text={props.text}
      action={
        <button className="btn primary" onClick={() => void chooseFolder(props.ctx, props.project)}>
          Choose folder…
        </button>
      }
    />
  )
}
