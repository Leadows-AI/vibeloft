import type { ProjectTab } from '../components/ProjectView'
import type { TourId } from './topics'

// Guided tours: each step points at a part of the screen. `go` moves there
// first (a project tab, or a main view). Steps whose target isn't on screen
// (e.g. no linked projects yet) are skipped.

export interface TourStep {
  target: string
  title: string
  text: string
  go?: { project: ProjectTab } | { view: 'dashboard' | 'settings' }
}

export const TOURS: Record<TourId, { title: string; blurb: string; steps: TourStep[] }> = {
  welcome: {
    title: 'Welcome tour',
    blurb: 'The sidebar, projects and getting around (1 minute)',
    steps: [
      { target: '.brand', title: 'Welcome to Vibeloft', text: 'One place to build and manage all your customer apps with Claude. This tour shows you around in about a minute.', go: { view: 'dashboard' } },
      { target: '.nav', title: 'Your overview', text: 'Dashboard shows every project at a glance, Deliveries shows upcoming dates for all customers, Customers lists who each project is for, and Settings holds your preferences.' },
      { target: '.sidebar-section-head', title: 'Your projects', text: 'Each project is a code folder for a customer. Click New project to add one: from a folder, from GitHub, or a ready-made web or mobile template. Pin your favourites with the pin icon, and fold a customer’s group to hide its projects.' },
      { target: '.project-list', title: 'Open a project', text: 'Click a project to open it. A pulsing dot means Claude finished or needs you there; a red number is open bugs. The icon before the name shows the kind of project, and a link icon means it’s linked to another project: click it for the details.' },
      { target: '.find-project', title: 'Jump anywhere', text: 'Click here or press Ctrl+K, then type part of a project’s name. Add a tab (“shop git”) to land on it, or type a page like Settings.' },
      { target: '.app-tools', title: 'Help, light and dark', text: 'Top right on every screen. The ? opens help (or press F1): ask a question, take another tour, or follow the Getting started checklist. The moon or sun switches between dark and light; Settings also has System, which follows your computer.' }
    ]
  },
  project: {
    title: 'A project',
    blurb: 'The header, tabs and linked projects',
    steps: [
      { target: '.project-name', title: 'The project', text: 'Its name. Click it for the customer, GitHub repo, current branch and linked projects.', go: { project: 'overview' } },
      { target: '.tab-more', title: 'More: pages and project actions', text: 'Deliveries, Time and Environment pages, plus Start timer, status report, Edit project, open the folder, archive and delete. A running timer shows its clock next to the tabs, with a Stop button.' },
      { target: '.tabs', title: 'Everything for this project', text: 'Terminal for Claude Code, Files for the code editor, Git for commits, Features & bugs, Overview, Architecture and Preview. More holds Deliveries, Time and Environment, and any tab that doesn’t fit.' },
      { target: '.linked-card', title: 'Link to another project', text: 'If this app uses another project’s API, link them here. Vibeloft then tells you when the API changes and updates the app with Claude.' }
    ]
  },
  terminal: {
    title: 'Terminal and Claude Code',
    blurb: 'Start Claude, prompts, undo, changes and commit',
    steps: [
      { target: '.new-menu-btn', title: 'New terminal', text: 'Continue your last Claude Code conversation, start a new one (with a mode and model if you like), resume an earlier one, open a shell or run a script. The text size is in here too.', go: { project: 'terminal' } },
      { target: '.term-tools', title: 'Terminal tools', text: 'Prompts shows one-click prompts and sends an open bug or feature to Claude. Split shows two terminals, Find searches the text, Changes lists the files Claude changed.' },
      { target: '.term-body', title: 'Talk to Claude here', text: 'Type and press Enter. Shift+Enter for a new line, Ctrl+V (⌘V on a Mac) pastes a screenshot, drop files to insert their path, click a file path to open it. While Claude works, a Stop button appears down here.' },
      { target: '.git-bar', title: 'Commit, push and undo', text: 'Your branch and changes, what Claude just changed, and Claude’s context and usage. Commit & Push: Claude writes the message, one click commits and pushes. Undo puts your files back the way they were before any earlier prompt.' }
    ]
  },
  git: {
    title: 'Git',
    blurb: 'What to do next, diffs, commit, branches',
    steps: [
      { target: '.git-next', title: 'What to do next', text: 'This banner always tells you the next step (commit, pull, push or merge) with a button for it.', go: { project: 'git' } },
      { target: '.git-branch', title: 'Branch, pull and push', text: 'Switch or create branches, pull new commits from GitHub, and push yours.' },
      { target: '.git-commit', title: 'Commit', text: 'Write a message, or let Claude write it from your changes, then commit.' },
      { target: '.git-lists', title: 'Changed files', text: 'Click a file to see its diff. + stages it, − unstages it, and the undo arrow discards changes. Recent commits are listed below.' },
      { target: '.git-diff', title: 'Side-by-side diff', text: 'Before on the left, after on the right.' }
    ]
  }
}
