import { useEffect, useRef, useState, type ReactNode } from 'react'
import { instructions } from '../../chizmo/src/guide'
import type { FromHost, ToHost } from '../../chizmo/src/embed'
import { Icon } from '../icons'
import { api } from '../ui'

// The diagram lives in the repository, so the team shares it and Claude Code can edit it:
// the project file keeps the layout, the text file is what Claude Code reads and writes.
export const DIAGRAM = 'docs/architecture.chizmo'
export const DIAGRAM_TEXT = 'docs/architecture.chizmo.txt'
const FORMAT = 'docs/chizmo-format.txt'

const terminals = (): Promise<typeof import('../termStore')> => import('../termStore')
// Same origin (the frame is one of Vibeloft's own pages). An opaque origin can't be named.
const target = (): string => (location.origin === 'null' ? '*' : location.origin)

type Known = { text: string; modified: number }
/** A repo file: its text, 'missing' (not there), or 'unreadable' (too large, binary, or an error). */
type Read = Known | 'missing' | 'unreadable'

async function readText(projectId: string, rel: string): Promise<Read> {
  try {
    const f = await api.readFile(projectId, rel)
    return f.kind === 'text' ? { text: f.text, modified: f.modified } : 'unreadable'
  } catch (e) {
    // "os error 2" is "not found" everywhere; Windows says "os error 3" when the folder (docs/) is missing too.
    return /os error [23]\b|not found|no such file/i.test(String((e as Error)?.message ?? e)) ? 'missing' : 'unreadable'
  }
}
const isText = (r: Read): r is Known => typeof r === 'object'

/**
 * Writes a repo file only if it is still what we last saw: `base` null means we saw no file, so it
 * is created and must not appear meanwhile. Throws on any difference. Returns the new modified time.
 */
async function put(projectId: string, rel: string, text: string, base: Known | null): Promise<number> {
  if (!base) await api.createEntry(projectId, rel, 'file') // throws if someone else created it
  return api.writeFile(projectId, rel, text, base ? base.modified : -1)
}

const DRAW_PROMPT =
  `Read ${FORMAT}, which describes the Chizmo diagram text format. Then read this repository (the readme, the build and deployment files, the entry points, ` +
  `and the settings that name databases, queues and outside services) and write ${DIAGRAM_TEXT}: an architecture diagram of the system in that format, ` +
  `with only the diagram lines. Use views (the 4+1 view model) only if the system is large enough to need them. Draw what is there, not what such a project ` +
  `usually has. Only create or change ${DIAGRAM_TEXT}. When you are done, say in one or two lines what you were unsure of.`

const UPDATE_PROMPT =
  `${DIAGRAM_TEXT} is the architecture diagram of this repository, in the Chizmo text format described in ${FORMAT}. Read the code and update the diagram ` +
  `so it matches what is there now. Keep the names of the boxes that still exist, so their places in the drawing are kept. Only change ${DIAGRAM_TEXT}. ` +
  `When you are done, list in a few lines what you added, removed or were unsure of.`

/** Hands the diagram to Claude Code in a new Terminal tab, with the format guide next to it. */
async function askClaude(projectId: string, update: boolean): Promise<void> {
  const guide = await readText(projectId, FORMAT)
  const text = instructions()
  if (guide === 'missing') await put(projectId, FORMAT, text, null)
  else if (isText(guide) && guide.text !== text) await api.writeFile(projectId, FORMAT, text, -1)
  const t = await terminals()
  await t.openAgentTask(projectId, { title: update ? 'Claude Code (diagram)' : 'Claude Code (draw)', prompt: update ? UPDATE_PROMPT : DRAW_PROMPT, plan: false, agent: 'claude' })
  window.dispatchEvent(new CustomEvent('vibeloft:goto-tab', { detail: { tab: 'terminal' } }))
}

/** True when the project has a diagram (either file), null while looking. Follows the files on disk. */
export function useHasDiagram(projectId: string, hasFolder: boolean): boolean | null {
  const [has, setHas] = useState<boolean | null>(hasFolder ? null : false)
  useEffect(() => {
    if (!hasFolder) return setHas(false)
    let live = true
    const check = async (): Promise<void> => {
      const [a, b] = await Promise.all([readText(projectId, DIAGRAM), readText(projectId, DIAGRAM_TEXT)])
      // An unreadable file still counts: the editor says what is wrong instead of offering a fresh start.
      if (live) setHas(a !== 'missing' || b !== 'missing')
    }
    void check()
    const off = api.onFilesChanged((e) => {
      if (e.projectId === projectId && e.paths.some((p) => p === DIAGRAM || p === DIAGRAM_TEXT || p === 'docs')) void check()
    })
    return () => {
      live = false
      off()
    }
  }, [projectId, hasFolder])
  return has
}

/** The Chizmo editor on this project's diagram. */
export function ArchDiagram(props: { projectId: string; theme: 'light' | 'dark'; exists: boolean; toolbarStart: ReactNode }): ReactNode {
  const { projectId, theme } = props
  const frame = useRef<HTMLIFrameElement>(null)
  const [blank, setBlank] = useState(false)
  const [status, setStatus] = useState<{ text: string; bad?: boolean } | null>(null)
  // Nothing could be read: the editor is replaced by this message, so nothing is written over the files.
  const [broken, setBroken] = useState<string | null>(null)
  const [reloads, setReloads] = useState(0)
  const [asking, setAsking] = useState(false)
  // What the repository holds as far as we know (null: no file). Writes only replace what is known.
  const known = useRef<{ text: Known | null; file: Known | null }>({ text: null, file: null })
  // Writes wait until the editor shows what the files hold.
  const loaded = useRef(false)
  const latest = useRef<{ file: string; text: string } | null>(null)
  const writing = useRef(false)
  const live = useRef(true)
  const open = props.exists || blank
  // The frame keeps the theme it started with in its address; later changes are sent as messages.
  const [startTheme] = useState(theme)

  const say = (text: string, bad?: boolean): void => {
    if (live.current) setStatus({ text, bad })
  }
  const send = (m: FromHost): void => frame.current?.contentWindow?.postMessage(m, target())

  /** Reads both files and hands them to the editor. False (and the editor is replaced) when one can't be read. */
  const load = async (): Promise<boolean> => {
    loaded.current = false
    const [file, text] = await Promise.all([readText(projectId, DIAGRAM), readText(projectId, DIAGRAM_TEXT)])
    if (file === 'unreadable' || text === 'unreadable') {
      if (live.current) setBroken(`${file === 'unreadable' ? DIAGRAM : DIAGRAM_TEXT} could not be read (it may be too large, or not text).`)
      return false
    }
    known.current = { file: isText(file) ? file : null, text: isText(text) ? text : null }
    send({ type: 'chizmo:load', file: known.current.file?.text, text: known.current.text?.text })
    return true
  }

  // Writes the newest change; changes that arrive meanwhile wait and only the last is written.
  // Keeps going after the tab is left, so nothing done just before is lost.
  const flush = async (): Promise<void> => {
    if (writing.current || !loaded.current) return
    writing.current = true
    try {
      let tries = 0
      while (latest.current && loaded.current) {
        const next = latest.current
        latest.current = null
        const base = known.current.text
        try {
          const textAt = await put(projectId, DIAGRAM_TEXT, next.text, base)
          known.current = { ...known.current, text: { text: next.text, modified: textAt } }
        } catch (e) {
          const now = await readText(projectId, DIAGRAM_TEXT)
          if (isText(now) && base && now.text === base.text && tries++ < 3) {
            // Only touched (a checkout, an undo): same text, new time. Write ours again.
            known.current = { ...known.current, text: now }
            latest.current ??= next
          } else if (isText(now)) {
            // Claude Code changed the text at the same moment: show its version. Not a merge.
            known.current = { ...known.current, text: now }
            send({ type: 'chizmo:text', text: now.text })
            say('Claude Code changed the diagram at the same time; its version is shown. Undo brings yours back.', true)
          } else say((e as Error).message || 'The diagram could not be saved.', true)
          continue
        }
        const fileBase = known.current.file
        try {
          const fileAt = await put(projectId, DIAGRAM, next.file, fileBase)
          known.current = { ...known.current, file: { text: next.file, modified: fileAt } }
          say(`Saved to ${DIAGRAM}`)
        } catch {
          const now = await readText(projectId, DIAGRAM)
          if (isText(now) && fileBase && now.text === fileBase.text && tries++ < 3) {
            known.current = { ...known.current, file: now }
            latest.current ??= next
          } else {
            // The layout changed on disk (a pull, another window): open what is there now.
            say('The diagram changed on disk, so it was opened again.', true)
            void load()
          }
        }
      }
    } finally {
      writing.current = false
    }
  }

  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])

  // Messages from the editor.
  useEffect(() => {
    if (!open || broken) return
    const onMessage = (e: MessageEvent): void => {
      if (e.source !== frame.current?.contentWindow || e.origin !== location.origin) return
      const m = e.data as ToHost
      if (m?.type === 'chizmo:ready') void load()
      else if (m?.type === 'chizmo:loaded') {
        loaded.current = true
        if (m.from === 'text' && known.current.file) say(`${DIAGRAM} could not be read, so the diagram was drawn from its text. Your next change rewrites it.`, true)
        void flush()
      } else if (m?.type === 'chizmo:changed' && typeof m.file === 'string' && typeof m.text === 'string') {
        latest.current = { file: m.file, text: m.text }
        void flush()
      } else if (m?.type === 'chizmo:error' && typeof m.message === 'string') {
        if (m.fatal) {
          loaded.current = false
          setBroken(`The diagram could not be read: ${m.message}`)
        } else say(m.message, true)
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [open, broken, projectId])

  // Claude Code, a pull or a teammate changed the files: the editor takes them in.
  useEffect(() => {
    if (!open) return
    return api.onFilesChanged(async (e) => {
      if (e.projectId !== projectId) return
      const fileHit = e.paths.includes(DIAGRAM)
      const textHit = e.paths.includes(DIAGRAM_TEXT)
      if (!fileHit && !textHit) return
      // A broken file was fixed: try again.
      if (broken) {
        setBroken(null)
        setReloads((n) => n + 1)
        return
      }
      // ponytail: changes made during our own write are caught by the next write's check, not here.
      if (writing.current || !loaded.current) return
      const [file, text] = await Promise.all([readText(projectId, DIAGRAM), readText(projectId, DIAGRAM_TEXT)])
      const fileChanged = isText(file) && file.text !== known.current.file?.text
      const textChanged = isText(text) && text.text !== known.current.text?.text
      if (fileChanged) {
        void load()
        say('Opened the diagram again: it changed on disk')
      } else if (textChanged) {
        known.current = { ...known.current, text }
        send({ type: 'chizmo:text', text: text.text })
        say('Updated from the text file')
      } else {
        // The same text with a new time (our own write, a checkout): remember the time only.
        known.current = { file: isText(file) ? file : known.current.file, text: isText(text) ? text : known.current.text }
      }
    })
  }, [open, broken, projectId])

  useEffect(() => send({ type: 'chizmo:theme', theme }), [theme])

  const ask = async (update: boolean): Promise<void> => {
    setAsking(true)
    try {
      await askClaude(projectId, update)
    } catch (e) {
      say((e as Error).message, true)
    } finally {
      if (live.current) setAsking(false)
    }
  }

  if (!open) {
    return (
      <div className="arch-diagram">
        <div className="toolbar">{props.toolbarStart}</div>
        <div className="card arch-howto">
          <h3>Draw this project’s architecture</h3>
          <p className="muted">
            Claude Code reads the repository and describes the system in a short text file. Vibeloft draws it here as a diagram you can move, edit, arrange,
            present and export.
          </p>
          <p className="muted small">
            The diagram is kept in <code>{DIAGRAM}</code> with its text in <code>{DIAGRAM_TEXT}</code>, and Claude Code gets the format from{' '}
            <code>{FORMAT}</code>. Commit them and your team sees the same diagram; when the code changes, ask Claude Code to update it and the boxes you placed
            stay where they are.
          </p>
          <div className="row gap-s">
            <button className="btn primary" disabled={asking} onClick={() => void ask(false)}>
              <Icon name="terminal" size={14} /> Draw with Claude Code
            </button>
            <button className="btn" onClick={() => setBlank(true)}>
              <Icon name="plus" size={14} /> Start blank
            </button>
          </div>
          {status?.bad && <div className="notice bad">{status.text}</div>}
        </div>
      </div>
    )
  }

  return (
    <div className="arch-diagram">
      <div className="toolbar">
        {props.toolbarStart}
        <p className={`small ${status?.bad ? 'arch-status bad' : 'muted'}`} role="status" title={status?.text}>
          {status?.text ?? (props.exists ? DIAGRAM : 'New diagram: saved to the repository when you change it')}
        </p>
        <div className="grow" />
        <button className="btn" disabled={asking || !props.exists} onClick={() => void ask(true)} title="Claude Code reads the code and updates the diagram's text; your layout is kept">
          <Icon name="sparkle" size={14} /> Update with Claude Code
        </button>
      </div>
      {broken ? (
        <div className="card arch-howto">
          <h3>The diagram can’t be opened</h3>
          <p className="muted">{broken}</p>
          <p className="muted small">
            Nothing was changed. If a git merge left conflict markers in <code>{DIAGRAM}</code> or <code>{DIAGRAM_TEXT}</code>, fix them in the Files tab; the
            diagram opens again as soon as the file is saved.
          </p>
          <button className="btn" onClick={() => window.dispatchEvent(new CustomEvent('vibeloft:goto-tab', { detail: { tab: 'files' } }))}>
            Open Files
          </button>
        </div>
      ) : (
        <iframe
          key={reloads}
          ref={frame}
          className="arch-diagram-frame"
          title="Architecture diagram"
          src={`chizmo/index.html?embed&theme=${startTheme}`}
          allow="clipboard-write; fullscreen"
        />
      )}
    </div>
  )
}
