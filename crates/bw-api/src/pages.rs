//! Talking to the user's pages server (see `bw_core::pages`). The web app asks; the host calls
//! the pages server with the publisher key, so the key stays here and the browser's
//! cross-origin rules don't apply.
//!
//! Only the publishing paths are allowed: sites, their pages and their pictures.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use base64::Engine as _;
use bw_core::Core;
use serde::Deserialize;
use serde_json::{json, Value};

const MAX_BYTES: u64 = 8 * 1024 * 1024;

fn name_ok(s: &str, min: usize, max: usize) -> bool {
    (min..=max).contains(&s.len())
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// `/api/sites`, `/api/sites/<slug>`, `…/pages/<id>`, `…/assets`, `…/assets/<hash>.<ext>`.
pub fn publish_path(path: &str) -> bool {
    let Some(rest) = path.strip_prefix("/api/sites") else {
        return false;
    };
    if rest.is_empty() {
        return true;
    }
    let Some(rest) = rest.strip_prefix('/') else {
        return false;
    };
    match rest.split('/').collect::<Vec<_>>().as_slice() {
        [slug] | [slug, "assets"] => name_ok(slug, 3, 64),
        [slug, "pages", id] => name_ok(slug, 3, 64) && name_ok(id, 1, 80),
        [slug, "assets", name] => {
            name_ok(slug, 3, 64)
                && name.split_once('.').is_some_and(|(h, ext)| {
                    (16..=64).contains(&h.len())
                        && h.chars().all(|c| c.is_ascii_hexdigit())
                        && ["png", "jpg", "jpeg", "gif", "webp", "avif", "svg"].contains(&ext)
                })
        }
        _ => false,
    }
}

fn connection(core: &Arc<Mutex<Core>>) -> Result<bw_core::pages::Connection, String> {
    core.lock()
        .map_err(|e| e.to_string())?
        .pages_server()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Set up your pages server first (Share → Pages server).".to_string())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Send {
    method: String,
    path: String,
    /// JSON text.
    #[serde(default)]
    body: Option<String>,
    /// A picture, as base64.
    #[serde(default)]
    body_base64: Option<String>,
}

fn explain(url: &str, e: ureq::Error) -> String {
    match e {
        ureq::Error::Status(401, _) => {
            "The pages server refused the publisher key: check it in Share → Pages server.".into()
        }
        ureq::Error::Status(code, r) => {
            let body = r.into_string().unwrap_or_default();
            let msg = serde_json::from_str::<Value>(&body)
                .ok()
                .and_then(|v| v["error"].as_str().map(String::from))
                .unwrap_or_default();
            format!(
                "The pages server answered {code}{}",
                if msg.is_empty() {
                    String::new()
                } else {
                    format!(": {msg}")
                }
            )
        }
        other => format!("Can't reach the pages server at {url}: {other}"),
    }
}

pub fn send(core: &Arc<Mutex<Core>>, args: &Value) -> Result<Value, String> {
    let a = Send::deserialize(args).map_err(|e| format!("bad arguments: {e}"))?;
    if !publish_path(&a.path) {
        return Err(format!("{} is not a pages server address", a.path));
    }
    let method = a.method.to_ascii_uppercase();
    if !["GET", "PUT", "DELETE"].contains(&method.as_str()) {
        return Err(format!("{method} is not allowed"));
    }
    let c = connection(core)?;
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(10))
        .timeout(Duration::from_secs(120))
        .build();
    let req = agent
        .request(&method, &format!("{}{}", c.url, a.path))
        .set("authorization", &format!("Bearer {}", c.key));
    let res = match (a.body, a.body_base64) {
        (_, Some(b64)) => {
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(b64.as_bytes())
                .map_err(|e| format!("bad base64: {e}"))?;
            req.set("content-type", "application/octet-stream")
                .send_bytes(&bytes)
        }
        (Some(b), None) => req.set("content-type", "application/json").send_string(&b),
        (None, None) => req.call(),
    };
    match res {
        Ok(r) => {
            let html = r.content_type().contains("html");
            let mut text = String::new();
            std::io::Read::read_to_string(
                &mut std::io::Read::take(r.into_reader(), MAX_BYTES),
                &mut text,
            )
            .map_err(|e| e.to_string())?;
            if text.trim().is_empty() {
                return Ok(Value::Null);
            }
            serde_json::from_str(&text).map_err(|_| {
                if html {
                    format!("{} answered with a web page, not the pages server. If a proxy (Cosmos) asks for its own login there, turn that off.", c.url)
                } else {
                    "The pages server sent something unexpected.".to_string()
                }
            })
        }
        Err(e) => Err(explain(&c.url, e)),
    }
}

/// `pagesSend { method, path, body? | bodyBase64? }` → the answer;
/// `pagesTest` → `{ ok, sites }` (the address and key work).
pub fn dispatch_unlocked(
    core: &Arc<Mutex<Core>>,
    command: &str,
    args: &Value,
) -> Option<Result<Value, String>> {
    match command {
        "pagesSend" => Some(send(core, args)),
        "pagesTest" => Some(
            send(core, &json!({ "method": "GET", "path": "/api/sites" })).map(
                |v| json!({ "ok": true, "sites": v.as_array().map(|a| a.len()).unwrap_or(0) }),
            ),
        ),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::publish_path;

    #[test]
    fn only_publishing_paths() {
        for ok in [
            "/api/sites",
            "/api/sites/abc-123",
            "/api/sites/abc-123/pages/p_1",
            "/api/sites/abc/assets",
            "/api/sites/abc/assets/0123456789abcdef0123.png",
        ] {
            assert!(publish_path(ok), "{ok}");
        }
        for no in [
            "/api/sites/ab",
            "/api/sites/abc/pages/../x",
            "/api/sites/abc/assets/x.html",
            "/api/sites/abc/assets/0123456789abcdef.exe",
            "/s/abc",
            "/api/sitesX",
            "/api/sites/abc/other",
            "http://x/api/sites",
        ] {
            assert!(!publish_path(no), "{no}");
        }
    }
}
