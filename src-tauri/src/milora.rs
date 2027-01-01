// Milora, a self-hosted project management app, through its MCP endpoint
// (<server>/api/mcp, signed in with a personal token from the person's Milora
// account page).
//
// The server address (and who the token signs in as) are kept in settings; the
// token goes into the OS keychain, never into studio.json or a command line.
// Vibeloft shows a linked project's Milora tasks and health, changes a task's
// status, and picks a task up when you start it. Nothing is synced or stored:
// each view asks the server. (Agents that should use Milora themselves can add
// its MCP server to Claude Code or Codex directly.)
use crate::{
    store,
    util::{self, Args, Res},
};
use serde_json::{json, Value};

const KEYCHAIN_SERVICE: &str = "Vibeloft";
const KEYCHAIN_USER: &str = "milora-token";

pub fn handle(ch: &str, a: &Args) -> Option<Res> {
    Some(match ch {
        "milora:status" => Ok(status()),
        "milora:connect" => connect(&a.s(0), &a.s(1)),
        "milora:disconnect" => disconnect(),
        "milora:projects" => projects(),
        "milora:project" => call("get_project", json!({ "project_id": a.s(0) })).map(trim_project),
        "milora:task" => call("get_task", json!({ "task_id": a.s(0) })),
        "milora:setStatus" => call("set_task_status", json!({ "task_id": a.s(0), "status_id": a.s(1) })),
        "milora:pickUp" => call("pick_up_task", json!({ "task_id": a.s(0) })),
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
    let user = signed_in_as(&init);
    let db = store::mutate(|db| {
        db["settings"]["miloraUrl"] = json!(server);
        db["settings"]["miloraUser"] = json!(user);
    });
    Ok(json!({ "db": db, "user": user, "projects": projects.as_array().map_or(0, Vec::len) }))
}

fn disconnect() -> Res {
    match keychain()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => {}
        Err(e) => return Err(format!("Couldn't remove the token from the system keychain: {e}")),
    }
    Ok(store::mutate(|db| {
        if let Some(s) = db["settings"].as_object_mut() {
            s.remove("miloraUrl");
            s.remove("miloraUser");
        }
    }))
}

/// Call a tool as the connected person.
fn call(name: &str, args: Value) -> Res {
    let (server, token) = connection().ok_or("Milora isn't connected. Connect it in Settings › Setup › Milora.")?;
    tool(&endpoint(&server)?, &token, name, args)
}

/// The Milora projects the person is on, with their health: for Edit project and the dashboard.
fn projects() -> Res {
    let list = call("list_projects", json!({}))?;
    Ok(json!(list
        .as_array()
        .into_iter()
        .flatten()
        .map(|p| json!({ "id": p["id"], "name": p["name"], "customer": p["customer"], "href": p["href"], "health": p["health"], "why": p["why"], "openTasks": p["openTasks"], "targetDate": p["targetDate"] }))
        .collect::<Vec<_>>()))
}

/// What the Overview shows of a project: its health, statuses and tasks (people,
/// externals and incidents left out).
fn trim_project(p: Value) -> Value {
    let keys = ["id", "name", "key", "health", "why", "targetDate", "href", "statuses", "tasks"];
    json!(keys.iter().map(|k| (k.to_string(), p[*k].clone())).collect::<serde_json::Map<_, _>>())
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
    fn project_keeps_what_the_overview_shows() {
        let p = trim_project(json!({ "id": "p", "name": "N", "health": "risk", "tasks": [{ "ref": "A-1" }], "people": [{ "name": "x" }], "externals": [] }));
        assert_eq!(p["tasks"][0]["ref"], "A-1");
        assert_eq!(p["health"], "risk");
        assert!(p.get("people").is_none());
    }
}
