import { useEffect, useState, type ReactNode } from 'react'
import type { MiloraProject } from '../../../shared/types'
import type { AppCtx } from '../App'
import { Icon } from '../icons'
import { api, Field } from '../ui'
import { Dropdown } from './terminal/Dropdown'

// Milora, a self-hosted project management app. Vibeloft keeps its address in
// settings and the personal token in the system keychain (src-tauri/src/milora.rs),
// gives the coding agents it starts Milora's MCP server, and links a project to
// a Milora project so the prompts below know which one to read.

const errText = (e: unknown): string => String((e as Error)?.message ?? e)

/** Settings › Setup › Milora: connect with the server address and a personal token. */
export function MiloraCard({ ctx }: { ctx: AppCtx }): ReactNode {
  const saved = ctx.db.settings.miloraUrl ?? ''
  const [connected, setConnected] = useState<boolean | null>(null)
  const [url, setUrl] = useState(saved)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<string | null>(null)

  useEffect(() => void api.miloraStatus().then((s) => setConnected(s.connected), () => setConnected(false)), [])

  const connect = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const r = await api.miloraConnect(url, token)
      ctx.setDb(r.db)
      setToken('')
      setConnected(true)
      setResult(`${r.user ? ` as ${r.user}` : ''} · ${r.projects} project${r.projects === 1 ? '' : 's'}`)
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
      setResult(null)
    } catch (e) {
      setError(errText(e))
    }
  }

  return (
    <section className="card">
      <h3>Milora</h3>
      <p className="muted small">
        Connect your Milora so Claude Code and Codex can read and update its tasks: link a project to a Milora project under Edit project, then use the{' '}
        <b>Milora</b> menu in the Terminal tab’s Prompts bar. Vibeloft keeps the token in the system keychain and gives it only to the agents it starts in
        project terminals.
      </p>
      {connected ? (
        <>
          <p>
            <Icon name="check" size={14} /> Connected to <code>{saved}</code>
            {result}
          </p>
          <p className="muted small">Claude Code and Codex conversations you open from now on get Milora; ones already open don’t until you start them again.</p>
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

/** Edit project: which Milora project this one belongs to. Hidden until Milora is connected. */
export function MiloraProjectField(props: { ctx: AppCtx; value: string | null | undefined; onChange: (id: string | null) => void }): ReactNode {
  const on = !!props.ctx.db.settings.miloraUrl
  const [list, setList] = useState<MiloraProject[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (on) api.miloraProjects().then(setList, (e) => setError(errText(e)))
  }, [on])
  if (!on && !props.value) return null
  const missing = props.value && list && !list.some((p) => p.id === props.value)
  return (
    <Field label="Milora project" hint="Claude Code and Codex read its tasks through Milora: see the Milora menu in the Terminal tab’s Prompts bar.">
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

const NOT_CONNECTED =
  "If the Milora tools aren't available, say so and tell me: conversations opened before Milora was connected don't have it, so start or continue one in a new terminal tab; otherwise check Vibeloft's Settings › Setup › Milora."

export const miloraPrompts = (projectId: string): { label: string; hint: string; text: string }[] => [
  {
    label: 'Pick up a task',
    hint: 'List your open tasks, take one and plan it',
    text: `Use the Milora tools (the "milora" MCP server) for Milora project ${projectId}. List its open tasks that are mine or that nobody has, with their number (ref), status and due date, most urgent first, and ask me which one to work on. Don't change anything in Milora or in the code until I answer. Once I pick one: read it with get_task, take it with pick_up_task if nobody has it, then make a short plan for this codebase and wait for my OK before changing files. Put the task's ref (like ABC-12) in branch names and commit messages. ${NOT_CONNECTED}`
  },
  {
    label: 'Report back',
    hint: 'Comment on the task and move it to review',
    text: `Report back to Milora on the task we're working on (Milora tools, the "milora" MCP server; project ${projectId}). If you don't know which task it is, ask me. First show me the comment: what changed and why, what to test, and anything left open. After I OK it, post it with add_comment and move the task to the project's review status (or the next status if it has none) with set_task_status. Don't mark it done. ${NOT_CONNECTED}`
  },
  {
    label: 'My inbox',
    hint: 'Comments that mention you',
    text: `Check my Milora inbox with the Milora tools (the "milora" MCP server): list the comments that mention me, newest first, with the task or incident each is on, and say which need an answer from me. Don't change anything. ${NOT_CONNECTED}`
  }
]

/** The Terminal tab's Milora menu: prompts for the project's linked Milora project. */
export function MiloraMenu(props: { miloraProjectId: string; onSend: (text: string, title: string) => void }): ReactNode {
  return (
    <Dropdown label={<>Milora</>} title="Work on this project’s Milora tasks" align="left" width={320}>
      {(close) => (
        <div className="new-menu">
          {miloraPrompts(props.miloraProjectId).map((p) => (
            <button
              key={p.label}
              role="menuitem"
              onClick={() => {
                close()
                props.onSend(p.text, `Milora: ${p.label}`)
              }}
            >
              <b>{p.label}</b>
              <span>{p.hint}</span>
            </button>
          ))}
        </div>
      )}
    </Dropdown>
  )
}
