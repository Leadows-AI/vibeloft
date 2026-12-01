// Claude Code plugins: browse every plugin the configured marketplaces offer,
// and install, remove, enable or update them. Everything goes through the
// installed Claude Code's own `claude plugin …` commands, so Vibeloft and the
// terminal always agree on what is installed.
use crate::{
    claude::claude_executable,
    util::{self, Args, Res},
};
use serde_json::{json, Map, Value};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Stdio,
};

pub fn handle(ch: &str, a: &Args) -> Option<Res> {
    Some(match ch {
        "plugins:list" => list(),
        "plugins:install" => install(&a.s(0), &a.s(1), a.opt_s(2)).and_then(|_| list()),
        "plugins:uninstall" => change("uninstall", &a.s(0), &a.s(1), a.opt_s(2)).and_then(|_| list()),
        "plugins:enable" => change("enable", &a.s(0), &a.s(1), a.opt_s(2)).and_then(|_| list()),
        "plugins:disable" => change("disable", &a.s(0), &a.s(1), a.opt_s(2)).and_then(|_| list()),
        "plugins:update" => change("update", &a.s(0), &a.s(1), a.opt_s(2)).and_then(|_| list()),
        "plugins:refresh" => cli(&["plugin", "marketplace", "update"], None).and_then(|_| list()),
        "plugins:addMarketplace" => add_marketplace(&a.s(0)).and_then(|_| list()),
        _ => return None,
    })
}

/// Run `claude <args>` and return its stdout. On failure, the most useful
/// message: a JSON result's error, else stderr, else stdout.
fn cli(args: &[&str], cwd: Option<&Path>) -> Result<String, String> {
    let exe = claude_executable()?;
    let mut c = util::command(&exe);
    c.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    c.current_dir(cwd.map_or_else(std::env::temp_dir, Path::to_path_buf));
    let out = c.output().map_err(|e| format!("Couldn't run Claude Code: {e}"))?;
    let stdout = String::from_utf8_lossy(&out.stdout).into_owned();
    if out.status.success() {
        return Ok(stdout);
    }
    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_owned();
    let from_json = stdout.lines().rev().find_map(|l| serde_json::from_str::<Value>(l).ok()).and_then(|j| {
        ["error", "message", "reason"].iter().find_map(|k| match &j[*k] {
            Value::String(s) => Some(s.clone()),
            Value::Object(o) => o.get("message").and_then(Value::as_str).map(str::to_owned),
            _ => None,
        })
    });
    let why = from_json.or(Some(stderr).filter(|s| !s.is_empty())).unwrap_or_else(|| stdout.trim().to_owned());
    let why = why.trim_start_matches(['✘', '✗', ' ']).to_owned();
    Err(if why.is_empty() { format!("Claude Code exited with {}", out.status) } else { why.chars().take(600).collect() })
}

/// Scope must be one Claude Code knows; project and local scopes act on a project folder.
fn scope_and_dir(scope: &str, dir: Option<String>) -> Result<(&'static str, Option<PathBuf>), String> {
    let scope = match scope {
        "project" => "project",
        "local" => "local",
        _ => "user",
    };
    if scope == "user" {
        return Ok((scope, None));
    }
    let dir = dir.map(PathBuf::from).filter(|d| d.is_dir()).ok_or("Pick a project with a local folder to install into.")?;
    Ok((scope, Some(dir)))
}

fn install(id: &str, scope: &str, dir: Option<String>) -> Result<(), String> {
    if id.is_empty() {
        return Err("No plugin given.".into());
    }
    let (scope, dir) = scope_and_dir(scope, dir)?;
    cli(&["plugin", "install", id, "--scope", scope, "--json"], dir.as_deref()).map_err(|e| {
        // Plugins installed by running a marketplace-declared command must be confirmed
        // by a person who has seen that command: send them to the terminal for those.
        if e.to_lowercase().contains("command") && (e.contains("-y") || e.to_lowercase().contains("confirm")) {
            format!("This plugin installs by running a command, which needs your confirmation. Run `claude plugin install {id}` in a terminal to review it. ({e})")
        } else {
            e
        }
    })?;
    Ok(())
}

fn change(verb: &str, id: &str, scope: &str, dir: Option<String>) -> Result<(), String> {
    if id.is_empty() {
        return Err("No plugin given.".into());
    }
    let (scope, dir) = scope_and_dir(scope, dir)?;
    cli(&["plugin", verb, id, "--scope", scope], dir.as_deref()).map(|_| ())
}

fn add_marketplace(source: &str) -> Result<(), String> {
    let source = source.trim();
    if source.is_empty() {
        return Err("Enter a marketplace: owner/repo, a git URL or a folder.".into());
    }
    cli(&["plugin", "marketplace", "add", source], None).map(|_| ())
}

/// Installed and available plugins, with each marketplace's extra details
/// (category, author, homepage) read from its local catalog when it has one.
fn list() -> Res {
    let raw = cli(&["plugin", "list", "--available", "--json"], None)?;
    let mut j: Value = serde_json::from_str(raw.trim()).map_err(|e| format!("Couldn't read Claude Code's plugin list: {e}"))?;
    let markets: Value = cli(&["plugin", "marketplace", "list", "--json"], None)
        .ok()
        .and_then(|s| serde_json::from_str(s.trim()).ok())
        .unwrap_or(json!([]));

    let mut extra: Map<String, Value> = Map::new();
    for m in markets.as_array().into_iter().flatten() {
        let (Some(name), Some(loc)) = (m["name"].as_str(), m["installLocation"].as_str()) else { continue };
        let file = Path::new(loc).join(".claude-plugin").join("marketplace.json");
        let Some(cat) = fs::read_to_string(file).ok().and_then(|s| serde_json::from_str::<Value>(&s).ok()) else { continue };
        for p in cat["plugins"].as_array().into_iter().flatten() {
            if let Some(pn) = p["name"].as_str() {
                extra.insert(
                    format!("{pn}@{name}"),
                    json!({ "description": p["description"], "category": p["category"], "author": p["author"]["name"], "homepage": p["homepage"], "keywords": p["keywords"] }),
                );
            }
        }
    }
    // Claude Code leaves installed plugins out of the available list. Put them back,
    // so Discover finds them too (shown as installed).
    let listed: std::collections::HashSet<String> =
        j["available"].as_array().into_iter().flatten().filter_map(|p| p["pluginId"].as_str().map(str::to_owned)).collect();
    let mut missing = vec![];
    for i in j["installed"].as_array().into_iter().flatten() {
        let Some(id) = i["id"].as_str() else { continue };
        let Some((name, market)) = id.rsplit_once('@') else { continue };
        if market == "builtin" || listed.contains(id) || missing.iter().any(|m: &Value| m["pluginId"] == id) {
            continue;
        }
        let manifest = i["installPath"]
            .as_str()
            .and_then(|p| fs::read_to_string(Path::new(p).join(".claude-plugin").join("plugin.json")).ok())
            .and_then(|s| serde_json::from_str::<Value>(&s).ok())
            .unwrap_or(Value::Null);
        let author = match &manifest["author"] {
            Value::String(s) => json!(s),
            a => a["name"].clone(),
        };
        missing.push(json!({
            "pluginId": id,
            "name": name,
            "marketplaceName": market,
            "description": manifest["description"],
            "version": i["version"].as_str().filter(|v| *v != "unknown"),
            "author": author,
            "homepage": manifest["homepage"].as_str().or(manifest["repository"].as_str()),
            "keywords": manifest["keywords"],
        }));
    }
    if let Some(a) = j["available"].as_array_mut() {
        a.extend(missing);
    }
    for p in j["available"].as_array_mut().into_iter().flatten() {
        let Some(e) = p["pluginId"].as_str().and_then(|id| extra.get(id)).cloned() else { continue };
        for (k, v) in e.as_object().unwrap() {
            if !v.is_null() && p[k].is_null() {
                p[k] = v.clone();
            }
        }
    }
    j["marketplaces"] = markets;
    Ok(j)
}
