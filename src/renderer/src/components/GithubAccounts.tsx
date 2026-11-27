import { useEffect, useState, type ReactNode } from 'react'
import type { GhAccount } from '../../../shared/types'
import { Icon } from '../icons'
import { api, Field } from '../ui'

// Several GitHub accounts. They live in the GitHub CLI (each `gh auth login`
// adds one); the active one is the default, and a project can pick another
// in its settings. Vibeloft never stores a token.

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

  const refresh = (): void => {
    setError(null)
    api.ghAccounts().then(setAccounts, (e) => {
      setAccounts([])
      setError(errText(e))
    })
  }
  useEffect(refresh, [])
  useEffect(() => api.onSetupOutput((e) => e.step === 'ghLogin' && setLog((l) => `${l}${e.text}`.slice(-6000))), [])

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

  const add = (): Promise<void> =>
    act('add', async () => {
      setLog('')
      const r = await api.addGithubAccount()
      if (!r.ok) setError('Signing in didn’t finish. The output below says why.')
      return r.accounts
    })

  const signOut = (login: string): void => {
    if (!confirm(`Sign ${login} out of the GitHub CLI on this computer? Projects set to use ${login} stop syncing until you add it again.`)) return
    void act(`out:${login}`, () => api.ghLogoutAccount(login))
  }

  const code = busy === 'add' ? log.match(/code:\s*([A-Z0-9]{4}-[A-Z0-9]{4})/)?.[1] : undefined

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

      {busy === 'add' && (
        <div className="account-login">
          <p>
            <b>Finish signing in in your browser.</b>{' '}
            <span className="muted">
              To add a different account, sign out of GitHub in the browser first (or copy the link into a private window).
            </span>
          </p>
          {code && (
            <div className="setup-code">
              Enter this code on the GitHub page that opened: <b>{code}</b>
            </div>
          )}
        </div>
      )}
      {error && <div className="notice bad small">{error}</div>}
      {log.trim() && (busy === 'add' || error) && <pre className="setup-log">{log}</pre>}

      <div className="row gap-s account-actions">
        <button className={`btn ${accounts?.length ? '' : 'primary'}`} disabled={!!busy} onClick={() => void add()}>
          <Icon name="plus" size={14} /> {busy === 'add' ? 'Signing in…' : accounts?.length ? 'Add account' : 'Sign in to GitHub'}
        </button>
        {busy === 'add' && (
          <button className="btn ghost" onClick={() => void api.cancelSetupStep()}>
            Cancel
          </button>
        )}
      </div>
    </section>
  )
}
