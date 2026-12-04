import { useEffect, useMemo, useState, type ReactNode } from "react";
import type {
  AvailablePlugin,
  InstalledPlugin,
  PluginCatalog,
  PluginScope,
} from "../../../shared/types";
import type { AppCtx } from "../App";
import { AppTools } from "./AppTools";
import { Icon } from "../icons";
import { remember, remembered } from "../prefs";
import { api, Empty, Field, Modal } from "../ui";

// Claude Code plugins: everything the configured marketplaces offer, searchable,
// with install / remove / turn on-off / update. All actions run the installed
// Claude Code's own `claude plugin` commands (src-tauri/src/plugins.rs).

type Tab = "discover" | "installed";
type Sort = "popular" | "name";
const PAGE = 60;

/** Where installs go: 'user' (all projects) or a project's id (that project's shared settings). */
type Target = "user" | string;

export function PluginsView({ ctx }: { ctx: AppCtx }): ReactNode {
  const [catalog, setCatalog] = useState<PluginCatalog | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(() =>
    remembered("pluginsTab", "discover") === "installed"
      ? "installed"
      : "discover",
  );
  const [query, setQuery] = useState("");
  const [market, setMarket] = useState("all");
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState<Sort>("popular");
  const [shown, setShown] = useState(PAGE);
  const [target, setTarget] = useState<Target>("user");
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [addingMarket, setAddingMarket] = useState(false);

  const load = (): void => {
    setLoadError(null);
    api.pluginsList().then(setCatalog, (e: unknown) => setLoadError(String(e)));
  };
  useEffect(load, []);
  useEffect(() => setShown(PAGE), [query, market, category, sort, tab]);

  const projects = ctx.db.projects.filter((p) => p.localPath && !p.archivedAt);
  const targetProject =
    target === "user" ? null : (projects.find((p) => p.id === target) ?? null);
  const scope: PluginScope = targetProject ? "project" : "user";
  const dir = targetProject?.localPath ?? null;

  // An installed plugin's entry, matched on its id (an install in any scope counts).
  const installedById = useMemo(() => {
    const m = new Map<string, InstalledPlugin[]>();
    for (const p of catalog?.installed ?? [])
      m.set(p.id, [...(m.get(p.id) ?? []), p]);
    return m;
  }, [catalog]);
  const availableById = useMemo(
    () => new Map((catalog?.available ?? []).map((p) => [p.pluginId, p])),
    [catalog],
  );

  const categories = useMemo(() => {
    const s = new Set<string>();
    for (const p of catalog?.available ?? []) if (p.category) s.add(p.category);
    return [...s].sort();
  }, [catalog]);
  const marketNames = useMemo(
    () =>
      [
        ...new Set((catalog?.available ?? []).map((p) => p.marketplaceName)),
      ].sort(),
    [catalog],
  );

  const discover = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (catalog?.available ?? []).filter(
      (p) =>
        (market === "all" || p.marketplaceName === market) &&
        (category === "all" || p.category === category) &&
        (!q ||
          `${p.name} ${p.description ?? ""} ${p.author ?? ""} ${p.category ?? ""} ${(p.keywords ?? []).join(" ")}`
            .toLowerCase()
            .includes(q)),
    );
    return list.sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name)
        : (b.installCount ?? -1) - (a.installCount ?? -1) ||
          a.name.localeCompare(b.name),
    );
  }, [catalog, query, market, category, sort]);

  const installed = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (catalog?.installed ?? [])
      .filter(
        (p) =>
          !q ||
          `${p.id} ${p.displayName ?? ""} ${p.summary ?? ""} ${availableById.get(p.id)?.description ?? ""}`
            .toLowerCase()
            .includes(q),
      )
      .sort(
        (a, b) =>
          Number(a.id.endsWith("@builtin")) -
            Number(b.id.endsWith("@builtin")) || a.id.localeCompare(b.id),
      );
  }, [catalog, query, availableById]);

  /** Run one plugin action, keeping the card busy and showing what happened. */
  const act = async (
    id: string,
    label: string,
    run: () => Promise<PluginCatalog>,
    done: string,
  ): Promise<void> => {
    setBusy((b) => ({ ...b, [id]: label }));
    setError(null);
    setNote(null);
    try {
      setCatalog(await run());
      setNote(done);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(({ [id]: _, ...rest }) => rest);
    }
  };

  const refresh = async (): Promise<void> => {
    setRefreshing(true);
    setError(null);
    try {
      setCatalog(await api.pluginsRefresh());
      setNote("Marketplaces are up to date.");
    } catch (e) {
      setError(String(e));
    } finally {
      setRefreshing(false);
    }
  };

  const restartHint =
    "Start a new Claude Code session (or run /reload-plugins) to pick it up.";
  const where = targetProject
    ? `in ${targetProject.name}`
    : "for all your projects";

  return (
    <div className="page plugins-page">
      <header className="page-head">
        <div>
          <h1>Claude Code Plugins</h1>
          <p className="muted">
            Skills, agents, commands and tools for Claude Code, from your plugin
            marketplaces
          </p>
        </div>
        <div className="row gap-s">
          <button
            className="btn"
            onClick={() => setAddingMarket(true)}
            title="Add another plugin marketplace"
          >
            <Icon name="plus" size={15} /> Marketplace
          </button>
          <button
            className="btn"
            onClick={refresh}
            disabled={refreshing || !catalog}
            title="Fetch the latest plugins from every marketplace"
          >
            <Icon name="refresh" size={15} />{" "}
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
          <AppTools ctx={ctx} />
        </div>
      </header>

      <div className="plugins-toolbar">
        <div className="segmented" role="tablist">
          {(["discover", "installed"] as const).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              className={tab === t ? "on" : ""}
              onClick={() => {
                setTab(t);
                remember("pluginsTab", t);
              }}
            >
              {t === "discover"
                ? `Discover${catalog ? ` (${catalog.available.length})` : ""}`
                : `Installed${catalog ? ` (${catalog.installed.length})` : ""}`}
            </button>
          ))}
        </div>
        <div className="plugins-search">
          <Icon name="search" size={15} />
          <input
            className="input"
            placeholder="Search plugins"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search plugins"
          />
        </div>
        {tab === "discover" && (
          <>
            <select
              className="input"
              value={market}
              onChange={(e) => setMarket(e.target.value)}
              aria-label="Marketplace"
            >
              <option value="all">All marketplaces</option>
              {marketNames.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            {categories.length > 0 && (
              <select
                className="input"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                aria-label="Category"
              >
                <option value="all">All categories</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
            <select
              className="input"
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
              aria-label="Sort"
            >
              <option value="popular">Most installed</option>
              <option value="name">Name</option>
            </select>
          </>
        )}
        <label className="plugins-target" title="Where Install puts a plugin">
          <span className="muted small">Install</span>
          <select
            className="input"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            aria-label="Install for"
          >
            <option value="user">for me (all projects)</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                in {p.name} (shared with the repo)
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && (
        <div className="notice bad" onClick={() => setError(null)}>
          {error}
        </div>
      )}
      {note && (
        <div className="notice ok" onClick={() => setNote(null)}>
          {note}
        </div>
      )}

      {!catalog && !loadError && (
        <div className="notice">Loading plugins from Claude Code…</div>
      )}
      {loadError && (
        <Empty
          title="Couldn’t load plugins"
          text={loadError}
          action={
            <button className="btn" onClick={load}>
              Try again
            </button>
          }
        />
      )}

      {catalog && tab === "discover" && (
        <>
          {discover.length === 0 && (
            <Empty
              title="No plugins match"
              text="Try another search, marketplace or category."
            />
          )}
          <div className="grid plugins-grid">
            {discover.slice(0, shown).map((p) => (
              <AvailableCard
                key={p.pluginId}
                p={p}
                installs={installedById.get(p.pluginId) ?? []}
                busy={busy[p.pluginId]}
                where={where}
                onInstall={() =>
                  act(
                    p.pluginId,
                    "Installing…",
                    () => api.pluginInstall(p.pluginId, scope, dir),
                    `Installed ${p.name} ${where}. ${restartHint}`,
                  )
                }
                onUninstall={(i) =>
                  act(
                    p.pluginId,
                    "Removing…",
                    () =>
                      api.pluginUninstall(
                        i.id,
                        scopeOf(i),
                        i.projectPath ?? dir,
                      ),
                    `Removed ${p.name}.`,
                  )
                }
              />
            ))}
          </div>
          {discover.length > shown && (
            <div className="plugins-more">
              <button
                className="btn"
                onClick={() => setShown((n) => n + PAGE * 2)}
              >
                Show more ({discover.length - shown} left)
              </button>
            </div>
          )}
        </>
      )}

      {catalog && tab === "installed" && (
        <>
          {installed.length === 0 && (
            <Empty
              title="No plugins installed"
              text="Find one on the Discover tab."
            />
          )}
          <div className="grid plugins-grid">
            {installed.map((i) => (
              <InstalledCard
                key={`${i.id}:${i.scope}:${i.projectPath ?? ""}`}
                i={i}
                info={availableById.get(i.id)}
                busy={busy[i.id]}
                onToggle={() =>
                  act(
                    i.id,
                    i.enabled ? "Turning off…" : "Turning on…",
                    () =>
                      (i.enabled ? api.pluginDisable : api.pluginEnable)(
                        i.id,
                        scopeOf(i),
                        i.projectPath ?? dir,
                      ),
                    `${nameOf(i)} is ${i.enabled ? "off" : "on"}. ${restartHint}`,
                  )
                }
                onUpdate={() =>
                  act(
                    i.id,
                    "Updating…",
                    () =>
                      api.pluginUpdate(i.id, scopeOf(i), i.projectPath ?? dir),
                    `${nameOf(i)} is up to date. ${restartHint}`,
                  )
                }
                onUninstall={() =>
                  act(
                    i.id,
                    "Removing…",
                    () =>
                      api.pluginUninstall(
                        i.id,
                        scopeOf(i),
                        i.projectPath ?? dir,
                      ),
                    `Removed ${nameOf(i)}.`,
                  )
                }
              />
            ))}
          </div>
        </>
      )}

      {catalog && catalog.marketplaces.length > 0 && (
        <p className="muted small plugins-markets">
          Marketplaces:{" "}
          {catalog.marketplaces
            .map((m) => m.repo ?? m.url ?? m.name)
            .join(" · ")}
        </p>
      )}

      {addingMarket && (
        <AddMarketplace
          onClose={() => setAddingMarket(false)}
          onAdded={(c) => {
            setCatalog(c);
            setAddingMarket(false);
            setNote("Marketplace added. Its plugins are on the Discover tab.");
          }}
        />
      )}
    </div>
  );
}

const scopeOf = (i: InstalledPlugin): PluginScope =>
  i.scope === "project" || i.scope === "local" ? i.scope : "user";
const nameOf = (i: InstalledPlugin): string =>
  i.displayName ?? i.id.split("@")[0];
const fmtCount = (n: number): string =>
  n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n);

function repoUrl(p: AvailablePlugin): string | null {
  if (p.homepage) return p.homepage;
  const s = p.source;
  if (!s) return null;
  if (s.repo) return `https://github.com/${s.repo}`;
  if (s.url?.startsWith("http")) return s.url.replace(/\.git$/, "");
  return null;
}

function AvailableCard(props: {
  p: AvailablePlugin;
  installs: InstalledPlugin[];
  busy?: string;
  where: string;
  onInstall: () => void;
  onUninstall: (i: InstalledPlugin) => void;
}): ReactNode {
  const { p, installs, busy } = props;
  const url = repoUrl(p);
  return (
    <div className="card plugin-card">
      <div className="plugin-card-head">
        <h3 title={p.pluginId}>{p.name}</h3>
        {installs.length > 0 && <span className="pill ok">Installed</span>}
      </div>
      <div className="muted small plugin-meta">
        {p.author && <span>{p.author}</span>}
        <span className="chip">{p.marketplaceName}</span>
        {p.category && <span className="chip">{p.category}</span>}
        {p.version && <span>v{p.version}</span>}
        {p.installCount != null && (
          <span title={`${p.installCount.toLocaleString()} installs`}>
            <Icon name="download" size={12} /> {fmtCount(p.installCount)}
          </span>
        )}
      </div>
      <p className="small plugin-desc">
        {p.description || <span className="muted">No description.</span>}
      </p>
      <div className="plugin-actions">
        {url && (
          <button className="link small" onClick={() => api.openUrl(url)}>
            <Icon name="external" size={12} /> Source
          </button>
        )}
        <span className="spacer" />
        {busy ? (
          <span className="muted small">{busy}</span>
        ) : installs.length > 0 ? (
          <button
            className="btn small-btn danger ghost"
            onClick={() => props.onUninstall(installs[0])}
          >
            Remove
          </button>
        ) : (
          <button
            className="btn small-btn primary"
            onClick={props.onInstall}
            title={`Install ${props.where}`}
          >
            <Icon name="download" size={14} /> Install
          </button>
        )}
      </div>
    </div>
  );
}

function InstalledCard(props: {
  i: InstalledPlugin;
  info?: AvailablePlugin;
  busy?: string;
  onToggle: () => void;
  onUpdate: () => void;
  onUninstall: () => void;
}): ReactNode {
  const { i, info, busy } = props;
  const builtin = i.id.endsWith("@builtin");
  const locked = i.lock === "on" || i.scope === "managed";
  return (
    <div className={`card plugin-card ${i.enabled ? "" : "off"}`}>
      <div className="plugin-card-head">
        <h3 title={i.id}>{nameOf(i)}</h3>
        <span className={`pill ${i.enabled ? "ok" : "warn"}`}>
          {i.enabled ? "On" : "Off"}
        </span>
      </div>
      <div className="muted small plugin-meta">
        <span className="chip">
          {builtin ? "built in" : i.id.split("@")[1]}
        </span>
        <span className="chip">
          {i.scope === "user" ? "all projects" : i.scope}
        </span>
        {i.version && i.version !== "unknown" && <span>v{i.version}</span>}
        {locked && (
          <span title="Your organization manages this plugin">
            <Icon name="lock" size={12} /> managed
          </span>
        )}
      </div>
      <p className="small plugin-desc">
        {i.summary ?? info?.description ?? (
          <span className="muted">No description.</span>
        )}
      </p>
      {i.projectPath && (
        <p className="muted small mono plugin-path">{i.projectPath}</p>
      )}
      <div className="plugin-actions">
        <span className="spacer" />
        {busy ? (
          <span className="muted small">{busy}</span>
        ) : (
          <>
            {!builtin && !locked && (
              <button
                className="btn small-btn danger ghost"
                onClick={props.onUninstall}
              >
                Remove
              </button>
            )}
            {!builtin && !locked && (
              <button
                className="btn small-btn"
                onClick={props.onUpdate}
                title="Update to the latest version"
              >
                <Icon name="sync" size={14} /> Update
              </button>
            )}
            {!locked && (
              <button className="btn small-btn" onClick={props.onToggle}>
                {i.enabled ? "Turn off" : "Turn on"}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function AddMarketplace(props: {
  onClose: () => void;
  onAdded: (c: PluginCatalog) => void;
}): ReactNode {
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      props.onAdded(await api.pluginAddMarketplace(source));
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Add a plugin marketplace"
      onClose={props.onClose}
      footer={
        <>
          <button className="btn" onClick={props.onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            onClick={add}
            disabled={busy || !source.trim()}
          >
            {busy ? "Adding…" : "Add"}
          </button>
        </>
      }
    >
      <Field
        label="Marketplace"
        hint="A GitHub repo (owner/repo), a git or https URL, or a folder on this computer. Only add marketplaces you trust: their plugins run on your computer."
      >
        <input
          className="input"
          autoFocus
          placeholder="owner/repo"
          value={source}
          onChange={(e) => setSource(e.target.value)}
          onKeyDown={(e) =>
            e.key === "Enter" && source.trim() && !busy && void add()
          }
        />
      </Field>
      {error && <div className="notice bad">{error}</div>}
    </Modal>
  );
}
