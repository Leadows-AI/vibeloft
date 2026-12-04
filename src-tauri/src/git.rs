// Folder inspection and repo info. Use util::run for git.
use crate::util::{run, Args, Res};
use regex::Regex;
use serde_json::{json, Map, Value};
use std::{fs, path::Path};

pub fn handle(ch: &str, a: &Args) -> Option<Res> {
    Some(match ch {
        "folder:inspect" => Ok(inspect_folder(&a.s(0))),
        "folder:repoInfo" => Ok(repo_info(&a.s(0))),
        _ => return None,
    })
}

/// "https://github.com/a/b.git" or "git@github.com:a/b.git" -> "a/b"
pub fn parse_github_slug(url: &str) -> Option<String> {
    let re = Regex::new(r"(?i)github\.com[:/]([^/]+)/([^/\s]+?)(?:\.git)?/?$").unwrap();
    re.captures(url.trim()).map(|m| format!("{}/{}", &m[1], &m[2]))
}

const STACK_HINTS: &[(&str, &str)] = &[
    ("expo", "Expo"),
    ("react-native", "React Native"),
    ("next", "Next.js"),
    ("react", "React"),
    ("vue", "Vue"),
    ("@angular/core", "Angular"),
    ("svelte", "Svelte"),
    ("vite", "Vite"),
    ("express", "Express"),
    ("fastify", "Fastify"),
    ("@nestjs/core", "NestJS"),
    ("prisma", "Prisma"),
    ("mongoose", "MongoDB"),
    ("pg", "PostgreSQL"),
    ("firebase", "Firebase"),
    ("@supabase/supabase-js", "Supabase"),
    ("tailwindcss", "Tailwind"),
    ("typescript", "TypeScript"),
];

fn read_deps(pkg_path: &Path, deps: &mut Map<String, Value>) {
    let Ok(pkg) = fs::read_to_string(pkg_path).map_err(|_| ()).and_then(|t| serde_json::from_str::<Value>(&t).map_err(|_| ())) else {
        return;
    };
    for key in ["dependencies", "devDependencies"] {
        if let Some(d) = pkg[key].as_object() {
            deps.extend(d.clone());
        }
    }
}

fn inspect_folder(path: &str) -> Value {
    let dir = Path::new(path);
    // Not a git repo or no origin: no repo.
    let repo = run("git", &["remote", "get-url", "origin"], Some(dir), None).ok().and_then(|u| parse_github_slug(&u));

    // Look at the root and common monorepo sub-folders (client/server/app/mobile...).
    let mut deps = Map::new();
    for sub in ["", "client", "server", "frontend", "backend", "web", "api", "app", "mobile"] {
        let p = dir.join(sub).join("package.json");
        if p.exists() {
            read_deps(&p, &mut deps);
        }
    }
    let mut stack: Vec<&str> = STACK_HINTS.iter().filter(|(dep, _)| deps.contains_key(*dep)).map(|(_, label)| *label).collect();
    if dir.join("pubspec.yaml").exists() {
        stack.push("Flutter");
    }
    if dir.join("requirements.txt").exists() || dir.join("pyproject.toml").exists() {
        stack.push("Python");
    }

    let kind = detect_kind(dir, &deps);
    let mut tech: Vec<&str> = vec![];
    for s in stack {
        if !tech.contains(&s) {
            tech.push(s);
        }
    }
    let name = match &repo {
        Some(r) => r.split('/').nth(1).unwrap_or_default().to_string(),
        None => dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
    };
    json!({ "repo": repo, "kind": kind, "name": name, "techStack": tech })
}

/// Which kind of project a folder holds, from its files and dependencies.
/// The first match wins, so the order matters: a Tauri app with React is a
/// desktop app, an Astro site is a website rather than a web app, and so on.
fn detect_kind(dir: &Path, deps: &Map<String, Value>) -> &'static str {
    let has = |names: &[&str]| names.iter().any(|n| deps.contains_key(*n));
    let exists = |rel: &str| dir.join(rel).exists();
    // Python projects: look for package names in requirements.txt / pyproject.toml.
    let py = [dir.join("requirements.txt"), dir.join("pyproject.toml")]
        .iter()
        .filter_map(|f| fs::read_to_string(f).ok())
        .collect::<String>()
        .to_lowercase();
    let py_has = |names: &[&str]| names.iter().any(|n| py.contains(n));
    let root_pkg: Value = fs::read_to_string(dir.join("package.json")).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null);
    let cargo = fs::read_to_string(dir.join("Cargo.toml")).unwrap_or_default();

    let frontend = has(&["react", "react-dom", "next", "vue", "nuxt", "@angular/core", "svelte", "@sveltejs/kit", "solid-js", "@remix-run/react", "preact"]);
    let server = has(&["express", "fastify", "@nestjs/core", "koa", "hono", "@hapi/hapi", "restify"])
        || py_has(&["fastapi", "flask", "django", "starlette", "aiohttp"])
        || exists("go.mod")
        || ["axum", "actix-web", "rocket", "warp", "poem"].iter().any(|c| cargo.contains(&format!("{c} ")) || cargo.contains(&format!("{c}=")));

    if exists("src-tauri") || has(&["electron", "@tauri-apps/api", "@tauri-apps/cli", "@neutralinojs/lib"]) {
        "desktop"
    } else if has(&["react-native", "expo", "@capacitor/core", "@ionic/react", "@ionic/angular"]) || exists("pubspec.yaml") {
        "mobile"
    } else if has(&["@modelcontextprotocol/sdk", "@anthropic-ai/claude-agent-sdk", "@anthropic-ai/claude-code"])
        || py_has(&["claude-agent-sdk", "mcp", "langgraph", "crewai", "autogen"])
        || (!frontend && (has(&["@anthropic-ai/sdk", "openai", "langchain", "@langchain/core", "ai"]) || py_has(&["anthropic", "openai", "langchain"])))
    {
        "ai"
    } else if has(&["astro", "@11ty/eleventy", "gatsby", "@docusaurus/core", "vitepress", "vuepress", "hexo"])
        || exists("hugo.toml")
        || exists("_config.yml")
        || (exists("index.html") && root_pkg.is_null() && !server)
    {
        "website"
    } else if frontend {
        "web"
    } else if server {
        "api"
    } else if !root_pkg["bin"].is_null() || cargo.contains("[[bin]]") || py.contains("[project.scripts]") || py.contains("console_scripts") {
        "cli"
    } else if !root_pkg["main"].is_null() || !root_pkg["exports"].is_null() || !root_pkg["module"].is_null() || cargo.contains("[lib]") || exists("setup.py") {
        "library"
    } else if has(&["vite", "tailwindcss", "webpack", "parcel"]) {
        "web"
    } else if exists("Cargo.toml") && exists("src/main.rs") {
        "cli"
    } else if exists("Cargo.toml") {
        "library"
    } else {
        "other"
    }
}

fn repo_info(path: &str) -> Value {
    let dir = Path::new(path);
    if !dir.exists() {
        return json!({ "lastCommit": null, "branch": null, "dirty": false });
    }
    let git = |args: &[&str]| run("git", args, Some(dir), None).unwrap_or_default().trim().to_string();
    let log = git(&["log", "-1", "--format=%cI|%s"]);
    let branch = git(&["rev-parse", "--abbrev-ref", "HEAD"]);
    let status = git(&["status", "--porcelain"]);
    let or_null = |s: String| if s.is_empty() { Value::Null } else { Value::String(s) };
    json!({ "lastCommit": or_null(log), "branch": or_null(branch), "dirty": !status.is_empty() })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn github_slugs() {
        assert_eq!(parse_github_slug("https://github.com/a/b.git\n").as_deref(), Some("a/b"));
        assert_eq!(parse_github_slug("git@github.com:a/b.git").as_deref(), Some("a/b"));
        assert_eq!(parse_github_slug("https://github.com/a/b/").as_deref(), Some("a/b"));
        assert_eq!(parse_github_slug("https://gitlab.com/a/b"), None);
    }

    /// A throwaway folder holding the given files, and the kind detected for it.
    fn kind_of(name: &str, files: &[(&str, &str)]) -> String {
        let dir = std::env::temp_dir().join(format!("vibeloft-kind-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        for (rel, body) in files {
            let f = dir.join(rel);
            fs::create_dir_all(f.parent().unwrap()).unwrap();
            fs::write(f, body).unwrap();
        }
        let kind = inspect_folder(dir.to_str().unwrap())["kind"].as_str().unwrap().to_owned();
        let _ = fs::remove_dir_all(&dir);
        kind
    }

    #[test]
    fn project_kinds() {
        let pkg = |deps: &str| format!(r#"{{"dependencies":{{{deps}}}}}"#);
        assert_eq!(kind_of("web", &[("package.json", &pkg(r#""react":"1","express":"1""#))]), "web");
        assert_eq!(kind_of("desktop", &[("package.json", &pkg(r#""react":"1""#)), ("src-tauri/tauri.conf.json", "{}")]), "desktop");
        assert_eq!(kind_of("mobile", &[("package.json", &pkg(r#""expo":"1""#))]), "mobile");
        assert_eq!(kind_of("flutter", &[("pubspec.yaml", "name: x")]), "mobile");
        assert_eq!(kind_of("api", &[("package.json", &pkg(r#""express":"1""#))]), "api");
        assert_eq!(kind_of("fastapi", &[("requirements.txt", "fastapi==0.1
uvicorn")]), "api");
        assert_eq!(kind_of("site", &[("package.json", &pkg(r#""astro":"1""#))]), "website");
        assert_eq!(kind_of("html", &[("index.html", "<h1>hi</h1>")]), "website");
        assert_eq!(kind_of("mcp", &[("package.json", &pkg(r#""@modelcontextprotocol/sdk":"1""#))]), "ai");
        assert_eq!(kind_of("llmweb", &[("package.json", &pkg(r#""next":"1","@anthropic-ai/sdk":"1""#))]), "web");
        assert_eq!(kind_of("cli", &[("package.json", r#"{"bin":{"x":"cli.js"}}"#)]), "cli");
        assert_eq!(kind_of("lib", &[("package.json", r#"{"main":"index.js"}"#)]), "library");
        assert_eq!(kind_of("other", &[("notes.txt", "hello")]), "other");
    }
}
