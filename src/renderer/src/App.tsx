import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useState, type CSSProperties, type KeyboardEvent as ReactKeyEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { ancestors, parentProject } from '../../shared/nesting'
import type { Database, Project } from '../../shared/types'
import { Customers } from './components/Customers'
import { Dashboard } from './components/Dashboard'
import { ProjectForm } from './components/ProjectForm'
import { ProjectView, type ProjectTab } from './components/ProjectView'
import { SettingsView } from './components/SettingsView'
import { PluginsView } from './components/PluginsView'
import { TimelineAll } from './components/Timeline'
import mark from './assets/vibeloft-mark.svg'
import { useWaitingProjects, useWorkingProjects } from './attention'
import { ProjectSwitcher } from './components/ProjectSwitcher'
import { SetupCheck, setupReady } from './components/SetupCheck'
import { pendingForProject, setLinks, useLinkStatuses } from './links'
import { LinkDetails } from './components/LinkedProjects'
import { SidebarTimer } from './time'
import { SidebarVersion, UpdateNotice } from './updates'
import { Icon, type IconName } from './icons'
import { markDone, setWelcomed, welcomed } from './help/progress'
import type { Screen, TourId } from './help/topics'
import type { TourStep } from './help/tours'
import { tabFor } from './nav'
import { kindInfo } from './kinds'
import { applyFonts } from './fonts'
import { remember, remembered } from './prefs'

const HelpPanel = lazy(() => import('./help/HelpPanel').then((m) => ({ default: m.HelpPanel })))
const Tour = lazy(() => import('./help/Tour').then((m) => ({ default: m.Tour })))
import { api, confirmed, customerName, projectStats, useWide } from './ui'

export type Route =
  | { view: 'dashboard' }
  | { view: 'timeline' }
  | { view: 'customers' }
  | { view: 'settings' }
  | { view: 'plugins' }
  | { view: 'project'; id: string; tab?: ProjectTab }

export interface AppCtx {
  db: Database
  /** The theme actually shown (resolves 'system'). */
  theme: 'dark' | 'light'
  setDb: (db: Database) => void
  go: (r: Route) => void
  newProject: () => void
  /** Stop a project's terminals and editor tabs; it stays in the sidebar. */
  closeProject: (id: string) => Promise<void>
  /** Open or close the help panel (F1). */
  toggleHelp: () => void
}

export default function App(): ReactNode {
  const [db, setDb] = useState<Database | null>(null)
  const [route, setRoute] = useState<Route>({ view: 'dashboard' })
  /** The New Project form; 'practice' opens it ready to make a practice app (Learn). */
  const [creating, setCreating] = useState<boolean | 'practice'>(false)
  const [switching, setSwitching] = useState(false)
  const [linksFor, setLinksFor] = useState<string | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const [helpTerm, setHelpTerm] = useState<string | null>(null)
  const [tour, setTour] = useState<TourId | null>(null)
  const [welcome, setWelcome] = useState(false)
  // Is everything needed installed and signed in? (null: still checking)
  const [setupOk, setSetupOk] = useState<boolean | null>(null)
  const [setupOpen, setSetupOpen] = useState(false)

  useEffect(() => {
    api.getDb().then(setDb)
  }, [])

  const theme = useResolvedTheme(db?.settings.theme ?? 'light')
  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    if (db) applyFonts(db.settings)
  }, [
    db?.settings.uiFont,
    db?.settings.monoFont,
    db?.settings.uiFontScale,
    db?.settings.uiFontWeight,
    db?.settings.monoFontSize,
    db?.settings.monoFontWeight,
    db?.settings.terminalBg,
    db?.settings.terminalFg,
    db?.settings.uiBg,
    db?.settings.uiFg
  ])

  // The sidebar can be collapsed to an icon rail while a project is open.
  const [navHidden, setNavHidden] = useState(() => remembered('sidebar', 'open') === 'collapsed')
  // Below 1200px it folds to the rail by itself while a project is open; the button still opens it.
  const narrow = !useWide(1200)
  const [navPeek, setNavPeek] = useState(false)
  const navCollapsed = route.view === 'project' && (narrow ? !navPeek : navHidden)
  const toggleNav = (): void => {
    if (narrow) return setNavPeek(navCollapsed)
    setNavHidden(!navHidden)
    remember('sidebar', navHidden ? 'open' : 'collapsed')
  }

  const go = useCallback((r: Route) => setRoute(r), [])
  const waiting = useWaitingProjects()
  const working = useWorkingProjects()
  // Sidebar: pinned projects, recently opened ones, and folded customers and parent projects (by id).
  const [pinned, setPinned] = useState<string[]>(() => readList('pinnedProjects'))
  const [recent, setRecent] = useState<string[]>(() => readList('recentProjects'))
  const [folded, setFolded] = useState<string[]>(() => readList('foldedGroups'))
  const togglePin = (id: string): void =>
    setPinned((list) => {
      const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id]
      remember('pinnedProjects', JSON.stringify(next))
      return next
    })
  const toggleFold = (group: string): void =>
    setFolded((list) => {
      const next = list.includes(group) ? list.filter((x) => x !== group) : [...list, group]
      remember('foldedGroups', JSON.stringify(next))
      return next
    })
  const openedId = route.view === 'project' ? route.id : null
  useEffect(() => {
    if (!openedId) return
    setRecent((list) => {
      if (list[0] === openedId) return list
      const next = [openedId, ...list.filter((x) => x !== openedId)].slice(0, 8)
      remember('recentProjects', JSON.stringify(next))
      return next
    })
  }, [openedId])
  const linkStatuses = useLinkStatuses()

  // Linked projects: keep their "API changed" status fresh.
  useEffect(() => {
    if (db) setLinks(db.links)
  }, [db?.links])

  // First time Vibeloft opens: a short welcome.
  useEffect(() => {
    if (db && !welcomed()) setWelcome(true)
  }, [!!db])

  // Check once at start whether Claude Code, sign-in and Git are ready.
  useEffect(() => {
    if (!db) return
    api.setupStatus().then(
      (s) => setSetupOk(setupReady(s)),
      () => setSetupOk(null)
    )
  }, [!!db])

  // F1: help for the screen you're on.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'F1') return
      e.preventDefault()
      setHelpOpen((o) => !o)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Ctrl+K (Cmd+K on a Mac): switch project. The code editor keeps Ctrl+K for its own shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const mod = api.platform === 'darwin' ? e.metaKey : e.ctrlKey
      if (!mod || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'k') return
      if ((e.target as HTMLElement | null)?.closest?.('.monaco-editor')) return
      e.preventDefault()
      setSwitching((s) => !s)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Clicking a "Claude Code needs you" notification opens that project's terminal.
  useEffect(() => {
    const onGoto = (e: Event): void => {
      const { projectId } = (e as CustomEvent<{ projectId: string }>).detail
      setRoute({ view: 'project', id: projectId, tab: 'terminal' })
    }
    window.addEventListener('vibeloft:goto-terminal', onGoto)
    return () => window.removeEventListener('vibeloft:goto-terminal', onGoto)
  }, [])
  // A <Term> click opens the help panel's glossary at that word.
  useEffect(() => {
    const onTerm = (e: Event): void => {
      setHelpTerm((e as CustomEvent<{ id?: string }>).detail?.id ?? null)
      setHelpOpen(true)
    }
    window.addEventListener('vibeloft:glossary', onTerm)
    return () => window.removeEventListener('vibeloft:glossary', onTerm)
  }, [])
  const newProject = useCallback(() => setCreating(true), [])

  const grouped = useMemo(() => {
    if (!db) return []
    const groups = new Map<string, { id: string; name: string; roots: Project[]; all: Project[] }>()
    const visible = db.projects.filter((p) => !p.archivedAt)
    for (const p of visible) {
      // Sub-projects are listed under their parent, so they count towards its customer.
      const root = ancestors(p, visible).at(-1) ?? p
      const id = db.customers.find((c) => c.id === root.customerId)?.id ?? 'none'
      const g = groups.get(id) ?? { id, name: customerName(db, root), roots: [], all: [] }
      if (root === p) g.roots.push(p)
      g.all.push(p)
      groups.set(id, g)
    }
    return [...groups.values()].sort((a, b) => (a.id === 'none' ? 1 : b.id === 'none' ? -1 : a.name.localeCompare(b.name)))
  }, [db])

  if (!db) return <div className="loading">Loading…</div>

  const visibleProjects = db.projects.filter((p) => !p.archivedAt)
  const activeProject = route.view === 'project' ? route.id : null
  // The open project and everything above it: still shown when a customer or parent is folded.
  const current = visibleProjects.find((p) => p.id === activeProject)
  const openPath = new Set(current ? [current, ...ancestors(current, visibleProjects)].map((p) => p.id) : [])
  const statusDot = (list: Project[]): ReactNode =>
    list.some((p) => waiting.has(p.id)) ? (
      <span className="waiting-dot" title="Claude Code is waiting for you" />
    ) : (
      list.some((p) => working.has(p.id)) && <span className="working-dot" title="Claude Code is working" />
    )

  /** `tree`: under a customer, with sub-projects. `pathOnly`: something above is folded. */
  const projectRow = (p: Project, depth: number, opts: { tree?: boolean; pathOnly?: boolean; section?: string } = {}): ReactNode => {
    const s = projectStats(db, p.id)
    const linked = db.links.some((l) => (l.consumerId === p.id || l.providerId === p.id) && db.projects.some((o) => o.id === (l.consumerId === p.id ? l.providerId : l.consumerId)))
    const apiPending = pendingForProject(db, p.id, linkStatuses)
    const isPinned = pinned.includes(p.id)
    const kids = opts.tree ? visibleProjects.filter((c) => parentProject(c, visibleProjects)?.id === p.id) : []
    const closed = !!opts.pathOnly || folded.includes(p.id)
    const hidden = opts.tree && closed && !opts.pathOnly ? visibleProjects.filter((c) => !openPath.has(c.id) && ancestors(c, visibleProjects).some((a) => a.id === p.id)) : []
    return (
      <Fragment key={`${opts.section ?? 'g'}-${p.id}`}>
        <div className={`project-row ${activeProject === p.id ? 'active' : ''}`} style={depth ? ({ '--depth': depth } as CSSProperties) : undefined}>
          {opts.tree &&
            (kids.length > 0 && !opts.pathOnly ? (
              <button
                className="project-twist"
                onClick={() => toggleFold(p.id)}
                aria-expanded={!closed}
                aria-label={`Sub-projects of ${p.name}`}
                title={closed ? 'Show sub-projects' : 'Hide sub-projects'}
              >
                <Icon name={closed ? 'chevronRight' : 'chevronDown'} size={12} />
              </button>
            ) : (
              <span className="project-twist" aria-hidden="true" />
            ))}
          <button className="project-link" onClick={() => go({ view: 'project', id: p.id })} aria-current={activeProject === p.id ? 'page' : undefined}>
            <span className={`project-kind kind kind-${kindInfo(p.kind).id}`} title={kindInfo(p.kind).label} aria-label={kindInfo(p.kind).label}>
              <Icon name={kindInfo(p.kind).icon} size={13} />
            </span>
            <span className="project-link-name">{p.name}</span>
            {statusDot([p, ...hidden])}
            {hidden.length > 0 && (
              <span className="project-group-count" title={`${hidden.length} hidden sub-project${hidden.length === 1 ? '' : 's'}`}>
                {hidden.length}
              </span>
            )}
            {s.openBugs > 0 && (
              <span className="count bad" title={`${s.openBugs} open bug${s.openBugs === 1 ? '' : 's'}`} aria-label={`${s.openBugs} open bug${s.openBugs === 1 ? '' : 's'}`}>
                {s.openBugs}
              </span>
            )}
          </button>
          {linked && (
            <button
              className={`project-link-icon ${apiPending ? 'pending' : ''}`}
              title={apiPending ? `Linked project: its API changed ${apiPending} commit${apiPending === 1 ? '' : 's'} ago. Click for details.` : 'Linked to another project. Click for details.'}
              aria-label="Linked project details"
              onClick={() => setLinksFor(p.id)}
            >
              <Icon name="link" size={13} />
            </button>
          )}
          <button
            className={`project-pin ${isPinned ? 'on' : ''}`}
            title={isPinned ? 'Unpin' : 'Pin to the top'}
            aria-label={isPinned ? `Unpin ${p.name}` : `Pin ${p.name}`}
            onClick={() => togglePin(p.id)}
          >
            <Icon name="pin" size={13} />
          </button>
        </div>
        {kids.filter((c) => !closed || openPath.has(c.id)).map((c) => projectRow(c, depth + 1, { ...opts, pathOnly: closed }))}
      </Fragment>
    )
  }

  const closeProject = async (id: string): Promise<void> => {
    const name = db.projects.find((p) => p.id === id)?.name ?? 'this project'
    const [terms, files] = await Promise.all([import('./termStore'), import('./components/FilesPanel')])
    const unsaved = files.unsavedCount(id)
    const warnings = [
      unsaved ? `${unsaved} file${unsaved === 1 ? ' has' : 's have'} unsaved changes that will be lost.` : '',
      working.has(id) ? 'Claude Code is still working and will be stopped.' : '',
      terms.runningShells(id) ? `${terms.runningShells(id)} running terminal${terms.runningShells(id) === 1 ? '' : 's'} (a dev server or shell) will be stopped.` : ''
    ].filter(Boolean)
    if (warnings.length && !(await confirmed(`Close ${name}?\n\n${warnings.join('\n')}`))) return
    // Leave the project's screen first, so nothing on it is using what gets thrown away.
    flushSync(() => setRoute((r) => (r.view === 'project' && r.id === id ? { view: 'dashboard' } : r)))
    await terms.closeProjectTerminals(id)
    files.discardEditor(id)
    setRecent((list) => {
      const next = list.filter((x) => x !== id)
      remember('recentProjects', JSON.stringify(next))
      return next
    })
    // The saved Claude conversations, so reopening the project offers them.
    setDb(await api.getDb())
  }
  const byId = (id: string): Project | undefined => visibleProjects.find((p) => p.id === id)
  const pinnedProjects = pinned.map(byId).filter((p): p is Project => !!p)
  const recentProjects = recent
    .filter((id) => !pinned.includes(id))
    .map(byId)
    .filter((p): p is Project => !!p)
    .slice(0, 3)
    // With a handful of projects the tree below already shows them all.
    .filter(() => visibleProjects.length > 6)

  const ctx: AppCtx = { db, theme, setDb, go, newProject, closeProject, toggleHelp: () => setHelpOpen((o) => !o) }
  const screen: Screen =
    route.view === 'project'
      ? (`project:${tabFor(route.id, !!db.projects.find((p) => p.id === route.id)?.localPath)}` as Screen)
      : route.view

  const startTour = (id: TourId): void => {
    setHelpOpen(false)
    setWelcome(false)
    setWelcomed()
    setTour(id)
  }

  /** Take a tour step to its screen: a main view, or a tab of a project (the open one, else the first with a folder). */
  const tourGo = (step: TourStep): void => {
    const g = step.go
    if (!g) return
    if ('view' in g) return go({ view: g.view })
    if (route.view === 'project') {
      window.dispatchEvent(new CustomEvent('vibeloft:goto-tab', { detail: { tab: g.project } }))
      return
    }
    const p = db.projects.find((x) => x.localPath) ?? db.projects[0]
    if (p) go({ view: 'project', id: p.id, tab: g.project })
  }

  return (
    <div className={`app ${navCollapsed ? 'nav-collapsed' : ''}`}>
      <a className="skip-link" href="#main" onClick={(e) => (e.preventDefault(), document.getElementById('main')?.focus())}>
        Skip to content
      </a>
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-mark-img" src={mark} alt="" draggable={false} />
          <div className="brand-text">
            <span className="brand-title">
              <span className="brand-word">
                Vibe<span>loft</span>
              </span>
              <span className="brand-by" title="Vibeloft is an independent project built on Claude Code. It is not an Anthropic product.">
                by Leadows
              </span>
            </span>
            <span className="brand-tagline">A room for every project.</span>
          </div>
          {route.view === 'project' && (
            <button
              className="icon-btn nav-toggle"
              title={navCollapsed ? 'Expand the sidebar' : 'Collapse the sidebar'}
              aria-label={navCollapsed ? 'Expand the sidebar' : 'Collapse the sidebar'}
              aria-expanded={!navCollapsed}
              onClick={toggleNav}
            >
              <Icon name="panelLeft" size={17} />
              {navCollapsed && waiting.size > 0 && <span className="waiting-dot" title="Claude Code is waiting for you in a project" />}
            </button>
          )}
        </div>
        <nav className="nav">
          <NavItem active={route.view === 'dashboard'} onClick={() => go({ view: 'dashboard' })} icon="dashboard" label="Dashboard" />
          <NavItem active={route.view === 'timeline'} onClick={() => go({ view: 'timeline' })} icon="flag" label="Deliveries" />
          <NavItem active={route.view === 'customers'} onClick={() => go({ view: 'customers' })} icon="users" label="Customers" />
          <NavItem active={route.view === 'plugins'} onClick={() => go({ view: 'plugins' })} icon="puzzle" label="Claude Code Plugins" />
          <NavItem active={route.view === 'settings'} onClick={() => go({ view: 'settings' })} icon="sliders" label="Settings" />
        </nav>

        <div className="sidebar-section">
          <div className="sidebar-section-head">
            <span>Projects</span>
            <button className="btn small-btn sidebar-new" onClick={newProject}>
              New project
            </button>
          </div>
          <button className="find-project" onClick={() => setSwitching(true)} title="Find and open any project">
            <Icon name="search" size={15} />
            <span>Find a project</span>
            <kbd>{api.platform === 'darwin' ? '⌘K' : 'Ctrl+K'}</kbd>
          </button>
          <div className="project-list">
            {pinnedProjects.length > 0 && (
              <div className="project-group pinned">
                <div className="project-group-name static">
                  <Icon name="pin" size={11} /> Pinned
                </div>
                {pinnedProjects.map((p) => projectRow(p, 0, { section: 'pin' }))}
              </div>
            )}
            {recentProjects.length > 0 && (
              <div className="project-group recent">
                <div className="project-group-name static">
                  <Icon name="history" size={11} /> Recent
                </div>
                {recentProjects.map((p) => projectRow(p, 0, { section: 'recent' }))}
              </div>
            )}
            {grouped.map((g) => {
              const isFolded = folded.includes(g.id)
              // A folded customer still shows the way to the open project, so you never lose your place.
              const shown = isFolded ? g.roots.filter((p) => openPath.has(p.id)) : g.roots
              return (
                <div key={g.id} className={`project-group tree ${isFolded ? 'folded' : ''}`}>
                  <button className="project-group-name" onClick={() => toggleFold(g.id)} aria-expanded={!isFolded} title={isFolded ? 'Show projects' : 'Hide projects'}>
                    <Icon name={isFolded ? 'chevronRight' : 'chevronDown'} size={12} />
                    <span className="project-group-label">{g.name}</span>
                    {isFolded && (
                      <>
                        {statusDot(g.all)}
                        <span className="project-group-count">{g.all.length}</span>
                      </>
                    )}
                  </button>
                  {shown.map((p) => projectRow(p, 0, { tree: true, pathOnly: isFolded }))}
                </div>
              )
            })}
            {grouped.length === 0 && <p className="muted small pad">{db.projects.length ? 'All projects are archived.' : 'No projects yet.'}</p>}
          </div>
        </div>

        <SidebarTimer db={db} setDb={setDb} onOpen={(id) => go({ view: 'project', id, tab: 'time' })} />
        <UpdateNotice />
        {setupOk === false && !welcome && (
          <button className="setup-nudge" onClick={() => setSetupOpen(true)} title="Claude Code, sign-in or Git still needs setting up">
            <Icon name="sparkle" size={15} />
            <span>Finish setup</span>
          </button>
        )}
        <SidebarVersion />
      </aside>

      <main className="main" id="main" tabIndex={-1}>
        {route.view === 'dashboard' && <Dashboard ctx={ctx} />}
        {route.view === 'timeline' && <TimelineAll ctx={ctx} />}
        {route.view === 'customers' && <Customers ctx={ctx} />}
        {route.view === 'settings' && <SettingsView ctx={ctx} />}
        {route.view === 'plugins' && <PluginsView ctx={ctx} />}
        {route.view === 'project' && db.projects.some((p) => p.id === route.id) && (
          <ProjectView key={route.id} ctx={ctx} projectId={route.id} initialTab={route.tab} />
        )}
      </main>

      {linksFor && db.projects.some((p) => p.id === linksFor) && <LinkDetails ctx={ctx} projectId={linksFor} onClose={() => setLinksFor(null)} />}
      {helpOpen && (
        <Suspense fallback={null}>
          <HelpPanel
            ctx={ctx}
            screen={screen}
            projectId={activeProject}
            term={helpTerm}
            onClose={() => {
              setHelpOpen(false)
              setHelpTerm(null)
            }}
            startTour={startTour}
            onPractice={() => setCreating('practice')}
          />
        </Suspense>
      )}
      {tour && (
        <Suspense fallback={null}>
          <Tour
            id={tour}
            go={tourGo}
            onClose={(finished) => {
              if (finished) markDone('tourTaken')
              setTour(null)
            }}
          />
        </Suspense>
      )}
      {welcome && (
        <div className="modal-backdrop">
          <div className="modal welcome-modal" role="dialog" aria-modal="true" aria-label="Welcome to Vibeloft">
            <div className="welcome-body">
              <img src={mark} alt="" className="welcome-mark" />
              <h2>Welcome to Vibeloft</h2>
              <p className="welcome-tagline">A room for every project.</p>
              <p className="muted">Build apps with Claude, and keep every project, client and delivery in one place.</p>
              {setupOk === false && (
                <div className="welcome-setup">
                  <h3>Let’s get you set up</h3>
                  <SetupCheck onChange={(s) => setSetupOk(setupReady(s))} />
                </div>
              )}
              {setupOk !== false && (
              <ul className="welcome-points">
                <li>
                  <b>Projects</b> in the sidebar: each is one app’s code folder, grouped by customer if you work for clients.
                </li>
                <li>
                  <b>Terminal</b> runs Claude Code in the project; undo, review and commit with one click.
                </li>
                <li>
                  <b>F1</b> opens help any time: ask a question in your own words.
                </li>
              </ul>
              )}
              <div className="welcome-paths">
                <button
                  className="welcome-path"
                  autoFocus
                  onClick={() => {
                    setWelcome(false)
                    setWelcomed()
                    setHelpOpen(true)
                  }}
                >
                  <b>I’m new to building apps</b>
                  <span>Start the “Your first app” lesson in Help. Each step can be done for you.</span>
                </button>
                <button
                  className="welcome-path"
                  onClick={() => {
                    setWelcome(false)
                    setWelcomed()
                    newProject()
                  }}
                >
                  <b>I build apps for clients</b>
                  <span>Add your first project: pick its folder, customer and GitHub repository.</span>
                </button>
              </div>
              <div className="row gap-s welcome-actions">
                <button
                  className="btn"
                  onClick={() => {
                    setWelcome(false)
                    setWelcomed()
                  }}
                >
                  Skip
                </button>
                <button className="btn" onClick={() => startTour('welcome')}>
                  <Icon name="play" size={14} /> Take the 1-minute tour
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {setupOpen && (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setSetupOpen(false)}>
          <div className="modal setup-modal" role="dialog" aria-label="Setup check">
            <div className="modal-head">
              <h2>Setup check</h2>
              <button className="icon-btn" aria-label="Close" onClick={() => setSetupOpen(false)}>
                <Icon name="close" size={16} />
              </button>
            </div>
            <div className="modal-body">
              <SetupCheck
                onChange={(s) => setSetupOk(setupReady(s))}
                onAddProject={
                  db.projects.length === 0
                    ? () => {
                        setSetupOpen(false)
                        newProject()
                      }
                    : undefined
                }
              />
            </div>
          </div>
        </div>
      )}
      {switching && <ProjectSwitcher ctx={ctx} currentId={activeProject} onClose={() => setSwitching(false)} />}
      {creating && (
        <ProjectForm
          ctx={ctx}
          practice={creating === 'practice'}
          onClose={() => setCreating(false)}
          onSaved={(id, tab) => {
            setCreating(false)
            go({ view: 'project', id, tab })
          }}
        />
      )}
    </div>
  )
}

/** A list of ids kept in local storage (pinned projects, recent ones, folded groups). */
function readList(name: string): string[] {
  try {
    const v: unknown = JSON.parse(remembered(name, '[]'))
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

function NavItem(props: { active: boolean; onClick: () => void; icon: IconName; label: string }): ReactNode {
  return (
    <button className={`nav-item ${props.active ? 'active' : ''}`} onClick={props.onClick} aria-current={props.active ? 'page' : undefined} title={props.label}>
      <Icon name={props.icon} size={17} className="nav-icon" />
      <span>{props.label}</span>
    </button>
  )
}

/** Follows the OS setting when the user picks 'system', and updates live when it changes. */
function useResolvedTheme(setting: 'dark' | 'light' | 'system'): 'dark' | 'light' {
  const query = '(prefers-color-scheme: dark)'
  const [osDark, setOsDark] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const onChange = (): void => setOsDark(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [setting])
  return setting === 'system' ? (osDark ? 'dark' : 'light') : setting
}

