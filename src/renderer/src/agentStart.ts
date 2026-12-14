import type { AgentId, ClaudeSession, Database } from '../../shared/types'
import { addDirFlags } from './links'
import { api } from './ui'

// Starting a coding agent in a project (Claude Code or Codex): carry on with
// the last conversation or start a new one (New conversation / Continue in the
// Terminal tab). Linked projects are added with --add-dir so the agent can read
// them too. Settings picks the agent; a project can pick its own.

export type ClaudeStart = 'continue' | 'new'

/** What the Terminal tab needs to know about each agent. */
export const AGENTS: Record<AgentId, {
  name: string
  /** Vibeloft reads its past conversations (History, Continue, tab names). */
  history: boolean
  /** It reports prompt sent / finished itself (Claude Code's hooks); otherwise the Terminal tab watches typing and silence. */
  hooks: boolean
}> = {
  claude: { name: 'Claude Code', history: true, hooks: true },
  codex: { name: 'Codex', history: false, hooks: false }
}

export const agentName = (agent: AgentId | null | undefined): string => AGENTS[agent ?? 'claude'].name

/** The agent a project's terminals start: the project's own choice, else Settings, else Claude Code. */
export function projectAgent(db: Database, projectId: string): AgentId {
  return db.projects.find((p) => p.id === projectId)?.agent ?? db.settings.agent ?? 'claude'
}

/** Whether the agent is told about linked projects' folders (Claude Code: --add-dir). Codex reads them anyway. */
export const addsLinkedFolders = (agent: AgentId): boolean => agent === 'claude'

/** Folders of projects linked to this one. */
export function linkedFolders(db: Database, projectId: string): { name: string; path: string }[] {
  return db.links
    .filter((l) => l.consumerId === projectId || l.providerId === projectId)
    .map((l) => db.projects.find((p) => p.id === (l.consumerId === projectId ? l.providerId : l.consumerId)))
    .filter((p): p is NonNullable<typeof p> => !!p?.localPath)
    .map((p) => ({ name: p.name, path: p.localPath! }))
}

/**
 * The Claude Code conversation "continue" should reopen: the project's most
 * recent one started in a terminal (VS Code's own conversations are left to
 * History), unless it's already open in a terminal here.
 */
export async function conversationToContinue(projectId: string, openIds: Set<string>): Promise<ClaudeSession | null> {
  const list = await api.claudeSessions(projectId).catch(() => [] as ClaudeSession[])
  const latest = list.find((s) => !s.fromEditor)
  return latest && !openIds.has(latest.id) ? latest : null
}

/** Tab name for a conversation carried on from before (Continue, History, Reopen). */
export const continuedTitle = (agent: AgentId): string => `${agentName(agent)} (continued)`
export const CONTINUED = continuedTitle('claude')

/** The command and tab title for starting the project's agent the way you prefer. */
export async function agentCommand(
  db: Database,
  projectId: string,
  openIds: Set<string>,
  how: ClaudeStart
): Promise<{ command: string; title: string }> {
  const agent = projectAgent(db, projectId)
  if (agent === 'codex') {
    // Vibeloft doesn't read Codex's history yet: Codex itself picks the most recent conversation in this folder.
    // No --add-dir: Codex can already read linked projects, and its --add-dir (write access) stops Codex
    // from starting at all when its sandbox is read-only.
    return how === 'continue' ? { command: 'codex resume --last', title: continuedTitle(agent) } : { command: 'codex', title: agentName(agent) }
  }
  const dirs = addDirFlags(linkedFolders(db, projectId).map((d) => d.path))
  const resume = how === 'continue' ? await conversationToContinue(projectId, openIds) : null
  return {
    command: `claude${resume ? ` --resume ${resume.id}` : ''}${dirs}`,
    title: resume ? CONTINUED : 'Claude Code'
  }
}
