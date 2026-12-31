import type { Database } from '../../../shared/types'
import type { ProjectTab } from '../components/ProjectView'
import type { StepKey } from './progress'
import type { TourId } from './topics'

// Lessons: short, hands-on paths from "never built an app" to "it's online".
// Each step says what to do and why; most have a button that does it (sends a
// prompt to Claude, opens a tab, starts a tour), and many tick themselves off.
// Steps without an automatic check have a "Done" tick you click yourself.

export type LessonAction =
  | { kind: 'practice' }
  | { kind: 'prompt'; label: string; title: string; text: string }
  | { kind: 'tab'; label: string; tab: ProjectTab }
  | { kind: 'tour'; id: TourId }
  | { kind: 'learning' }
  | { kind: 'topic'; id: string; label: string }

export interface LessonStep {
  id: string
  title: string
  text: string
  do?: LessonAction
  /** Ticks the step off by itself; `progress` holds the Getting started keys. */
  check?: (db: Database, progress: Set<string>) => boolean
}

export interface Lesson {
  id: string
  title: string
  blurb: string
  minutes: number
  steps: LessonStep[]
}

export const isPractice = (name: string): boolean => /practice/i.test(name)
const hasPractice = (db: Database): boolean => db.projects.some((p) => isPractice(p.name))

export const LESSONS: Lesson[] = [
  {
    id: 'first-app',
    title: 'Your first app',
    blurb: 'Create a practice app, meet Claude, and see it running',
    minutes: 10,
    steps: [
      {
        id: 'practice',
        title: 'Create a practice app',
        text: 'A safe place to try things: a small ready-made web app. Name it with “practice” in it and break whatever you like.',
        do: { kind: 'practice' },
        check: hasPractice
      },
      {
        id: 'learning',
        title: 'Turn on Learning mode',
        text: 'Claude then explains what it does and why as it works, in new conversations. You can turn it off any time in Settings › Claude.',
        do: { kind: 'learning' },
        check: (db) => !!db.settings.learningMode && db.settings.learningMode !== 'off'
      },
      {
        id: 'tour',
        title: 'Look around the Terminal',
        text: 'Claude Code runs in the Terminal tab. A one-minute tour shows where to type, where the prompts are, and how to undo.',
        do: { kind: 'tour', id: 'terminal' },
        check: (_db, p) => p.has('tourTaken')
      },
      {
        id: 'explain',
        title: 'Ask Claude to explain the project',
        text: 'Before changing anything, get the lay of the land. Claude reads the files and explains them in plain words.',
        do: {
          kind: 'prompt',
          label: 'Ask Claude',
          title: 'Explain this project',
          text: 'I’m new to coding. Explain this project to me in plain words: what it does, what each top-level folder and file is for, how to run it, and where I would make a first small change. Don’t change any files.'
        },
        check: (_db, p) => p.has('promptSent')
      },
      {
        id: 'run',
        title: 'Run it and look at it',
        text: 'Start the app and open it in the Preview tab. This is what your users would see.',
        do: { kind: 'tab', label: 'Open Preview', tab: 'preview' }
      }
    ]
  },
  {
    id: 'first-change',
    title: 'Make your first change',
    blurb: 'Ask for a change, check it, undo it, and save it',
    minutes: 10,
    steps: [
      {
        id: 'ask',
        title: 'Ask for a small change',
        text: 'Good prompts say what you want and how you’ll know it worked. Start small: a heading, a colour, a button.',
        do: {
          kind: 'prompt',
          label: 'Ask Claude',
          title: 'First change',
          text: 'Change the main heading on the home page to “Hello from my first app” and make the page background a soft blue. Then tell me which files you changed and why, in plain words.'
        }
      },
      {
        id: 'review',
        title: 'Review what Claude changed',
        text: 'Always look before you keep it. Click Changes in the Terminal tab (or Review after Claude finishes) to see each file’s diff: red lines removed, green lines added.',
        do: { kind: 'tab', label: 'Open Terminal', tab: 'terminal' },
        check: (_db, p) => p.has('changesViewed')
      },
      {
        id: 'undo',
        title: 'Try Undo',
        text: 'Not happy? Undo Claude in the git bar puts the files back the way they were before a prompt. Nothing is lost: you can undo the undo.',
        do: { kind: 'topic', id: 'undo', label: 'How Undo works' }
      },
      {
        id: 'commit',
        title: 'Save it with a commit',
        text: 'A commit is a saved snapshot you can always go back to. Commit & Push in the git bar has Claude write the message for you.',
        do: { kind: 'tab', label: 'Open Git', tab: 'git' },
        check: (_db, p) => p.has('committed')
      }
    ]
  },
  {
    id: 'fix-bug',
    title: 'Fix a bug with Claude',
    blurb: 'Write a good bug report, let Claude plan, then fix and test',
    minutes: 15,
    steps: [
      {
        id: 'report',
        title: 'Write the bug down',
        text: 'In Features & bugs, add a bug: what you did, what happened, and what you expected instead. Claude works much better from that than from “it’s broken”.',
        do: { kind: 'tab', label: 'Open Features & bugs', tab: 'board' },
        check: (db) => db.workItems.some((w) => w.kind === 'bug')
      },
      {
        id: 'plan',
        title: 'Ask for a plan first',
        text: 'In the Terminal’s Prompts bar, open Bugs & features and click Plan. Claude finds the cause and proposes a fix without changing anything yet. Read it; ask questions.',
        do: { kind: 'tab', label: 'Open Terminal', tab: 'terminal' }
      },
      {
        id: 'fix',
        title: 'Fix it and test it',
        text: 'Click Fix (or say “go ahead”). Then check it yourself in Preview, and ask Claude to add a test so the bug can’t quietly come back.',
        do: {
          kind: 'prompt',
          label: 'Ask for a test',
          title: 'Add a test',
          text: 'Add an automated test that would have caught the bug you just fixed, run the tests, and explain in plain words what the test checks.'
        }
      },
      {
        id: 'done',
        title: 'Commit and close the bug',
        text: 'Commit the fix, then mark the bug done in Features & bugs.',
        check: (db) => db.workItems.some((w) => w.kind === 'bug' && w.status === 'done')
      }
    ]
  },
  {
    id: 'git-basics',
    title: 'Git and GitHub basics',
    blurb: 'Branches, pushing, and your first pull request',
    minutes: 15,
    steps: [
      {
        id: 'tour',
        title: 'Take the Git tour',
        text: 'The Git tab always tells you the next step (commit, pull, push or merge) with a button for it.',
        do: { kind: 'tour', id: 'git' }
      },
      {
        id: 'branch',
        title: 'Work on a branch',
        text: 'A branch is a safe copy of your work. Create one in the Git tab (for example “try-dark-mode”), make a change there, and commit it. Main stays untouched.',
        do: { kind: 'tab', label: 'Open Git', tab: 'git' }
      },
      {
        id: 'pr',
        title: 'Open a pull request',
        text: 'A pull request asks to merge your branch into main, and is where teammates review it. Claude can open one and explain each part.',
        do: {
          kind: 'prompt',
          label: 'Ask Claude',
          title: 'Open a pull request',
          text: 'Push this branch and open a pull request for it with the GitHub CLI (gh). Write a clear title and description. Then explain to me, in plain words, what a pull request is and what happens next. Ask me before you push.'
        }
      }
    ]
  },
  {
    id: 'deploy',
    title: 'Put your app online',
    blurb: 'Keep secrets safe and deploy to a free host',
    minutes: 20,
    steps: [
      {
        id: 'secrets',
        title: 'Keep secrets out of the code',
        text: 'API keys and passwords go in a .env file, which is never committed. The Environment tab shows them; .gitignore keeps them out of git.',
        do: { kind: 'topic', id: 'env', label: 'About .env files' }
      },
      {
        id: 'deploy',
        title: 'Deploy it',
        text: 'Claude compares free hosts for your kind of app, recommends one, and walks you through it, asking before anything that needs your accounts.',
        do: {
          kind: 'prompt',
          label: 'Ask Claude',
          title: 'Deploy',
          text: 'Help me put this app online. Explain in plain words which free hosts suit this project (for example Vercel, Netlify or Render), recommend one, and walk me through deploying it step by step. Check that no secrets are committed first. Ask me before running anything that needs my accounts.'
        }
      },
      {
        id: 'share',
        title: 'Share the link',
        text: 'Open your live app on your phone and send the link to a friend. Every push to main can redeploy it automatically: ask Claude to set that up.'
      }
    ]
  }
]

export const stepKey = (lesson: string, step: string): StepKey => `lesson:${lesson}:${step}`
