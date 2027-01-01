import type { ReactNode } from 'react'
import { Icon } from '../icons'
import { api } from '../ui'

// Settings › Privacy & data: what stays on this computer and what Vibeloft
// sends where. Keep this in step with the code: every outside service Vibeloft
// talks to is listed here.

const dataFolder = (): string =>
  api.platform === 'win32' ? '%APPDATA%\\Vibeloft' : api.platform === 'darwin' ? '~/Library/Application Support/Vibeloft' : '~/.config/Vibeloft'

export function PrivacyPanel(): ReactNode {
  return (
    <>
      <section className="card privacy-card">
        <h3>
          <Icon name="lock" size={16} /> Stays on this computer
        </h3>
        <ul className="privacy-list">
          <li>
            <b>Your Vibeloft data</b>: projects, customers, bugs and features, deliveries, time entries and settings, saved in <code>studio.json</code> in{' '}
            <code>{dataFolder()}</code>.
          </li>
          <li>
            <b>Your code</b>: Vibeloft reads and edits your project folders on this computer. Vibeloft itself uploads none of it; see Claude Code below.
          </li>
          <li>
            <b>Values in .env files</b>: shown only in the Environment tab. Vibeloft never puts them in a prompt, a report or the team settings file.
          </li>
          <li>
            <b>No analytics</b>: Vibeloft doesn’t track how you use it and sends no crash reports.
          </li>
        </ul>
      </section>

      <section className="card privacy-card">
        <h3>
          <Icon name="external" size={16} /> Sent only when you use a feature
        </h3>
        <dl className="details privacy-details">
          <dt>Anthropic (Claude Code)</dt>
          <dd>
            What you do in Claude terminals goes to Anthropic through your own Claude Code sign-in, under your Claude plan’s terms. Vibeloft’s Claude features
            (commit messages, status report summaries, Ask Vibeloft) run the same way, through <code>claude -p</code>. Claude Code can read files in the
            project, including <code>.env</code>, unless you block it: add a deny rule such as <code>Read(./.env)</code>. The <b>Claude’s access</b> card on
            a project’s Overview shows what it may do.
          </dd>
          <dt>GitHub</dt>
          <dd>Issue sync, the Team card, clone, push and pull go through the GitHub CLI, as the account you signed in with.</dd>
          <dt>Milora</dt>
          <dd>
            Only when you connect it in Settings › Setup › Milora: Vibeloft calls your Milora server to check the token and list your projects. The token is kept
            in the system keychain, not in Vibeloft’s data file, and only the Claude Code and Codex sessions Vibeloft starts in project terminals get it, so they
            can read and update tasks as you.
          </dd>
          <dt>Update check</dt>
          <dd>Vibeloft asks GitHub whether a newer release of Vibeloft exists, and downloads updates from there. Turn automatic updates off in the Updates tab.</dd>
          <dt>Google Fonts</dt>
          <dd>Only when you pick a Google font: it’s downloaded once, then works offline.</dd>
          <dt>Links</dt>
          <dd>Links you open (GitHub, Figma, docs) open in your browser.</dd>
        </dl>
      </section>

      <section className="card privacy-card">
        <h3>
          <Icon name="users" size={16} /> Shared only when you commit
        </h3>
        <ul className="privacy-list">
          <li>
            <b>Team settings</b> (<code>.vibeloft/project.json</code>): the project type, Figma link, Milora project, linked projects and team prompts you choose to save. It
            reaches your team only when you commit and push it.
          </li>
          <li>
            <b>Hand-off notes</b> (<code>docs/handoffs/</code>): written by Claude when you click Hand off; shared only if you commit them.
          </li>
        </ul>
      </section>

      <section className="card privacy-card">
        <h3>
          <Icon name="terminal" size={16} /> Status hooks in Claude terminals
        </h3>
        <p className="small">
          Each Claude Code terminal Vibeloft opens gets a small settings file whose hooks tell Vibeloft when Claude is working, waiting for you or done. They
          report only to Vibeloft on this computer (127.0.0.1, with a new random key each time Vibeloft starts), never change what Claude does, and nothing is
          written into your project or your own Claude Code settings. The one exception is Learning mode (Settings › Claude): when it’s on, the same file
          asks Claude to use Claude Code’s built-in Explanatory or Learning output style.
        </p>
      </section>
    </>
  )
}
