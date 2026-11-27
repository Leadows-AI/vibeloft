// Several GitHub accounts. The GitHub CLI keeps every account you sign in with
// (gh 2.40+) and one of them is active. A project can name its own account;
// that project's gh and git calls (sync, team, clone, push, pull, fetch, and
// its terminals) then run with that account's token, which gh hands out with
// `gh auth token --user`. Vibeloft still never writes a token to disk.
use crate::{
    setup,
    store,
    util::{Args, Res},
};
use regex::Regex;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    sync::{LazyLock, Mutex},
    time::Duration,
};

const HOST: &str = "github.com";

pub fn handle(ch: &str, a: &Args) -> Option<Res> {
    Some(match ch {
        "gh:accounts" => Ok(Value::Array(accounts())),
        "gh:switchAccount" => switch(&a.s(0)).map(|_| Value::Array(accounts())),
        "gh:logoutAccount" => logout(&a.s(0)).map(|_| Value::Array(accounts())),
        _ => return None,
    })
}

static TOKENS: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);

/// Every account the GitHub CLI is signed in to on github.com: [{ login, active, ok }].
pub fn accounts() -> Vec<Value> {
    // Accounts may have been added, removed or re-authorised outside the app.
    *TOKENS.lock().unwrap() = None;
    let out = setup::exec("gh", &["auth", "status", "--hostname", HOST], Duration::from_secs(20));
    parse_accounts(&out.out())
}

static LOGGED_IN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)(Logged in to|Failed to log in to) github\.com (?:account|as) (\S+)").unwrap());
static ACTIVE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)Active account:\s*(true|false)").unwrap());

/// `gh auth status` text -> accounts. gh before 2.40 has one account and no "Active account" line.
fn parse_accounts(text: &str) -> Vec<Value> {
    let mut list: Vec<Value> = vec![];
    for line in text.lines() {
        if let Some(c) = LOGGED_IN.captures(line) {
            let ok = c[1].to_lowercase().starts_with("logged");
            list.push(json!({ "login": c[2].to_string(), "active": false, "ok": ok }));
        } else if let (Some(c), Some(last)) = (ACTIVE.captures(line), list.last_mut()) {
            last["active"] = json!(c[1].eq_ignore_ascii_case("true"));
        }
    }
    // Only the first account defaults to active; with "Active account" lines, they decide.
    if text.to_lowercase().contains("active account:") {
        return list;
    }
    list.iter_mut().enumerate().for_each(|(i, a)| a["active"] = json!(i == 0));
    list
}

fn check_login(login: &str) -> Result<(), String> {
    if crate::github::valid_login(login) { Ok(()) } else { Err("That isn't a valid GitHub username.".into()) }
}

fn gh_err(e: String) -> String {
    if e.contains("unknown flag") || e.contains("unknown command") {
        "Update the GitHub CLI (gh 2.40 or newer) to use several GitHub accounts.".into()
    } else {
        e
    }
}

/// Make this account gh's active one (the default for projects that don't name one).
fn switch(login: &str) -> Result<(), String> {
    check_login(login)?;
    crate::util::run("gh", &["auth", "switch", "--hostname", HOST, "--user", login], None, None).map(|_| ()).map_err(gh_err)
}

fn logout(login: &str) -> Result<(), String> {
    check_login(login)?;
    crate::util::run("gh", &["auth", "logout", "--hostname", HOST, "--user", login], None, None).map(|_| ()).map_err(gh_err)
}

/// The account's token, from the GitHub CLI's own store.
fn token(login: &str) -> Result<String, String> {
    if let Some(t) = TOKENS.lock().unwrap().as_ref().and_then(|m| m.get(login)) {
        return Ok(t.clone());
    }
    let t = crate::util::run("gh", &["auth", "token", "--hostname", HOST, "--user", login], None, None)
        .map(|t| t.trim().to_string())
        .map_err(|e| {
            let e = gh_err(e);
            if e.contains("gh 2.40") { e } else { format!("The GitHub account {login} isn't signed in. Add it under Settings › Setup › GitHub. ({e})") }
        })?;
    if t.is_empty() {
        return Err(format!("The GitHub CLI has no token for {login}."));
    }
    TOKENS.lock().unwrap().get_or_insert_with(HashMap::new).insert(login.to_string(), t.clone());
    Ok(t)
}

/// Environment that makes gh and git act as `login` (None or "": gh's active account, no changes).
/// git gets gh as its only credential helper for github.com, and SSH remotes on
/// github.com go over HTTPS, since an SSH key belongs to one account, not to the project.
pub fn env_for(login: Option<&str>) -> Result<Vec<(String, String)>, String> {
    let Some(login) = login.map(|l| l.trim().trim_start_matches('@')).filter(|l| !l.is_empty()) else { return Ok(vec![]) };
    check_login(login)?;
    let config = [
        ("credential.https://github.com.helper", ""),
        ("credential.https://github.com.helper", "!gh auth git-credential"),
        ("url.https://github.com/.insteadOf", "git@github.com:"),
        ("url.https://github.com/.insteadOf", "ssh://git@github.com/"),
    ];
    let mut env = vec![("GH_TOKEN".to_string(), token(login)?), ("GIT_CONFIG_COUNT".to_string(), config.len().to_string())];
    for (i, (k, v)) in config.iter().enumerate() {
        env.push((format!("GIT_CONFIG_KEY_{i}"), k.to_string()));
        env.push((format!("GIT_CONFIG_VALUE_{i}"), v.to_string()));
    }
    Ok(env)
}

/// The GitHub account a project uses (None: gh's active account).
pub fn project_account(project_id: &str) -> Option<String> {
    store::load()["projects"]
        .as_array()?
        .iter()
        .find(|p| p["id"] == project_id)?["githubAccount"]
        .as_str()
        .filter(|a| !a.is_empty())
        .map(str::to_string)
}

pub fn project_env(project_id: &str) -> Result<Vec<(String, String)>, String> {
    env_for(project_account(project_id).as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_several_accounts() {
        let text = "github.com\n  ✓ Logged in to github.com account ana (keyring)\n  - Active account: false\n  - Git operations protocol: https\n\n  ✓ Logged in to github.com account zoe-co (keyring)\n  - Active account: true\n  X Failed to log in to github.com account old (keyring)\n  - Active account: false\n";
        assert_eq!(
            parse_accounts(text),
            [json!({ "login": "ana", "active": false, "ok": true }), json!({ "login": "zoe-co", "active": true, "ok": true }), json!({ "login": "old", "active": false, "ok": false })]
        );
    }

    #[test]
    fn reads_old_gh_output() {
        let text = "github.com\n  ✓ Logged in to github.com as ana (oauth_token)\n  ✓ Git operations for github.com configured to use https protocol.\n";
        assert_eq!(parse_accounts(text), [json!({ "login": "ana", "active": true, "ok": true })]);
        assert!(parse_accounts("You are not logged into any GitHub hosts. To log in, run: gh auth login").is_empty());
    }

    #[test]
    fn no_account_means_no_changes() {
        assert!(env_for(None).unwrap().is_empty());
        assert!(env_for(Some("  ")).unwrap().is_empty());
        assert!(env_for(Some("a/b")).is_err());
    }
}
