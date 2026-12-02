// The database handlers (customers, projects,
// work items, milestones, time tracking, settings).
use crate::{
    app_shell, claude_usage, files, store, terminals,
    util::{now, uid, upsert, Args, Res},
};
use base64::Engine;
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
};

pub fn handle(ch: &str, a: &Args) -> Option<Res> {
    Some(match ch {
        "db:get" => Ok(store::load()),
        "customer:save" => Ok(store::mutate(|db| upsert(&mut db["customers"], a.v(0)))),
        "customer:delete" => {
            let id = a.s(0);
            Ok(store::mutate(|db| {
                retain(&mut db["customers"], |c| c["id"] != id.as_str());
                for p in items(&mut db["projects"]) {
                    if p["customerId"] == id.as_str() {
                        p["customerId"] = Value::Null;
                    }
                }
            }))
        }
        "project:save" => Ok(store::mutate(|db| upsert(&mut db["projects"], a.v(0)))),
        "project:delete" => delete_project(&a.s(0), a.b(1)),
        "project:archive" => Ok(archive_project(&a.s(0), a.b(1))),
        "work:save" => save_work(a.v(0)),
        "work:delete" => {
            let id = a.s(0);
            remove_attachments(&id);
            Ok(store::mutate(|db| retain(&mut db["workItems"], |w| w["id"] != id.as_str())))
        }
        "attachment:save" => save_attachment(&a.s(0), &a.s(1), &a.s(2)),
        "attachment:read" => read_attachment(&a.s(0)),
        "milestone:save" => {
            let mut m = a.v(0);
            if !m.is_object() {
                return Some(Err("Milestone missing.".into()));
            }
            m["updatedAt"] = json!(now());
            Ok(store::mutate(|db| upsert(&mut db["milestones"], m)))
        }
        "milestone:delete" => {
            let id = a.s(0);
            Ok(store::mutate(|db| {
                retain(&mut db["milestones"], |m| m["id"] != id.as_str());
                for w in items(&mut db["workItems"]) {
                    if w["milestoneId"] == id.as_str() {
                        w["milestoneId"] = Value::Null;
                    }
                }
            }))
        }
        // ---------- time tracking: one timer at a time, survives restarts ----------
        "time:start" => {
            let (project_id, note, work_item) = (a.s(0), a.opt_s(1).unwrap_or_default(), a.opt_s(2));
            Ok(store::mutate(|db| {
                stop_running(db);
                let entry = json!({ "id": uid(), "projectId": project_id, "start": now(), "end": null, "note": note, "workItemId": work_item });
                match db["timeEntries"].as_array_mut() {
                    Some(list) => list.push(entry),
                    None => db["timeEntries"] = json!([entry]),
                }
            }))
        }
        "time:stop" => Ok(store::mutate(stop_running)),
        "time:save" => Ok(store::mutate(|db| upsert(&mut db["timeEntries"], a.v(0)))),
        "time:delete" => {
            let id = a.s(0);
            Ok(store::mutate(|db| retain(&mut db["timeEntries"], |t| t["id"] != id.as_str())))
        }
        "settings:save" => {
            let settings = a.v(0);
            if !settings.is_object() {
                return Some(Err("Settings missing.".into()));
            }
            app_shell::apply_theme(settings["theme"].as_str().unwrap_or("light"));
            Ok(store::mutate(|db| db["settings"] = settings))
        }
        _ => return None,
    })
}

fn items(list: &mut Value) -> std::slice::IterMut<'_, Value> {
    match list.as_array_mut() {
        Some(a) => a.iter_mut(),
        None => [].iter_mut(),
    }
}

fn retain(list: &mut Value, keep: impl Fn(&Value) -> bool) {
    if let Some(a) = list.as_array_mut() {
        a.retain(|x| keep(x));
    }
}

/// JS truthiness for the string fields used here ("" and null are false).
fn set(v: &Value) -> bool {
    !(v.is_null() || v == "" || v == false)
}

fn stop_running(db: &mut Value) {
    for t in items(&mut db["timeEntries"]) {
        if !set(&t["end"]) {
            t["end"] = json!(now());
        }
    }
}

fn delete_project(id: &str, trash_folder: bool) -> Res {
    terminals::kill_project(id);
    // Recycle Bin / Trash, never a permanent delete, so a mistake can be undone.
    let db = store::load();
    let folder = db["projects"].as_array().and_then(|ps| ps.iter().find(|p| p["id"] == id)).and_then(|p| p["localPath"].as_str());
    if let Some(folder) = folder.filter(|f| trash_folder && !f.is_empty() && Path::new(f).exists()) {
        trash::delete(folder).map_err(|e| e.to_string())?;
    }
    claude_usage::forget_usage(id);
    for w in db["workItems"].as_array().into_iter().flatten().filter(|w| w["projectId"] == id) {
        remove_attachments(w["id"].as_str().unwrap_or_default());
    }
    Ok(store::mutate(|db| {
        retain(&mut db["projects"], |p| p["id"] != id);
        retain(&mut db["workItems"], |w| w["projectId"] != id);
        retain(&mut db["milestones"], |m| m["projectId"] != id);
        retain(&mut db["timeEntries"], |t| t["projectId"] != id);
        retain(&mut db["links"], |l| l["consumerId"] != id && l["providerId"] != id);
        for key in ["chats", "claudeOpen"] {
            if let Some(map) = db.get_mut(key).and_then(Value::as_object_mut) {
                map.remove(id);
            }
        }
    }))
}

// Archived projects keep all their data; their terminals close to free resources.
fn archive_project(id: &str, archived: bool) -> Value {
    if archived {
        terminals::kill_project(id);
    }
    store::mutate(|db| {
        if let Some(p) = items(&mut db["projects"]).find(|p| p["id"] == id) {
            p["archivedAt"] = if archived { json!(now()) } else { Value::Null };
        }
        if archived {
            for t in items(&mut db["timeEntries"]) {
                if !set(&t["end"]) && t["projectId"] == id {
                    t["end"] = json!(now());
                }
            }
        }
    })
}

fn save_work(mut w: Value) -> Res {
    if !w.is_object() {
        return Err("Work item missing.".into());
    }
    Ok(store::mutate(|db| {
        let before = db["workItems"].as_array().and_then(|l| l.iter().find(|x| x["id"] == w["id"])).cloned().unwrap_or_default();
        // Remember when an item was finished, for "completed this period" in reports.
        let mut done_at = if w["doneAt"].is_null() { before["doneAt"].clone() } else { w["doneAt"].clone() };
        if w["status"] == "done" && before["status"] != "done" {
            done_at = json!(now());
        }
        if w["status"] != "done" {
            done_at = Value::Null;
        }
        w["doneAt"] = done_at;
        // The issue link belongs to sync; a form opened before a (background) sync
        // must not drop it, or the next sync opens a duplicate issue.
        if w["githubNumber"].is_null() && !before["githubNumber"].is_null() {
            for k in ["githubNumber", "githubUrl", "syncedAt"] {
                w[k] = before[k].clone();
            }
        }
        // Replies the form doesn't know about yet (pulled or posted by a sync while it was open) stay.
        if before["comments"].is_array() || w["comments"].is_array() {
            w["comments"] = json!(merge_comments(&list(&before["comments"]), &list(&w["comments"])));
        }
        // Images already uploaded (their file is gone) aren't pending any more.
        if let Some(a) = w["attachments"].as_array_mut() {
            a.retain(|p| p.as_str().is_some_and(|p| Path::new(p).is_file()));
        }
        w["updatedAt"] = json!(now());
        upsert(&mut db["workItems"], w);
    }))
}

fn list(v: &Value) -> Vec<Value> {
    v.as_array().cloned().unwrap_or_default()
}

/// `base` plus the comments of `extra` it doesn't have yet. A comment matches by id, by the
/// local id it was posted from (`localId`), or by its GitHub URL, so a posted reply never
/// comes back as a second, unposted copy.
pub fn merge_comments(base: &[Value], extra: &[Value]) -> Vec<Value> {
    let mut out = base.to_vec();
    for c in extra {
        let known = out.iter().any(|b| {
            b["id"] == c["id"] || (b["localId"].is_string() && b["localId"] == c["id"]) || (c["githubUrl"].is_string() && b["githubUrl"] == c["githubUrl"])
        });
        if !known {
            out.push(c.clone());
        }
    }
    out
}

// ---------- images attached to bugs, features and replies ----------

fn attachments_root() -> PathBuf {
    store::user_data_dir().join("attachments")
}

/// Ids are UUIDs; anything else could reach outside the attachments folder.
fn attachment_dir(item_id: &str) -> Result<PathBuf, String> {
    if item_id.is_empty() || !item_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("Invalid item.".into());
    }
    Ok(attachments_root().join(item_id))
}

fn remove_attachments(item_id: &str) {
    if let Ok(dir) = attachment_dir(item_id) {
        let _ = fs::remove_dir_all(dir);
    }
}

/// Save a pasted or picked image (base64) for an item; returns its full path.
fn save_attachment(item_id: &str, file_name: &str, b64: &str) -> Res {
    let ext = Path::new(file_name).extension().and_then(|e| e.to_str()).unwrap_or("png").to_ascii_lowercase();
    let name = format!("{}.{ext}", uid());
    if !matches!(files::image_type(Path::new(&name)), Some("image/png" | "image/jpeg" | "image/gif" | "image/webp")) {
        return Err("Attach a PNG, JPEG, GIF or WebP image.".into());
    }
    let data = base64::engine::general_purpose::STANDARD.decode(b64).map_err(|_| "The image could not be read.".to_string())?;
    if data.len() as u64 > files::MAX_IMAGE {
        return Err("Images can be up to 8 MB.".into());
    }
    let dir = attachment_dir(item_id)?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(name);
    fs::write(&path, data).map_err(|e| e.to_string())?;
    Ok(json!(path.to_string_lossy()))
}

/// An attachment as a data URL; only files inside the attachments folder.
fn read_attachment(path: &str) -> Res {
    let full = fs::canonicalize(path).map_err(|_| "This image is no longer there.".to_string())?;
    let root = fs::canonicalize(attachments_root()).map_err(|e| e.to_string())?;
    let mime = files::image_type(&full).filter(|_| full.starts_with(&root)).ok_or("Not an attachment.")?;
    Ok(json!(files::data_url(&full, mime)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn comment_merge_keeps_each_reply_once() {
        let posted = json!({ "id": "https://gh/1", "localId": "a", "githubUrl": "https://gh/1", "body": "hi ![](img)" });
        let remote = json!({ "id": "https://gh/2", "githubUrl": "https://gh/2", "body": "from GitHub" });
        let stale = json!({ "id": "a", "githubUrl": null, "body": "hi" });
        let fresh = json!({ "id": "b", "githubUrl": null, "body": "new" });
        let ids = |v: Vec<Value>| v.iter().map(|c| c["id"].as_str().unwrap().to_string()).collect::<Vec<_>>();
        // A form opened before the sync still has "a" unposted: it must not come back.
        assert_eq!(ids(merge_comments(&[posted.clone(), remote.clone()], &[stale.clone(), fresh.clone()])), ["https://gh/1", "https://gh/2", "b"]);
        // The same GitHub comment under another id is one comment.
        let again = json!({ "id": "x", "githubUrl": "https://gh/2" });
        assert_eq!(ids(merge_comments(&[remote], &[again])), ["https://gh/2"]);
        assert_eq!(ids(merge_comments(&[], &[stale, fresh])), ["a", "b"]);
    }

    #[test]
    fn attachment_ids_stay_inside() {
        assert!(attachment_dir("1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed").is_ok());
        assert!(attachment_dir("../x").is_err() && attachment_dir("").is_err() && attachment_dir(r"a\b").is_err());
    }
}
