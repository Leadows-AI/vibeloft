// The coding agents Vibeloft can start in a terminal (Claude Code, Codex):
// which agent a command runs, which one a project uses, and where each is
// installed. What an agent can do beyond running in a terminal (hooks,
// history, one-shot jobs) lives in its own modules; Claude Code's are
// claude.rs, claude_sessions.rs and hooks.rs.
use crate::util::{Args, Res};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    path::PathBuf,
    sync::{LazyLock, Mutex},
};

pub const CLAUDE: &str = "claude";
pub const CODEX: &str = "codex";
const ALL: &[&str] = &[CLAUDE, CODEX];

pub fn handle(ch: &str, _a: &Args) -> Option<Res> {
    Some(match ch {
        "agents:status" => Ok(status()),
        _ => return None,
    })
}

fn known(name: &str) -> Option<&'static str> {
    ALL.iter().copied().find(|a| *a == name)
}

/// The agent a terminal command starts ("claude --resume x" → claude), if any.
pub fn agent_of(command: &str) -> Option<&'static str> {
    known(command.split_whitespace().next()?)
}

/// The agent a project's terminals start: the project's own choice, else Settings, else Claude Code.
pub fn for_project(db: &Value, project_id: &str) -> &'static str {
    let project = db["projects"].as_array().and_then(|ps| ps.iter().find(|p| p["id"] == project_id));
    project.and_then(|p| p["agent"].as_str()).and_then(known).or_else(|| db["settings"]["agent"].as_str().and_then(known)).unwrap_or(CLAUDE)
}

pub fn name(agent: &str) -> &'static str {
    if agent == CODEX { "Codex" } else { "Claude Code" }
}

static PATHS: LazyLock<Mutex<HashMap<&'static str, Option<PathBuf>>>> = LazyLock::new(Default::default);

/// Look for the agents again (e.g. right after the setup check installed one).
pub fn reset_paths() {
    PATHS.lock().unwrap().clear();
}

/// The installed agent (the same one the Terminal tab runs). On Windows it may
/// be `<name>.cmd` (npm install); Rust's Command runs a .cmd path through cmd.exe.
/// CLAUDE_CODE_PATH / CODEX_PATH point at a different one.
pub fn executable(agent: &'static str) -> Result<PathBuf, String> {
    let mut paths = PATHS.lock().unwrap();
    // Only a found one is kept: one installed after a miss shows up without a restart.
    if paths.get(agent).is_none_or(|p| p.is_none()) {
        paths.insert(agent, find(agent));
    }
    let found = paths[agent].clone();
    found.ok_or_else(|| {
        format!("{} is not installed on this computer. Open Settings → Setup check to install it, then try again.", name(agent))
    })
}

fn find(agent: &str) -> Option<PathBuf> {
    let names: Vec<String> = if cfg!(windows) { vec![format!("{agent}.exe"), format!("{agent}.cmd")] } else { vec![agent.to_owned()] };
    let home = dirs::home_dir().unwrap_or_default();
    let mut dirs = vec![home.join(".local").join("bin")];
    if agent == CLAUDE {
        dirs.push(home.join(".claude").join("local"));
    }
    dirs.extend(std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()));
    dirs.extend([PathBuf::from("/opt/homebrew/bin"), PathBuf::from("/usr/local/bin")]);
    let var = if agent == CLAUDE { "CLAUDE_CODE_PATH" } else { "CODEX_PATH" };
    let over = std::env::var_os(var).map(PathBuf::from).filter(|p| p.exists());
    over.or_else(|| dirs.iter().filter(|d| !d.as_os_str().is_empty()).flat_map(|d| names.iter().map(move |n| d.join(n))).find(|f| f.exists()))
}

/// Codex's own list of models it offers (it refreshes the file itself).
fn codex_models() -> Vec<Value> {
    let home = std::env::var_os("CODEX_HOME").map(PathBuf::from).unwrap_or_else(|| dirs::home_dir().unwrap_or_default().join(".codex"));
    let j: Value = fs::read_to_string(home.join("models_cache.json")).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    models_from(&j)
}

fn models_from(j: &Value) -> Vec<Value> {
    let list = j["models"].as_array().or_else(|| j.as_array()).cloned().unwrap_or_default();
    list.iter()
        .filter(|m| m["visibility"] == "list")
        .filter_map(|m| {
            // The id goes into a shell command: only plain model names.
            let id = m["slug"].as_str().filter(|s| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || "_.-".contains(c)))?;
            Some(json!({ "id": id, "label": m["display_name"].as_str().unwrap_or(id) }))
        })
        .collect()
}

fn status() -> Value {
    Value::Array(
        ALL.iter()
            .map(|a| json!({ "id": a, "installed": executable(a).is_ok(), "models": if *a == CODEX { codex_models() } else { vec![] } }))
            .collect(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn agent_from_command() {
        assert_eq!(agent_of("claude"), Some(CLAUDE));
        assert_eq!(agent_of("claude --resume abc"), Some(CLAUDE));
        assert_eq!(agent_of("codex resume --last"), Some(CODEX));
        assert_eq!(agent_of("claudex"), None);
        assert_eq!(agent_of("npm run dev"), None);
        assert_eq!(agent_of(""), None);
    }
    #[test]
    fn project_choice_then_settings_then_claude() {
        let db = json!({
            "settings": { "agent": "codex" },
            "projects": [{ "id": "a", "agent": "claude" }, { "id": "b", "agent": null }, { "id": "c", "agent": "nope" }]
        });
        assert_eq!(for_project(&db, "a"), CLAUDE);
        assert_eq!(for_project(&db, "b"), CODEX);
        assert_eq!(for_project(&db, "c"), CODEX);
        assert_eq!(for_project(&json!({ "projects": [] }), "x"), CLAUDE);
    }
    #[test]
    fn codex_model_list() {
        let j = json!({ "models": [
            { "slug": "gpt-a", "display_name": "GPT A", "visibility": "list" },
            { "slug": "hidden", "visibility": "hide" },
            { "slug": "gpt-b", "visibility": "list" },
            { "slug": "x; rm -rf /", "visibility": "list" }
        ]});
        assert_eq!(models_from(&j), vec![json!({ "id": "gpt-a", "label": "GPT A" }), json!({ "id": "gpt-b", "label": "gpt-b" })]);
        assert!(models_from(&json!(null)).is_empty());
    }
}
