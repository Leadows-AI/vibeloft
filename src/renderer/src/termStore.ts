import { FitAddon } from '@xterm/addon-fit'
import { isDarkColor, MONO, MONO_SIZE, MONO_WEIGHT, monoReady, monoSizeSetting, TERM_BG, termColors } from './fonts'
import { SearchAddon } from '@xterm/addon-search'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Terminal, type ITheme } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { useSyncExternalStore } from 'react'
import type { AgentId, CheckpointChange, TerminalInfo } from '../../shared/types'
import { setProjectWaiting, setWorkingProjects } from './attention'
import { scanForUrls } from './previewUrls'
import { clearNotices, clearTransient, noticeFromFailure, noticeFromHook, scanClaudeOutput, setClaudeStatus } from './claudeNotices'
import { markDone } from './help/progress'
import { AGENTS, agentName } from './agentStart'
import { api } from './ui'

// Each terminal's xterm instance lives here for the whole app session, so its
// screen and scrollback survive switching tabs and projects. The visible
// panel just moves the terminal's element into place.

interface Session {
  info: TerminalInfo
  term: Terminal
  fit: FitAddon
  el: HTMLDivElement
  opened: boolean
  /** The agent finished or is waiting for you, and you haven't looked yet. */
  waiting: boolean
  busy: boolean
  idleTimer: ReturnType<typeof setTimeout> | null
  search: SearchAddon
  /** What you've typed since the last Enter (to label checkpoints). */
  typed: string
  /** The agent's current turn: started when you send a prompt. */
  turn: { checkpoint: string | null; prompt: string; sawOutput: boolean; timer: ReturnType<typeof setTimeout> | null } | null
  /** Files the agent changed in its last finished turn. */
  lastTurn: TurnSummary | null
  /** When this terminal started (to find which conversation it writes to). */
  startedAt: number
  /** You renamed the tab yourself: don't replace it with the conversation's title. */
  userRenamed: boolean
  /** The agent reports events for this terminal (Claude Code's hooks): use them instead of guessing from silence. */
  hooked: boolean
  /** The agent shows a question or an approval: Enter there would answer it, not send a prompt. */
  blocked: boolean
  /** The agent is working on a prompt right now (from its events: prompt sent until finished). */
  working: boolean
  /** Keys typed while an undo checkpoint is being saved wait here, in order (agents without hooks). */
  hold: Promise<void> | null
}

export interface TurnSummary {
  terminalId: string
  projectId: string
  checkpoint: string
  prompt: string
  changes: CheckpointChange[]
  at: number
  dismissed: boolean
}

// An agent tab (Claude Code, Codex…) stops counting as one once the agent has ended in it (the shell stays).
const isAgent = (info: TerminalInfo): boolean => !!info.agent && !info.claudeEnded
// Claude Code only, for now: reading its screen for notices, and finding its conversation files.
const isClaude = (info: TerminalInfo): boolean => info.agent === 'claude' && !info.claudeEnded

/** Terminals currently on screen (two in split view; none when the Terminal tab isn't showing). */
const visible = new Set<string>()
const projectRoots = new Map<string, string>()
const projectNames = new Map<string, string>()

export function setProjectInfo(projectId: string, root: string, name: string): void {
  projectRoots.set(projectId, root.replace(/\\/g, '/').replace(/\/+$/, ''))
  projectNames.set(projectId, name)
}

export function detachVisible(id?: string): void {
  if (id) visible.delete(id)
  else visible.clear()
}

function onScreen(id: string): boolean {
  return visible.has(id) && document.hasFocus() && document.visibilityState === 'visible'
}

function refreshProjectWaiting(projectId: string): void {
  setProjectWaiting(projectId, [...sessions.values()].some((s) => s.info.projectId === projectId && s.waiting))
}

/** The agent went quiet (finished, or needs an answer) while you weren't looking. */
function raiseWaiting(s: Session): void {
  if (onScreen(s.info.id) || s.waiting) return
  s.waiting = true
  refreshProjectWaiting(s.info.projectId)
  notify()
  api.requestAttention()
  try {
    const name = projectNames.get(s.info.projectId) ?? 'a project'
    const changed = s.lastTurn && !s.lastTurn.dismissed ? s.lastTurn.changes.length : 0
    const n = new Notification(`${agentName(s.info.agent)} needs you — ${name}`, {
      body: `"${s.info.title}" finished or is waiting for your answer.${changed ? ` ${changed} file${changed === 1 ? '' : 's'} changed.` : ''}`,
      silent: false
    })
    n.onclick = () => {
      api.focusWindow()
      active.set(s.info.projectId, s.info.id)
      notify()
      window.dispatchEvent(new CustomEvent('vibeloft:goto-terminal', { detail: { projectId: s.info.projectId } }))
    }
  } catch {
    /* notifications unavailable */
  }
}

function clearWaiting(s: Session): void {
  if (!s.waiting) return
  s.waiting = false
  refreshProjectWaiting(s.info.projectId)
  notify()
}

// When you come back to the window, the visible terminal counts as seen.
window.addEventListener('focus', () => {
  for (const id of visible) {
    const s = sessions.get(id)
    if (s) clearWaiting(s)
  }
})

// ---------- font size ----------
// The size comes from Settings (code font size). Ctrl+/Ctrl− zoom is for this
// session only; Ctrl+0 goes back to the Settings size. Before that setting
// existed the zoom was saved here, so it stays the size until one is picked.
let legacySize: number | null = null
try {
  const saved = Number(localStorage.getItem('vibeloft.terminalFontSize'))
  if (saved >= 9 && saved <= 28) legacySize = saved
} catch {
  /* storage unavailable */
}
const baseSize = (): number => monoSizeSetting ?? legacySize ?? MONO_SIZE
let fontSize = baseSize()

export function terminalFontSize(): number {
  return fontSize
}

/** delta 0 resets to the Settings size. */
export function zoomTerminals(delta: number): void {
  fontSize = delta === 0 ? baseSize() : Math.min(28, Math.max(9, fontSize + delta))
  for (const s of sessions.values()) s.term.options.fontSize = fontSize
  for (const id of visible) refit(id)
  notify()
}

// ---------- clickable file paths ----------

const fileLists = new Map<string, Promise<Set<string>>>()
api.onFilesChanged((e) => {
  if (e.paths.some((p) => !p.startsWith('.git/'))) fileLists.delete(e.projectId)
})
function projectFiles(projectId: string): Promise<Set<string>> {
  let f = fileLists.get(projectId)
  if (!f) {
    f = api.listAllFiles(projectId).then((l) => new Set(l), () => new Set<string>())
    fileLists.set(projectId, f)
  }
  return f
}

// Paths like src/app.ts, ./src/app.ts:42, C:\\proj\\src\\app.ts:42:7, (src/app.ts)
const PATH_RE = /(?:[A-Za-z]:[\\/])?(?:\.{1,2}[\\/])?[\w@.-]+(?:[\\/][\w@.-]+)*\.[A-Za-z0-9]{1,10}(?::(\d+))?(?::(\d+))?/g

function toProjectPath(projectId: string, raw: string): string {
  let p = raw.replace(/\\/g, '/')
  const root = projectRoots.get(projectId)
  if (root && p.toLowerCase().startsWith(`${root.toLowerCase()}/`)) p = p.slice(root.length + 1)
  return p.replace(/^\.\//, '')
}

const sessions = new Map<string, Session>()
const active = new Map<string, string>() // projectId -> terminal id
const listeners = new Set<() => void>()
let version = 0
let currentTheme: 'dark' | 'light' = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
new MutationObserver(() => setTerminalTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark')).observe(
  document.documentElement,
  { attributes: true, attributeFilter: ['data-theme'] }
)

const isMac = api.platform === 'darwin'

const THEMES: Record<'dark' | 'light', ITheme> = {
  dark: {
    background: '#111418',
    foreground: '#ede8de',
    cursor: '#e8a23b',
    cursorAccent: '#111418',
    selectionBackground: 'rgba(127, 185, 138, 0.3)',
    black: '#1b1f2a',
    brightBlack: '#5c6477',
    red: '#f2555a',
    brightRed: '#ff7b7f',
    green: '#34c38f',
    brightGreen: '#5ee0ad',
    yellow: '#f0b429',
    brightYellow: '#ffd166',
    blue: '#4aa3ff',
    brightBlue: '#7dbcff',
    magenta: '#c792ea',
    brightMagenta: '#ddb6f2',
    cyan: '#2ed3b7',
    brightCyan: '#6ee7d3',
    white: '#c9cdd8',
    brightWhite: '#ffffff'
  },
  light: {
    background: '#fffdf8',
    foreground: '#14171c',
    cursor: '#3a6b44',
    cursorAccent: '#fffdf8',
    selectionBackground: 'rgba(79, 138, 91, 0.2)',
    black: '#1b1f2a',
    brightBlack: '#6a7285',
    red: '#d1343a',
    brightRed: '#e5484d',
    green: '#178a5f',
    brightGreen: '#1fa774',
    yellow: '#a86b00',
    brightYellow: '#c98500',
    blue: '#1f6fd1',
    brightBlue: '#3b88e8',
    magenta: '#7b3fa0',
    brightMagenta: '#9a5cc0',
    cyan: '#0f8f7c',
    brightCyan: '#14a891',
    white: '#c9cdd8',
    brightWhite: '#f6f7f9'
  }
}

function notify(): void {
  version++
  for (const l of listeners) l()
  setWorkingProjects(new Set([...sessions.values()].filter((s) => s.working && !s.info.exited).map((s) => s.info.projectId)))
}

function makeSession(info: TerminalInfo): Session {
  const term = new Terminal({
    fontFamily: MONO,
    fontSize,
    fontWeight: MONO_WEIGHT,
    fontWeightBold: 700,
    lineHeight: 1.15,
    cursorBlink: true,
    scrollback: 10_000,
    allowProposedApi: true,
    macOptionIsMeta: true,
    theme: termTheme()
  })
  const fit = new FitAddon()
  term.loadAddon(fit)
  term.loadAddon(new WebLinksAddon((_e, uri) => api.openUrl(uri)))
  const search = new SearchAddon()
  term.loadAddon(search)
  // Correct widths for emoji and symbols in Claude Code's interface.
  term.loadAddon(new Unicode11Addon())
  term.unicode.activeVersion = '11'

  // File paths printed by Claude, git or compilers open in the built-in editor.
  term.registerLinkProvider({
    provideLinks(y, callback) {
      const line = term.buffer.active.getLine(y - 1)?.translateToString(true) ?? ''
      const found: { start: number; text: string; rel: string; line?: number; col?: number }[] = []
      PATH_RE.lastIndex = 0
      let m: RegExpExecArray | null
      while ((m = PATH_RE.exec(line))) {
        if (line.slice(Math.max(0, m.index - 3), m.index).endsWith('://')) continue // a URL
        const pathPart = m[0].replace(/(:\d+){1,2}$/, '')
        found.push({ start: m.index, text: m[0], rel: toProjectPath(info.projectId, pathPart), line: m[1] ? Number(m[1]) : undefined, col: m[2] ? Number(m[2]) : undefined })
      }
      if (!found.length) return callback(undefined)
      projectFiles(info.projectId).then((files) => {
        const links = found
          .filter((f) => files.has(f.rel))
          .map((f) => ({
            range: { start: { x: f.start + 1, y }, end: { x: f.start + f.text.length, y } },
            text: f.text,
            decorations: { pointerCursor: true, underline: true },
            activate: () =>
              window.dispatchEvent(new CustomEvent('vibeloft:open-file', { detail: { projectId: info.projectId, rel: f.rel, line: f.line, col: f.col } }))
          }))
        callback(links.length ? links : undefined)
      })
    }
  })

  term.onData((d) => {
    // Agents without hooks (Codex): Enter on a prompt waits until the undo checkpoint
    // is saved, so the agent can't change files first. Keys typed meanwhile follow in order.
    const before = trackTyping(session, d)
    if (before || session.hold) {
      const prev = session.hold ?? Promise.resolve()
      const next: Promise<void> = Promise.all([prev, before]).then(() => {
        api.termWrite(info.id, d)
        if (session.hold === next) session.hold = null
      })
      session.hold = next
    } else api.termWrite(info.id, d)
  })
  term.onResize(({ cols, rows }) => api.termResize(info.id, cols, rows))

  // Copy/paste the way people expect: Ctrl/Cmd+C copies when text is selected
  // (otherwise it interrupts), Ctrl/Cmd+V pastes.
  term.attachCustomKeyEventHandler((e) => {
    if (e.type !== 'keydown') return true
    const mod = isMac ? e.metaKey : e.ctrlKey
    const key = e.key.toLowerCase()
    if (mod && key === 'c' && term.hasSelection()) {
      navigator.clipboard.writeText(term.getSelection())
      term.clearSelection()
      return false
    }
    // Shift+Enter: new line in the agent's prompt instead of sending it. Claude Code
    // reads Alt+Enter as "newline"; Codex reads Ctrl+J.
    if (key === 'enter' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
      api.termWrite(info.id, session.info.agent === 'codex' ? '\n' : '\x1b\r')
      e.preventDefault()
      return false
    }
    // Ctrl+K: the project switcher (handled by the app window).
    if (mod && key === 'k' && !e.shiftKey && !e.altKey) return false
    // Find, and font size.
    if (mod && key === 'f') {
      e.preventDefault()
      window.dispatchEvent(new CustomEvent('vibeloft:terminal-find', { detail: { id: info.id } }))
      return false
    }
    if (mod && (key === '=' || key === '+')) {
      e.preventDefault()
      zoomTerminals(1)
      return false
    }
    if (mod && key === '-') {
      e.preventDefault()
      zoomTerminals(-1)
      return false
    }
    if (mod && key === '0') {
      e.preventDefault()
      zoomTerminals(0)
      return false
    }
    if (mod && key === 'v' && !e.shiftKey) {
      e.preventDefault()
      void (async () => {
        const text = await api.clipboardText().catch(() => '')
        if (text) return term.paste(text)
        // A screenshot: let the agent read it from the clipboard itself
        // (its image-paste key is Alt+V on Windows, Ctrl+V on macOS).
        if (await api.clipboardHasImage().catch(() => false)) api.termWrite(info.id, isMac ? '\x16' : '\x1bv')
      })()
      return false
    }
    return true
  })

  const el = document.createElement('div')
  el.className = 'xterm-host'
  const session: Session = { info, term, fit, el, opened: false, waiting: false, busy: false, idleTimer: null, search, typed: '', turn: null, lastTurn: null, startedAt: Date.now(), userRenamed: false, hooked: false, blocked: false, working: false, hold: null }
  // Codex reports its own state in the terminal (OSC 7501): exact turns without hooks.
  term.parser.registerOscHandler(7501, (data) => {
    if (session.info.agent !== 'codex' || session.info.claudeEnded) return false
    codexState(session, data)
    return true
  })
  term.onBell(() => isAgent(session.info) && raiseWaiting(session))
  // Resumed a known conversation: show its title on the tab.
  if (info.sessionId) void nameFromSession(session, info.sessionId)
  return session
}

api.onTermData(({ id, data }) => {
  const s = sessions.get(id)
  if (!s) return
  s.term.write(data)
  scanForUrls(s.info.projectId, data)
  if (isClaude(s.info)) scanClaudeOutput(id, data)
  // With hooks, the agent says exactly when it finishes or needs you (see the
  // event handler below). Without them, fall back to watching for silence.
  if (s.hooked) return
  if (s.turn) {
    s.turn.sawOutput = true
    if (s.turn.timer) clearTimeout(s.turn.timer)
    s.turn.timer = setTimeout(() => void finishTurn(s), TURN_IDLE_MS)
  }
  // Agents animate while they work; ~3 s of silence means it's done or asking something.
  if (isAgent(s.info) && !onScreen(id)) {
    s.busy = true
    if (s.idleTimer) clearTimeout(s.idleTimer)
    s.idleTimer = setTimeout(() => {
      if (s.busy && !s.info.exited) raiseWaiting(s)
      s.busy = false
    }, 3000)
  }
})
api.onTermExit(({ id, code }) => {
  const s = sessions.get(id)
  if (!s) return
  s.info = { ...s.info, exited: true }
  s.working = false
  if (s.idleTimer) clearTimeout(s.idleTimer)
  if (s.turn?.timer) clearTimeout(s.turn.timer)
  if (s.turn?.sawOutput) void finishTurn(s)
  s.term.write(`\r\n\x1b[2m[Process exited with code ${code}. Close this tab or open a new one.]\x1b[0m\r\n`)
  notify()
})

/** Pick up terminals that are still running in the main process (e.g. after a UI reload). */
export async function loadTerminals(projectId: string): Promise<void> {
  const list = await api.termList(projectId)
  let changed = false
  for (const info of list) {
    if (sessions.has(info.id)) continue
    const s = makeSession(info)
    sessions.set(info.id, s)
    s.term.write(await api.termBacklog(info.id))
    changed = true
  }
  if (changed) {
    if (!active.has(projectId) && list.length) active.set(projectId, list[list.length - 1].id)
    notify()
  }
}

/** "Claude Code", then "Claude Code 2", "Claude Code 3"… among this project's open tabs. */
function uniqueTitle(projectId: string, title: string): string {
  const taken = new Set([...sessions.values()].filter((s) => s.info.projectId === projectId && !s.info.exited).map((s) => s.info.title))
  if (!taken.has(title)) return title
  for (let n = 2; ; n++) if (!taken.has(`${title} ${n}`)) return `${title} ${n}`
}

export async function openTerminal(projectId: string, opts: { title?: string; command?: string } = {}): Promise<string> {
  if (opts.title) opts = { ...opts, title: uniqueTitle(projectId, opts.title) }
  const info = await api.termCreate(projectId, opts)
  if (info.agent) markDone('claudeStarted')
  sessions.set(info.id, makeSession(info))
  active.set(projectId, info.id)
  notify()
  return info.id
}

/** Start the project's coding agent in a new terminal with a task as its first prompt. */
/** Start `opts.agent` with a task. Only the Terminal tab's switch picks Codex; every other place starts Claude Code. */
export async function openAgentTask(projectId: string, opts: { title: string; prompt: string; plan: boolean; addDirs?: string[]; agent: AgentId }): Promise<string> {
  markDone('claudeStarted')
  markDone('promptSent')
  const info = await api.termAgentTask(projectId, opts)
  const s = makeSession(info)
  // Codex: the checkpoint was saved before it started (see terminals.rs); this is its first turn.
  if (info.checkpoint) s.turn = { checkpoint: info.checkpoint, prompt: opts.title, sawOutput: false, timer: null }
  sessions.set(info.id, s)
  active.set(projectId, info.id)
  notify()
  return info.id
}

export async function closeTerminal(id: string): Promise<void> {
  const s = sessions.get(id)
  if (!s) return
  await api.termKill(id)
  dispose(s)
  const projectId = s.info.projectId
  if (active.get(projectId) === id) {
    const rest = [...sessions.values()].filter((x) => x.info.projectId === projectId)
    if (rest.length) active.set(projectId, rest[rest.length - 1].info.id)
    else active.delete(projectId)
  }
  notify()
}

/** End all of a project's terminals, keeping its list of conversations to offer next time. */
export async function closeProjectTerminals(projectId: string): Promise<void> {
  await api.termCloseProject(projectId)
  for (const s of [...sessions.values()]) if (s.info.projectId === projectId) dispose(s)
  active.delete(projectId)
  notify()
}

function dispose(s: Session): void {
  const id = s.info.id
  if (s.idleTimer) clearTimeout(s.idleTimer)
  if (s.turn?.timer) clearTimeout(s.turn.timer)
  visible.delete(id)
  s.waiting = false
  refreshProjectWaiting(s.info.projectId)
  s.term.dispose()
  s.el.remove()
  sessions.delete(id)
  clearNotices(id)
}

export function setActive(projectId: string, id: string): void {
  active.set(projectId, id)
  notify()
}

export function isWaiting(id: string): boolean {
  return sessions.get(id)?.waiting ?? false
}

/** Put the terminal's element into `host` and size it to fit. */
export function attach(id: string, host: HTMLElement, focus = true): void {
  const s = sessions.get(id)
  if (!s) return
  if (s.el.parentElement !== host) {
    host.replaceChildren(s.el)
  }
  if (!s.opened) {
    s.term.open(s.el)
    s.opened = true
  }
  refit(id)
  if (focus) s.term.focus()
  visible.add(id)
  s.busy = false
  if (s.idleTimer) clearTimeout(s.idleTimer)
  clearWaiting(s)
}

export function refit(id: string): void {
  const s = sessions.get(id)
  if (!s || !s.opened || !s.el.isConnected) return
  try {
    s.fit.fit()
  } catch {
    /* element not laid out yet */
  }
}

// Once JetBrains Mono has loaded, terminals that opened before it re-measure
// their character size so columns (and Claude Code's boxes) line up.
// The same when the code font, size or weight is changed in Settings.
const useMono = (): void => {
  fontSize = baseSize()
  for (const s of sessions.values()) {
    s.term.options.fontFamily = MONO
    s.term.options.fontSize = fontSize
    s.term.options.fontWeight = MONO_WEIGHT
    if (s.opened) refit(s.info.id)
  }
}
void monoReady.then(useMono)
window.addEventListener('vibeloft:mono-font', useMono)

/** The app theme's palette, with the Settings background and text colour on top (ANSI colours suit the background). */
function termTheme(): ITheme {
  const base = THEMES[TERM_BG ? (isDarkColor(TERM_BG) ? 'dark' : 'light') : currentTheme]
  const { bg, fg } = termColors(currentTheme)
  return { ...base, background: bg, foreground: fg, cursorAccent: bg }
}

export function setTerminalTheme(theme: 'dark' | 'light'): void {
  currentTheme = theme
  const t = termTheme()
  for (const s of sessions.values()) s.term.options.theme = t
}
window.addEventListener('vibeloft:term-colors',() => setTerminalTheme(currentTheme))

export function focusTerminal(id: string): void {
  sessions.get(id)?.term.focus()
}

export function useTerminals(projectId: string): { list: TerminalInfo[]; activeId: string | null } {
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => version
  )
  return {
    list: [...sessions.values()].filter((s) => s.info.projectId === projectId).map((s) => s.info),
    activeId: active.get(projectId) ?? null
  }
}

/** Running terminals that aren't a coding agent: shells, dev servers. */
export function runningShells(projectId: string): number {
  return [...sessions.values()].filter((s) => s.info.projectId === projectId && !s.info.exited && !isAgent(s.info)).length
}

export function runningCount(projectId: string): number {
  return [...sessions.values()].filter((s) => s.info.projectId === projectId && !s.info.exited).length
}

// ---------- agent turns: checkpoint before, summary after ----------

/** Agents animate while they work; this much silence means the turn is over (or it's asking you). */
const TURN_IDLE_MS = 3500

/** Follows what you type into an agent; a prompt sent starts a turn. Returns the checkpoint to wait for before sending Enter. */
function trackTyping(s: Session, d: string): Promise<void> | null {
  if (!isAgent(s.info)) return null
  if (d === '\r') {
    const prompt = s.typed.trim()
    s.typed = ''
    // Enter on its own (answering a menu, approving a tool) continues the current turn.
    // Codex reports turns but has no "before the prompt" hook: its checkpoint is saved here too.
    // /quit and /exit end the agent: not a turn (it would replace the last turn's "changed N files").
    // Answering the agent's question, or typing while it works, is part of the current turn: its checkpoint stays.
    if (prompt.length >= 2 && !/^\/(quit|exit)$/.test(prompt) && !s.blocked && !s.working && (!s.hooked || !AGENTS[s.info.agent ?? 'claude'].hooks)) {
      const saving = startTurn(s, prompt)
      // Claude Code's hooks save the checkpoint first themselves; for others Enter waits here until it's
      // saved, so the snapshot can't include the agent's edits. Keys typed meanwhile follow in order.
      // ponytail: a very slow repository delays Enter by as long as the save takes; show "Saving undo point…" if that bites.
      if (!AGENTS[s.info.agent ?? 'claude'].hooks) return saving
    }
    return null
  }
  if (d === '\x7f' || d === '\b') s.typed = s.typed.slice(0, -1)
  else if (d === '\x03' || d === '\x1b') {
    s.typed = ''
    // Esc or Ctrl+C while the agent works interrupts it.
    if (s.working) interrupted(s)
  }
  else if (!d.startsWith('\x1b') || d.startsWith('\x1b[200~')) s.typed = (s.typed + d.replace(/\x1b\[20[01]~/g, '')).slice(-2000)
  return null
}

/** The agent ended in this tab (Claude Code: its SessionEnd hook; Codex: its "state=clear" report). The shell stays. */
function agentEnded(s: Session): void {
  if (s.info.claudeEnded) return
  setWorking(s, false)
  if (s.turn) {
    s.turn.sawOutput = true
    void finishTurn(s)
  }
  s.info = { ...s.info, claudeEnded: true, sessionId: undefined, conversation: undefined }
  notify()
}

async function startTurn(s: Session, prompt: string): Promise<void> {
  markDone('promptSent')
  if (s.turn?.timer) clearTimeout(s.turn.timer)
  const turn: NonNullable<Session['turn']> = { checkpoint: null, prompt, sawOutput: false, timer: null }
  s.turn = turn
  try {
    const cp = await api.checkpointCreate(s.info.projectId, `Before: ${prompt.replace(/\s+/g, ' ').slice(0, 120)}`)
    turn.checkpoint = cp?.id ?? null
  } catch (e) {
    turn.checkpoint = null
    // The prompt still goes ahead (a broken repository shouldn't block the agent), but no Undo is offered for it.
    window.dispatchEvent(new CustomEvent('vibeloft:terminal-error', { detail: `Couldn't save an undo point for this prompt, so it can't be undone: ${String((e as Error)?.message ?? e)}` }))
  }
  emitCheckpoints(s.info.projectId)
}

async function finishTurn(s: Session): Promise<void> {
  const turn = s.turn
  if (!turn || !turn.sawOutput) return
  turn.sawOutput = false
  // With hooks the exact conversation is already known (SessionStart).
  if (!s.hooked) void detectSession(s)
  if (!turn.checkpoint) return
  const changes = await api.checkpointChanges(s.info.projectId, turn.checkpoint).catch(() => [] as CheckpointChange[])
  // The agent already committed its work (e.g. "commit and push"): nothing left to review.
  // Every repository counts: one project folder can hold several apps.
  const committed = changes.length > 0 && (await api.gitRepos(s.info.projectId).then((g) => g.repos.every((r) => r.changes === 0), () => false))
  s.lastTurn = {
    terminalId: s.info.id,
    projectId: s.info.projectId,
    checkpoint: turn.checkpoint,
    prompt: turn.prompt,
    changes,
    at: Date.now(),
    dismissed: changes.length === 0 || committed
  }
  notify()
}

export function lastTurn(id: string | null): TurnSummary | null {
  return id ? (sessions.get(id)?.lastTurn ?? null) : null
}

/** Hide every "<agent> changed N files" bar in a project (e.g. once the changes are committed). */
export function dismissProjectTurns(projectId: string): void {
  let changed = false
  for (const s of sessions.values()) {
    if (s.info.projectId === projectId && s.lastTurn && !s.lastTurn.dismissed) {
      s.lastTurn.dismissed = true
      changed = true
    }
  }
  if (changed) notify()
}

export function dismissTurn(id: string): void {
  const s = sessions.get(id)
  if (s?.lastTurn) {
    s.lastTurn.dismissed = true
    notify()
  }
}

const checkpointListeners = new Set<(projectId: string) => void>()
function emitCheckpoints(projectId: string): void {
  for (const l of checkpointListeners) l(projectId)
}
export function onCheckpointsChanged(fn: (projectId: string) => void): () => void {
  checkpointListeners.add(fn)
  return () => checkpointListeners.delete(fn)
}

// ---------- sending text to the agent ----------

/** An agent that has shown it's running (its first hook or state report) and isn't asking
 *  something: until then a typed prompt could land in the shell, or answer a dialog. */
export function isAgentTerminal(id: string | null): boolean {
  const s = id ? sessions.get(id) : null
  return !!s && isAgent(s.info) && !s.info.exited && s.hooked && !s.blocked
}

/** The terminal running `agent` to talk to: the given one if it runs that agent, else the newest one that does. */
export function agentTerminalFor(projectId: string, preferred: string | null, agent: AgentId): string | null {
  if (isAgentTerminal(preferred) && sessions.get(preferred!)?.info.agent === agent) return preferred
  const list = [...sessions.values()].filter((x) => x.info.projectId === projectId && x.info.agent === agent && isAgentTerminal(x.info.id))
  return list.length ? list[list.length - 1].info.id : null
}

/** The agent still runs in the tab's foreground. A Codex killed outright reports nothing:
 *  the bare shell in the foreground is how that shows, and the tab becomes a plain shell. */
async function stillRunning(s: Session): Promise<boolean> {
  const running = await api.termAgentRunning(s.info.id).catch(() => null)
  if (running === false && isAgent(s.info)) agentEnded(s)
  return !!running && !s.info.exited
}

/** Type a prompt into a running agent session and send it. False when nothing was typed (no agent running). */
export async function sendToTerminal(id: string, text: string): Promise<boolean> {
  const s = sessions.get(id)
  if (!s || !(await stillRunning(s))) return false
  s.term.paste(text)
  s.term.focus()
  await new Promise((r) => setTimeout(r, 150))
  // Look again right before Enter: the agent may have quit or started asking something meanwhile.
  // Then the text stays typed but unsent.
  if (!s.blocked && (await stillRunning(s))) s.term.input('\r')
  return true
}

/** Send a prompt to the project's agent (the preferred tab, else the newest ready one of the picked agent), or start a
 *  task tab for it: there the prompt goes in as an argument, so it can't land in a shell or a dialog. */
export async function promptAgent(projectId: string, preferred: string | null, text: string, title: string, agent: AgentId): Promise<{ id: string; existing: boolean }> {
  const tried = new Set<string>()
  for (let id = agentTerminalFor(projectId, preferred, agent); id && !tried.has(id); id = agentTerminalFor(projectId, null, agent)) {
    tried.add(id)
    if (await sendToTerminal(id, text)) return { id, existing: true }
  }
  return { id: await openAgentTask(projectId, { title: title.slice(0, 40), prompt: text, plan: false, agent }), existing: false }
}

/** Insert text (e.g. dropped file paths) without sending. */
export function insertIntoTerminal(id: string, text: string): void {
  const s = sessions.get(id)
  if (!s) return
  s.term.paste(text)
  s.term.focus()
}

// ---------- find ----------

const FIND_COLORS = {
  matchOverviewRuler: '#f0b429',
  activeMatchColorOverviewRuler: '#f2555a',
  matchBackground: '#f0b42966',
  activeMatchBackground: '#f2555a99'
}

export function findInTerminal(id: string, query: string, backwards = false): boolean {
  const s = sessions.get(id)
  if (!s || !query) return false
  const opts = { caseSensitive: false, decorations: FIND_COLORS }
  return backwards ? s.search.findPrevious(query, opts) : s.search.findNext(query, opts)
}

export function clearFind(id: string): void {
  const s = sessions.get(id)
  s?.search.clearDecorations()
  s?.term.clearSelection()
}

// ---------- rename ----------

export function renameTerminal(id: string, title: string): void {
  const s = sessions.get(id)
  if (!s || !title.trim()) return
  s.userRenamed = true
  s.info = { ...s.info, title: title.trim().slice(0, 60) }
  void api.termRename(id, s.info.title)
  notify()
}

export function focusSession(id: string): void {
  sessions.get(id)?.term.focus()
}

// ---------- which Claude conversation each terminal is in ----------

/**
 * After each Claude turn, find the conversation this terminal is writing to
 * (Claude Code saves each one as a file in the project's session folder), so
 * Vibeloft can name the tab after it and reopen it after a restart. Re-checked
 * every turn, because /clear in Claude starts a new conversation.
 */
async function detectSession(s: Session): Promise<void> {
  if (!isClaude(s.info)) return
  const claimed = [...sessions.values()]
    .filter((x) => x !== s && x.info.projectId === s.info.projectId && x.info.sessionId)
    .map((x) => x.info.sessionId!)
  const found = await api.claudeActiveSession(s.info.projectId, s.startedAt, claimed).catch(() => null)
  const sessionId = found ?? s.info.sessionId
  if (sessionId) await nameFromSession(s, sessionId)
}

async function nameFromSession(s: Session, sessionId: string): Promise<void> {
  // Tabs keep a general name ("Claude Code"); the conversation's own name is
  // shown when you hover the tab.
  const list = await api.claudeSessions(s.info.projectId).catch(() => [])
  const hit = list.find((x) => x.id === sessionId)
  const conversation = (hit?.title || hit?.firstPrompt || '').replace(/\s+/g, ' ').trim().slice(0, 120) || undefined
  if (sessionId === s.info.sessionId && conversation === s.info.conversation) return
  const sameSession = sessionId === s.info.sessionId
  s.info = { ...s.info, sessionId, conversation }
  if (!sameSession) void api.termSetSession(s.info.id, sessionId, s.info.title)
  notify()
}

/** Conversations currently open in this project's terminals. */
export function openSessionIds(projectId: string): Set<string> {
  return new Set([...sessions.values()].filter((s) => s.info.projectId === projectId && !s.info.exited && s.info.sessionId).map((s) => s.info.sessionId!))
}

// ---------- agent events: exact "prompt sent", "needs you" and "finished" ----------
// Each agent's own events (Claude Code's hooks) arrive as the same kinds (see hooks.rs).

api.onTermHook((e) => {
  const s = sessions.get(e.terminalId)
  if (!s) return
  s.hooked = true
  if (s.idleTimer) clearTimeout(s.idleTimer)
  if (s.turn?.timer) clearTimeout(s.turn.timer)
  s.blocked = e.kind === 'needsYou' && (e.notificationType === 'permission_prompt' || e.notificationType === 'elicitation_dialog')
  switch (e.kind) {
    case 'sessionStart':
      if (e.sessionId) void nameFromSession(s, e.sessionId)
      break
    case 'promptSent':
      // The checkpoint was saved before the agent started (see hooks.rs).
      markDone('promptSent')
      s.typed = ''
      s.turn = { checkpoint: e.checkpoint ?? null, prompt: e.prompt ?? '', sawOutput: true, timer: null }
      setWorking(s, true)
      clearTransient(s.info.id)
      clearWaiting(s)
      emitCheckpoints(s.info.projectId)
      break
    case 'aboutToEdit':
      // The agent carried on by itself (no prompt from you) and is about to change
      // files; the undo checkpoint was saved first (see hooks.rs).
      s.turn = { checkpoint: e.checkpoint ?? null, prompt: `${agentName(s.info.agent)} carried on by itself`, sawOutput: true, timer: null }
      setWorking(s, true)
      emitCheckpoints(s.info.projectId)
      break
    case 'cleared':
      break // /clear: a new conversation starts right away
    case 'ended':
      agentEnded(s)
      break
    case 'needsYou':
    case 'notice':
      noticeFromHook(s.info.id, e.notificationType, e.message)
      if (e.kind === 'needsYou') raiseWaiting(s)
      break
    case 'failed':
      setWorking(s, false)
      noticeFromFailure(s.info.id, e.error, e.errorDetails)
      if (s.turn) {
        s.turn.sawOutput = true
        void finishTurn(s).then(() => raiseWaiting(s))
      } else raiseWaiting(s)
      break
    case 'finished':
      turnEnded(s)
      if (e.sessionId) void nameFromSession(s, e.sessionId)
      break
  }
})

function turnEnded(s: Session): void {
  setWorking(s, false)
  if (s.turn) {
    s.turn.sawOutput = true
    void finishTurn(s).then(() => raiseWaiting(s))
  } else raiseWaiting(s)
}

/** Codex's state reports ("state=working:app=codex", "state=blocked:…:kind=permission", "state=clear"…). */
function codexState(s: Session, data: string): void {
  const state = /^state=(\w+)/.exec(data)?.[1]
  if (!state) return
  s.hooked = true // exact from here on: no guessing from silence
  if (s.idleTimer) clearTimeout(s.idleTimer)
  if (s.turn?.timer) clearTimeout(s.turn.timer)
  s.blocked = state === 'blocked'
  if (state === 'working') {
    // The undo checkpoint was saved when you pressed Enter (trackTyping).
    setWorking(s, true)
    clearWaiting(s)
  } else if (state === 'done') turnEnded(s)
  else if (state === 'blocked') raiseWaiting(s) // a question or an approval
  // Straight back to idle (e.g. an API error) without "done": the turn is over all the same.
  else if (state === 'idle' && s.working) turnEnded(s)
  // ponytail: a Codex killed outright sends nothing, so its tab stays an agent tab until closed.
  else if (data === 'state=clear') agentEnded(s) // a bare "clear": Codex exited
}

function setWorking(s: Session, on: boolean): void {
  if (s.working === on) return
  s.working = on
  notify()
}

/** The agent was interrupted (Esc): it doesn't report "finished" then, so wrap up the turn here. */
function interrupted(s: Session): void {
  setWorking(s, false)
  if (s.turn) {
    s.turn.sawOutput = true
    void finishTurn(s)
  }
}

/** Whether the agent is working on a prompt in this terminal. */
export function isWorking(id: string | null): boolean {
  return !!id && !!sessions.get(id)?.working
}

/** Stop the agent's current reply, like pressing Esc in it. The conversation stays. */
export function stopAgent(id: string): void {
  const s = sessions.get(id)
  if (!s || s.info.exited) return
  api.termWrite(id, '\x1b')
  interrupted(s)
  s.term.focus()
}

api.onTermStatus((e) => {
  if (!sessions.has(e.terminalId)) return
  const { terminalId, ...status } = e
  setClaudeStatus(terminalId, status)
})
