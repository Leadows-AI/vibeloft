import { useEffect, useRef, useState, type ClipboardEvent, type ReactNode } from 'react'
import { Icon } from '../icons'
import type { ChatMode } from '../../../shared/types'
import { WORK_STATUSES, type WorkComment, type WorkItem, type WorkKind, type WorkStatus } from '../../../shared/types'
import type { AppCtx } from '../App'
import { api, confirmed, Field, Modal, nowIso, relTime, uid } from '../ui'
import { Markdown } from './Markdown'
import type { AskClaude } from './ProjectView'
import { loadTeam } from './TeamCard'

export function Board(props: { ctx: AppCtx; projectId: string; ask: AskClaude }): ReactNode {
  const { db, setDb } = props.ctx
  const [filter, setFilter] = useState<WorkKind | 'all'>('all')
  const [editing, setEditing] = useState<WorkItem | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [overCol, setOverCol] = useState<WorkStatus | null>(null)
  const [q, setQ] = useState('')

  const items = db.workItems.filter(
    (w) =>
      w.projectId === props.projectId &&
      (filter === 'all' || w.kind === filter) &&
      (!q || w.title.toLowerCase().includes(q.toLowerCase()))
  )
  const milestones = db.milestones.filter((m) => m.projectId === props.projectId)

  const newItem = (kind: WorkKind): WorkItem => ({
    id: uid(),
    projectId: props.projectId,
    kind,
    title: '',
    body: '',
    status: 'backlog',
    priority: kind === 'bug' ? 'high' : 'medium',
    milestoneId: null,
    assignees: [],
    githubNumber: null,
    githubUrl: null,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    syncedAt: null
  })

  async function move(id: string, status: WorkStatus): Promise<void> {
    const item = db.workItems.find((w) => w.id === id)
    if (item && item.status !== status) setDb(await api.saveWorkItem({ ...item, status }))
  }

  return (
    <div className="board-wrap">
      <div className="toolbar">
        <div className="segmented">
          {(['all', 'feature', 'bug'] as const).map((k) => (
            <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>
              {k === 'all' ? 'All' : k === 'feature' ? 'Features' : 'Bugs'}
            </button>
          ))}
        </div>
        <input className="input search-inline" placeholder="Filter…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="grow" />
        <button className="btn" onClick={() => setEditing(newItem('bug'))}>
          <Icon name="plus" size={15} /> Bug
        </button>
        <button className="btn primary" onClick={() => setEditing(newItem('feature'))}>
          <Icon name="plus" size={15} /> Feature
        </button>
      </div>

      <div className="board">
        {WORK_STATUSES.map((col) => {
          const colItems = items.filter((w) => w.status === col.id)
          return (
            <div
              key={col.id}
              className={`column ${overCol === col.id ? 'over' : ''}`}
              onDragOver={(e) => {
                e.preventDefault()
                setOverCol(col.id)
              }}
              onDragLeave={() => setOverCol(null)}
              onDrop={() => {
                if (dragId) move(dragId, col.id)
                setDragId(null)
                setOverCol(null)
              }}
            >
              <div className="column-head">
                <span>{col.label}</span>
                <span className="count">{colItems.length}</span>
              </div>
              <div className="column-body">
                {colItems.map((w) => {
                  const ms = milestones.find((m) => m.id === w.milestoneId)
                  return (
                    <div
                      key={w.id}
                      className={`work-card ${w.kind}`}
                      draggable
                      onDragStart={() => setDragId(w.id)}
                      onClick={() => setEditing(w)}
                      role="button"
                      tabIndex={0}
                      aria-label={`${w.kind === 'bug' ? 'Bug' : 'Feature'}: ${w.title}`}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          setEditing(w)
                        }
                      }}
                    >
                      <div className="work-card-title">{w.title}</div>
                      <div className="work-card-meta">
                        <span className={`kind-tag ${w.kind}`}>{w.kind === 'bug' ? 'Bug' : 'Feature'}</span>
                        <span className={`prio ${w.priority}`}>{w.priority}</span>
                        {w.githubNumber && <span className="muted small">#{w.githubNumber}</span>}
                        {ms && <span className="muted small"><Icon name="flag" size={12} /> {ms.title}</span>}
                        {w.assignees?.map((a) => <span key={a} className="muted small">@{a}</span>)}
                        {!!w.comments?.length && <span className="muted small">{w.comments.length} {w.comments.length === 1 ? 'reply' : 'replies'}</span>}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>

      {editing && (
        <WorkItemForm
          ctx={props.ctx}
          item={editing}
          onClose={() => setEditing(null)}
          ask={(prompt, mode, title) => {
            setEditing(null)
            props.ask(prompt, mode, title)
          }}
        />
      )}
    </div>
  )
}

function WorkItemForm(props: { ctx: AppCtx; item: WorkItem; onClose: () => void; ask: AskClaude }): ReactNode {
  const { db, setDb } = props.ctx
  const [w, setW] = useState<WorkItem>(props.item)
  const isNew = !db.workItems.some((x) => x.id === w.id)
  const milestones = db.milestones.filter((m) => m.projectId === w.projectId)
  const set = <K extends keyof WorkItem>(k: K, v: WorkItem[K]): void => setW((x) => ({ ...x, [k]: v }))
  const [assigneeText, setAssigneeText] = useState((props.item.assignees ?? []).join(', '))
  const [meError, setMeError] = useState('')
  const parseAssignees = (t: string): string[] => [...new Set(t.split(/[\s,]+/).map((a) => a.replace(/^@/, '')).filter(Boolean))]
  const project = db.projects.find((p) => p.id === w.projectId)
  const repo = project?.repo
  const account = project?.githubAccount
  const [teammates, setTeammates] = useState<string[]>([])
  useEffect(() => {
    if (repo) loadTeam(repo, account).then((t) => setTeammates(t.members.map((m) => m.login)), () => {})
  }, [repo, account])
  const toggleAssignee = (login: string): void =>
    setAssigneeText((t) => {
      const list = parseAssignees(t)
      return (list.includes(login) ? list.filter((a) => a !== login) : [...list, login]).join(', ')
    })

  // Replies come from the stored item, so ones a sync pulls in show up while the form is open.
  const live = db.workItems.find((x) => x.id === w.id)
  const comments = live?.comments ?? []
  const [reply, setReply] = useState('')
  const [replyFiles, setReplyFiles] = useState<string[]>([])
  const [posting, setPosting] = useState(false)
  const [imgError, setImgError] = useState('')

  async function addImages(files: File[], to: 'item' | 'reply'): Promise<void> {
    setImgError('')
    for (const f of files) {
      try {
        const path = await api.saveAttachment(w.id, f.name || 'screenshot.png', await toBase64(f))
        if (to === 'item') setW((x) => ({ ...x, attachments: [...(x.attachments ?? []), path] }))
        else setReplyFiles((l) => [...l, path])
      } catch (e) {
        setImgError((e as Error).message)
      }
    }
  }
  const onPaste = (to: 'item' | 'reply') => (e: ClipboardEvent): void => {
    const files = imageFiles(e.clipboardData.files)
    if (!files.length) return
    e.preventDefault()
    void addImages(files, to)
  }

  async function postReply(): Promise<void> {
    if (!reply.trim() && !replyFiles.length) return
    setPosting(true)
    try {
      const author = account || (await api.ghStatus().catch(() => null))?.user || 'you'
      const c: WorkComment = { id: uid(), author, body: reply.trim(), createdAt: nowIso(), githubUrl: null, attachments: replyFiles }
      // Only the reply is saved here; the form's other edits wait for Save.
      const base = live ?? w
      setDb(await api.saveWorkItem({ ...base, comments: [...(base.comments ?? []), c] }))
      setW((x) => ({ ...x, comments: [...(x.comments ?? []), c] }))
      setReply('')
      setReplyFiles([])
    } finally {
      setPosting(false)
    }
  }

  async function assignMe(): Promise<void> {
    // "Me" is the account this project uses.
    if (account) {
      setMeError('')
      return setAssigneeText((t) => parseAssignees(`${t} ${account}`).join(', '))
    }
    const gh = await api.ghStatus().catch(() => null)
    if (!gh?.ok || !gh.user) return setMeError(gh?.message ?? 'GitHub CLI is not available.')
    setMeError('')
    setAssigneeText((t) => parseAssignees(`${t} ${gh.user}`).join(', '))
  }

  async function save(): Promise<WorkItem | null> {
    if (!w.title.trim()) return null
    // Untouched older items keep "unknown" so a save doesn't clear assignees set on GitHub.
    const typed = parseAssignees(assigneeText)
    const assignees = w.assignees === undefined && typed.length === 0 ? undefined : typed
    const saved = { ...w, title: w.title.trim(), assignees }
    setDb(await api.saveWorkItem(saved))
    return saved
  }

  const planPrompt = (): string =>
    w.kind === 'bug'
      ? `Investigate this bug. Find the root cause in the code and propose a fix, but do not change files yet.

${ref()}`
      : `Turn this requirement into a short spec and an implementation plan for this codebase: acceptance criteria, files to change, risks. Do not change files yet.

${ref()}`
  const buildPrompt = (): string =>
    `${w.kind === 'bug' ? 'Fix this bug' : 'Implement this feature'} in the codebase. Keep changes focused, follow the existing code style, and run the project's tests or type check if there are any. Summarize what you changed at the end. Do not commit.

${ref()}`

  const ref = (): string => {
    const replies = comments.map((c) => `@${c.author} (${c.createdAt.slice(0, 10)}): ${c.body}`).join('\n\n')
    // Images not uploaded yet are local files Claude Code can open; uploaded ones are already links in the text.
    const images = [...(w.attachments ?? []), ...comments.flatMap((c) => (c.githubUrl ? [] : (c.attachments ?? [])))]
    return [
      `${w.kind === 'bug' ? 'Bug' : 'Feature'}${w.githubNumber ? ` (GitHub #${w.githubNumber})` : ''}: ${w.title}\n\n${w.body}`,
      replies && `Replies:\n\n${replies}`,
      images.length ? `Screenshots (open these image files):\n${images.join('\n')}` : ''
    ]
      .filter(Boolean)
      .join('\n\n')
  }

  return (
    <Modal
      title={isNew ? (w.kind === 'bug' ? 'New bug' : 'New feature') : w.kind === 'bug' ? 'Bug' : 'Feature'}
      onClose={props.onClose}
      wide
      footer={
        <>
          {!isNew && (
            <button
              className="btn danger ghost"
              onClick={async () => {
                if (!(await confirmed('Delete this item? Its GitHub issue (if any) stays open on GitHub.'))) return
                setDb(await api.deleteWorkItem(w.id))
                props.onClose()
              }}
            >
              Delete
            </button>
          )}
          <div className="grow" />
          <ClaudeMenu
            kind={w.kind}
            onPick={async (mode) => {
              const saved = await save()
              if (!saved) return
              if (mode === 'build' && (saved.status === 'backlog' || saved.status === 'todo')) {
                setDb(await api.saveWorkItem({ ...saved, status: 'in_progress' }))
              }
              const title = `${mode === 'plan' ? 'Plan' : w.kind === 'bug' ? 'Fix' : 'Build'}: ${saved.title}`.slice(0, 40)
              props.ask(mode === 'plan' ? planPrompt() : buildPrompt(), mode, title)
            }}
          />
          <button
            className="btn primary"
            onClick={async () => {
              if (await save()) props.onClose()
            }}
          >
            Save
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Title">
          <input className="input" value={w.title} onChange={(e) => set('title', e.target.value)} autoFocus />
        </Field>
        <Field label="Type">
          <select className="input" value={w.kind} onChange={(e) => set('kind', e.target.value as WorkItem['kind'])}>
            <option value="feature">Feature</option>
            <option value="bug">Bug</option>
          </select>
        </Field>
        <Field label="Status">
          <select className="input" value={w.status} onChange={(e) => set('status', e.target.value as WorkStatus)}>
            {WORK_STATUSES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Priority">
          <select className="input" value={w.priority} onChange={(e) => set('priority', e.target.value as WorkItem['priority'])}>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
            <option value="critical">Critical</option>
          </select>
        </Field>
        <Field label="Delivery">
          <select className="input" value={w.milestoneId ?? ''} onChange={(e) => set('milestoneId', e.target.value || null)}>
            <option value="">None</option>
            {milestones.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Assigned to (GitHub usernames)">
          <div style={{ display: 'flex', gap: 8 }}>
            <input className="input" placeholder="e.g. ana, zoe" value={assigneeText} onChange={(e) => setAssigneeText(e.target.value)} />
            <button className="btn" type="button" onClick={assignMe}>
              Assign to me
            </button>
          </div>
          {teammates.length > 0 && (
            <div className="chips" style={{ marginTop: 6 }}>
              {teammates.map((l) => {
                const on = parseAssignees(assigneeText).includes(l)
                return (
                  <button key={l} type="button" className={`chip-btn ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => toggleAssignee(l)}>
                    @{l}
                  </button>
                )
              })}
            </div>
          )}
          {meError && <p className="muted small">{meError}</p>}
        </Field>
        <Field label={w.kind === 'bug' ? 'Steps to reproduce, expected vs actual' : 'Requirement details'}>
          <textarea className="input mono" rows={10} value={w.body} onChange={(e) => set('body', e.target.value)} onPaste={onPaste('item')} />
          <Thumbs paths={w.attachments ?? []} onRemove={(p) => set('attachments', (w.attachments ?? []).filter((x) => x !== p))} />
          <div className="attach-row">
            <AttachButton onFiles={(f) => void addImages(f, 'item')} />
            <span className="muted small">or paste a screenshot into the text. {w.githubUrl || repo ? 'Images upload to the GitHub issue on the next sync.' : ''}</span>
          </div>
          {imgError && <p className="bad-text small">{imgError}</p>}
        </Field>
        {w.githubUrl && (
          <p className="muted small">
            Linked to{' '}
            <button className="link" onClick={() => api.openUrl(w.githubUrl!)}>
              GitHub issue #{w.githubNumber} <Icon name="external" size={13} />
            </button>
            . Changes go to GitHub on the next sync.
          </p>
        )}
      </div>
      {!isNew && (
        <section className="replies">
          <h3 className="field-label">Replies</h3>
          {comments.length === 0 && <p className="muted small">No replies yet.</p>}
          {comments.map((c) => (
            <article key={c.id} className="reply">
              <div className="reply-head small">
                <b>@{c.author}</b> <span className="muted">{relTime(c.createdAt)}</span>
                {!c.githubUrl && repo && <span className="muted"> · not on GitHub yet</span>}
                {c.githubUrl && (
                  <button className="link" onClick={() => api.openUrl(c.githubUrl!)} title="Open on GitHub">
                    <Icon name="external" size={12} />
                  </button>
                )}
              </div>
              {c.body && <Markdown text={c.body} theme={props.ctx.theme} />}
              <Thumbs paths={c.githubUrl ? [] : (c.attachments ?? [])} />
            </article>
          ))}
          <textarea
            className="input"
            rows={3}
            placeholder="Write a reply… (paste a screenshot to attach it)"
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            onPaste={onPaste('reply')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void postReply()
            }}
          />
          <Thumbs paths={replyFiles} onRemove={(p) => setReplyFiles((l) => l.filter((x) => x !== p))} />
          <div className="attach-row">
            <AttachButton onFiles={(f) => void addImages(f, 'reply')} />
            <div className="grow" />
            <button className="btn primary small-btn" disabled={posting || (!reply.trim() && !replyFiles.length)} onClick={() => void postReply()}>
              {posting ? 'Saving…' : 'Reply'}
            </button>
          </div>
        </section>
      )}
    </Modal>
  )
}

const imageFiles = (list: FileList | null): File[] => [...(list ?? [])].filter((f) => /^image\/(png|jpeg|gif|webp)$/.test(f.type))

const toBase64 = (f: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(f)
  })

function AttachButton(props: { onFiles: (files: File[]) => void }): ReactNode {
  return (
    <label className="btn small-btn">
      <Icon name="plus" size={14} /> Image
      <input
        type="file"
        hidden
        multiple
        accept="image/png,image/jpeg,image/gif,image/webp"
        onChange={(e) => {
          props.onFiles(imageFiles(e.target.files))
          e.target.value = ''
        }}
      />
    </label>
  )
}

/** Local images waiting to upload. */
function Thumbs(props: { paths: string[]; onRemove?: (path: string) => void }): ReactNode {
  if (!props.paths.length) return null
  return (
    <div className="thumbs">
      {props.paths.map((p) => (
        <Thumb key={p} path={p} onRemove={props.onRemove} />
      ))}
    </div>
  )
}

function Thumb(props: { path: string; onRemove?: (path: string) => void }): ReactNode {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    api.readAttachment(props.path).then(setSrc, () => setSrc(null))
  }, [props.path])
  return (
    <div className="thumb">
      {src ? (
        <img src={src} alt="Attached screenshot" />
      ) : (
        <span className="muted small">Image</span>
      )}
      {props.onRemove && (
        <button className="thumb-x" aria-label="Remove image" onClick={() => props.onRemove!(props.path)}>
          <Icon name="close" size={12} />
        </button>
      )}
    </div>
  )
}

function ClaudeMenu(props: { kind: WorkKind; onPick: (mode: ChatMode) => void }): ReactNode {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])
  const verb = props.kind === 'bug' ? 'Fix' : 'Build'
  const pick = (mode: ChatMode): void => {
    setOpen(false)
    props.onPick(mode)
  }
  return (
    <div className="menu-wrap" ref={ref}>
      <button className="btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Icon name="sparkle" size={15} /> Claude <Icon name="chevronDown" size={14} />
      </button>
      {open && (
        <div className="menu" role="menu">
          <button role="menuitem" onClick={() => pick('plan')}>
            <b>Plan in Claude Code</b>
            <span>Plan mode: reads the code, proposes an approach</span>
          </button>
          <button role="menuitem" onClick={() => pick('build')}>
            <b>{verb} in Claude Code</b>
            <span>Full CLI, asks before edits and commands</span>
          </button>
        </div>
      )}
    </div>
  )
}
