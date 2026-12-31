import { useEffect, useState, type ReactNode } from 'react'
import type { AgentId } from '../../../shared/types'
import { instructions } from '../../chizmo/src/guide'
import { agentName, codexReady } from '../agentStart'
import { remember, remembered } from '../prefs'
import { api } from '../ui'

// The Architecture tab's documents are written by the coding agent: one click builds the prompt,
// opens a Terminal tab with Claude Code or Codex, and the result appears here when it saves the file.

export const DIAGRAM = 'docs/architecture.chizmo'
export const DIAGRAM_TEXT = 'docs/architecture.chizmo.txt'
export const FORMAT = 'docs/chizmo-format.txt'
export const PAGE = 'docs/architecture.html'

export type ArchTask = 'draw' | 'views' | 'redraw' | 'page' | 'repage'

const PAGE_RULES =
  'Put all CSS inline in a <style> tag, draw diagrams as inline <svg> (no JavaScript, no external images, fonts or CDNs), ' +
  'and use a clean, readable layout on a white background.'

const PROMPTS: Record<ArchTask, string> = {
  draw:
    `Read ${FORMAT}, which describes the Chizmo diagram text format. Then read this repository (the readme, the build and deployment files, the entry points, ` +
    `and the settings that name databases, queues and outside services) and write ${DIAGRAM_TEXT}: an architecture diagram of the system in that format, ` +
    `with only the diagram lines. Use views (the 4+1 view model) only if the system is large enough to need them. Draw what is there, not what such a project ` +
    `usually has. Only create or change ${DIAGRAM_TEXT}. When you are done, say in one or two lines what you were unsure of.`,
  views:
    `Read ${FORMAT}, which describes the Chizmo diagram text format. Then read this repository (the readme, the build and deployment files, the entry points, ` +
    `and the settings that name databases, queues and outside services) and write ${DIAGRAM_TEXT}: the architecture in the 4+1 views, in that format. Draw a logical view ` +
    `(plus a data model if it stores data), a process view (view: execution), a development view, a physical view (view: deployment, plus a network diagram if you find one), ` +
    `and for the scenarios a use case diagram of its two or three key use cases with a sequence diagram for each, named the same and using the names from the other views. ` +
    `Skip a view you found nothing for, and draw what is there, not what such a project usually has. Only create or change ${DIAGRAM_TEXT}. ` +
    `When you are done, say in one or two lines what you were unsure of.`,
  redraw:
    `${DIAGRAM_TEXT} is the architecture diagram of this repository, in the Chizmo text format described in ${FORMAT}. Read the code and update the diagram ` +
    `so it matches what is there now. Keep the names of the boxes that still exist, so their places in the drawing are kept. Only change ${DIAGRAM_TEXT}. ` +
    `When you are done, list in a few lines what you added, removed or were unsure of.`,
  page:
    `Read this repository and write ${PAGE}: a single self-contained HTML page explaining the architecture to a developer new to the project. ` +
    'Cover what the app does, the tech stack, how the code is organised (main folders and what they hold), a diagram of the main parts and how they talk to each other, ' +
    `the data model, and two or three key flows. ${PAGE_RULES} Only create or overwrite ${PAGE}; do not change any other file.`,
  repage:
    `${PAGE} explains this repository's architecture. Read the code and update the page so it matches what is there now, keeping its structure where it still fits. ` +
    `${PAGE_RULES} Only change ${PAGE}. When you are done, list in a few lines what changed.`
}

const TITLES: Record<ArchTask, string> = { draw: 'draw diagram', views: 'draw all views', redraw: 'update diagram', page: 'write architecture page', repage: 'update architecture page' }

/** The prompt a task sends, to show what will happen. */
export const archPrompt = (task: ArchTask): string => PROMPTS[task]

/** Starts the task in a new Terminal tab and switches to it. The diagram tasks get the format guide next to the diagram first. */
export async function runArchTask(projectId: string, task: ArchTask, agent: AgentId): Promise<void> {
  if (task !== 'page' && task !== 'repage') await writeFormat(projectId)
  const t = await import('../termStore')
  await t.openAgentTask(projectId, { title: `${agentName(agent)} (${TITLES[task]})`, prompt: PROMPTS[task], plan: false, agent })
  window.dispatchEvent(new CustomEvent('vibeloft:goto-tab', { detail: { tab: 'terminal' } }))
}

/** docs/chizmo-format.txt, created or brought up to date with this version's format. */
async function writeFormat(projectId: string): Promise<void> {
  const text = instructions()
  try {
    const f = await api.readFile(projectId, FORMAT)
    if (f.kind === 'text' && f.text !== text) await api.writeFile(projectId, FORMAT, text, -1)
  } catch {
    await api.createEntry(projectId, FORMAT, 'file')
    await api.writeFile(projectId, FORMAT, text, -1)
  }
}

/** The agent the Architecture tab's buttons use: Claude Code, or Codex once it's installed and signed in. Remembered. */
export function useArchAgent(): { agent: AgentId; setAgent: (a: AgentId) => void; codexOk: boolean } {
  const [codexOk, setCodexOk] = useState(false)
  useEffect(() => void codexReady().then(setCodexOk), [])
  const [picked, setPicked] = useState<AgentId>(() => (remembered('archAgent', 'claude') === 'codex' ? 'codex' : 'claude'))
  const setAgent = (a: AgentId): void => {
    setPicked(a)
    remember('archAgent', a)
  }
  return { agent: codexOk ? picked : 'claude', setAgent, codexOk }
}

/**
 * The button that starts a task, with the agent switch beside it when Codex is available.
 * Busy while the task starts; a failure is shown under it.
 */
export function ArchTaskButton(props: { projectId: string; task: ArchTask; label: (agent: string) => string; primary?: boolean; icon?: ReactNode; disabled?: boolean; title?: string }): ReactNode {
  const { agent, setAgent, codexOk } = useArchAgent()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await runArchTask(props.projectId, props.task, agent)
    } catch (e) {
      setError(String((e as Error)?.message ?? e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <div className="row gap-s arch-task">
        <button className={`btn ${props.primary ? 'primary' : ''}`} disabled={busy || props.disabled} onClick={() => void run()} title={props.title}>
          {props.icon} {props.label(agentName(agent))}
        </button>
        {codexOk && (
          <div className="agent-switch" role="radiogroup" aria-label="Coding agent">
            {(['claude', 'codex'] as AgentId[]).map((id) => (
              <button key={id} role="radio" aria-checked={agent === id} className={`btn small-btn ${agent === id ? 'on' : ''}`} onClick={() => setAgent(id)}>
                {agentName(id)}
              </button>
            ))}
          </div>
        )}
      </div>
      {error && <div className="notice bad">{error}</div>}
    </>
  )
}
