import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { AppCtx } from '../App'
import type { ProjectTab } from '../components/ProjectView'
import { Icon } from '../icons'
import { claudeTerminalFor, openClaudeTask, sendToTerminal } from '../termStore'
import { api } from '../ui'
import { GLOSSARY, GLOSSARY_GROUPS, type GlossaryTerm } from './glossary'
import { isPractice, LESSONS, stepKey, type Lesson, type LessonAction, type LessonStep } from './lessons'
import { toggleStep, useProgress } from './progress'
import type { TourId } from './topics'

// The help panel's "Learn" section (lessons) and "Glossary".

export function LearnSection(props: {
  ctx: AppCtx
  /** The project that's open, if any: lesson buttons act on it. */
  projectId: string | null
  startTour: (id: TourId) => void
  openTopic: (id: string) => void
  onPractice: () => void
}): ReactNode {
  const { db, setDb, go } = props.ctx
  const progress = useProgress()
  const [lessonId, setLessonId] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const lesson = LESSONS.find((l) => l.id === lessonId)

  const isDone = (l: Lesson, s: LessonStep): boolean => progress.has(stepKey(l.id, s.id)) || !!s.check?.(db, progress)
  const doneCount = (l: Lesson): number => l.steps.filter((s) => isDone(l, s)).length

  /** The project lesson buttons act on: the open one, else the practice app, else the first with a folder. */
  const target = (): string | null => {
    const withFolder = db.projects.filter((p) => p.localPath && !p.archivedAt)
    const open = withFolder.find((p) => p.id === props.projectId)
    return (open ?? withFolder.find((p) => isPractice(p.name)) ?? withFolder[0])?.id ?? null
  }
  const goTab = (id: string, tab: ProjectTab): void => {
    if (id === props.projectId) window.dispatchEvent(new CustomEvent('vibeloft:goto-tab', { detail: { tab } }))
    else go({ view: 'project', id, tab })
  }

  const run = async (a: LessonAction): Promise<void> => {
    setNote(null)
    if (a.kind === 'practice') return props.onPractice()
    if (a.kind === 'tour') return props.startTour(a.id)
    if (a.kind === 'topic') return props.openTopic(a.id)
    if (a.kind === 'learning') {
      setDb(await api.saveSettings({ ...db.settings, learningMode: 'explain' }))
      setNote('Learning mode is on: new Claude conversations explain what they do. Change it in Settings › Claude.')
      return
    }
    const id = target()
    if (!id) {
      setNote('Create the practice app first (lesson 1, step 1), or open a project with a folder.')
      return
    }
    goTab(id, a.kind === 'tab' ? a.tab : 'terminal')
    if (a.kind === 'prompt') {
      const t = claudeTerminalFor(id, null)
      if (t) sendToTerminal(t, a.text)
      else await openClaudeTask(id, { title: a.title, prompt: a.text, plan: false })
    }
  }

  const label = (a: LessonAction): ReactNode => {
    switch (a.kind) {
      case 'practice':
        return 'Create practice app'
      case 'tour':
        return (
          <>
            <Icon name="play" size={12} /> Take the tour
          </>
        )
      case 'learning':
        return 'Turn on'
      case 'prompt':
        return (
          <>
            <Icon name="sparkle" size={12} /> {a.label}
          </>
        )
      default:
        return a.label
    }
  }

  if (lesson) {
    const n = doneCount(lesson)
    const idx = LESSONS.indexOf(lesson)
    const next = LESSONS[idx + 1]
    return (
      <section className="learn">
        <div className="learn-head">
          <button className="link small" onClick={() => setLessonId(null)}>
            <Icon name="chevronLeft" size={12} /> All lessons
          </button>
          <span className="muted small">
            {n} of {lesson.steps.length} done
          </span>
        </div>
        <h4 className="learn-title">
          {idx + 1}. {lesson.title}
        </h4>
        <ol className="learn-steps">
          {lesson.steps.map((s) => {
            const done = isDone(lesson, s)
            const auto = !!s.check?.(db, progress)
            return (
              <li key={s.id} className={done ? 'done' : ''}>
                <button
                  className="help-check"
                  title={auto ? 'Done (ticked automatically)' : done ? 'Mark as not done' : 'Mark as done'}
                  aria-label={done ? 'Done' : 'Mark as done'}
                  disabled={auto}
                  onClick={() => toggleStep(stepKey(lesson.id, s.id))}
                >
                  {done ? <Icon name="check" size={12} /> : ''}
                </button>
                <div>
                  <b>{s.title}</b>
                  <p className="small">{s.text}</p>
                  {s.do && !(done && (s.do.kind === 'practice' || s.do.kind === 'learning')) && (
                    <button className={`btn small-btn ${done ? '' : 'primary'}`} onClick={() => void run(s.do!)}>
                      {label(s.do)}
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ol>
        {note && <p className="notice small">{note}</p>}
        {next && (
          <button className="btn small-btn learn-next" onClick={() => setLessonId(next.id)}>
            Next: {next.title} <Icon name="chevronRight" size={12} />
          </button>
        )}
      </section>
    )
  }

  return (
    <section className="learn">
      <h4>Learn by building</h4>
      <p className="muted small">Short hands-on lessons, from a first practice app to putting it online. Each step has a button that does it for you.</p>
      <div className="learn-list">
        {LESSONS.map((l, i) => {
          const n = doneCount(l)
          return (
            <button key={l.id} className={`learn-card ${n === l.steps.length ? 'done' : ''}`} onClick={() => setLessonId(l.id)}>
              <span className="learn-num">{n === l.steps.length ? <Icon name="check" size={12} /> : i + 1}</span>
              <span className="learn-card-text">
                <b>{l.title}</b>
                <span className="muted small">
                  {l.blurb} · {l.minutes} min
                </span>
                <span className="learn-bar" aria-hidden="true">
                  <span style={{ width: `${(n / l.steps.length) * 100}%` }} />
                </span>
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

export function GlossarySection(props: { focus: string | null }): ReactNode {
  const [open, setOpen] = useState(!!props.focus)
  const [q, setQ] = useState('')
  useEffect(() => {
    if (!props.focus) return
    setOpen(true)
    setQ('')
    setTimeout(() => document.getElementById(`glossary-${props.focus}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50)
  }, [props.focus])

  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return GLOSSARY.filter((g) => words.every((w) => `${g.term} ${g.aka ?? ''} ${g.text}`.toLowerCase().includes(w)))
  }, [q])
  const groups = Object.keys(GLOSSARY_GROUPS) as GlossaryTerm['group'][]

  return (
    <section id="help-glossary">
      <button className="help-topic-head glossary-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        <h4>
          Glossary <span className="muted small">{GLOSSARY.length} words in plain language</span>
        </h4>
        <span className="muted">{open ? '−' : '+'}</span>
      </button>
      {open && (
        <>
          <input className="input help-search" placeholder="Look up a word… (commit, MCP, deploy)" value={q} onChange={(e) => setQ(e.target.value)} />
          {list.length === 0 && <p className="muted small">Not in the glossary. Ask above in your own words.</p>}
          {groups.map((g) => {
            const items = list.filter((x) => x.group === g)
            if (!items.length) return null
            return (
              <div key={g} className="glossary-group">
                <div className="menu-label">{GLOSSARY_GROUPS[g]}</div>
                <dl className="glossary">
                  {items.map((x) => (
                    <div key={x.id} id={`glossary-${x.id}`} className={props.focus === x.id ? 'focus' : ''}>
                      <dt>{x.term}</dt>
                      <dd>{x.text}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )
          })}
        </>
      )}
    </section>
  )
}
