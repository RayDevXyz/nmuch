//! Sharing pages on the user's pages server (`crates/bw-pages`): its address and publisher key,
//! and what this workspace has shared there (one entry per site: the page, whether its sub-pages
//! go along, and what was published).
//!
//! Kept as grants of the built-in `brainwaves.pages` module, in this workspace only. The key
//! never goes to the web app: hosts call the pages server themselves (`bw_api::pages`).

use rusqlite::OptionalExtension;
use serde_json::{json, Map, Value};

use crate::core::Core;
use crate::error::{Error, Result};
use crate::modules::ModuleManifest;

pub const MODULE_ID: &str = "brainwaves.pages";

pub fn manifest() -> ModuleManifest {
    ModuleManifest {
        id: MODULE_ID.into(),
        name: "Sharing".into(),
        description: "Share pages, or a page with all its sub-pages, as read-only web pages on your own pages server.".into(),
        version: "1".into(),
        icon: "🔗".into(),
        namespace: "pages".into(),
        capabilities: vec![],
    }
}

/// Where the pages server runs and the key BrainWaves publishes with.
#[derive(Debug, Clone, PartialEq)]
pub struct Connection {
    pub url: String,
    pub key: String,
}

impl Core {
    pub fn register_pages_module(&mut self) -> Result<()> {
        self.install_module(&manifest(), "", true)
    }

    fn pages_grant(&self, kind: &str) -> Result<Option<Value>> {
        let v: Option<String> = self
            .conn()
            .query_row(
                "SELECT value FROM module_grants WHERE module_id = ?1 AND kind = ?2",
                [MODULE_ID, kind],
                |r| r.get(0),
            )
            .optional()?;
        Ok(v.and_then(|s| serde_json::from_str(&s).ok()))
    }

    fn set_pages_grant(&mut self, kind: &str, value: Option<&Value>) -> Result<()> {
        self.conn().execute(
            "DELETE FROM module_grants WHERE module_id = ?1 AND kind = ?2",
            [MODULE_ID, kind],
        )?;
        if let Some(v) = value {
            self.conn().execute(
                "INSERT INTO module_grants(module_id, kind, value, granted_at) VALUES (?1, ?2, ?3, ?4)",
                rusqlite::params![MODULE_ID, kind, v.to_string(), crate::store::now_millis()],
            )?;
        }
        Ok(())
    }

    /// Set (or, with an empty address, forget) the pages server.
    pub fn pages_set_server(&mut self, url: &str, key: &str) -> Result<()> {
        let url = url.trim().trim_end_matches('/');
        if url.is_empty() {
            return self.set_pages_grant("server", None);
        }
        if !(url.starts_with("http://") || url.starts_with("https://"))
            || url.contains(char::is_whitespace)
            || url.len() > 300
        {
            return Err(Error::Invalid(format!("{url:?} is not an http(s) address")));
        }
        let key = key.trim();
        // An empty key keeps the one there is (changing only the address).
        let key = if key.is_empty() {
            self.pages_server()?.map(|c| c.key).unwrap_or_default()
        } else {
            key.to_string()
        };
        if key.len() < 8 || key.len() > 300 || key.contains(char::is_whitespace) {
            return Err(Error::Invalid("the publisher key is at least 8 characters (the pages server prints it when it starts)".into()));
        }
        self.set_pages_grant("server", Some(&json!({ "url": url, "key": key })))
    }

    pub fn pages_server(&self) -> Result<Option<Connection>> {
        Ok(self.pages_grant("server")?.and_then(|v| {
            Some(Connection {
                url: v["url"].as_str()?.to_string(),
                key: v["key"].as_str()?.to_string(),
            })
        }))
    }

    /// What's shared: `{ <slug>: { root, title, subtree, auto, … } }`.
    pub fn pages_shares(&self) -> Result<Value> {
        Ok(self
            .pages_grant("shares")?
            .filter(Value::is_object)
            .unwrap_or_else(|| json!({})))
    }

    /// Remember (or, with `null`, forget) one shared site.
    pub fn pages_set_share(&mut self, slug: &str, share: Value) -> Result<Value> {
        if slug.len() < 3
            || slug.len() > 64
            || !slug
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        {
            return Err(Error::Invalid(format!("{slug:?} is not a site name")));
        }
        let mut all: Map<String, Value> = self
            .pages_shares()?
            .as_object()
            .cloned()
            .unwrap_or_default();
        if share.is_null() {
            all.remove(slug);
        } else if share.is_object() && share.to_string().len() < 1_000_000 {
            all.insert(slug.to_string(), share);
        } else {
            return Err(Error::Invalid("a share is an object".into()));
        }
        let v = Value::Object(all);
        self.set_pages_grant("shares", Some(&v))?;
        Ok(v)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    #[test]
    fn server_and_shares() {
        let mut core = crate::core::Core::open_in_memory().unwrap();
        assert!(core.pages_server().unwrap().is_none());
        assert!(core.pages_set_server("ftp://x", "key-key-key").is_err());
        assert!(core
            .pages_set_server("https://pages.example.com/", "short")
            .is_err());
        core.pages_set_server("https://pages.example.com/", "publisher-key-1")
            .unwrap();
        assert_eq!(
            core.pages_server().unwrap().unwrap().url,
            "https://pages.example.com"
        );
        // A new address alone keeps the key.
        core.pages_set_server("https://p.example.com", "").unwrap();
        assert_eq!(core.pages_server().unwrap().unwrap().key, "publisher-key-1");
        core.pages_set_share("abc123", json!({ "root": "p1", "subtree": true }))
            .unwrap();
        core.pages_set_share("def456", json!({ "root": "p2" }))
            .unwrap();
        assert_eq!(core.pages_shares().unwrap()["abc123"]["root"], "p1");
        core.pages_set_share("abc123", serde_json::Value::Null)
            .unwrap();
        assert!(core.pages_shares().unwrap().get("abc123").is_none());
        assert!(core.pages_set_share("../x", json!({})).is_err());
        core.pages_set_server("", "").unwrap();
        assert!(core.pages_server().unwrap().is_none());
    }
}
