import { useEffect, useState, type ReactNode } from 'react'
import { Icon } from '../icons'
import type { AppCtx } from '../App'
import { remember, remembered } from '../prefs'
import { api, Empty, relTime } from '../ui'
import { ArchTaskButton, archPrompt } from './ArchAgent'
import { ArchDiagram, useHasDiagram } from './ArchDiagram'
import { Markdown } from './Markdown'

type ArchView = 'diagram' | 'repo' | 'generated'
const isView = (v: string): v is ArchView => v === 'diagram' || v === 'repo' || v === 'generated'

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
  const hasFolder = !!p.localPath
  const repoDoc = useRepoDoc(projectId, hasFolder)
  const hasDiagram = useHasDiagram(projectId, hasFolder)
  const [picked, setPicked] = useState<ArchView | null>(() => {
    const v = remembered(`archView:${projectId}`, '')
    return isView(v) ? v : null
  })
  const [scripts, setScripts] = useState(() => remembered(`archScripts:${projectId}`, 'off') === 'on')
  // The diagram and the repo page need the project's folder; the generated overview needs to exist.
  const views: ArchView[] = [...(hasFolder ? (['diagram', 'repo'] as const) : []), ...(p.architecture ? (['generated'] as const) : [])]
  // Nothing picked yet: whatever this project already has, the diagram first.
  const view: ArchView =
    picked && views.includes(picked) ? picked : hasDiagram ? 'diagram' : repoDoc ? 'repo' : p.architecture ? 'generated' : hasFolder ? 'diagram' : 'generated'
  const pickView = (v: ArchView): void => {
    setPicked(v)
    remember(`archView:${projectId}`, v)
  }
  const switcher = views.length > 1 ? <ViewSwitch view={view} views={views} onPick={pickView} /> : null

  // Still looking for the files: don't flash one view and then another.
  if (hasFolder && hasDiagram === null && (!picked || picked === 'diagram')) return null

  if (view === 'diagram' && !editing) {
    return <ArchDiagram key={projectId} projectId={projectId} theme={ctx.theme} exists={!!hasDiagram} toolbarStart={switcher} />
  }

  if (view === 'repo' && !editing && !repoDoc) {
    return (
      <div>
        <div className="toolbar">{switcher}</div>
        <CreateWithClaudeCode projectId={projectId} hasFolder={hasFolder} />
      </div>
    )
  }

  if (view === 'repo' && repoDoc && !editing) {
    return (
      <div className="arch-repo">
        <div className="toolbar">
          {switcher}
          <p className="muted small mono">{repoDoc.rel}</p>
          <div className="grow" />
          <ArchTaskButton projectId={projectId} task="repage" icon={<Icon name="sparkle" size={14} />} label={(a) => `Update with ${a}`} title="The agent reads the code and updates docs/architecture.html" />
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
          Showing <code>{repoDoc.rel}</code> from this project’s repository ({p.localPath}). Edit that file, or press <b>Update with</b> above to have your coding agent bring it up to date, and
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
  if (!p.architecture && !editing) return <CreateWithClaudeCode projectId={projectId} hasFolder={hasFolder} />

  return (
    <div>
      {!hasFolder && !editing && <CreateWithClaudeCode projectId={projectId} hasFolder={hasFolder} compact />}
      <div className="toolbar">
        {!editing && switcher}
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

/** docs/architecture.html, written by the coding agent in one click. Without a project folder there is nothing to write into. */
function CreateWithClaudeCode({ projectId, hasFolder, compact }: { projectId: string; hasFolder: boolean; compact?: boolean }): ReactNode {
  return (
    <div className={`card arch-howto ${compact ? 'compact' : ''}`}>
      <h3>{compact ? 'Write an architecture page' : 'No architecture document yet'}</h3>
      {hasFolder ? (
        <>
          <p className="muted small">
            Your coding agent reads the repository and writes <code>docs/architecture.html</code>, a page that explains the project to someone new. It appears here as
            soon as the file is saved; commit it to share it with your team.
          </p>
          <ArchTaskButton projectId={projectId} task="page" primary icon={<Icon name="terminal" size={14} />} label={(a) => `Write with ${a}`} />
          <details className="arch-prompt-details">
            <summary className="muted small">What the agent is asked</summary>
            <pre className="arch-prompt mono small">{archPrompt('page')}</pre>
          </details>
        </>
      ) : (
        <p className="muted small">
          Set this project’s folder (<b>Edit project</b>) and your coding agent can write an architecture page and diagram from the code.
        </p>
      )}
    </div>
  )
}

const VIEW_LABELS: Record<ArchView, { label: string; title: string }> = {
  diagram: { label: 'Diagram', title: 'An editable diagram kept in docs/architecture.chizmo' },
  repo: { label: 'Repo doc', title: 'docs/architecture.html from the repository' },
  generated: { label: 'Generated overview', title: 'The overview Claude wrote' }
}

function ViewSwitch({ view, views, onPick }: { view: ArchView; views: ArchView[]; onPick: (v: ArchView) => void }): ReactNode {
  return (
    <div className="segmented" role="tablist" aria-label="Architecture view">
      {views.map((v) => (
        <button key={v} role="tab" aria-selected={view === v} className={view === v ? 'on' : ''} onClick={() => onPick(v)} title={VIEW_LABELS[v].title}>
          {VIEW_LABELS[v].label}
        </button>
      ))}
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
