import type { ProjectTab } from './components/ProjectView'

// The tab each project is on, so Help can show topics for the screen you're
// on. Selecting a project always opens its Overview.
// Kept in this computer's local storage, so it survives restarts.

const KEY = 'vibeloft.projectTabs'
const tabs = new Map<string, ProjectTab>()

try {
  const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, ProjectTab>
  for (const [id, tab] of Object.entries(saved)) tabs.set(id, tab)
} catch {
  /* storage unavailable or damaged: start fresh */
}

export function rememberTab(projectId: string, tab: ProjectTab): void {
  if (tabs.get(projectId) === tab) return
  tabs.set(projectId, tab)
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(tabs)))
  } catch {
    /* storage unavailable */
  }
}

/** The tab a project is on (Overview if it hasn't been opened). */
export function tabFor(projectId: string): ProjectTab {
  return tabs.get(projectId) ?? 'overview'
}
