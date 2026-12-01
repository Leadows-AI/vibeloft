import { useEffect, useState, type ReactNode } from 'react'
import { Icon } from '../icons'
import type { AppCtx } from '../App'
import { remember, remembered } from '../prefs'
import { api, Empty, relTime } from '../ui'
import { Markdown } from './Markdown'

// A repository's own architecture page, shown in place of the generated overview when it has one.
const REPO_DOCS = ['docs/architecture.html', 'docs/ARCHITECTURE.html']

type RepoDoc = { rel: string; html: string } | { rel: string; tooLarge: true }

/** The repo's docs/architecture.html (null: none), read again whenever it changes on disk. */
function useRepoDoc(projectId: string, hasFolder: boolean): RepoDoc | null {
  const [doc, setDoc] = useState<RepoDoc | null>(null)
  useEffect(() => {
    if (!hasFolder) return setDoc(null)
    let live = true
    const load = async (): Promise<void> => {
      for (const rel of REPO_DOCS) {
        try {
          const f = await api.readFile(projectId, rel)
          if (!live) return
          if (f.kind === 'text') return setDoc({ rel, html: f.text })
          if (f.kind === 'too-large') return setDoc({ rel, tooLarge: true })
        } catch {
          /* not there: try the next name */
        }
      }
      if (live) setDoc(null)
    }
    void load()
    // ProjectView already watches the project folder while it is open.
    const off = api.onFilesChanged((e) => {
      if (e.projectId === projectId && e.paths.some((p) => REPO_DOCS.includes(p) || p === 'docs')) void load()
    })
    return () => {
      live = false
      off()
    }
  }, [projectId, hasFolder])
  return doc
}

export function Architecture({ ctx, projectId }: { ctx: AppCtx; projectId: string }): ReactNode {
  const { db, setDb } = ctx
  const p = db.projects.find((x) => x.id === projectId)!
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(p.architecture)
  const repoDoc = useRepoDoc(projectId, !!p.localPath)
  const [view, setView] = useState<'repo' | 'generated'>(() => (remembered(`archView:${projectId}`, 'repo') === 'generated' ? 'generated' : 'repo'))
  const [scripts, setScripts] = useState(() => remembered(`archScripts:${projectId}`, 'off') === 'on')
  const showRepo = !!repoDoc && (view === 'repo' || !p.architecture) && !editing
  const pickView = (v: 'repo' | 'generated'): void => {
    setView(v)
    remember(`archView:${projectId}`, v)
  }

  if (showRepo) {
    return (
      <div className="arch-repo">
        <div className="toolbar">
          {p.architecture && <ViewSwitch view="repo" onPick={pickView} />}
          <p className="muted small mono">{repoDoc.rel}</p>
          <div className="grow" />
          <label className="row gap-s small" title="Let the page run its own scripts (for example to draw diagrams). It still can't reach Vibeloft or your files.">
            <input
              type="checkbox"
              checked={scripts}
              onChange={(e) => {
                setScripts(e.target.checked)
                remember(`archScripts:${projectId}`, e.target.checked ? 'on' : 'off')
              }}
            />
            Allow scripts
          </label>
        </div>
        <SourceNote>
          Showing <code>{repoDoc.rel}</code> from this project’s repository ({p.localPath}). Edit that file, or ask Claude Code in the Terminal tab to update it, and
          this view updates.{p.architecture && <> The overview Vibeloft generated earlier is under <b>Generated overview</b>.</>}
        </SourceNote>
        {'tooLarge' in repoDoc ? (
          <Empty title="This page is too large to show" text={`Open ${repoDoc.rel} in a browser instead.`} />
        ) : (
          // Sandboxed with no same-origin access: the page can't call Vibeloft's backend, even with scripts on.
          <iframe
            key={scripts ? 'scripts' : 'static'}
            className="arch-doc-frame"
            title={`${p.name} architecture`}
            sandbox={scripts ? 'allow-scripts allow-popups' : ''}
            srcDoc={repoDoc.html}
          />
        )}
      </div>
    )
  }

  async function saveDraft(): Promise<void> {
    setDb(await api.saveProject({ ...p, architecture: draft }))
    setEditing(false)
  }

  async function exportDoc(): Promise<void> {
    try {
      const file = await api.exportArchitecture(projectId)
      setNote(`Saved to ${file}. Commit it to keep the doc with the code.`)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  // No doc of either kind: how to have Claude Code write one.
  if (!p.architecture && !editing) return <CreateWithClaudeCode />

  return (
    <div>
      {!repoDoc && !editing && <CreateWithClaudeCode compact />}
      <div className="toolbar">
        {repoDoc && !editing && <ViewSwitch view="generated" onPick={pickView} />}
        <p className="muted">{p.architectureUpdatedAt ? `Generated ${relTime(p.architectureUpdatedAt)}` : ''}</p>
        <div className="grow" />
        {!editing && (
          <>
            <button className="btn" onClick={() => setEditing(true)}>
              Edit
            </button>
            <button className="btn" onClick={exportDoc} title="Write docs/ARCHITECTURE.md into the repository">
              Save to repo
            </button>
          </>
        )}
        {editing && (
          <>
            <button className="btn" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button className="btn primary" onClick={saveDraft}>
              Save
            </button>
          </>
        )}
      </div>
      {!editing && (
        <SourceNote>
          An overview Vibeloft generated earlier, saved in Vibeloft (not in the repository). <b>Save to repo</b> writes a copy to <code>docs/ARCHITECTURE.md</code>.
          {repoDoc && (
            <>
              {' '}
              The repository’s own page, <code>{repoDoc.rel}</code>, is under <b>Repo doc</b>.
            </>
          )}
        </SourceNote>
      )}
      {error && <div className="notice bad">{error}</div>}
      {note && (
        <div className="notice ok" onClick={() => setNote(null)}>
          {note}
        </div>
      )}
      {editing ? (
        <textarea className="input mono arch-editor" value={draft} onChange={(e) => setDraft(e.target.value)} />
      ) : (
        <div className="card">
          <Markdown text={p.architecture} theme={ctx.theme} />
        </div>
      )}
    </div>
  )
}

/** What to ask Claude Code for, so the page works in the sandboxed view with scripts off. */
const ARCH_DOC_PROMPT =
  'Read this repository and write docs/architecture.html: a single self-contained HTML page explaining the architecture to a developer new to the project. ' +
  'Cover what the app does, the tech stack, how the code is organised (main folders and what they hold), a diagram of the main parts and how they talk to each other, ' +
  'the data model, and two or three key flows. Put all CSS inline in a <style> tag, draw diagrams as inline <svg> (no JavaScript, no external images, fonts or CDNs), ' +
  'and use a clean, readable layout on a white background. Only create or overwrite docs/architecture.html; do not change any other file.'

/** How to create docs/architecture.html with Claude Code, in the project's Terminal tab. */
function CreateWithClaudeCode({ compact }: { compact?: boolean }): ReactNode {
  const [copied, setCopied] = useState(false)
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(ARCH_DOC_PROMPT)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      /* clipboard unavailable: the prompt is on screen to select */
    }
  }
  const openTerminal = (): void => void window.dispatchEvent(new CustomEvent('vibeloft:goto-tab', { detail: { tab: 'terminal' } }))
  return (
    <div className={`card arch-howto ${compact ? 'compact' : ''}`}>
      <h3>{compact ? 'Create an architecture page with Claude Code' : 'No architecture document yet'}</h3>
      <p className="muted small">
        This tab shows <code>docs/architecture.html</code> from the project’s repository. To create it, open the <b>Terminal</b> tab, start Claude Code and send it
        this prompt. It appears here as soon as Claude Code saves the file; commit it to share it with your team.
      </p>
      <pre className="arch-prompt mono small">{ARCH_DOC_PROMPT}</pre>
      <div className="row gap-s">
        <button className="btn primary" onClick={copy}>
          <Icon name={copied ? 'check' : 'copy'} size={14} /> {copied ? 'Copied' : 'Copy prompt'}
        </button>
        <button className="btn" onClick={openTerminal}>
          <Icon name="terminal" size={14} /> Open Terminal
        </button>
      </div>
    </div>
  )
}

function ViewSwitch({ view, onPick }: { view: 'repo' | 'generated'; onPick: (v: 'repo' | 'generated') => void }): ReactNode {
  return (
    <div className="segmented" role="tablist" aria-label="Architecture view">
      <button role="tab" aria-selected={view === 'repo'} className={view === 'repo' ? 'on' : ''} onClick={() => onPick('repo')} title="docs/architecture.html from the repository">
        Repo doc
      </button>
      <button role="tab" aria-selected={view === 'generated'} className={view === 'generated' ? 'on' : ''} onClick={() => onPick('generated')} title="The overview Claude wrote">
        Generated overview
      </button>
    </div>
  )
}

/** Where the doc on screen comes from. */
function SourceNote({ children }: { children: ReactNode }): ReactNode {
  return (
    <p className="arch-source muted small">
      <Icon name="report" size={14} />
      <span>{children}</span>
    </p>
  )
}
