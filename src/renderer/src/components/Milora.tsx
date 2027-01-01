import { useEffect, useState, type ReactNode } from 'react'
import type { MiloraHealth, MiloraProject, MiloraProjectDetail, MiloraTask } from '../../../shared/types'
import type { AppCtx } from '../App'
import { Icon } from '../icons'
import { api, dueLabel, Field } from '../ui'
import type { AskClaude } from './ProjectView'

// Milora, a self-hosted project management app (src-tauri/src/milora.rs). Vibeloft
// keeps its address in settings and the personal token in the system keychain. A
// project linked to a Milora project shows its tasks on the Overview (start one
// with Claude Code, change its status) and its health on the dashboard. Nothing is
// stored: each view asks Milora.

const errText = (e: unknown): string => String((e as Error)?.message ?? e)

/** Settings › Setup › Milora: connect with the server address and a personal token. */
export function MiloraCard({ ctx }: { ctx: AppCtx }): ReactNode {
  const saved = ctx.db.settings.miloraUrl ?? ''
  const [connected, setConnected] = useState<boolean | null>(null)
  const [url, setUrl] = useState(saved)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [projects, setProjects] = useState<number | null>(null)

  useEffect(() => void api.miloraStatus().then((s) => setConnected(s.connected), () => setConnected(false)), [])

  const connect = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const r = await api.miloraConnect(url, token)
      ctx.setDb(r.db)
      setToken('')
      setConnected(true)
      setProjects(r.projects)
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
    }
  }
  const disconnect = async (): Promise<void> => {
    setError(null)
    try {
      ctx.setDb(await api.miloraDisconnect())
      setConnected(false)
      setProjects(null)
    } catch (e) {
      setError(errText(e))
    }
  }

  const user = ctx.db.settings.miloraUser
  return (
    <section className="card">
      <h3>Milora</h3>
      <p className="muted small">
        Connect your Milora to see a project’s Milora tasks on its Overview (start one with Claude Code, change its status) and each project’s Milora health on
        the dashboard. Link a project to a Milora project under Edit project. Vibeloft keeps the token in the system keychain.
      </p>
      {connected ? (
        <>
          <p>
            <Icon name="check" size={14} /> Connected to <code>{saved}</code>
            {user ? ` as ${user}` : ''}
            {projects !== null ? ` · ${projects} project${projects === 1 ? '' : 's'}` : ''}
          </p>
          <button className="btn" onClick={() => void disconnect()}>
            Disconnect
          </button>
        </>
      ) : (
        connected === false && (
          <>
            <ol className="small">
              <li>Ask a Milora organisation admin to allow MCP for you.</li>
              <li>In Milora, open your account page and make a token (for example “Vibeloft on my laptop”). Copy it: Milora shows it only once.</li>
              <li>Enter your Milora’s address and the token here.</li>
            </ol>
            <Field label="Milora address" hint="The address you open Milora at.">
              <input className="input" type="url" value={url} placeholder="https://pm.example.com" onChange={(e) => setUrl(e.target.value)} />
            </Field>
            <Field label="Token" hint="Starts with milora_. Revoke it on your Milora account page at any time.">
              <input className="input" type="password" autoComplete="off" value={token} placeholder="milora_…" onChange={(e) => setToken(e.target.value)} />
            </Field>
            <button className="btn primary" disabled={busy || !url.trim() || !token.trim()} onClick={() => void connect()}>
              {busy ? 'Connecting…' : 'Connect'}
            </button>
          </>
        )
      )}
      {error && <p className="small warn-text">{error}</p>}
    </section>
  )
}

/** The Milora projects you're on (null until loaded; stays null when Milora isn't connected). */
export function useMiloraProjects(on: boolean): { list: MiloraProject[] | null; error: string | null } {
  const [list, setList] = useState<MiloraProject[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (on) api.miloraProjects().then(setList, (e) => setError(errText(e)))
  }, [on])
  return { list, error }
}

const HEALTH: Record<MiloraHealth, [tone: string, label: string]> = { ok: ['ok', 'On track'], risk: ['warn', 'At risk'], off: ['bad', 'Off track'] }

/** Milora's health for a project, with its reason on hover. */
export function MiloraHealthPill(props: { health: MiloraHealth; why: string }): ReactNode {
  const [tone, label] = HEALTH[props.health] ?? ['', props.health]
  return (
    <span className={`pill ${tone}`} title={`Milora: ${props.why}`}>
      {label}
    </span>
  )
}

/** Edit project: which Milora project this one belongs to. Hidden until Milora is connected. */
export function MiloraProjectField(props: { ctx: AppCtx; value: string | null | undefined; onChange: (id: string | null) => void }): ReactNode {
  const on = !!props.ctx.db.settings.miloraUrl
  const { list, error } = useMiloraProjects(on)
  if (!on && !props.value) return null
  const missing = props.value && list && !list.some((p) => p.id === props.value)
  return (
    <Field label="Milora project" hint="Its tasks show on this project’s Overview, and its health on the dashboard.">
      <select className="input" value={props.value ?? ''} onChange={(e) => props.onChange(e.target.value || null)}>
        <option value="">None</option>
        {list?.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
            {p.customer ? ` (${p.customer})` : ''}
          </option>
        ))}
        {props.value && (!list || missing) && (
          <option value={props.value}>{!on ? 'Linked (connect Milora to see its name)' : list ? 'A project you’re not on' : error ? 'Linked' : 'Loading…'}</option>
        )}
      </select>
      {error && <span className="small warn-text">{error}</span>}
    </Field>
  )
}

/** The branch a task is built on: its number and the start of its title ("abc-12-fix-login"). */
export const taskBranch = (t: MiloraTask): string =>
  `${t.ref}-${t.title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 48).replace(/-+$/, '')

/** What Claude Code is asked when you plan or build a Milora task (like workPrompt for bugs and features). */
export function miloraTaskPrompt(t: MiloraTask, mode: 'plan' | 'build'): string {
  const task = `Milora task ${t.ref}: ${t.title}${t.description ? `\n\n${t.description}` : ''}`
  if (mode === 'plan') return `Turn this task into a short spec and an implementation plan for this codebase: acceptance criteria, files to change, risks. Do not change files yet.\n\n${task}`
  return `Work on this task in the codebase. First switch to a git branch named ${taskBranch(t)} (create it from the current branch if it doesn't exist). Keep changes focused, follow the existing code style, and run the project's tests or type check if there are any. Summarize what you changed at the end. Do not commit; commit messages for this work should start with ${t.ref}.\n\n${task}`
}

const STAGE_ORDER = { active: 0, todo: 1, done: 2 }
const LIMIT = 8

/** The Overview's Milora card: the linked project's health and open tasks. */
export function MiloraTasksCard(props: { ctx: AppCtx; miloraProjectId: string; ask: AskClaude }): ReactNode {
  const { miloraProjectId: id } = props
  const me = props.ctx.db.settings.miloraUser
  const [p, setP] = useState<MiloraProjectDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [all, setAll] = useState(false)

  // Doesn't clear the error: after a refused change, Milora's message stays while the list reloads.
  const load = (): void => void api.miloraProject(id).then(setP, (e) => setError(errText(e)))
  useEffect(load, [id])

  /** Run a change to one task, then show Milora's view of the project again. */
  const act = async (taskId: string, run: () => Promise<unknown>): Promise<void> => {
    setBusy(taskId)
    setError(null)
    try {
      await run()
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(null)
      load()
    }
  }
  const start = (t: MiloraTask, mode: 'plan' | 'build'): Promise<void> =>
    act(t.id, async () => {
      const full = await api.miloraTask(t.id)
      // Building a task nobody has takes it, as Milora's "Pick up" does: it moves to under way, in your name.
      if (mode === 'build' && !t.assignee) await api.miloraPickUp(t.id)
      props.ask(miloraTaskPrompt(full, mode), mode, `Claude Code (${mode === 'plan' ? 'Plan' : 'Build'} ${t.ref})`)
    })

  const mine = (t: MiloraTask): number => (me && t.assignee === me ? 0 : 1)
  const open = (p?.tasks ?? [])
    .filter((t) => t.stage !== 'done')
    .sort((a, b) => mine(a) - mine(b) || STAGE_ORDER[a.stage] - STAGE_ORDER[b.stage] || (a.due ?? '9999').localeCompare(b.due ?? '9999'))
  const shown = all ? open : open.slice(0, LIMIT)

  return (
    <section className="card">
      <div className="card-head">
        <h3>Milora{p ? `: ${p.name}` : ''}</h3>
        <div className="row gap-s">
          {p && <MiloraHealthPill health={p.health} why={p.why} />}
          <button className="icon-btn" title="Refresh" aria-label="Refresh Milora tasks" onClick={() => (setError(null), load())}>
            <Icon name="refresh" size={14} />
          </button>
          {p && (
            <button className="link" onClick={() => api.openUrl(p.href)}>
              Open in Milora <Icon name="external" size={12} />
            </button>
          )}
        </div>
      </div>
      {p && p.health !== 'ok' && <p className="muted small">{p.why}</p>}
      {error && <p className="small warn-text">{error}</p>}
      {!p && !error && <p className="muted small">Loading…</p>}
      {p && open.length === 0 && <p className="muted">No open tasks in Milora.</p>}
      {p && shown.length > 0 && (
        <ul className="list">
          {shown.map((t) => {
            const due = t.due ? dueLabel(t.due) : null
            return (
              <li key={t.id}>
                <span className="muted small">{t.ref}</span>
                <span className="grow" title={t.title}>
                  {t.title}
                  <span className="muted small">
                    {' · '}
                    {t.assignee ?? 'Nobody'}
                    {t.blockedBy.length > 0 && ' · blocked'}
                  </span>
                </span>
                {due && <span className={`small ${due.tone === 'ok' ? 'muted' : `${due.tone}-text`}`}>{due.text}</span>}
                <select
                  className="input small-select"
                  aria-label={`Status of ${t.ref}`}
                  disabled={busy === t.id}
                  value={p.statuses.find((s) => s.name === t.status)?.id ?? ''}
                  onChange={(e) => void act(t.id, () => api.miloraSetStatus(t.id, e.target.value))}
                >
                  {p.statuses.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <button className="btn small-btn" disabled={busy === t.id} title="Ask Claude Code for a plan; nothing changes in Milora" onClick={() => void start(t, 'plan')}>
                  Plan
                </button>
                <button
                  className="btn small-btn primary"
                  disabled={busy === t.id}
                  title={t.assignee ? 'Build it with Claude Code on its own branch' : 'Take the task in Milora and build it with Claude Code on its own branch'}
                  onClick={() => void start(t, 'build')}
                >
                  Build
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {open.length > LIMIT && (
        <button className="link" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${open.length}`}
        </button>
      )}
    </section>
  )
}
