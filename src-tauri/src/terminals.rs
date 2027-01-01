// Real terminals (ConPTY on Windows, a
// pseudo-terminal on macOS) in each project's folder. They keep running while
// you switch views; the UI re-attaches using the recent output kept here.
use crate::{
    agents::{self, CLAUDE, CODEX},
    checkpoints, hooks, store,
    util::{self, Args, Res},
};
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use regex::Regex;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    io::{Read, Write},
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        LazyLock, Mutex,
    },
    thread,
    time::Duration,
};

pub fn handle(ch: &str, a: &Args) -> Option<Res> {
    Some(match ch {
        "term:create" => create(&a.s(0), a.v(1)),
        "term:agentTask" => start_agent_task(&a.s(0), a.v(1)),
        "term:scripts" => Ok(project_scripts(&a.s(0))),
        "term:list" => Ok(list(&a.s(0))),
        "term:backlog" => Ok(json!(backlog(&a.s(0)))),
        "term:write" => Ok(write(&a.s(0), &a.s(1))),
        "term:resize" => Ok(resize(&a.s(0), a.n(1) as u16, a.n(2) as u16)),
        "term:rename" => Ok(rename(&a.s(0), &a.s(1))),
        "term:setSession" => Ok(set_session(&a.s(0), &a.s(1), &a.s(2))),
        "term:kill" => Ok(kill(&a.s(0))),
        "term:agentRunning" => Ok(json!(agent_running(&a.s(0)))),
        "term:closeProject" => Ok(close_project(&a.s(0))),
        "claude:forgetOpen" => Ok(forget_open(&a.s(0))),
        _ => return None,
    })
}

const MAX_BACKLOG: usize = 400_000; // bytes of recent output kept for re-attaching

struct Term {
    info: Value,
    writer: Box<dyn Write + Send>,
    /// None once the program ended (closing it lets the reader finish on Windows).
    master: Option<Box<dyn MasterPty + Send>>,
    killer: Box<dyn ChildKiller + Send + Sync>,
    backlog: String,
    /// The shell's process id: while it is the foreground process, no agent is running.
    shell_pid: Option<u32>,
}

static TERMS: LazyLock<Mutex<HashMap<String, Term>>> = LazyLock::new(Default::default);

fn shell() -> CommandBuilder {
    if cfg!(windows) {
        let mut c = CommandBuilder::new("powershell.exe");
        c.arg("-NoLogo");
        c
    } else {
        // A login shell picks up the user's PATH (Homebrew, nvm, the claude CLI…).
        let mut c = CommandBuilder::new(std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into()));
        c.arg("-l");
        c
    }
}

/// A Claude Code conversation (or terminal) id as Claude Code writes them.
pub fn is_session_id(s: &str) -> bool {
    (8..=80).contains(&s.len()) && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// Single quotes for the terminal's shell (PowerShell on Windows, sh elsewhere).
fn quote(s: &str) -> String {
    if cfg!(windows) {
        format!("'{}'", s.replace('\'', "''"))
    } else {
        format!("'{}'", s.replace('\'', "'\\''"))
    }
}

/// Run the Codex Settings found (CODEX_PATH, ~/.local/bin…), not whichever one the shell's
/// PATH happens to hold. Not found: the bare name, so the shell explains. (Claude Code keeps
/// the shell's PATH, as before.)
fn with_executable(cmd: &str) -> String {
    match agents::agent_of(cmd).filter(|a| *a == CODEX).map(agents::executable) {
        Some(Ok(exe)) => run_at(&exe.to_string_lossy(), &cmd[cmd.find(' ').unwrap_or(cmd.len())..]),
        _ => cmd.into(),
    }
}

fn run_at(exe: &str, args: &str) -> String {
    // PowerShell runs a quoted path only with the call operator.
    format!("{}{}{args}", if cfg!(windows) { "& " } else { "" }, quote(exe))
}

/// An agent started from Vibeloft uses the model chosen in Settings (Claude
/// Code: Claude model; Codex: Codex model), unless the command names one.
fn with_model(cmd: &str, settings: &Value) -> String {
    let (flag, model) = match agents::agent_of(cmd) {
        Some(CLAUDE) => ("--model", settings["model"].as_str().unwrap_or_default()),
        Some(CODEX) => ("-m", settings["codexModel"].as_str().unwrap_or_default()),
        _ => return cmd.into(),
    };
    let safe = !model.is_empty() && model.chars().all(|c| c.is_ascii_alphanumeric() || "_.[]-".contains(c));
    if cmd.contains(" --model") || cmd.contains(" -m ") || !safe {
        return cmd.into();
    }
    with_options(cmd, &format!("{flag} {model}"))
}

/// Add options to an agent's command: after the program, or after Codex's
/// "resume" (its options come after the subcommand).
fn with_options(cmd: &str, opts: &str) -> String {
    let at = cmd.find(' ').unwrap_or(cmd.len());
    let at = if cmd[at..].starts_with(" resume") { at + " resume".len() } else { at };
    format!("{} {opts}{}", &cmd[..at], &cmd[at..])
}

/// `with_options` for options that may end in a list (Claude Code's --mcp-config
/// takes every word after it up to the next option): those go in only where
/// another option follows, so a prompt or subcommand is never taken as part of it.
fn with_agent_options(cmd: &str, agent: Option<&str>, opts: &str) -> String {
    let next_is_option = cmd[cmd.find(' ').unwrap_or(cmd.len())..].starts_with(" -");
    if agent == Some(CLAUDE) && !next_is_option {
        return cmd.into();
    }
    with_options(cmd, opts)
}

/// Decode what's complete; keep a character split across two reads for the next one.
fn take_utf8(pending: &mut Vec<u8>) -> String {
    match std::str::from_utf8(pending) {
        Ok(s) => {
            let s = s.to_owned();
            pending.clear();
            s
        }
        Err(e) if e.error_len().is_none() => {
            let s = String::from_utf8_lossy(&pending[..e.valid_up_to()]).into_owned();
            pending.drain(..e.valid_up_to());
            s
        }
        Err(_) => {
            let s = String::from_utf8_lossy(pending).into_owned();
            pending.clear();
            s
        }
    }
}

static RESUME: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"--resume\s+([A-Za-z0-9_-]{8,80})").unwrap());

pub fn create(project_id: &str, opts: Value) -> Res {
    let db = store::load();
    if !db["projects"].as_array().is_some_and(|ps| ps.iter().any(|p| p["id"] == project_id)) {
        return Err("Project not found".into());
    }
    let id = util::uid();
    let original = opts["command"].as_str().filter(|c| !c.is_empty());
    let cwd = match store::project_path(project_id) {
        Ok(p) => p,
        // An agent works on the project's files: never let it loose in another folder.
        Err(_) if original.and_then(agents::agent_of).is_some() => {
            return Err("This project's folder wasn't found. It may have been moved or deleted: set it again under Edit project.".into())
        }
        Err(_) => dirs::home_dir().unwrap_or_default(),
    };
    // Claude Code reports "prompt sent", "needs you" and "finished" back through hooks
    // in a per-terminal settings file (see hooks.rs).
    let mut command = original.map(str::to_owned);
    let agent = original.and_then(agents::agent_of);
    if let Some(c) = original.filter(|_| agent == Some(CLAUDE)) {
        // Linked projects' folders go in the same settings file rather than as
        // --add-dir: with --add-dir, Claude Code asks about each folder at the
        // start of every session with "No, exit" as the default answer, so
        // pressing Enter quits Claude and your message lands in the shell.
        let (rest, dirs) = take_add_dirs(c);
        if let Some(settings) = hooks::hook_settings_for(&id, &dirs, hooks::output_style(db["settings"]["learningMode"].as_str().unwrap_or_default())) {
            command = Some(format!("claude --settings {}{}", quote(&settings), &rest[6..]));
        }
    }
    // Agents get Milora's MCP server when it's connected (milora.rs).
    if let (Some(c), Some(opts)) = (&command, crate::milora::agent_options(agent, quote)) {
        command = Some(with_agent_options(c, agent, &opts));
    }

    let dim = |k: &str, d: u16| opts[k].as_f64().map_or(d, |n| n as u16);
    let pair = native_pty_system()
        .openpty(PtySize { rows: dim("rows", 30), cols: dim("cols", 100), pixel_width: 0, pixel_height: 0 })
        .map_err(|e| e.to_string())?;

    let mut cmd = shell();
    cmd.cwd(&cwd);
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    cmd.env("TERM_PROGRAM", "Vibeloft");
    // gh and git in the project's terminals (Claude Code's too) act as the project's GitHub account.
    for (k, v) in crate::ghaccount::project_env(project_id).unwrap_or_default() {
        cmd.env(k, v);
    }
    // The Milora token, for the MCP server an agent started here is given; plain shells don't get it.
    if agent.is_some() {
        for (k, v) in crate::milora::terminal_env() {
            cmd.env(k, v);
        }
    }
    let mut child = pair.slave.spawn_command(cmd).map_err(|e| e.to_string())?;
    drop(pair.slave);
    let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
    let mut writer = pair.master.take_writer().map_err(|e| e.to_string())?;

    let title = opts["title"].as_str().filter(|t| !t.is_empty()).map(str::to_owned).unwrap_or_else(|| {
        original.and_then(|c| c.split(' ').next()).unwrap_or("Shell").to_owned()
    });
    let mut info = json!({ "id": id, "projectId": project_id, "title": title, "command": original, "exited": false, "agent": agent });
    if let Some(m) = original.and_then(|c| RESUME.captures(c)) {
        info["sessionId"] = json!(m[1]);
    }

    // Type the command into the shell, so you stay in the shell when it ends.
    if let Some(c) = &command {
        let _ = writer.write_all(format!("{}\r", with_executable(&with_model(c, &db["settings"]))).as_bytes());
    }

    let killer = child.clone_killer();
    let shell_pid = child.process_id();
    TERMS.lock().unwrap().insert(
        id.clone(),
        Term { info: info.clone(), writer, master: Some(pair.master), killer, backlog: String::new(), shell_pid },
    );

    let rid = id.clone();
    thread::spawn(move || {
        let mut buf = [0u8; 64 * 1024];
        let mut pending = Vec::new();
        while let Ok(n @ 1..) = reader.read(&mut buf) {
            pending.extend_from_slice(&buf[..n]);
            let data = take_utf8(&mut pending);
            if data.is_empty() {
                continue;
            }
            if let Some(t) = TERMS.lock().unwrap().get_mut(&rid) {
                t.backlog.push_str(&data);
                if t.backlog.len() > MAX_BACKLOG {
                    let cut = (t.backlog.len() - MAX_BACKLOG..).find(|&i| t.backlog.is_char_boundary(i)).unwrap();
                    t.backlog.drain(..cut);
                }
            }
            util::emit("term:data", json!({ "id": rid, "data": data }));
        }
    });

    thread::spawn(move || {
        let code = child.wait().map_or(1, |s| s.exit_code());
        // Closing a ConPTY can wait for its output to be read, and the reader needs
        // the lock, so the master is dropped after the lock is released.
        // ponytail: closing right away can drop the last few bytes on Windows; delay it if that shows up.
        let master = TERMS.lock().unwrap().get_mut(&id).and_then(|t| {
            t.info["exited"] = json!(true);
            t.master.take()
        });
        drop(master);
        util::emit("term:exit", json!({ "id": id, "code": code }));
    });

    Ok(info)
}

pub fn list(project_id: &str) -> Value {
    let terms = TERMS.lock().unwrap();
    Value::Array(terms.values().filter(|t| t.info["projectId"] == project_id).map(|t| t.info.clone()).collect())
}

pub fn backlog(id: &str) -> String {
    TERMS.lock().unwrap().get(id).map(|t| t.backlog.clone()).unwrap_or_default()
}

pub fn write(id: &str, data: &str) -> Value {
    if let Some(t) = TERMS.lock().unwrap().get_mut(id) {
        if t.info["exited"] == false {
            let _ = t.writer.write_all(data.as_bytes());
        }
    }
    Value::Null
}

/// Whether a program runs in the terminal's foreground rather than the bare shell: checked
/// right before a prompt is typed, so a Codex killed outright (it reports nothing) can't
/// leave a prompt to land in the shell.
pub fn agent_running(id: &str) -> bool {
    let terms = TERMS.lock().unwrap();
    let Some(t) = terms.get(id) else { return false };
    #[cfg(unix)]
    if let (Some(m), Some(pid)) = (&t.master, t.shell_pid) {
        return m.process_group_leader().is_some_and(|g| g as u32 != pid);
    }
    // ponytail: Windows has no foreground process group; the agent's own reports decide there.
    t.info["exited"] == false
}

pub fn resize(id: &str, cols: u16, rows: u16) -> Value {
    if let Some(Term { master: Some(m), .. }) = TERMS.lock().unwrap().get(id) {
        if cols > 0 && rows > 0 {
            let _ = m.resize(PtySize { rows, cols, pixel_width: 0, pixel_height: 0 });
        }
    }
    Value::Null
}

pub fn rename(id: &str, title: &str) -> Value {
    let title: String = title.trim().chars().take(60).collect();
    let mut project = None;
    if let Some(t) = TERMS.lock().unwrap().get_mut(id) {
        if !title.is_empty() {
            t.info["title"] = json!(title);
            if t.info["sessionId"].is_string() {
                project = t.info["projectId"].as_str().map(str::to_owned);
            }
        }
    }
    if let Some(p) = project {
        save_open(&p);
    }
    Value::Null
}

/// The Claude Code conversations open in a project's terminals, saved so they
/// can be reopened after Vibeloft restarts.
static QUITTING: AtomicBool = AtomicBool::new(false);

fn save_open(project_id: &str) {
    if QUITTING.load(Ordering::Relaxed) {
        return;
    }
    let open: Vec<Value> = TERMS
        .lock()
        .unwrap()
        .values()
        .filter(|t| t.info["projectId"] == project_id && t.info["exited"] == false && t.info["sessionId"].is_string())
        .map(|t| json!({ "sessionId": t.info["sessionId"], "title": t.info["title"] }))
        .collect();
    store::mutate(|db| {
        if !db["claudeOpen"].is_object() {
            db["claudeOpen"] = json!({});
        }
        db["claudeOpen"][project_id] = Value::Array(open);
    });
}

/// The project a terminal belongs to.
pub fn project_of(id: &str) -> Option<String> {
    TERMS.lock().unwrap().get(id).and_then(|t| t.info["projectId"].as_str().map(str::to_owned))
}

pub fn set_session(id: &str, session_id: &str, title: &str) -> Value {
    let project = {
        let mut terms = TERMS.lock().unwrap();
        let Some(t) = terms.get_mut(id).filter(|_| is_session_id(session_id)) else { return Value::Null };
        if t.info["sessionId"] == session_id && (title.is_empty() || t.info["title"] == title) {
            return Value::Null;
        }
        t.info["sessionId"] = json!(session_id);
        if !title.trim().is_empty() {
            t.info["title"] = json!(title.trim().chars().take(60).collect::<String>());
        }
        t.info["projectId"].as_str().unwrap_or_default().to_owned()
    };
    save_open(&project);
    Value::Null
}

/// Claude Code ended in this terminal; the shell stays. It's no longer an open conversation.
pub fn end_claude(id: &str) {
    let project = TERMS.lock().unwrap().get_mut(id).map(|t| {
        t.info["claudeEnded"] = json!(true);
        if let Some(o) = t.info.as_object_mut() {
            o.remove("sessionId");
        }
        t.info["projectId"].as_str().unwrap_or_default().to_owned()
    });
    if let Some(p) = project {
        save_open(&p);
    }
}

pub fn forget_open(project_id: &str) -> Value {
    store::mutate(|db| {
        if !db["claudeOpen"].is_object() {
            db["claudeOpen"] = json!({});
        }
        db["claudeOpen"][project_id] = json!([]);
    })
}

// Takes the terminal out of the map first and drops it after the lock is released (see the exit thread).
pub fn kill(id: &str) -> Value {
    let t = TERMS.lock().unwrap().remove(id);
    let Some(mut t) = t else { return Value::Null };
    if t.info["exited"] == false {
        let _ = t.killer.kill();
    }
    hooks::remove_hook_settings(id);
    // Closing a tab yourself means you're done with that conversation.
    if t.info["sessionId"].is_string() {
        save_open(t.info["projectId"].as_str().unwrap_or_default());
    }
    Value::Null
}

/// Terminals still running (the close guard asks before closing them).
pub fn running_count() -> usize {
    TERMS.lock().unwrap().values().filter(|t| t.info["exited"] == false).count()
}

/// Close a project the user may reopen: its terminals end, but the saved list of
/// open conversations stays, so Vibeloft can offer them again.
pub fn close_project(project_id: &str) -> Value {
    // All out of the map before any is killed, so nothing can re-save a shorter list.
    let closed: Vec<(String, Term)> = {
        let mut terms = TERMS.lock().unwrap();
        let ids: Vec<String> = terms.iter().filter(|(_, t)| t.info["projectId"] == project_id).map(|(id, _)| id.clone()).collect();
        ids.into_iter().filter_map(|id| terms.remove(&id).map(|t| (id, t))).collect()
    };
    for (id, mut t) in closed {
        if t.info["exited"] == false {
            let _ = t.killer.kill();
        }
        hooks::remove_hook_settings(&id);
    }
    Value::Null
}

/// Close all of a project's terminals (project deleted or archived).
pub fn kill_project(project_id: &str) {
    let ids: Vec<String> =
        TERMS.lock().unwrap().iter().filter(|(_, t)| t.info["projectId"] == project_id).map(|(id, _)| id.clone()).collect();
    for id in ids {
        kill(&id);
    }
}

pub fn kill_all() {
    // Vibeloft is closing: keep the list of open conversations for next time.
    QUITTING.store(true, Ordering::Relaxed);
    let ids: Vec<String> = TERMS.lock().unwrap().keys().cloned().collect();
    for id in ids {
        kill(&id);
    }
}

/// npm scripts from package.json files in the project (root and common sub-folders).
pub fn project_scripts(project_id: &str) -> Value {
    let db = store::load();
    let Some(root) =
        db["projects"].as_array().and_then(|ps| ps.iter().find(|p| p["id"] == project_id)).and_then(|p| p["localPath"].as_str())
    else {
        return json!([]);
    };
    let mut out = vec![];
    for sub in ["", "client", "server", "frontend", "backend", "web", "api", "app", "mobile"] {
        let dir = Path::new(root).join(sub);
        let Ok(text) = fs::read_to_string(dir.join("package.json")) else { continue };
        // Unreadable package.json: skip it.
        let Ok(pkg) = serde_json::from_str::<Value>(&text) else { continue };
        let runner = if dir.join("yarn.lock").exists() {
            "yarn"
        } else if dir.join("pnpm-lock.yaml").exists() {
            "pnpm"
        } else {
            "npm run"
        };
        for s in pkg["scripts"].as_object().into_iter().flat_map(|o| o.keys()) {
            let cmd = format!("{runner} {s}");
            out.push(if sub.is_empty() {
                json!({ "label": s, "command": cmd })
            } else {
                json!({ "label": format!("{sub}: {s}"), "command": format!("cd {sub}; {cmd}") })
            });
        }
    }
    Value::Array(out)
}

static ADD_DIR: LazyLock<Regex> = LazyLock::new(|| Regex::new(r" --add-dir '((?:[^']|''|'\\'')*)'").unwrap());

/// Pull the `--add-dir '<folder>'` parts out of a claude command (quoted as add_dir_args writes them).
pub fn take_add_dirs(command: &str) -> (String, Vec<String>) {
    let mut dirs = vec![];
    let rest = ADD_DIR
        .replace_all(command, |c: &regex::Captures| {
            dirs.push(c[1].replace("'\\''", "'").replace("''", "'"));
            ""
        })
        .into_owned();
    (rest, dirs.into_iter().filter(|d| !d.is_empty() && Path::new(d).exists()).collect())
}

/// `--add-dir` options so Claude can also read (and, with your OK, edit) other folders.
pub fn add_dir_args(dirs: &[String]) -> String {
    dirs.iter().filter(|d| !d.is_empty() && Path::new(d).exists()).map(|d| format!(" --add-dir {}", quote(d))).collect()
}

/// Start the project's coding agent in a new terminal with a task as its first prompt.
/// The task goes through a temp file so multi-line text survives the shell.
pub fn start_agent_task(project_id: &str, opts: Value) -> Res {
    let file = std::env::temp_dir().join(format!("vibe-task-{}.md", util::uid()));
    let mut prompt = opts["prompt"].as_str().unwrap_or_default().to_owned();
    // Windows PowerShell 5.1 drops embedded double quotes when calling programs.
    if cfg!(windows) {
        prompt = prompt.replace('"', "'");
    }
    fs::write(&file, prompt).map_err(|e| e.to_string())?;
    let add: Vec<String> =
        opts["addDirs"].as_array().map_or(vec![], |a| a.iter().filter_map(|x| x.as_str().map(str::to_owned)).collect());
    // The agent picked in the project's Terminal tab; Claude Code unless it says otherwise.
    let agent = agents::agent_of(opts["agent"].as_str().unwrap_or_default()).unwrap_or(CLAUDE);
    // Codex: no --add-dir. It reads linked projects anyway, and its --add-dir (write access)
    // stops Codex from starting at all when its sandbox is read-only.
    let dirs = if agent == CODEX { String::new() } else { add_dir_args(&add) };
    let command = task_command(agent, opts["plan"].as_bool().unwrap_or(false), &dirs, &file.to_string_lossy());
    // Claude Code's hooks save the undo checkpoint before it reads the prompt; Codex has
    // none, so save it now, before Codex starts (the Terminal tab picks it up as the turn's).
    let checkpoint = if agent == CODEX {
        checkpoints::create_checkpoint(project_id, &format!("Before: {}", opts["title"].as_str().unwrap_or("a task"))).ok().and_then(|c| c["id"].as_str().map(str::to_owned))
    } else {
        None
    };
    // The shell reads the file as soon as the command starts.
    thread::spawn(move || {
        thread::sleep(Duration::from_secs(60));
        let _ = fs::remove_file(file);
    });
    // Callers name the tab after Claude Code; a Codex task's tab says Codex.
    let title = opts["title"].as_str().map(|t| if agent == CODEX { t.replacen("Claude Code", "Codex", 1) } else { t.to_owned() });
    let mut info = create(project_id, json!({ "title": title, "command": command }))?;
    if let Some(cp) = checkpoint {
        info["checkpoint"] = json!(cp);
    }
    Ok(info)
}

/// The command that starts `agent` with the task in `file` as its first prompt.
/// Plan only: Claude Code's plan mode; Codex reads but can't change anything.
fn task_command(agent: &str, plan: bool, dirs: &str, file: &str) -> String {
    let plan = match (plan, agent) {
        (false, _) => "",
        // -a never: Codex can't ask to run something outside the sandbox (which could write).
        (true, CODEX) => " -s read-only -a never",
        (true, _) => " --permission-mode plan",
    };
    // Codex: `--` so a prompt starting with "-" (a Markdown bullet) isn't read as an option.
    let end = if agent == CODEX { " --" } else { "" };
    if cfg!(windows) {
        format!("{agent}{plan}{dirs}{end} (Get-Content -Raw -Encoding UTF8 {})", quote(file))
    } else {
        format!("{agent}{plan}{dirs}{end} \"$(cat {})\"", quote(file))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// agent_running's premise: while a program runs in the shell, the foreground
    /// process group isn't the shell's; once it ends, it is again.
    #[cfg(unix)]
    #[test]
    fn foreground_is_the_shell_only_between_programs() {
        let pair = native_pty_system().openpty(PtySize { rows: 24, cols: 80, pixel_width: 0, pixel_height: 0 }).unwrap();
        let mut cmd = CommandBuilder::new("/bin/sh");
        cmd.arg("-i");
        let mut child = pair.slave.spawn_command(cmd).unwrap();
        let pid = child.process_id().unwrap() as i32;
        let mut w = pair.master.take_writer().unwrap();
        let mut r = pair.master.try_clone_reader().unwrap();
        thread::spawn(move || while let Ok(1..) = r.read(&mut [0u8; 4096]) {}); // keep the pty drained
        let fg = || pair.master.process_group_leader();
        let wait = |want: bool| (0..50).any(|_| { thread::sleep(std::time::Duration::from_millis(100)); (fg() != Some(pid)) == want });
        assert!(wait(false), "the idle shell is in the foreground");
        w.write_all(b"sleep 1\n").unwrap();
        assert!(wait(true), "a running program is in the foreground");
        assert!(wait(false), "the shell is back when it ends");
        let _ = child.kill();
    }
    #[test]
    fn utf8_split_across_reads() {
        let bytes = "é✓".as_bytes(); // 2 + 3 bytes
        let mut p = bytes[..3].to_vec();
        assert_eq!(take_utf8(&mut p), "é");
        assert_eq!(p.len(), 1);
        p.extend_from_slice(&bytes[3..]);
        assert_eq!(take_utf8(&mut p), "✓");
        assert!(p.is_empty());
    }
    #[test]
    fn model_added_only_to_plain_agents() {
        let s = |m: &str| json!({ "model": m, "codexModel": "gpt-x" });
        assert_eq!(with_model("claude", &s("claude-opus-5-5")), "claude --model claude-opus-5-5");
        assert_eq!(with_model("claude --resume x", &s("m")), "claude --model m --resume x");
        assert_eq!(with_model("claude --model a", &s("m")), "claude --model a");
        assert_eq!(with_model("claudex", &s("m")), "claudex");
        assert_eq!(with_model("claude", &s("m; rm -rf /")), "claude");
        assert_eq!(with_model("codex", &s("m")), "codex -m gpt-x");
        assert_eq!(with_model("codex resume --last", &s("m")), "codex resume -m gpt-x --last");
        assert_eq!(with_model("codex -m other", &s("m")), "codex -m other");
        assert_eq!(with_model("codex", &json!({ "model": "m" })), "codex");
        assert_eq!(with_model("npm run dev", &s("m")), "npm run dev");
    }
    #[test]
    fn task_commands_per_agent() {
        if cfg!(windows) {
            return;
        }
        assert_eq!(task_command(CLAUDE, true, "", "/t/f.md"), "claude --permission-mode plan \"$(cat '/t/f.md')\"");
        assert_eq!(task_command(CODEX, true, "", "/t/f.md"), "codex -s read-only -a never -- \"$(cat '/t/f.md')\"");
        assert_eq!(task_command(CODEX, false, "", "/t/f.md"), "codex -- \"$(cat '/t/f.md')\"");
        assert_eq!(run_at("/Users/a b/.local/bin/codex", " resume --last"), "'/Users/a b/.local/bin/codex' resume --last");
    }
    #[test]
    fn agent_options_never_swallow_a_prompt() {
        let mcp = "--mcp-config 'm.json'";
        assert_eq!(with_agent_options("claude --settings 's.json' --resume x", Some(CLAUDE), mcp), "claude --mcp-config 'm.json' --settings 's.json' --resume x");
        assert_eq!(with_agent_options("claude --settings 's.json' (Get-Content t.md)", Some(CLAUDE), mcp), "claude --mcp-config 'm.json' --settings 's.json' (Get-Content t.md)");
        // No option after the program (no hook settings): left out rather than eating the prompt.
        assert_eq!(with_agent_options("claude \"$(cat t.md)\"", Some(CLAUDE), mcp), "claude \"$(cat t.md)\"");
        assert_eq!(with_agent_options("claude", Some(CLAUDE), mcp), "claude");
        let codex = "-c a=b";
        assert_eq!(with_agent_options("codex -- \"$(cat t.md)\"", Some(CODEX), codex), "codex -c a=b -- \"$(cat t.md)\"");
        assert_eq!(with_agent_options("codex", Some(CODEX), codex), "codex -c a=b");
        assert_eq!(with_agent_options("codex resume --last", Some(CODEX), codex), "codex resume -c a=b --last");
    }
    #[test]
    fn add_dirs_round_trip() {
        let dir = std::env::temp_dir().join("vibe it's");
        fs::create_dir_all(&dir).unwrap();
        let d = dir.to_string_lossy().into_owned();
        let args = add_dir_args(&[d.clone(), "/no/such/folder".into()]);
        assert_eq!(args.matches("--add-dir").count(), 1);
        let (rest, dirs) = take_add_dirs(&format!("claude --permission-mode plan{args} --add-dir '/gone' x"));
        assert_eq!(rest, "claude --permission-mode plan x");
        assert_eq!(dirs, vec![d]);
    }
}
