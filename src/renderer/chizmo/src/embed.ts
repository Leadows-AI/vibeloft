/**
 * Chizmo inside Vibeloft: the page is framed by Vibeloft (same origin) with "?embed".
 * Vibeloft owns storage (two files in the project's repository), so this replaces the
 * browser copies, the address and the file pickers. Everything Vibeloft sends is
 * untrusted and goes through fromFile or the text reader, like an opened file.
 */
import { importReply } from './actions'
import { fromFile, readDiagram, toFile } from './files'
import { serializeAll } from './sheets'
import { useStore } from './store'

export type FromHost =
  | { type: 'chizmo:load'; file?: string; text?: string }
  | { type: 'chizmo:text'; text: string }
  | { type: 'chizmo:theme'; theme: 'light' | 'dark' }

export type ToHost =
  | { type: 'chizmo:ready' }
  | { type: 'chizmo:changed'; file: string; text: string }
  /** The diagram Vibeloft sent is on screen; until then Vibeloft writes nothing. `from` says which file it came from. */
  | { type: 'chizmo:loaded'; from: 'file' | 'text' | 'none' }
  /** `fatal`: nothing could be read, so nothing may be written over the files. */
  | { type: 'chizmo:error'; message: string; fatal?: boolean }

const str = (v: unknown, max = 4_000_000): v is string => typeof v === 'string' && v.length <= max

export function startBridge(setTheme: (t: 'light' | 'dark') => void): void {
  const host = window.parent
  // A custom scheme (macOS) can have an opaque origin, which can't be named as a target.
  const send = (m: ToHost) => host.postMessage(m, location.origin === 'null' ? '*' : location.origin)
  // True while taking in what Vibeloft sent, so it is not written straight back.
  let quiet = false

  const take = async (m: FromHost) => {
    const st = useStore.getState()
    if (m.type === 'chizmo:theme') return setTheme(m.theme === 'dark' ? 'dark' : 'light')
    if (m.type === 'chizmo:text') {
      if (!str(m.text)) return
      // Claude Code changed the text: keep the places of boxes it still names.
      const problem = await importReply(m.text, 'update')
      if (problem) send({ type: 'chizmo:error', message: problem })
      return
    }
    if (m.type === 'chizmo:load') {
      quiet = true
      const file = str(m.file) && m.file.trim() ? m.file : undefined
      const text = str(m.text) && m.text.trim() ? m.text : undefined
      let from: 'file' | 'text' | 'none' = 'none'
      try {
        try {
          if (file) { st.load(fromFile(file)); from = 'file' }
        } catch (e) {
          // A broken project file (a merge conflict, say) is never written over from here unless the text can stand in.
          if (!text) throw e
        }
        if (from === 'none' && text) {
          st.load((await readDiagram(text, 'architecture.chizmo.txt')).doc)
          from = 'text'
        }
        send({ type: 'chizmo:loaded', from })
        quiet = false
        // The text was changed while the diagram was closed: take it in, keeping the layout.
        if (from === 'file' && text && norm(text) !== norm(serializeAll(useStore.getState().doc))) {
          const problem = await importReply(text, 'update')
          if (problem) send({ type: 'chizmo:error', message: `docs/architecture.chizmo.txt: ${problem}` })
        }
        // Drawn from the text alone: keep the layout it was given.
        if (from === 'text') post()
      } catch (e) {
        send({ type: 'chizmo:error', fatal: true, message: (e as Error).message || 'The diagram could not be read.' })
      } finally {
        quiet = false
      }
    }
  }

  const post = () => {
    const { doc } = useStore.getState()
    send({ type: 'chizmo:changed', file: toFile(doc), text: serializeAll(doc) })
  }

  addEventListener('message', e => {
    if (e.source !== host || e.origin !== location.origin) return
    const m = e.data as FromHost
    if (m && typeof m === 'object' && typeof m.type === 'string') void take(m)
  })

  // Every finished change goes to Vibeloft, which writes the files. Nothing waits here,
  // so switching away from the tab straight after an edit loses nothing.
  useStore.subscribe((s, before) => {
    if (quiet || s.held) return
    if (s.doc !== before.doc || (before.held && !s.held)) post()
  })

  send({ type: 'chizmo:ready' })
}

const norm = (t: string) => t.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '').trim()
