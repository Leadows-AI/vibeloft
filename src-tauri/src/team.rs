// Two read-mostly views of a project for working as a team:
//
// - Team settings kept in the repository (.vibeloft/project.json): the project
//   type, Figma link, links to other projects and team quick prompts, so a
//   teammate's Vibeloft is set up the moment they clone. Never secrets.
// - What Claude Code may do in the project: its permission mode, allow / ask /
//   deny rules, MCP servers, hooks and extra folders, read from Claude Code's
//   own settings files. Read only: Vibeloft never changes them.
use crate::{
    claude_sessions, store,
    util::{Args, Res},
};
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
};

pub fn handle(ch: &str, a: &Args) -> Option<Res> {
    Some(match ch {
        "team:read" => store::project_path(&a.s(0)).and_then(|d| read_team(&d)),
        "team:write" => store::project_path(&a.s(0)).and_then(|d| write_team(&d, &a.v(1))),
        "trust:access" => store::project_path(&a.s(0)).map(|d| access(&d, &claude_sessions::config_dir(), &user_state_file(), managed_settings().as_deref())),
        _ => return None,
    })
}

const TEAM_FILE: &str = ".vibeloft/project.json";

/// The repository's team settings, or null when it has none.
fn read_team(dir: &Path) -> Res {
    let file = dir.join(TEAM_FILE);
    let Ok(text) = fs::read_to_string(&file) else { return Ok(Value::Null) };
    serde_json::from_str(&text).map_err(|e| format!("{TEAM_FILE} isn't valid JSON ({e}). Fix or delete it, then try again."))
}

fn write_team(dir: &Path, team: &Value) -> Res {
    if !team.is_object() {
        return Err("Nothing to save.".into());
    }
    let file = dir.join(TEAM_FILE);
    fs::create_dir_all(file.parent().unwrap()).map_err(|e| e.to_string())?;
    let text = serde_json::to_string_pretty(team).map_err(|e| e.to_string())? + "\n";
    fs::write(&file, text).map_err(|e| format!("Couldn't save {TEAM_FILE}: {e}"))?;
    Ok(team.clone())
}

/// Claude Code's own state file (user MCP servers and per-project ones): ~/.claude.json,
/// or inside CLAUDE_CONFIG_DIR when that is set.
fn user_state_file() -> PathBuf {
    match std::env::var_os("CLAUDE_CONFIG_DIR") {
        Some(d) => PathBuf::from(d).join(".claude.json"),
        None => dirs::home_dir().unwrap_or_default().join(".claude.json"),
    }
}

/// Organisation-wide settings an administrator may have installed; they override everything else.
fn managed_settings() -> Option<PathBuf> {
    let p = if cfg!(windows) {
        PathBuf::from(r"C:\Program Files\ClaudeCode\managed-settings.json")
    } else if cfg!(target_os = "macos") {
        PathBuf::from("/Library/Application Support/ClaudeCode/managed-settings.json")
    } else {
        PathBuf::from("/etc/claude-code/managed-settings.json")
    };
    p.exists().then_some(p)
}

fn read_json(p: &Path) -> Option<Value> {
    fs::read_to_string(p).ok().and_then(|t| serde_json::from_str(&t).ok())
}

fn strings(v: &Value) -> Vec<String> {
    v.as_array().into_iter().flatten().filter_map(|x| x.as_str().map(str::to_owned)).collect()
}

/// Paths in ~/.claude.json's "projects" are written with forward slashes; compare loosely.
fn same_path(a: &str, b: &Path) -> bool {
    let norm = |s: &str| {
        let s = s.replace('\\', "/").trim_end_matches('/').to_owned();
        if cfg!(windows) {
            s.to_lowercase()
        } else {
            s
        }
    };
    norm(a) == norm(&b.to_string_lossy())
}

/// What Claude Code may do in this project, with the file each part comes from.
/// Later scopes override earlier ones for the permission mode: user < project < local < managed.
fn access(dir: &Path, config: &Path, user_file: &Path, managed: Option<&Path>) -> Value {
    let mut sources = vec![];
    let mut rules = vec![];
    let mut hooks = vec![];
    let mut dirs = vec![];
    let mut mode: Option<(String, &str)> = None;
    let mut bypass_disabled = false;
    // Auto mode's own settings: extra "block or ask" rules for its safety check.
    let mut auto_rules = 0usize;
    let mut auto_scope: Option<&str> = None;

    let files: Vec<(&str, PathBuf)> = vec![
        ("user", config.join("settings.json")),
        ("project", dir.join(".claude").join("settings.json")),
        ("local", dir.join(".claude").join("settings.local.json")),
    ]
    .into_iter()
    .chain(managed.map(|m| ("managed", m.to_path_buf())))
    .collect();

    for (scope, path) in &files {
        let json = read_json(path);
        sources.push(json!({ "scope": scope, "path": path.to_string_lossy(), "exists": path.exists(), "valid": json.is_some() || !path.exists() }));
        let Some(s) = json else { continue };
        let perms = &s["permissions"];
        for kind in ["allow", "ask", "deny"] {
            for rule in strings(&perms[kind]) {
                rules.push(json!({ "kind": kind, "rule": rule, "scope": scope }));
            }
        }
        if let Some(m) = perms["defaultMode"].as_str() {
            mode = Some((m.to_owned(), scope));
        }
        if perms["disableBypassPermissionsMode"].as_str() == Some("disable") {
            bypass_disabled = true;
        }
        for d in strings(&perms["additionalDirectories"]) {
            dirs.push(json!({ "path": d, "scope": scope }));
        }
        if s["autoMode"].is_object() {
            auto_rules += s["autoMode"]["soft_deny"].as_array().map_or(0, Vec::len);
            auto_scope = Some(scope);
        }
        if let Some(h) = s["hooks"].as_object() {
            for (event, list) in h {
                let count: usize = list.as_array().into_iter().flatten().map(|m| m["hooks"].as_array().map_or(1, Vec::len)).sum();
                if count > 0 {
                    hooks.push(json!({ "event": event, "count": count, "scope": scope }));
                }
            }
        }
    }

    // MCP servers: the project's shared .mcp.json, then the user's and this project's own in ~/.claude.json.
    let mut mcp = vec![];
    let kind_of = |v: &Value| v["type"].as_str().map(str::to_owned).unwrap_or_else(|| if v["url"].is_string() { "http".into() } else { "stdio".into() });
    if let Some(j) = read_json(&dir.join(".mcp.json")) {
        for (name, v) in j["mcpServers"].as_object().into_iter().flatten() {
            mcp.push(json!({ "name": name, "kind": kind_of(v), "scope": "project" }));
        }
    }
    if let Some(j) = read_json(user_file) {
        for (name, v) in j["mcpServers"].as_object().into_iter().flatten() {
            mcp.push(json!({ "name": name, "kind": kind_of(v), "scope": "user" }));
        }
        if let Some((_, p)) = j["projects"].as_object().into_iter().flatten().find(|(k, _)| same_path(k, dir)) {
            for (name, v) in p["mcpServers"].as_object().into_iter().flatten() {
                mcp.push(json!({ "name": name, "kind": kind_of(v), "scope": "local" }));
            }
        }
    }

    // Plain-language warnings, most serious first.
    let mut warnings = vec![];
    let mode_name = mode.as_ref().map_or("default", |m| m.0.as_str());
    if mode_name == "bypassPermissions" && !bypass_disabled {
        warnings.push("Claude runs every command and edits every file without asking (bypass permissions mode).".to_owned());
    }
    let allowed = |r: &str| rules.iter().any(|x| x["kind"] == "allow" && x["rule"].as_str() == Some(r));
    if ["Bash", "Bash(*)", "Bash(:*)"].iter().any(|r| allowed(r)) {
        warnings.push("Any shell command is allowed without asking (Bash).".to_owned());
    }
    for (needle, what) in [("rm ", "delete files"), ("git push", "push to the remote"), ("curl", "send web requests with curl")] {
        if rules.iter().any(|x| x["kind"] == "allow" && x["rule"].as_str().is_some_and(|r| r.starts_with("Bash(") && r.contains(needle))) {
            warnings.push(format!("Claude may {what} without asking."));
        }
    }
    if ["Edit", "Write", "Edit(*)", "Write(*)"].iter().any(|r| allowed(r)) && mode_name != "bypassPermissions" {
        warnings.push("File edits are allowed everywhere without asking.".to_owned());
    }

    json!({
        "mode": mode_name,
        "modeScope": mode.as_ref().map(|m| m.1),
        "bypassDisabled": bypass_disabled,
        "sources": sources,
        "rules": rules,
        "hooks": hooks,
        "dirs": dirs,
        "mcp": mcp,
        "warnings": warnings,
        "hasMcpFile": dir.join(".mcp.json").exists(),
        "autoMode": auto_scope.map(|sc| json!({ "scope": sc, "softDeny": auto_rules })),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("vibeloft-team-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn team_file_round_trip() {
        let d = temp("file");
        assert_eq!(read_team(&d).unwrap(), Value::Null);
        let team = json!({ "version": 1, "project": { "kind": "desktop" }, "prompts": [{ "label": "Ship", "text": "Ship it" }] });
        write_team(&d, &team).unwrap();
        assert_eq!(read_team(&d).unwrap(), team);
        fs::write(d.join(TEAM_FILE), "{ nope").unwrap();
        assert!(read_team(&d).unwrap_err().contains("isn't valid JSON"));
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn access_merges_scopes_and_warns() {
        let root = temp("access");
        let (proj, config) = (root.join("app"), root.join("home").join(".claude"));
        fs::create_dir_all(proj.join(".claude")).unwrap();
        fs::create_dir_all(&config).unwrap();
        fs::write(config.join("settings.json"), r#"{"permissions":{"allow":["Read"],"defaultMode":"default"},"autoMode":{"environment":["a"],"soft_deny":["x","y"]}}"#).unwrap();
        fs::write(
            proj.join(".claude").join("settings.json"),
            r#"{"permissions":{"allow":["Bash(npm test:*)","Bash(git push:*)"],"deny":["Read(./.env)"]},"hooks":{"PostToolUse":[{"matcher":"Edit","hooks":[{"type":"command","command":"x"},{"type":"command","command":"y"}]}]}}"#,
        )
        .unwrap();
        fs::write(proj.join(".claude").join("settings.local.json"), r#"{"permissions":{"defaultMode":"acceptEdits","additionalDirectories":["../api"]}}"#).unwrap();
        fs::write(proj.join(".mcp.json"), r#"{"mcpServers":{"db":{"command":"x"},"docs":{"type":"http","url":"https://x"}}}"#).unwrap();
        let p = proj.to_string_lossy().replace('\\', "/");
        fs::write(root.join("home").join(".claude.json"), json!({ "mcpServers": { "figma": { "url": "https://f" } }, "projects": { p: { "mcpServers": { "mine": { "command": "z" } } } } }).to_string()).unwrap();

        let a = access(&proj, &config, &root.join("home").join(".claude.json"), None);
        assert_eq!(a["mode"], "acceptEdits");
        assert_eq!(a["modeScope"], "local");
        assert_eq!(a["rules"].as_array().unwrap().len(), 4);
        assert_eq!(a["hooks"][0]["count"], 2);
        assert_eq!(a["dirs"][0]["path"], "../api");
        assert_eq!(a["autoMode"]["softDeny"], 2);
        assert_eq!(a["autoMode"]["scope"], "user");
        let mcp: Vec<String> = a["mcp"].as_array().unwrap().iter().map(|m| format!("{}:{}:{}", m["name"].as_str().unwrap(), m["kind"].as_str().unwrap(), m["scope"].as_str().unwrap())).collect();
        assert_eq!(mcp, ["db:stdio:project", "docs:http:project", "figma:http:user", "mine:stdio:local"]);
        let w = a["warnings"].as_array().unwrap();
        assert!(w.iter().any(|x| x.as_str().unwrap().contains("push")));
        assert!(!w.iter().any(|x| x.as_str().unwrap().contains("bypass")));

        fs::write(proj.join(".claude").join("settings.local.json"), r#"{"permissions":{"defaultMode":"bypassPermissions","allow":["Bash"]}}"#).unwrap();
        let w = access(&proj, &config, &root.join("home").join(".claude.json"), None)["warnings"].clone();
        assert!(w[0].as_str().unwrap().contains("bypass"));
        assert!(w[1].as_str().unwrap().contains("Any shell command"));
        let _ = fs::remove_dir_all(&root);
    }
}
