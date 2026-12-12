//! ntfy notifications: an Axion server plugin (plugin API 1, see Axion's
//! docs/PLUGINS.md). On each instance event it publishes a short message
//! to the operator's ntfy.sh topic. Failed sign-ins for one account are
//! reported at most once every ten minutes, using the plugin's own store.

use serde::Deserialize;
use serde_json::{Value, json};

#[link(wasm_import_module = "axion")]
unsafe extern "C" {
    fn log(level: i32, ptr: *const u8, len: i32);
    fn now() -> i64;
    fn config() -> i32;
    fn kv_get(kptr: *const u8, klen: i32) -> i32;
    fn kv_set(kptr: *const u8, klen: i32, vptr: *const u8, vlen: i32) -> i32;
    fn http(ptr: *const u8, len: i32) -> i32;
    fn reply_read(ptr: *mut u8);
}

const DEFAULT_EVENTS: &[&str] = &[
    "user.sign-in-failed",
    "quota.threshold",
    "backup.failed",
    "user.created",
];
/// Seconds between two failed-sign-in messages for one account.
const SIGN_IN_QUIET: i64 = 600;

#[unsafe(no_mangle)]
pub extern "C" fn axion_alloc(len: i32) -> *mut u8 {
    let mut buffer = Vec::<u8>::with_capacity(len.max(0) as usize);
    let ptr = buffer.as_mut_ptr();
    std::mem::forget(buffer);
    ptr
}

#[unsafe(no_mangle)]
pub extern "C" fn axion_on_event(ptr: *const u8, len: i32) -> i32 {
    // SAFETY: the host wrote `len` bytes at `ptr`, from `axion_alloc`.
    let event = unsafe { std::slice::from_raw_parts(ptr, len.max(0) as usize) };
    match handle(event) {
        Ok(()) => 0,
        Err(message) => {
            say(2, &message);
            1
        }
    }
}

#[derive(Deserialize)]
struct Settings {
    topic: String,
    #[serde(default)]
    token: Option<String>,
    #[serde(default)]
    events: Option<String>,
}

fn handle(event: &[u8]) -> Result<(), String> {
    let event: Value = serde_json::from_slice(event).map_err(|e| e.to_string())?;
    let kind = event["kind"].as_str().unwrap_or_default();
    let Some(settings) = settings() else {
        // Not set up yet: nothing to send, and no reason to fail.
        return Ok(());
    };
    let wanted = match &settings.events {
        Some(list) => list.split(',').any(|k| k.trim() == kind),
        None => DEFAULT_EVENTS.contains(&kind),
    };
    if !wanted {
        return Ok(());
    }
    if kind == "user.sign-in-failed" && !due(&event) {
        return Ok(());
    }
    let (title, message, priority) = describe(kind, &event);
    let mut headers = json!({ "Title": title, "Priority": priority, "Tags": "axion" });
    if let Some(token) = settings.token.filter(|t| !t.is_empty()) {
        headers["Authorization"] = json!(format!("Bearer {token}"));
    }
    let topic: String = settings
        .topic
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if topic.is_empty() {
        return Err("the topic must be letters, digits, - or _".into());
    }
    let request = json!({
        "method": "POST",
        "url": format!("https://ntfy.sh/{topic}"),
        "headers": headers,
        "body": message,
    })
    .to_string();
    // SAFETY: a valid buffer of `request.len()` bytes.
    let len = unsafe { http(request.as_ptr(), request.len() as i32) };
    if len < 0 {
        return Err(format!("ntfy.sh: {}", String::from_utf8_lossy(&reply(-len))));
    }
    let response: Value = serde_json::from_slice(&reply(len)).map_err(|e| e.to_string())?;
    match response["status"].as_u64() {
        Some(200..=299) => Ok(()),
        status => Err(format!("ntfy.sh answered {status:?}")),
    }
}

/// Whether a failed sign-in for this account should be reported now, and
/// note that it was.
fn due(event: &Value) -> bool {
    let key = format!("quiet:{}", event["username"].as_str().unwrap_or(""));
    // SAFETY: host calls with valid buffers.
    let at = unsafe { now() };
    let len = unsafe { kv_get(key.as_ptr(), key.len() as i32) };
    if len >= 0 {
        let last: i64 = String::from_utf8_lossy(&reply(len)).parse().unwrap_or(0);
        if at - last < SIGN_IN_QUIET {
            return false;
        }
    }
    let value = at.to_string();
    unsafe { kv_set(key.as_ptr(), key.len() as i32, value.as_ptr(), value.len() as i32) };
    true
}

fn describe(kind: &str, event: &Value) -> (String, String, &'static str) {
    let s = |field: &str| event[field].as_str().unwrap_or("someone").to_owned();
    match kind {
        "user.sign-in-failed" => (
            "Failed sign-in".into(),
            match event["address"].as_str() {
                Some(address) => format!("A sign-in as {} from {address} failed.", s("username")),
                None => format!("A sign-in as {} failed.", s("username")),
            },
            "high",
        ),
        "user.signed-in" => ("Sign-in".into(), format!("{} signed in.", s("username")), "low"),
        "user.created" => ("New account".into(), format!("{} signed up.", s("username")), "default"),
        "quota.threshold" => (
            "Storage almost full".into(),
            format!(
                "{} uses {}% of their storage.",
                s("username"),
                event["percent"].as_u64().unwrap_or(0)
            ),
            "high",
        ),
        "backup.failed" => ("Backup failed".into(), s("reason"), "urgent"),
        "backup.finished" => (
            "Backup done".into(),
            format!("{} MiB copied.", event["bytes"].as_u64().unwrap_or(0) >> 20),
            "min",
        ),
        "share.invited" => ("Share".into(), format!("Someone shared with {}.", s("invitee")), "low"),
        "public-link.created" => ("Public link".into(), "A public link was made.".into(), "low"),
        "mail.received" => ("Mail".into(), "A message arrived.".into(), "low"),
        other => ("Axion".into(), other.to_owned(), "default"),
    }
}

fn settings() -> Option<Settings> {
    // SAFETY: host call.
    let len = unsafe { config() };
    serde_json::from_slice(&reply(len))
        .ok()
        .filter(|s: &Settings| !s.topic.is_empty())
}

fn reply(len: i32) -> Vec<u8> {
    let mut buffer = vec![0u8; len.max(0) as usize];
    // SAFETY: `buffer` holds the reply's length.
    unsafe { reply_read(buffer.as_mut_ptr()) };
    buffer
}

fn say(level: i32, message: &str) {
    // SAFETY: a valid buffer.
    unsafe { log(level, message.as_ptr(), message.len() as i32) };
}
