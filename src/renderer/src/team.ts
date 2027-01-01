import { useEffect, useSyncExternalStore } from 'react'
import type { Database, Project, ProjectLink, TeamSettings } from '../../shared/types'
import { api, uid } from './ui'

// Team settings kept in the repository (.vibeloft/project.json), shared by the
// Overview's Team settings card and the terminal's Prompts bar. Read again when
// the file changes on disk (a git pull, or a teammate's edit merged in).

export const TEAM_FILE = '.vibeloft/project.json'

type Entry = { team: TeamSettings | null; error: string | null; loaded: boolean }
const cache = new Map<string, Entry>()
const listeners = new Set<() => void>()
const watching = new Map<string, { count: number; off: () => void }>()
let version = 0

function set(projectId: string, e: Entry): void {
  cache.set(projectId, e)
  version++
  for (const l of listeners) l()
}

export async function reloadTeam(projectId: string): Promise<void> {
  try {
    set(projectId, { team: await api.teamRead(projectId), error: null, loaded: true })
  } catch (e) {
    set(projectId, { team: null, error: String((e as Error)?.message ?? e), loaded: true })
  }
}

export async function saveTeam(projectId: string, team: TeamSettings): Promise<void> {
  set(projectId, { team: await api.teamWrite(projectId, team), error: null, loaded: true })
}

/** The project's team settings (null: the repo has none), kept current while mounted. */
export function useTeam(projectId: string, hasFolder: boolean): Entry {
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => version
  )
  useEffect(() => {
    if (!hasFolder) return
    const w = watching.get(projectId)
    if (w) w.count++
    else {
      void reloadTeam(projectId)
      const off = api.onFilesChanged((e) => {
        if (e.projectId === projectId && e.paths.some((p) => p === TEAM_FILE || p === '.vibeloft')) void reloadTeam(projectId)
      })
      watching.set(projectId, { count: 1, off })
    }
    return () => {
      const cur = watching.get(projectId)
      if (!cur) return
      if (--cur.count === 0) {
        cur.off()
        watching.delete(projectId)
      }
    }
  }, [projectId, hasFolder])
  return cache.get(projectId) ?? { team: null, error: null, loaded: !hasFolder }
}

/** What this computer's Vibeloft knows about the project, written as team settings (keeps the file's prompts). */
export function teamFromProject(db: Database, p: Project, current: TeamSettings | null): TeamSettings {
  const links = db.links
    .filter((l) => l.consumerId === p.id)
    .map((l) => ({ l, repo: db.projects.find((x) => x.id === l.providerId)?.repo }))
    .filter((x): x is { l: ProjectLink; repo: string } => !!x.repo)
    .map(({ l, repo }) => ({ uses: repo, apiPaths: l.apiPaths, ...(l.envVar ? { envVar: l.envVar } : {}) }))
  return {
    version: 1,
    project: {
      kind: p.kind,
      ...(p.description ? { description: p.description } : {}),
      ...(p.figmaUrl ? { figmaUrl: p.figmaUrl } : {}),
      ...(p.miloraProjectId ? { miloraProjectId: p.miloraProjectId } : {}),
      ...(p.techStack.length ? { techStack: p.techStack } : {})
    },
    ...(links.length ? { links } : {}),
    ...(current?.prompts?.length ? { prompts: current.prompts } : {})
  }
}

/** A difference between the repo's team settings and this computer's project. */
export type TeamDiff = { label: string; repo: string; here: string }

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** Where the repo's settings and this computer's project disagree (links: only ones the repo adds). */
export function teamDiffs(db: Database, p: Project, team: TeamSettings): TeamDiff[] {
  const out: TeamDiff[] = []
  const t = team.project ?? {}
  if (t.kind && t.kind !== p.kind) out.push({ label: 'Type', repo: t.kind, here: p.kind })
  if (t.description !== undefined && t.description !== p.description) out.push({ label: 'Description', repo: t.description || '(none)', here: p.description || '(none)' })
  if (t.figmaUrl !== undefined && (t.figmaUrl || null) !== (p.figmaUrl || null)) out.push({ label: 'Figma link', repo: t.figmaUrl || '(none)', here: p.figmaUrl || '(none)' })
  if (t.miloraProjectId !== undefined && (t.miloraProjectId || null) !== (p.miloraProjectId || null)) out.push({ label: 'Milora project', repo: t.miloraProjectId || '(none)', here: p.miloraProjectId || '(none)' })
  if (t.techStack && !same(t.techStack, p.techStack)) out.push({ label: 'Stack', repo: t.techStack.join(', ') || '(none)', here: p.techStack.join(', ') || '(none)' })
  for (const l of team.links ?? []) {
    const provider = db.projects.find((x) => x.repo?.toLowerCase() === l.uses.toLowerCase())
    const linked = provider && db.links.some((x) => x.consumerId === p.id && x.providerId === provider.id)
    if (!linked) out.push({ label: 'Linked project', repo: `Uses the API of ${l.uses}`, here: provider ? 'Not linked' : 'Not in Vibeloft on this computer' })
  }
  return out
}

/** Take the repo's settings into this computer's project. Links to repos not in Vibeloft here are skipped. */
export async function applyTeam(db: Database, p: Project, team: TeamSettings): Promise<{ db: Database; skipped: string[] }> {
  const t = team.project ?? {}
  let next = await api.saveProject({
    ...p,
    ...(t.kind ? { kind: t.kind } : {}),
    ...(t.description !== undefined ? { description: t.description } : {}),
    ...(t.figmaUrl !== undefined ? { figmaUrl: t.figmaUrl || null } : {}),
    ...(t.miloraProjectId !== undefined ? { miloraProjectId: t.miloraProjectId || null } : {}),
    ...(t.techStack ? { techStack: t.techStack } : {})
  })
  const skipped: string[] = []
  for (const l of team.links ?? []) {
    const provider = next.projects.find((x) => x.repo?.toLowerCase() === l.uses.toLowerCase())
    if (!provider) {
      skipped.push(l.uses)
      continue
    }
    if (next.links.some((x) => x.consumerId === p.id && x.providerId === provider.id)) continue
    next = await api.saveLink({ id: uid(), consumerId: p.id, providerId: provider.id, apiPaths: l.apiPaths ?? [], envVar: l.envVar || undefined })
  }
  return { db: next, skipped }
}
