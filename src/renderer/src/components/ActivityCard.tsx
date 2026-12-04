import { useEffect, useState, type ReactNode } from 'react'
import type { GitCommit } from '../../../shared/types'
import { Icon } from '../icons'
import { api, relTime } from '../ui'
import { conversationName, money, useClaudeUsage } from './ClaudeUsageCard'

// "Activity": what happened in the project lately, by day. Commits come from
// git (everyone's, with their author); Claude conversations come from this
// computer, with what each cost.

type Row =
  | { kind: 'commit'; day: string; at: string; c: GitCommit }
  | { kind: 'claude'; day: string; at: string; id: string; title: string | null; costUsd: number; replies: number }

const DAYS = 14
const localDay = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function dayHeading(day: string): string {
  const today = localDay(new Date())
  const yesterday = localDay(new Date(Date.now() - 86_400_000))
  if (day === today) return 'Today'
  if (day === yesterday) return 'Yesterday'
  return new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })
}

export function ActivityCard(props: { projectId: string; onOpenGit: () => void }): ReactNode {
  const [commits, setCommits] = useState<GitCommit[] | null>(null)
  const { usage } = useClaudeUsage(props.projectId)

  useEffect(() => {
    let live = true
    const load = (): void =>
      void api.gitLog(props.projectId).then(
        (c) => live && setCommits(c),
        () => live && setCommits([])
      )
    load()
    const t = setInterval(load, 120_000)
    return () => {
      live = false
      clearInterval(t)
    }
  }, [props.projectId])

  const since = localDay(new Date(Date.now() - (DAYS - 1) * 86_400_000))
  const rows: Row[] = [
    ...(commits ?? []).map((c): Row => ({ kind: 'commit', day: localDay(new Date(c.date)), at: c.date, c })),
    ...(usage?.sessions ?? [])
      .filter((s) => s.costUsd >= 0.005 || s.replies > 0)
      .map((s): Row => ({ kind: 'claude', day: s.lastDate, at: `${s.lastDate}T23:59:59`, id: s.id, title: s.title, costUsd: s.costUsd, replies: s.replies }))
  ]
    .filter((r) => r.day >= since)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 30)

  const byDay = new Map<string, Row[]>()
  for (const r of rows) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r])
  const people = new Set((commits ?? []).filter((c) => localDay(new Date(c.date)) >= since).map((c) => c.author))
  const spend = (usage?.sessions ?? []).filter((s) => s.lastDate >= since).reduce((n, s) => n + s.costUsd, 0)

  return (
    <section className="card activity-card">
      <div className="card-head">
        <h3>Activity</h3>
        <span className="muted small">
          Last {DAYS} days{people.size ? ` · ${people.size} ${people.size === 1 ? 'person' : 'people'} committed` : ''}
          {spend >= 0.005 ? ` · ${money(spend)} of Claude` : ''}
        </span>
      </div>
      {commits === null ? (
        <p className="muted small">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="muted small">Nothing in the last {DAYS} days. Commits and Claude conversations show up here.</p>
      ) : (
        <div className="activity-days">
          {[...byDay.entries()].map(([day, list]) => (
            <div key={day} className="activity-day">
              <div className="activity-day-name">{dayHeading(day)}</div>
              <ul>
                {list.map((r) =>
                  r.kind === 'commit' ? (
                    <li key={`c-${r.c.hash}`}>
                      <Icon name="branch" size={14} className="activity-icon commit" />
                      <button className="activity-text link" onClick={props.onOpenGit} title={`${r.c.hash} · open the Git tab`}>
                        {r.c.subject}
                      </button>
                      <span className="muted small activity-meta">
                        {r.c.author} · {relTime(r.c.date)}
                      </span>
                    </li>
                  ) : (
                    <li key={`s-${r.id}`}>
                      <Icon name="sparkle" size={14} className="activity-icon claude" />
                      <span className="activity-text" title={r.title ?? ''}>
                        {conversationName(r.title)}
                      </span>
                      <span className="muted small activity-meta" title={`${r.replies} repl${r.replies === 1 ? 'y' : 'ies'} from Claude`}>
                        Claude on this computer · {money(r.costUsd)}
                      </span>
                    </li>
                  )
                )}
              </ul>
            </div>
          ))}
        </div>
      )}
      <p className="muted small activity-note">Commits from everyone on the repo; Claude conversations from this computer, at Anthropic’s API prices.</p>
    </section>
  )
}
