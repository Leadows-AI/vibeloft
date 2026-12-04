// Words you meet while building with Claude, in plain language. Shown in the
// help panel's Glossary, as tooltips (<Term>), and given to "Ask Vibeloft".

export interface GlossaryTerm {
  id: string
  term: string
  /** Other words people use for it (searched too). */
  aka?: string
  text: string
  group: 'git' | 'claude' | 'code' | 'web'
}

export const GLOSSARY_GROUPS: Record<GlossaryTerm['group'], string> = {
  git: 'Git and GitHub',
  claude: 'Claude Code',
  code: 'Code and tools',
  web: 'Apps and the web'
}

export const GLOSSARY: GlossaryTerm[] = [
  // Git and GitHub
  { id: 'repository', term: 'Repository', aka: 'repo', group: 'git', text: 'A project folder that Git keeps a history of. On GitHub, the online copy your team shares.' },
  { id: 'commit', term: 'Commit', group: 'git', text: 'A saved snapshot of your changes with a short message saying what changed. You can always go back to one.' },
  { id: 'branch', term: 'Branch', group: 'git', text: 'A separate line of work. Try things on a branch without touching the main version; merge it in when it works.' },
  { id: 'main', term: 'Main branch', aka: 'main master', group: 'git', text: 'The branch with the version everyone treats as the real one. Other branches get merged into it.' },
  { id: 'push', term: 'Push', group: 'git', text: 'Send your commits from this computer up to GitHub, so others (and your other computers) get them.' },
  { id: 'pull', term: 'Pull', group: 'git', text: 'Bring down commits other people pushed to GitHub, so your copy is up to date.' },
  { id: 'clone', term: 'Clone', group: 'git', text: 'Download a full copy of a repository from GitHub onto this computer.' },
  { id: 'diff', term: 'Diff', aka: 'changes', group: 'git', text: 'What changed in a file: removed lines in red, added lines in green.' },
  { id: 'stage', term: 'Stage', aka: 'staging add', group: 'git', text: 'Pick which changed files go into the next commit. Unstaged changes stay on your computer but aren’t saved in it.' },
  { id: 'pull-request', term: 'Pull request', aka: 'PR', group: 'git', text: 'A request to merge a branch into main. Teammates review the changes and comment before it goes in.' },
  { id: 'merge', term: 'Merge', group: 'git', text: 'Combine the commits from one branch into another, usually into main.' },
  { id: 'conflict', term: 'Merge conflict', aka: 'conflict', group: 'git', text: 'Two branches changed the same lines differently, so Git asks you (or Claude) to choose what to keep.' },
  { id: 'gitignore', term: '.gitignore', group: 'git', text: 'A file listing what Git should never save, like secrets (.env) and downloaded packages (node_modules).' },

  // Claude Code
  { id: 'claude-code', term: 'Claude Code', group: 'claude', text: 'Claude working in your project folder: it reads your code, edits files and runs commands, asking you first unless you allow it.' },
  { id: 'prompt', term: 'Prompt', group: 'claude', text: 'What you ask Claude to do, in your own words. Say what you want, why, and how you’ll know it worked.' },
  { id: 'conversation', term: 'Conversation', aka: 'session', group: 'claude', text: 'One chat with Claude Code. You can resume an earlier one; a new one starts with a fresh memory.' },
  { id: 'context', term: 'Context', aka: 'context window', group: 'claude', text: 'Everything Claude has in mind right now: your messages, files it read, command output. When it fills up, older parts get summarised.' },
  { id: 'tokens', term: 'Tokens', group: 'claude', text: 'The pieces text is split into (roughly ¾ of a word). Usage and cost are counted in tokens.' },
  { id: 'model', term: 'Model', group: 'claude', text: 'Which Claude does the work. Bigger models are smarter, smaller ones faster and cheaper.' },
  { id: 'plan-mode', term: 'Plan mode', group: 'claude', text: 'Claude reads and proposes a plan but changes nothing until you approve it. Good before big changes.' },
  { id: 'permission-mode', term: 'Permission mode', group: 'claude', text: 'How much Claude may do without asking: ask first, edit files freely, auto, plan only… Switch with Shift+Tab.' },
  { id: 'mcp', term: 'MCP', aka: 'model context protocol mcp server', group: 'claude', text: 'A way to give Claude extra tools, like a database, a browser or a ticket system. Each one is an “MCP server”.' },
  { id: 'hooks', term: 'Hooks', group: 'claude', text: 'Small commands Claude Code runs at set moments, like before a file change or when it finishes.' },
  { id: 'plugin', term: 'Plugin', group: 'claude', text: 'A ready-made bundle of commands, skills, tools or hooks you can install into Claude Code.' },
  { id: 'claude-md', term: 'CLAUDE.md', group: 'claude', text: 'A file in your project with notes Claude reads at the start of every conversation: how to run it, rules, conventions.' },
  { id: 'checkpoint', term: 'Checkpoint', aka: 'undo', group: 'claude', text: 'A snapshot Vibeloft takes before each prompt, so Undo can put your files back the way they were.' },

  // Code and tools
  { id: 'terminal', term: 'Terminal', aka: 'shell command line console', group: 'code', text: 'A window where you type commands instead of clicking. Claude Code runs in one.' },
  { id: 'dependency', term: 'Dependency', aka: 'package library npm install node_modules', group: 'code', text: 'Code someone else wrote that your project uses. npm install downloads them into node_modules.' },
  { id: 'framework', term: 'Framework', aka: 'React Expo Next', group: 'code', text: 'A ready-made structure for building apps (React, Expo, Next.js…), so you don’t start from nothing.' },
  { id: 'build', term: 'Build', group: 'code', text: 'Turn your source code into the files that actually run or get shipped.' },
  { id: 'env', term: 'Environment variable', aka: '.env secret api key', group: 'code', text: 'A setting kept outside the code, like an API key, usually in a .env file. Never commit secrets.' },
  { id: 'bug', term: 'Bug', group: 'code', text: 'Something that doesn’t work the way it should. Describe what you did, what happened, and what you expected.' },
  { id: 'test', term: 'Test', aka: 'tests unit e2e', group: 'code', text: 'Code that checks your code still works. Ask Claude to add tests so changes don’t break things quietly.' },

  // Apps and the web
  { id: 'frontend', term: 'Frontend', aka: 'client ui', group: 'web', text: 'The part people see and click: pages, buttons, forms.' },
  { id: 'backend', term: 'Backend', aka: 'server', group: 'web', text: 'The part that runs on a server: saves data, signs people in, talks to other services.' },
  { id: 'api', term: 'API', group: 'web', text: 'How one program asks another for data or actions, like an app asking its backend for the list of orders.' },
  { id: 'database', term: 'Database', aka: 'db sql', group: 'web', text: 'Where an app keeps its data so it’s still there tomorrow: users, orders, posts.' },
  { id: 'localhost', term: 'localhost', aka: 'port dev server', group: 'web', text: 'Your own computer acting as a web server while you build. The number after it (like :5173) is the port.' },
  { id: 'deploy', term: 'Deploy', aka: 'hosting publish ship', group: 'web', text: 'Put your app online so others can use it, on a host like Vercel, Netlify or Render.' }
]

export const glossaryTerm = (id: string): GlossaryTerm | undefined => GLOSSARY.find((g) => g.id === id)

export function glossaryText(): string {
  return '## [glossary] Glossary\n' + GLOSSARY.map((g) => `- **${g.term}**${g.aka ? ` (${g.aka})` : ''}: ${g.text}`).join('\n')
}
