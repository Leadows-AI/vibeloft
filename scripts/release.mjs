// Release the version in package.json on Leadows-AI/vibeloft, which installed
// copies update to by themselves. Run by .github/workflows/release.yml, which
// passes the signing key and a GitHub token in the environment.
//
//   node scripts/release.mjs build     on Windows and on macOS: build and sign
//                                      that system's files into dist/release
//   node scripts/release.mjs publish   with both sets in dist/release: create release
//                                      v<version> on this commit, with latest.json
//                                      (the signed manifest the updater reads)
//
// Each feature or fix raises the version in its own pull request (minor for a
// feature, patch for a fix), so a release publishes what's on main as it is.
// Release notes list the pull requests merged since the previous release;
// NOTES="- line..." replaces them.

import { execFileSync, execSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const repo = 'Leadows-AI/vibeloft'
const step = process.argv[2]

const env = { ...process.env }
try {
  env.GH_TOKEN = env.GH_TOKEN || execSync('gh auth token', { encoding: 'utf8' }).trim()
} catch {
  console.error('Sign in to GitHub first: gh auth login')
  process.exit(1)
}
const out = (file, args) => execFileSync(file, args, { encoding: 'utf8', env }).trim()
const gh = (...args) => out('gh', args)
const git = (...args) => out('git', args)
const fail = (msg) => {
  console.error(msg)
  process.exit(1)
}

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const tag = `v${version}`

// One version everywhere: the app reports Cargo.toml's, the bundle uses tauri.conf.json's.
const conf = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'))
const cargoVersion = readFileSync('src-tauri/Cargo.toml', 'utf8').match(/^version = "([^"]*)"/m)?.[1]
if (conf.version !== version || cargoVersion !== version) {
  fail(`Versions differ: package.json ${version}, tauri.conf.json ${conf.version}, Cargo.toml ${cargoVersion}. Make them the same and commit.`)
}

// The release is tagged on this commit, so it must be committed and on GitHub.
if (git('status', '--porcelain')) fail('Commit or stash your changes first.')
git('fetch', '--tags', 'origin')
const head = git('rev-parse', 'HEAD')
if (!git('branch', '-r', '--contains', head)) fail('Push this commit to GitHub first.')

let previous = ''
try {
  previous = gh('release', 'view', '-R', repo, '--json', 'tagName', '--jq', '.tagName')
} catch {
  /* no release yet */
}
if (previous === tag) fail(`${tag} is already published. Raise the version first.`)

// Plain file names (GitHub turns spaces into dots).
const dir = 'dist/release'
const setupName = `Vibeloft-Setup-${version}.exe`
const portableName = `Vibeloft-Portable-${version}.exe`
const dmgName = `Vibeloft-${version}-universal.dmg`
const macUpdateName = `Vibeloft-${version}-universal.app.tar.gz`

if (step === 'build') {
  // The updater only installs builds signed with this key (its public half is in tauri.conf.json).
  // Keep a backup: without it, installed copies can never be updated again.
  if (!env.TAURI_SIGNING_PRIVATE_KEY) fail('The updater signing key is missing: set TAURI_SIGNING_PRIVATE_KEY.')
  const mac = process.platform === 'darwin'
  const signing = { ...env, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: '' }
  execSync(`npx tauri build${mac ? ' --target universal-apple-darwin' : ''}`, { stdio: 'inherit', env: signing })

  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const copy = (from, name) => {
    if (!existsSync(from)) fail(`The build didn't produce ${from}. Nothing was published.`)
    copyFileSync(from, join(dir, name))
  }
  if (mac) {
    const bundle = 'src-tauri/target/universal-apple-darwin/release/bundle'
    // The target folder is cached between runs, so match this version's .dmg.
    const dmg = readdirSync(`${bundle}/dmg`).find((f) => f.endsWith('.dmg') && f.includes(`_${version}_`))
    copy(`${bundle}/dmg/${dmg}`, dmgName)
    copy(`${bundle}/macos/Vibeloft.app.tar.gz`, macUpdateName)
    copy(`${bundle}/macos/Vibeloft.app.tar.gz.sig`, `${macUpdateName}.sig`)
  } else {
    const built = `src-tauri/target/release/bundle/nsis/Vibeloft_${version}_x64-setup.exe`
    copy(built, setupName)
    copy(`${built}.sig`, `${setupName}.sig`)
    copy('src-tauri/target/release/vibeloft.exe', portableName)
  }
  process.exit(0)
}
if (step !== 'publish') fail('Usage: node scripts/release.mjs build | publish')

// Every release needs both systems: an installed copy whose system is missing from latest.json can't check for updates.
const assets = [setupName, portableName, dmgName, macUpdateName].map((name) => join(dir, name))
const missing = [...assets, join(dir, `${setupName}.sig`), join(dir, `${macUpdateName}.sig`)].filter((f) => !existsSync(f))
if (missing.length) fail(`Missing build files: ${missing.join(', ')}. Nothing was published.`)

const custom = process.env.NOTES?.trim()
if (!custom && !previous) fail('This is the first release: give its notes in the Release notes box of the workflow.')
const changes = custom
  ? []
  : git('log', '--first-parent', '--format=%s', `${previous}..HEAD`)
      .split('\n')
      .filter(Boolean)
      .map((subject) => {
        const pr = subject.match(/^Merge pull request #(\d+)/)
        return pr ? gh('pr', 'view', pr[1], '-R', repo, '--json', 'title', '--jq', '.title') : subject
      })
      .filter((title) => !/^(Version|Release) \d/.test(title))
const notes = custom || (changes.length ? changes : ['Maintenance and small fixes.']).map((c) => `- ${c}`).join('\n')
console.log(`\nRelease notes for ${version}:\n${notes}\n`)

const latestJson = join(dir, 'latest.json')
const platform = (name) => ({
  signature: readFileSync(join(dir, `${name}.sig`), 'utf8').trim(),
  url: `https://github.com/${repo}/releases/download/${tag}/${name}`
})
// One universal macOS build serves both Apple Silicon and Intel.
const platforms = { 'windows-x86_64': platform(setupName), 'darwin-aarch64': platform(macUpdateName), 'darwin-x86_64': platform(macUpdateName) }
writeFileSync(latestJson, JSON.stringify({ version, notes, pub_date: new Date().toISOString(), platforms }, null, 2))

const notesFile = join(tmpdir(), `vibeloft-${version}-notes.md`)
writeFileSync(notesFile, notes)
execFileSync('gh', ['release', 'create', tag, '-R', repo, '--target', head, '--title', version, '--notes-file', notesFile, ...assets, latestJson], { stdio: 'inherit', env })

console.log(`\nPublished Vibeloft ${version}: https://github.com/${repo}/releases/tag/${tag}`)
console.log('Installed copies pick it up within a few hours, or at once via Settings → About & updates → Check now.')
