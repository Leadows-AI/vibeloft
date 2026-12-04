import type { ProjectKind } from '../../shared/types'
import type { IconName } from './icons'

// Every project type in one place: its name, icon and the hint shown when
// picking it. The colour comes from the `--kind-<id>` variable in styles.css.

export type KindInfo = { id: ProjectKind; label: string; short: string; icon: IconName; hint: string }

export const KINDS: KindInfo[] = [
  { id: 'web', label: 'Web app', short: 'Web', icon: 'globe', hint: 'Front end with a server: Next.js, React + API' },
  { id: 'website', label: 'Website', short: 'Website', icon: 'page', hint: 'Marketing or static site: Astro, Hugo, plain HTML' },
  { id: 'mobile', label: 'Mobile app', short: 'Mobile', icon: 'phone', hint: 'React Native, Expo, Flutter, Capacitor' },
  { id: 'desktop', label: 'Desktop app', short: 'Desktop', icon: 'monitor', hint: 'Tauri, Electron' },
  { id: 'api', label: 'API / Backend', short: 'API', icon: 'server', hint: 'A service with no UI: Express, FastAPI, Go' },
  { id: 'library', label: 'Library / Package', short: 'Library', icon: 'box', hint: 'npm package, SDK or shared code' },
  { id: 'cli', label: 'CLI / Scripts', short: 'CLI', icon: 'terminal', hint: 'Command-line tool, automation or data scripts' },
  { id: 'ai', label: 'AI / Agent', short: 'AI', icon: 'sparkle', hint: 'Claude agent, MCP server or LLM app' },
  { id: 'other', label: 'Other', short: 'Other', icon: 'code', hint: 'Anything else' }
]

const BY_ID = new Map(KINDS.map((k) => [k.id, k]))

/** A project's type; unknown values (from a newer or older version) count as Other. */
export function kindInfo(kind: string | null | undefined): KindInfo {
  return BY_ID.get(kind as ProjectKind) ?? BY_ID.get('other')!
}
