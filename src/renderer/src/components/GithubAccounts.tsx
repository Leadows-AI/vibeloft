import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { GhAccount } from '../../../shared/types'
import { Icon } from '../icons'
import { api, confirmed, Field } from '../ui'

// Several GitHub accounts. They live in the GitHub CLI (each `gh auth login`
// adds one); the active one is the default, and a project can pick another
// in its settings. Vibeloft never stores a GitHub token.

/** GitHub's page for entering the one-time code. */
const DEVICE_URL = 'https://github.com/login/device'

/** Who gh says it signed in ("✓ Logged in as zoe-co"). */
const logLogin = (log: string): string | undefined => log.match(/Logged in as ([A-Za-z0-9-]+)/i)?.[1]

const errText = (e: unknown): string => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** The signed-in accounts; [] while loading or when the GitHub CLI isn't there. */
export function useGhAccounts(): [GhAccount[], () => void] {
  const [list, setList] = useState<GhAccount[]>([])
  const load = (): void => void api.ghAccounts().then(setList, () => setList([]))
  useEffect(load, [])
  return [list, load]
}

/** Which account to use. Hidden when there's only one account and none is picked. */
export function AccountField(props: { accounts: GhAccount[]; value: string | null | undefined; onChange: (login: string | null) => void; hint?: string; label?: string }): ReactNode {
  const { accounts, value } = props
  if (accounts.length < 2 && !value) return null
  const active = accounts.find((a) => a.active)?.login
  const missing = value && !accounts.some((a) => a.login.toLowerCase() === value.toLowerCase())
  return (
    <Field label={props.label ?? 'GitHub account'} hint={props.hint}>
      <select className="input" value={value ?? ''} onChange={(e) => props.onChange(e.target.value || null)}>
        <option value="">Default{active ? ` (${active})` : ''}</option>
        {accounts.map((a) => (
          <option key={a.login} value={a.login}>
            {a.login}
            {a.ok ? '' : ' (sign-in expired)'}
          </option>
        ))}
        {missing && <option value={value}>{value} (not signed in)</option>}
      </select>
    </Field>
  )
}

/** Settings › Setup › GitHub: the accounts, the default, adding and removing. */
export function GithubAccountsCard(props: { onChange?: () => void }): ReactNode {
  const [accounts, setAccounts] = useState<GhAccount[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [log, setLog] = useState('')
  const [error, setError] = useState<string | null>(null)
  // Adding an account: pick how to open GitHub's page, then follow the steps.
  const [adding, setAdding] = useState<null | 'choose' | 'browser' | 'private'>(null)
  const [result, setResult] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null)
  const [details, setDetails] = useState(false)
  const [copied, setCopied] = useState<'code' | 'link' | null>(null)

  const refresh = (): void => {
    setError(null)
    api.ghAccounts().then(setAccounts, (e) => {
      setAccounts([])
      setError(errText(e))
    })
  }
  useEffect(refresh, [])
  // gh's output: the one-time code, and who got signed in.
  const logRef = useRef('')
  useEffect(
    () =>
      api.onSetupOutput((e) => {
        if (e.step !== 'ghLogin') return
        logRef.current = `${logRef.current}${e.text}`.slice(-6000)
        setLog(logRef.current)
      }),
    []
  )

  const act = async (key: string, run: () => Promise<GhAccount[]>): Promise<void> => {
    setBusy(key)
    setError(null)
    try {
      setAccounts(await run())
      props.onChange?.()
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(null)
    }
  }

  const add = (mode: 'browser' | 'private'): Promise<void> => {
    const before = new Set((accounts ?? []).map((a) => a.login.toLowerCase()))
    setAdding(mode)
    setResult(null)
    setDetails(false)
    setCopied(null)
    return act('add', async () => {
      logRef.current = ''
      setLog('')
      try {
        const r = await api.addGithubAccount(mode === 'browser')
        if (!r.ok) {
          setError('Signing in didn’t finish. Try again; “Show details” has what GitHub said.')
          return r.accounts
        }
        const fresh = r.accounts.filter((a) => !before.has(a.login.toLowerCase()))
        if (fresh.length) {
          const login = fresh[0].login
          setResult({
            tone: 'ok',
            text: before.size
              ? `Added ${login}. To use it for a project, open the project's Edit project › GitHub account.`
              : `Signed in as ${login}.`
          })
        } else {
          // GitHub approved an account that was already here: the browser was signed in to it.
          const who = logLogin(logRef.current) ?? 'an account that was already added'
          setResult({
            tone: 'warn',
            text: `GitHub signed in ${who} again, so nothing changed. Your browser is signed in to that account. Switch to the other one on github.com (your picture › Switch account or Add account), or use a private window, then add it again.`
          })
        }
        return r.accounts
      } finally {
        setAdding(null)
      }
    })
  }

  const copy = (what: 'code' | 'link', text: string): void => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(what)
      setTimeout(() => setCopied((c) => (c === what ? null : c)), 1500)
    }, () => {})
  }

  const signOut = async (login: string): Promise<void> => {
    if (!(await confirmed(`Sign ${login} out of the GitHub CLI on this computer? Projects set to use ${login} stop syncing until you add it again.`))) return
    void act(`out:${login}`, () => api.ghLogoutAccount(login))
  }

  const code = busy === 'add' ? log.match(/code:\s*([A-Z0-9]{4}-[A-Z0-9]{4})/)?.[1] : undefined
  const link = log.match(/https:\/\/github\.com\/login\/device\S*/)?.[0] ?? DEVICE_URL

  return (
    <section className="card">
      <div className="card-head">
        <h3>GitHub accounts</h3>
        <button className="link" onClick={refresh} disabled={!!busy}>
          Refresh
        </button>
      </div>
      <p className="muted small">
        Each project uses the default account unless you pick another in its settings (Edit project › GitHub account). Its sync, team, clone, push, pull and
        terminals then run as that account.
      </p>

      {!accounts && <p className="muted">Checking…</p>}
      {accounts?.length === 0 && !error && <p className="bad-text">Not signed in to GitHub. Add an account to clone repositories and sync issues.</p>}

      {accounts && accounts.length > 0 && (
        <ul className="gh-accounts">
          {accounts.map((a) => (
            <li key={a.login} className="account-info">
              <div className="account-avatar">{a.login[0].toUpperCase()}</div>
              <div className="account-lines grow">
                <b>
                  {a.login} {a.active && <span className="badge">Default</span>}
                </b>
                <span className={`small ${a.ok ? 'muted' : 'bad-text'}`}>{a.ok ? 'Signed in' : 'Sign-in expired. Add it again to renew it.'}</span>
              </div>
              {!a.active && (
                <button className="btn small-btn" disabled={!!busy} onClick={() => void act(`use:${a.login}`, () => api.ghSwitchAccount(a.login))}>
                  {busy === `use:${a.login}` ? 'Working…' : 'Make default'}
                </button>
              )}
              <button className="btn small-btn ghost danger" disabled={!!busy} onClick={() => signOut(a.login)}>
                {busy === `out:${a.login}` ? 'Working…' : 'Sign out'}
              </button>
            </li>
          ))}
        </ul>
      )}

      {adding === 'choose' && (
        <div className="account-login gh-add">
          <p>
            <b>{accounts?.length ? 'Add another GitHub account' : 'Sign in to GitHub'}</b>
          </p>
          <p className="muted small">
            GitHub approves the sign-in as whoever is signed in to the browser you use.{' '}
            {accounts?.length ? `Your ${accounts.length === 1 ? 'account stays' : 'accounts stay'} signed in here either way.` : ''}
          </p>
          <div className="gh-add-choices">
            <button className="gh-add-choice" onClick={() => void add('browser')}>
              <b>Use my browser</b>
              <span className="muted small">
                Opens GitHub in your usual browser. If it's signed in to a different account, switch first on github.com: your picture › Switch account (or
                Add account).
              </span>
            </button>
            <button className="gh-add-choice" onClick={() => void add('private')}>
              <b>Use a private window</b>
              <span className="muted small">Vibeloft gives you a link and a code; open the link in a private (incognito) window or another browser and sign in there.</span>
            </button>
          </div>
          <div className="row gap-s">
            <button className="btn ghost" onClick={() => setAdding(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {busy === 'add' && (
        <div className="account-login gh-add">
          <ol className="gh-steps">
            <li>
              <span>
                {adding === 'private' ? (
                  <>
                    Open <b>{link.replace('https://', '')}</b> in a private window and sign in as the account to add.
                  </>
                ) : (
                  <>
                    GitHub opened in your browser. <b>Check the account name it shows</b>; if it's not the one to add, switch there first.
                  </>
                )}
              </span>
              <span className="row gap-s">
                {adding === 'private' && (
                  <button className="btn small-btn primary" onClick={() => copy('link', link)}>
                    <Icon name="copy" size={13} /> {copied === 'link' ? 'Copied' : 'Copy link'}
                  </button>
                )}
                <button className="btn small-btn" onClick={() => void api.openUrl(link)} title="Open GitHub's page in your usual browser">
                  <Icon name="external" size={13} /> {adding === 'private' ? 'Open in my browser' : 'Open again'}
                </button>
              </span>
            </li>
            <li>
              <span>Enter this code on GitHub:</span>
              {code ? (
                <span className="row gap-s">
                  <code className="gh-code">{code}</code>
                  <button className="btn small-btn" onClick={() => copy('code', code)}>
                    <Icon name="copy" size={13} /> {copied === 'code' ? 'Copied' : 'Copy'}
                  </button>
                </span>
              ) : (
                <span className="muted small">Getting a code…</span>
              )}
            </li>
            <li>
              <span>
                Click <b>Authorize</b> on GitHub. <span className="muted">This page updates by itself.</span>
              </span>
            </li>
          </ol>
          <div className="row gap-s">
            <button className="btn ghost" onClick={() => void api.cancelSetupStep()}>
              Cancel
            </button>
            <button className="link small" onClick={() => setDetails((d) => !d)}>
              {details ? 'Hide details' : 'Show details'}
            </button>
          </div>
        </div>
      )}

      {result && <div className={`notice ${result.tone} small`}>{result.text}</div>}
      {error && (
        <div className="notice bad small">
          {error}{' '}
          {log.trim() && (
            <button className="link small" onClick={() => setDetails((d) => !d)}>
              {details ? 'Hide details' : 'Show details'}
            </button>
          )}
        </div>
      )}
      {details && log.trim() && <pre className="setup-log">{log}</pre>}

      {!adding && !busy && (
        <div className="row gap-s account-actions">
          <button className={`btn ${accounts?.length ? '' : 'primary'}`} onClick={() => setAdding('choose')}>
            <Icon name="plus" size={14} /> {accounts?.length ? 'Add account' : 'Sign in to GitHub'}
          </button>
        </div>
      )}
    </section>
  )
}
