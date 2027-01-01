import { useState, type ReactNode } from 'react'
import type { TeamSettings } from '../../../shared/types'
import type { AppCtx } from '../App'
import { Icon } from '../icons'
import { kindInfo } from '../kinds'
import { applyTeam, saveTeam, TEAM_FILE, teamDiffs, teamFromProject, useTeam } from '../team'
import { Field, Modal } from '../ui'

// "Team settings": the project's Vibeloft settings kept in the repository, so
// a teammate gets the same type, Figma link, linked projects and team prompts
// when they clone. Secrets never go in it.

export function TeamSettingsCard(props: { ctx: AppCtx; projectId: string }): ReactNode {
  const { db, setDb } = props.ctx
  const p = db.projects.find((x) => x.id === props.projectId)!
  const { team, error, loaded } = useTeam(p.id, !!p.localPath)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null)
  const [prompts, setPrompts] = useState<{ label: string; text: string }[] | null>(null)
  if (!p.localPath) return null

  const diffs = team ? teamDiffs(db, p, team) : []
  const run = async (fn: () => Promise<string>): Promise<void> => {
    setBusy(true)
    setNote(null)
    try {
      setNote({ tone: 'ok', text: await fn() })
    } catch (e) {
      setNote({ tone: 'bad', text: String((e as Error)?.message ?? e) })
    } finally {
      setBusy(false)
    }
  }
  const saveToRepo = (): Promise<void> =>
    run(async () => {
      await saveTeam(p.id, teamFromProject(db, p, team))
      return `Saved ${TEAM_FILE}. Commit it so your team gets it.`
    })
  const applyFromRepo = (): Promise<void> =>
    run(async () => {
      const { db: next, skipped } = await applyTeam(db, p, team!)
      setDb(next)
      return skipped.length
        ? `Applied. Not linked yet (add these projects to Vibeloft first): ${skipped.join(', ')}.`
        : 'Applied the team settings to this computer.'
    })

  const summary = team && [
    team.project?.kind && kindInfo(team.project.kind).label,
    team.project?.figmaUrl && 'Figma link',
    team.project?.miloraProjectId && 'Milora project',
    team.links?.length && `${team.links.length} linked project${team.links.length === 1 ? '' : 's'}`,
    team.prompts?.length && `${team.prompts.length} team prompt${team.prompts.length === 1 ? '' : 's'}`
  ].filter(Boolean)

  return (
    <section className="card team-settings-card">
      <div className="card-head">
        <h3>Team settings</h3>
        {loaded && !error && (
          <button className="link small" onClick={() => setPrompts((team?.prompts ?? []).map((x) => ({ ...x })))}>
            <Icon name="sparkle" size={13} /> Team prompts
          </button>
        )}
      </div>
      {!loaded ? (
        <p className="muted small">Reading…</p>
      ) : error ? (
        <p className="bad-text small">{error}</p>
      ) : !team ? (
        <>
          <p className="muted small">
            Share this project’s setup with your team: its type, Figma link, Milora project, linked projects and team prompts go into <code>{TEAM_FILE}</code>. Commit it,
            and teammates get them when they clone. Secrets never go in it.
          </p>
          <button className="btn small-btn" disabled={busy} onClick={() => void saveToRepo()}>
            Save to repo
          </button>
        </>
      ) : (
        <>
          <p className="small">
            In the repo: {summary && summary.length ? summary.join(' · ') : 'nothing set yet'}
          </p>
          {diffs.length === 0 ? (
            <p className="ok-text small">
              <Icon name="check" size={13} /> This computer matches the repo.
            </p>
          ) : (
            <>
              <p className="warn-text small">The repo’s settings differ from this computer’s:</p>
              <ul className="team-diffs small">
                {diffs.map((d, i) => (
                  <li key={i}>
                    <b>{d.label}:</b> repo <span className="mono">{d.repo}</span>, here <span className="mono">{d.here}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="row gap-s wrap">
            {diffs.length > 0 && (
              <button className="btn small-btn primary" disabled={busy} onClick={() => void applyFromRepo()} title="Use the repo's settings on this computer">
                Apply from repo
              </button>
            )}
            <button className="btn small-btn" disabled={busy} onClick={() => void saveToRepo()} title={`Write this computer's settings into ${TEAM_FILE}`}>
              {diffs.length ? 'Save mine to repo' : 'Update repo file'}
            </button>
          </div>
        </>
      )}
      {note && (
        <div className={`notice ${note.tone} small`} onClick={() => setNote(null)}>
          {note.text}
        </div>
      )}
      {prompts && (
        <TeamPrompts
          initial={prompts}
          onClose={() => setPrompts(null)}
          onSave={async (list) => {
            const base: TeamSettings = team ?? teamFromProject(db, p, null)
            await saveTeam(p.id, { ...base, prompts: list })
            setPrompts(null)
            setNote({ tone: 'ok', text: `Saved ${list.length} team prompt${list.length === 1 ? '' : 's'} to ${TEAM_FILE}. Commit it to share them.` })
          }}
        />
      )}
    </section>
  )
}

/** Edit the team prompts: they show in everyone's Prompts bar in the Terminal tab. */
function TeamPrompts(props: { initial: { label: string; text: string }[]; onClose: () => void; onSave: (list: { label: string; text: string }[]) => Promise<void> }): ReactNode {
  const [list, setList] = useState(props.initial.length ? props.initial : [{ label: '', text: '' }])
  const [error, setError] = useState<string | null>(null)
  return (
    <Modal
      title="Team prompts"
      wide
      onClose={props.onClose}
      footer={
        <>
          <div className="grow" />
          <button className="btn" onClick={props.onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            onClick={async () => {
              try {
                await props.onSave(list.filter((x) => x.label.trim() && x.text.trim()).map((x) => ({ label: x.label.trim(), text: x.text.trim() })))
              } catch (e) {
                setError(String((e as Error)?.message ?? e))
              }
            }}
          >
            Save to repo
          </button>
        </>
      }
    >
      <p className="muted small">
        Everyone who opens this project in Vibeloft gets these buttons in the Terminal tab’s Prompts bar. They’re saved in <code>{TEAM_FILE}</code>; commit it
        to share them. Don’t put secrets in a prompt.
      </p>
      <div className="prompt-edit-list">
        {list.map((x, i) => (
          <div key={i} className="prompt-edit">
            <Field label="Button">
              <input className="input" value={x.label} placeholder="Run e2e tests" onChange={(e) => setList(list.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)))} />
            </Field>
            <Field label="Prompt">
              <textarea
                className="input"
                rows={2}
                value={x.text}
                placeholder="Run the Playwright tests, fix anything that fails, and summarize what changed."
                onChange={(e) => setList(list.map((y, j) => (j === i ? { ...y, text: e.target.value } : y)))}
              />
            </Field>
            <div className="prompt-edit-actions">
              <button className="icon-btn" title="Remove" aria-label="Remove" onClick={() => setList(list.filter((_, j) => j !== i))}>
                <Icon name="close" size={14} />
              </button>
            </div>
          </div>
        ))}
      </div>
      <button className="btn" onClick={() => setList([...list, { label: '', text: '' }])}>
        <Icon name="plus" size={15} /> Add prompt
      </button>
      {error && <div className="notice bad">{error}</div>}
    </Modal>
  )
}
