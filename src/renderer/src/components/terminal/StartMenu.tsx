import { useEffect, useState, type ReactNode } from 'react'
import type { AgentId, AgentStatus, ClaudeSession } from '../../../../shared/types'
import { addsLinkedFolders, AGENTS, agentName, continuedTitle, type ClaudeStart } from '../../agentStart'
import { addDirFlags } from '../../links'
import { api } from '../../ui'

// "New conversation with options…" in the terminal's + menu: pick the agent,
// conversation, mode, model and linked folders before starting it.

type Mode = 'default' | 'acceptEdits' | 'plan'

// The same three modes for every agent, each translated to the agent's own flags.
const MODES: Record<AgentId, { id: Mode; label: string; hint: string; flags: string[] }[]> = {
  claude: [
    { id: 'default', label: 'Normal', hint: 'Asks before editing files and running commands', flags: [] },
    { id: 'acceptEdits', label: 'Auto-accept edits', hint: 'Edits files without asking; still asks before commands', flags: ['--permission-mode', 'acceptEdits'] },
    { id: 'plan', label: 'Plan only', hint: 'Reads the code and proposes a plan; changes nothing', flags: ['--permission-mode', 'plan'] }
  ],
  codex: [
    { id: 'default', label: 'Normal', hint: 'Uses your Codex settings for what it may do', flags: [] },
    { id: 'acceptEdits', label: 'Auto-edit this folder', hint: 'Edits files in the project without asking; asks before anything else', flags: ['-s', 'workspace-write', '-a', 'on-request'] },
    { id: 'plan', label: 'Read only', hint: 'Reads the code and answers; changes nothing', flags: ['-s', 'read-only', '-a', 'never'] }
  ]
}

const CLAUDE_MODELS = [
  { id: 'claude-opus-5-5', label: 'Opus 5.5' },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5 (faster)' },
  { id: 'claude-fable-5-2', label: 'Fable 5.2 (most capable)' }
]

const short = (s: string): string => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > 34 ? `${t.slice(0, 33).trimEnd()}…` : t
}

export function StartOptions(props: {
  /** The agent picked in the Terminal tab's switch: selected first. */
  agent: AgentId
  linked?: { name: string; path: string }[]
  /** The Claude Code conversation "continue" would reopen (null: none, or it's already open). */
  findLast: () => Promise<ClaudeSession | null>
  onStart: (command: string, title: string) => void
  close: () => void
}): ReactNode {
  const [agent, setAgent] = useState<AgentId>(props.agent)
  const [mode, setMode] = useState<Mode>('default')
  const [model, setModel] = useState('')
  const [conversation, setConversation] = useState<ClaudeStart>('new')
  const [last, setLast] = useState<ClaudeSession | null | undefined>(undefined)
  const [status, setStatus] = useState<AgentStatus[]>([])
  useEffect(() => void props.findLast().then(setLast), [])
  useEffect(() => void api.agentsStatus().then(setStatus, () => setStatus([])), [])
  // Codex reads linked projects without being told (see addsLinkedFolders).
  const linked = addsLinkedFolders(agent) ? (props.linked ?? []) : []
  // Linked projects are readable by default; untick to start the agent with this folder only.
  const [off, setOff] = useState<Set<string>>(new Set())
  const dirs = linked.filter((l) => !off.has(l.path))
  const name = agentName(agent)
  const models = agent === 'claude' ? CLAUDE_MODELS : (status.find((s) => s.id === 'codex')?.models ?? [])
  const missing = (id: AgentId): boolean => status.some((s) => s.id === id && !s.installed)

  const pickAgent = (id: AgentId): void => {
    setAgent(id)
    setModel('') // model ids belong to one agent
  }

  const start = async (): Promise<void> => {
    const parts: string[] = [agent]
    let resumed = false
    if (conversation === 'continue') {
      if (AGENTS[agent].history) {
        const resume = last !== undefined ? last : await props.findLast()
        if (resume) parts.push('--resume', resume.id)
        resumed = !!resume
      } else {
        // Codex itself picks its most recent conversation in this folder.
        parts.push('resume', '--last')
        resumed = true
      }
    }
    if (model) parts.push(agent === 'claude' ? '--model' : '-m', model)
    parts.push(...(MODES[agent].find((m) => m.id === mode)?.flags ?? []))
    const tag = mode === 'plan' ? (agent === 'claude' ? ' (Plan)' : ' (Read only)') : mode === 'acceptEdits' ? ' (Auto-edit)' : ''
    const title = resumed ? continuedTitle(agent) : name
    props.onStart(parts.join(' ') + addDirFlags(dirs.map((d) => d.path)), `${title}${tag}`.slice(0, 48))
  }

  return (
    <div className="start-menu">
      <div className="menu-label">Agent</div>
      {/* Codex only once it's installed and signed in (hidden while that's checked); Claude Code always. */}
      {(Object.keys(AGENTS) as AgentId[]).filter((id) => id === 'claude' || status.some((s) => s.id === id && s.ready)).map((id) => (
        <label key={id} className="start-opt">
          <input type="radio" name="agent" checked={agent === id} onChange={() => pickAgent(id)} />
          <span>
            <b>{agentName(id)}</b>
            <small>
              {missing(id) ? 'Not found on this computer: install it first' : id === props.agent ? 'Picked in the toolbar' : 'Just for this terminal'}
            </small>
          </span>
        </label>
      ))}
      <div className="menu-label">Conversation</div>
      <label className="start-opt">
        <input type="radio" name="conv" checked={conversation === 'continue'} onChange={() => setConversation('continue')} />
        <span>
          <b>Continue the last one</b>
          <small>
            {!AGENTS[agent].history
              ? `${name} picks your most recent one in this folder`
              : last === undefined
                ? 'Looking…'
                : last
                  ? short(last.title || last.firstPrompt || 'Untitled conversation')
                  : 'None to continue (or it’s already open): starts a new one'}
          </small>
        </span>
      </label>
      <label className="start-opt">
        <input type="radio" name="conv" checked={conversation === 'new'} onChange={() => setConversation('new')} />
        <span>
          <b>Start a new one</b>
          <small>Fresh context; earlier ones stay in History</small>
        </span>
      </label>
      <div className="menu-label">Mode</div>
      {MODES[agent].map((m) => (
        <label key={m.id} className="start-opt">
          <input type="radio" name="mode" checked={mode === m.id} onChange={() => setMode(m.id)} />
          <span>
            <b>{m.label}</b>
            <small>{m.hint}</small>
          </span>
        </label>
      ))}
      {linked.length > 0 && (
        <>
          <div className="menu-label">{name} can also read</div>
          {linked.map((l) => (
            <label key={l.path} className="start-opt">
              <input
                type="checkbox"
                checked={!off.has(l.path)}
                onChange={() => {
                  const next = new Set(off)
                  if (next.has(l.path)) next.delete(l.path)
                  else next.add(l.path)
                  setOff(next)
                }}
              />
              <span>
                <b>{l.name}</b>
                <small>Linked project: {name} can read its code (it asks before editing there)</small>
              </span>
            </label>
          ))}
        </>
      )}
      <div className="menu-label">Model</div>
      <select className="input" value={model} onChange={(e) => setModel(e.target.value)}>
        <option value="">Default (from Settings)</option>
        {models.map((m) => (
          <option key={m.id} value={m.id}>
            {m.label}
          </option>
        ))}
      </select>
      <button
        className="btn primary start-go"
        onClick={() => {
          props.close()
          void start()
        }}
      >
        Start {name}
      </button>
    </div>
  )
}
