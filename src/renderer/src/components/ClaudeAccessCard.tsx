import { useEffect, useState, type ReactNode } from 'react'
import type { AccessScope, ClaudeAccess } from '../../../shared/types'
import { Icon } from '../icons'
import { api } from '../ui'
import { Term } from '../help/Term'

// "Claude's access": what Claude Code may do in this project, read from its own
// settings files (yours, the project's shared one, your local one for the
// project, and any your organisation installed). Read only.

const MODES: Record<string, { label: string; text: string; tone: 'ok' | 'warn' | 'bad' }> = {
  default: { label: 'Asks first', text: 'Asks before editing files or running commands, except what’s allowed below.', tone: 'ok' },
  acceptEdits: { label: 'Edits without asking', text: 'Edits files without asking; still asks before running commands.', tone: 'warn' },
  auto: { label: 'Auto mode', text: 'A safety check reviews each action: routine work runs without asking, risky actions are blocked or asked about.', tone: 'ok' },
  plan: { label: 'Plan only', text: 'Reads and suggests; changes nothing until you approve a plan.', tone: 'ok' },
  dontAsk: { label: 'Never asks, refuses', text: 'Doesn’t ask: anything not allowed below is refused.', tone: 'ok' },
  bypassPermissions: { label: 'Never asks', text: 'Runs every command and edits every file without asking.', tone: 'bad' }
}

export const SCOPE_LABEL: Record<AccessScope, string> = {
  user: 'Your settings (all projects)',
  project: 'Project (shared in git)',
  local: 'Project (only you)',
  managed: 'Your organisation'
}

const RULE_GROUPS: { kind: 'allow' | 'ask' | 'deny'; label: string }[] = [
  { kind: 'allow', label: 'Allowed without asking' },
  { kind: 'ask', label: 'Always asks' },
  { kind: 'deny', label: 'Blocked' }
]

const openFile = (projectId: string, rel: string): void => void window.dispatchEvent(new CustomEvent('vibeloft:open-file', { detail: { projectId, rel } }))

export function ClaudeAccessCard({ projectId }: { projectId: string }): ReactNode {
  const [access, setAccess] = useState<ClaudeAccess | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    const load = (): void =>
      void api.claudeAccess(projectId).then(
        (a) => live && (setAccess(a), setError(null)),
        (e) => live && setError(String((e as Error)?.message ?? e))
      )
    load()
    // The project's own settings and MCP servers live in the folder: re-read when they change.
    const off = api.onFilesChanged((e) => {
      if (e.projectId === projectId && e.paths.some((p) => p === '.mcp.json' || p === '.claude' || p.startsWith('.claude/'))) load()
    })
    // Your own settings live outside the project: re-read now and then too.
    const t = setInterval(load, 60_000)
    return () => {
      live = false
      off()
      clearInterval(t)
    }
  }, [projectId])

  if (error) {
    return (
      <section className="card access-card">
        <h3>Claude’s access</h3>
        <p className="muted small">{error}</p>
      </section>
    )
  }
  if (!access) return null

  const mode = MODES[access.mode] ?? { label: access.mode, text: 'A permission mode Vibeloft doesn’t know yet.', tone: 'warn' as const }
  const projectFile = access.sources.find((s) => s.scope === 'project')
  const broken = access.sources.filter((s) => s.exists && !s.valid)

  return (
    <section className="card access-card">
      <div className="card-head">
        <h3>Claude’s access</h3>
        <span className={`pill ${mode.tone}`} title={access.modeScope ? `Set in: ${SCOPE_LABEL[access.modeScope]}` : 'Claude Code’s default'}>
          {mode.label}
        </span>
      </div>
      <p className="small">{mode.text}</p>
      {access.mode === 'bypassPermissions' && access.bypassDisabled && <p className="muted small">Your organisation has turned this mode off, so Claude still asks.</p>}

      {access.warnings.length > 0 && (
        <ul className="access-warnings">
          {access.warnings.map((w) => (
            <li key={w} className="warn-text small">
              <Icon name="alert" size={13} /> {w}
            </li>
          ))}
        </ul>
      )}
      {broken.map((s) => (
        <p key={s.path} className="bad-text small">
          {SCOPE_LABEL[s.scope]}: <code>{s.path}</code> isn’t valid JSON, so Claude Code ignores it.
        </p>
      ))}

      <dl className="details access-details">
        {RULE_GROUPS.map((g) => {
          const list = access.rules.filter((r) => r.kind === g.kind)
          return (
            <div key={g.kind} className="access-row">
              <dt>{g.label}</dt>
              <dd>
                {list.length === 0 ? (
                  <span className="muted">None</span>
                ) : (
                  <button className="link" onClick={() => setOpen(open === g.kind ? null : g.kind)} aria-expanded={open === g.kind}>
                    {list.length} rule{list.length === 1 ? '' : 's'} <Icon name={open === g.kind ? 'chevronDown' : 'chevronRight'} size={12} />
                  </button>
                )}
              </dd>
              {open === g.kind && (
                <ul className="access-rules">
                  {list.map((r, i) => (
                    <li key={i}>
                      <code>{r.rule}</code> <span className="muted small">{SCOPE_LABEL[r.scope]}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )
        })}
      </dl>
      <details className="access-advanced">
        <summary>Tools, hooks and other settings</summary>
      <dl className="details access-details">
        <div className="access-row">
          <dt>
            Tools (<Term id="mcp">MCP</Term>)
          </dt>
          <dd>
            {access.mcp.length === 0 ? (
              <span className="muted">None</span>
            ) : (
              <span className="chips">
                {access.mcp.map((m) => (
                  <span key={`${m.scope}-${m.name}`} className="chip" title={`${m.kind} server · ${SCOPE_LABEL[m.scope]}`}>
                    {m.name}
                  </span>
                ))}
              </span>
            )}
          </dd>
        </div>
        {access.autoMode && (
          <div className="access-row">
            <dt>Auto mode</dt>
            <dd title={SCOPE_LABEL[access.autoMode.scope]}>
              Set up{access.autoMode.softDeny ? ` · ${access.autoMode.softDeny} extra rule${access.autoMode.softDeny === 1 ? '' : 's'} it blocks or asks about` : ''}
              <span className="muted small"> (switch to it with Shift+Tab)</span>
            </dd>
          </div>
        )}
        {access.hooks.length > 0 && (
          <div className="access-row">
            <dt>
              <Term id="hooks" />
            </dt>
            <dd title={access.hooks.map((h) => `${h.event} (${h.count}) · ${SCOPE_LABEL[h.scope]}`).join('\n')}>
              {access.hooks.reduce((n, h) => n + h.count, 0)} on {[...new Set(access.hooks.map((h) => h.event))].join(', ')}
            </dd>
          </div>
        )}
        {access.dirs.length > 0 && (
          <div className="access-row">
            <dt>Other folders</dt>
            <dd>
              {access.dirs.map((d) => (
                <code key={d.path} title={SCOPE_LABEL[d.scope]}>
                  {d.path}
                </code>
              ))}
            </dd>
          </div>
        )}
      </dl>
      </details>

      <div className="row gap-s wrap access-actions">
        {projectFile?.exists && (
          <button className="btn small-btn" onClick={() => openFile(projectId, '.claude/settings.json')}>
            Open project settings
          </button>
        )}
        {access.hasMcpFile && (
          <button className="btn small-btn" onClick={() => openFile(projectId, '.mcp.json')}>
            Open .mcp.json
          </button>
        )}
      </div>
      <p className="muted small access-note">
        Read from Claude Code’s settings files; Vibeloft doesn’t change them. Vibeloft’s own hooks only report status (working, waiting, done) and aren’t listed.
        Change the mode inside Claude Code with Shift+Tab, or with /permissions.
      </p>
    </section>
  )
}
