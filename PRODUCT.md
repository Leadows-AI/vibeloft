# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(A Tauri desktop app: the UI is a React page in the system webview, WebView2 on Windows and WKWebView on macOS.)

## Users

Two audiences, served equally; neither may be sacrificed for the other:

- **Developers running client work**: freelancers and agencies with several projects at once, grouped by customer, who track time, delivery dates and bugs, and send reports to clients.
- **Newcomers building with Claude**: people who have never built an app, learning to go from an idea to something online with Claude Code, guided by lessons, tours and plain-language help.

Both spend their day inside one project at a time: talking to Claude Code in a terminal, reviewing what it changed, committing, and checking the running app.

## Product Purpose

Vibeloft is a desktop workspace for Claude Code projects ("A room for every project"). It keeps every project in one place, with its architecture, features and bugs, delivery dates, time and real terminals running the Claude Code CLI inside each repo. Success: a developer runs all their client projects from it without reaching for other tools, and a newcomer ships their first app without getting stuck on git or the terminal.

## Positioning

- **All projects in one room**: every customer's projects, boards, deadlines and terminals in one desktop workspace, and terminals keep running while you switch projects.
- **Claude Code is built in**: the real Claude Code CLI, wrapped with checkpoints and one-click undo, a changed-files review, quick prompts, history and a git bar.
- **Local and private**: no Vibeloft server or account. Data is one local JSON file; it uses the user's own Claude Code and GitHub CLI logins and stores no tokens.
- **Plain language for newcomers**: lessons, guided tours, a glossary and "what to do next" banners explain git and code in everyday words.

## Operating Context

Used all day on a desktop or laptop alongside the code itself. Works with Claude Code, the GitHub CLI and GitHub (issues, milestones, labels sync both ways), git, npm, Expo and dev servers (live preview), and Prettier. Outputs that leave the app: commits and pushes, GitHub issues, PDF/text/email reports, CSV time exports, docs written into the repo (`docs/ARCHITECTURE.md`, `docs/architecture.html`, the Chizmo diagram files in `docs/`).

## Capabilities and Constraints

- Areas: dashboard, customers, features & bugs board, timeline and deliveries, time tracking, preview, reports, templates, architecture (generated overview, repo doc, and the Chizmo diagram editor), files and Monaco editor, git, environment files, terminals with Claude Code, settings, help and lessons.
- Windows and macOS are both first-class. Minimum window 1024×640.
- Open source under Apache-2.0 in a public repository: nothing private goes in, and no other product's branding is imitated. Not an Anthropic product.
- Secrets never reach Claude: `.env` values are hidden until revealed and are never sent to Claude or included in commit-message generation.
- Light and dark themes; interface and code fonts and text size are user settings.
- Undecided: no accessibility standard has been set.

## Brand Commitments

- Name: Vibeloft. Tagline: "A room for every project."
- Mark: `src/renderer/src/assets/vibeloft-mark.svg`.
- Voice in the shipped UI: plain, short, everyday words; says what a control does and what happens next; explains technical terms rather than assuming them.
- Publisher: Leadows Technologies. Chizmo, the built-in diagram editor, is also by Leadows.

## Evidence on Hand

README feature table, in-app lessons (`src/renderer/src/help/lessons.ts`), glossary (`help/glossary.ts`) and tours (`help/tours.ts`). No testimonials, user counts or benchmarks exist; do not invent them.

## Product Principles

1. Serve the client developer and the newcomer at once: depth must not cost clarity, and clarity must not hide depth.
2. Keep the work in the room: when a task needs another tool, bring it into the project rather than sending the user away.
3. The user's machine, the user's accounts: nothing goes to a Vibeloft server, and secrets never go to Claude.
4. Every Claude action can be reviewed and undone.
5. Say what to do next, in plain words.
