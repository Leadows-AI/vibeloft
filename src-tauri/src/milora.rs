// Milora, a self-hosted project management app, through its MCP endpoint
// (<server>/api/mcp, signed in with a personal token from the person's Milora
// account page).
//
// The server address is kept in settings (settings.miloraUrl). The token goes
// into the OS keychain, never into studio.json, a config file or a command line.
// Vibeloft doesn't sync anything: the coding agents it starts get Milora as an
// MCP server (Claude Code with --mcp-config, Codex with -c) that reads the token
// from MILORA_TOKEN, which only the terminals that start an agent have. Vibeloft itself
// calls the server only to test the connection and to list projects for
// Edit project.
use crate::{
    agents::{CLAUDE, CODEX},
    store,
    util::{self, Args, Res},
};
use serde_json::{json, Value};
use std::{fs, path::PathBuf};

const KEYCHAIN_SERVICE: &str = "Vibeloft";
const KEYCHAIN_USER: &str = "milora-token";
const ENV_VAR: &str = "MILORA_TOKEN";

pub fn handle(ch: &str, a: &Args) -> Option<Res> {
    Some(match ch {
        "milora:status" => Ok(status()),
        "milora:connect" => connect(&a.s(0), &a.s(1)),
        "milora:disconnect" => disconnect(),
        "milora:projects" => projects(),
        _ => return None,
    })
}

fn keychain() -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_USER).map_err(|e| format!("Couldn't open the system keychain: {e}"))
}

fn saved_token() -> Option<String> {
    keychain().ok()?.get_password().ok().filter(|t| !t.is_empty())
}

fn saved_url() -> Option<String> {
    store::load()["settings"]["miloraUrl"].as_str().filter(|u| !u.is_empty()).map(str::to_owned)
}

/// The server and token when Milora is connected on this computer.
fn connection() -> Option<(String, String)> {
    Some((saved_url()?, saved_token()?))
}

/// The MCP endpoint for what the person typed: "https://pm.example.com", with or
/// without "/api/mcp". Only https (http for this computer, for a local Milora),
/// and only characters that are safe in a curl config, a shell command and TOML.
fn endpoint(input: &str) -> Result<String, String> {
    let url = input.trim().trim_end_matches('/');
    let url = url.strip_suffix("/api/mcp").unwrap_or(url);
    let local = ["http://localhost", "http://127.0.0.1"].iter().any(|p| url.starts_with(p));
    let rest = url.strip_prefix("https://").or_else(|| local.then(|| &url[7..])).ok_or("Enter the address of your Milora, starting with https://")?;
    if rest.is_empty() || !rest.chars().all(|c| c.is_ascii_alphanumeric() || ".-_:/".contains(c)) {
        return Err("That doesn't look like a web address. Enter it like https://pm.example.com".into());
    }
    Ok(format!("{url}/api/mcp"))
}

/// A value inside double quotes in a curl config file.
fn curl_quoted(s: &str) -> String {
    format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\""))
}

/// One JSON-RPC call. The token and body reach curl on stdin (as a config
/// file), so the token never appears in a process list.
// ponytail: the curl that ships with Windows 10+ and macOS, like fonts.rs; use ureq if it ever falls short.
fn rpc(url: &str, token: &str, method: &str, params: Value) -> Res {
    let body = json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params }).to_string();
    let config = [
        format!("url = {}", curl_quoted(url)),
        format!("header = {}", curl_quoted(&format!("Authorization: Bearer {token}"))),
        "header = \"Content-Type: application/json\"".into(),
        "header = \"Accept: application/json, text/event-stream\"".into(),
        format!("data-binary = {}", curl_quoted(&body)),
    ]
    .join("\n");
    let out = util::run("curl", &["-sS", "--max-time", "20", "-w", "\n%{http_code}", "-K", "-"], None, Some(&config))
        .map_err(|e| format!("Couldn't reach Milora at {url}: {e}"))?;
    read_reply(&out)
}

/// What the server answered (curl's output: the body, then the HTTP status on its own line).
fn read_reply(out: &str) -> Res {
    let (body, code) = out.rsplit_once('\n').unwrap_or(("", out));
    let json: Option<Value> = serde_json::from_str(body).ok();
    let rpc_error = json.as_ref().and_then(|j| j["error"]["message"].as_str()).map(str::to_owned);
    match code.trim() {
        "401" => return Err("Milora didn't accept the token. It may have been revoked, or an admin may have taken away your MCP permission: make a new token on your Milora account page.".into()),
        "200" => {}
        c => return Err(rpc_error.unwrap_or_else(|| format!("Milora answered with HTTP {c}. Check the address."))),
    }
    let Some(json) = json else {
        return Err("That address didn't answer like Milora. Check it; if Milora is behind Cloudflare Access, /api/mcp needs a bypass.".into());
    };
    if let Some(e) = rpc_error {
        return Err(e);
    }
    Ok(json["result"].clone())
}

/// Call a Milora tool and return its JSON answer.
fn tool(url: &str, token: &str, name: &str, args: Value) -> Res {
    let result = rpc(url, token, "tools/call", json!({ "name": name, "arguments": args }))?;
    let text = result["content"][0]["text"].as_str().unwrap_or_default();
    if result["isError"].as_bool() == Some(true) {
        return Err(if text.is_empty() { "Milora refused that.".into() } else { text.to_owned() });
    }
    Ok(serde_json::from_str(text).unwrap_or_else(|_| json!(text)))
}

/// The person the token signs in as, from the server's greeting ("You act as Ana Diaz, with their access…").
fn signed_in_as(init: &Value) -> Option<String> {
    let text = init["instructions"].as_str()?;
    let name = text.split("You act as ").nth(1)?.split(", with").next()?.trim();
    (!name.is_empty()).then(|| name.to_owned())
}

fn status() -> Value {
    json!({ "url": saved_url(), "connected": connection().is_some() })
}

/// Test the address and token, then keep them. Returns the database (with the
/// address in settings), who it signed in as and how many projects they're on.
fn connect(input: &str, token: &str) -> Res {
    let url = endpoint(input)?;
    let token = token.trim();
    if !token.starts_with("milora_") {
        return Err("That isn't a Milora token. Make one on your Milora account page: it starts with milora_".into());
    }
    let init = rpc(&url, token, "initialize", json!({ "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "vibeloft", "version": env!("CARGO_PKG_VERSION") } }))?;
    let projects = tool(&url, token, "list_projects", json!({}))?;
    keychain()?.set_password(token).map_err(|e| format!("Couldn't save the token in the system keychain: {e}"))?;
    let server = url.trim_end_matches("/api/mcp").to_owned();
    let db = store::mutate(|db| db["settings"]["miloraUrl"] = json!(server));
    Ok(json!({ "db": db, "user": signed_in_as(&init), "projects": projects.as_array().map_or(0, Vec::len) }))
}

fn disconnect() -> Res {
    match keychain()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => {}
        Err(e) => return Err(format!("Couldn't remove the token from the system keychain: {e}")),
    }
    let _ = fs::remove_file(mcp_config_path());
    Ok(store::mutate(|db| {
        if let Some(s) = db["settings"].as_object_mut() {
            s.remove("miloraUrl");
        }
    }))
}

/// The Milora projects the person is on, for Edit project: id, name, customer.
fn projects() -> Res {
    let (server, token) = connection().ok_or("Milora isn't connected. Connect it in Settings › Setup › Milora.")?;
    let list = tool(&endpoint(&server)?, &token, "list_projects", json!({}))?;
    Ok(json!(list
        .as_array()
        .into_iter()
        .flatten()
        .map(|p| json!({ "id": p["id"], "name": p["name"], "customer": p["customer"], "href": p["href"] }))
        .collect::<Vec<_>>()))
}

/// MILORA_TOKEN for a terminal that starts an agent, so the agent can reach Milora.
pub fn terminal_env() -> Vec<(String, String)> {
    connection().map(|(_, t)| vec![(ENV_VAR.to_owned(), t)]).unwrap_or_default()
}

fn mcp_config_path() -> PathBuf {
    store::user_data_dir().join("milora-mcp.json")
}

/// Claude Code's MCP config for Milora. It names the variable, never the token:
/// Claude Code fills in ${MILORA_TOKEN} from the terminal's environment.
fn mcp_config(url: &str) -> Value {
    json!({ "mcpServers": { "milora": { "type": "http", "url": url, "headers": { "Authorization": format!("Bearer ${{{ENV_VAR}}}") } } } })
}

/// Options that give an agent Vibeloft starts the Milora MCP server, when Milora
/// is connected. Each ends before another option, as Claude Code's --mcp-config
/// takes every word after it that isn't one.
pub fn agent_options(agent: Option<&str>, quote: fn(&str) -> String) -> Option<String> {
    let (server, _) = connection()?;
    let url = endpoint(&server).ok()?;
    match agent? {
        CLAUDE => {
            let path = mcp_config_path();
            fs::write(&path, mcp_config(&url).to_string()).ok()?;
            Some(format!("--mcp-config {}", quote(&path.to_string_lossy())))
        }
        // Codex reads a -c value as TOML, or as plain text when it isn't (a URL isn't), so no quotes to survive the shell.
        CODEX => Some(format!("-c mcp_servers.milora.url={url} -c mcp_servers.milora.bearer_token_env_var={ENV_VAR}")),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn endpoints_are_checked() {
        assert_eq!(endpoint(" https://pm.example.com/ ").unwrap(), "https://pm.example.com/api/mcp");
        assert_eq!(endpoint("https://pm.example.com/api/mcp").unwrap(), "https://pm.example.com/api/mcp");
        assert_eq!(endpoint("http://localhost:3000").unwrap(), "http://localhost:3000/api/mcp");
        assert!(endpoint("http://pm.example.com").is_err());
        assert!(endpoint("pm.example.com").is_err());
        assert!(endpoint("https://").is_err());
        assert!(endpoint("https://x.com\"; rm -rf /").is_err());
        assert!(endpoint("https://x.com/a b").is_err());
    }

    #[test]
    fn curl_values_are_escaped() {
        assert_eq!(curl_quoted(r#"{"a":"b\n"}"#), r#""{\"a\":\"b\\n\"}""#);
    }

    #[test]
    fn replies_are_read() {
        assert_eq!(read_reply("{\"jsonrpc\":\"2.0\",\"id\":1,\"result\":{\"x\":1}}\n200").unwrap(), json!({ "x": 1 }));
        assert!(read_reply("{\"error\":{\"message\":\"Send a Milora token\"}}\n401").unwrap_err().contains("didn't accept the token"));
        assert_eq!(read_reply("{\"error\":{\"message\":\"Requests from other websites are not allowed\"}}\n403").unwrap_err(), "Requests from other websites are not allowed");
        assert!(read_reply("<!DOCTYPE html><html>\n200").unwrap_err().contains("didn't answer like Milora"));
        assert_eq!(read_reply("{\"error\":{\"message\":\"Method not found\"}}\n200").unwrap_err(), "Method not found");
        assert!(read_reply("\n502").unwrap_err().contains("HTTP 502"));
    }

    #[test]
    fn greeting_names_the_person() {
        assert_eq!(signed_in_as(&json!({ "instructions": "Milora Projects: tasks. You act as Ana Diaz, with their access, and changes are recorded." })).as_deref(), Some("Ana Diaz"));
        assert_eq!(signed_in_as(&json!({})), None);
    }

    #[test]
    fn claude_config_names_the_variable_not_the_token() {
        let c = mcp_config("https://pm.example.com/api/mcp");
        assert_eq!(c["mcpServers"]["milora"]["headers"]["Authorization"], "Bearer ${MILORA_TOKEN}");
        assert_eq!(c["mcpServers"]["milora"]["type"], "http");
    }
}
