//! `bw-pages`: the BrainWaves pages server. Pages (and whole sections of pages) you share from
//! BrainWaves are published here as read-only web pages, at a link only you hand out.
//!
//! - **A site** is what one Share makes: one page, or a page with its sub-pages (a menu links
//!   them). Its address is `/s/<slug>`; each page is `/s/<slug>/<page id>`. The slug is random
//!   (unguessable) unless you choose one.
//! - **BrainWaves publishes** with the publisher key (`Authorization: Bearer <key>`): the site's
//!   title, menu, password and expiry, each page's HTML, and its pictures (by content hash, so
//!   each is uploaded once).
//! - **Readers** need nothing: no account, no JavaScript. A site with a password asks for it once
//!   (a cookie remembers it for 30 days); an expired site answers "this link has expired".
//!
//! The HTML comes from BrainWaves (the owner). Pages are served with a strict Content Security
//! Policy all the same: no scripts run, nothing but pictures loads from elsewhere (BrainWaves
//! copies a page's pictures here when it can), and links don't pass the secret address on
//! (`Referrer-Policy: no-referrer`). Pages are marked `noindex`.

use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::Argon2;
use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, Form, Path as UrlPath, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Redirect, Response};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use rand::Rng;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

const MAX_SITES: usize = 2000;
const MAX_PAGES: usize = 3000;
const MAX_HTML: usize = 8 * 1024 * 1024;
const MAX_ASSET: usize = 16 * 1024 * 1024;
const COOKIE_DAYS: u64 = 30;
const CSS: &str = include_str!("../assets/pages.css");

pub struct Config {
    pub data: PathBuf,
    /// The key BrainWaves publishes with.
    pub key: String,
}

/// One entry of a site's menu: a page, and the page it sits under (the menu is a tree).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct NavItem {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub icon: String,
    #[serde(default)]
    pub parent: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Site {
    pub slug: String,
    pub title: String,
    /// The page `/s/<slug>` opens.
    pub home: String,
    pub nav: Vec<NavItem>,
    /// Argon2 hash; never sent back.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub password: Option<String>,
    /// Milliseconds since 1970; after it the link stops working.
    #[serde(default)]
    pub expires: Option<u64>,
    pub created: u64,
    pub updated: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Page {
    pub title: String,
    #[serde(default)]
    pub icon: String,
    pub html: String,
    #[serde(default)]
    pub updated: u64,
}

struct Inner {
    cfg: Config,
    /// Signs the "this browser knows the password" cookies.
    secret: String,
    sites: Mutex<BTreeMap<String, Site>>,
    /// Wrong passwords per site: (count, since).
    fails: Mutex<HashMap<String, (u32, u64)>>,
}

#[derive(Clone)]
pub struct AppState(Arc<Inner>);

pub fn now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn random(n: usize) -> String {
    rand::thread_rng()
        .sample_iter(&rand::distributions::Alphanumeric)
        .take(n)
        .map(char::from)
        .collect()
}

/// Write a file whole or not at all.
fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let tmp = path.with_extension(format!("tmp{}", random(6)));
    std::fs::write(&tmp, bytes)?;
    std::fs::rename(&tmp, path)
}

pub fn valid_slug(s: &str) -> bool {
    (3..=64).contains(&s.len())
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        && !s.starts_with('-')
}
pub fn valid_id(s: &str) -> bool {
    (1..=80).contains(&s.len())
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}
/// `<content hash>.<ext>`, a picture type.
pub fn asset_type(name: &str) -> Option<&'static str> {
    let (hash, ext) = name.split_once('.')?;
    if !(16..=64).contains(&hash.len()) || !hash.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    Some(match ext {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "svg" => "image/svg+xml",
        _ => return None,
    })
}

impl AppState {
    pub fn load(cfg: Config) -> std::io::Result<Self> {
        let sites_dir = cfg.data.join("sites");
        std::fs::create_dir_all(&sites_dir)?;
        let secret_file = cfg.data.join("secret.txt");
        let secret = match std::fs::read_to_string(&secret_file)
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| s.len() >= 32)
        {
            Some(s) => s,
            None => {
                let s = random(48);
                write_atomic(&secret_file, s.as_bytes())?;
                s
            }
        };
        let mut sites = BTreeMap::new();
        for entry in std::fs::read_dir(&sites_dir)?.flatten() {
            let Ok(bytes) = std::fs::read(entry.path().join("site.json")) else {
                continue;
            };
            if let Ok(site) = serde_json::from_slice::<Site>(&bytes) {
                if valid_slug(&site.slug) {
                    sites.insert(site.slug.clone(), site);
                }
            }
        }
        Ok(Self(Arc::new(Inner {
            cfg,
            secret,
            sites: Mutex::new(sites),
            fails: Mutex::new(HashMap::new()),
        })))
    }

    fn dir(&self, slug: &str) -> PathBuf {
        self.0.cfg.data.join("sites").join(slug)
    }
    fn is_publisher(&self, headers: &HeaderMap) -> bool {
        let given = headers
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer "))
            .unwrap_or("")
            .trim();
        // Compared as hashes: the time it takes says nothing about the key.
        !given.is_empty()
            && Sha256::digest(given.as_bytes()) == Sha256::digest(self.0.cfg.key.as_bytes())
    }
    fn site(&self, slug: &str) -> Option<Site> {
        self.0.sites.lock().unwrap().get(slug).cloned()
    }
    fn save_site(&self, site: &Site) -> std::io::Result<()> {
        write_atomic(
            &self.dir(&site.slug).join("site.json"),
            &serde_json::to_vec_pretty(site).unwrap_or_default(),
        )
    }
    fn page(&self, slug: &str, id: &str) -> Option<Page> {
        let bytes = std::fs::read(self.dir(slug).join("pages").join(format!("{id}.json"))).ok()?;
        serde_json::from_slice(&bytes).ok()
    }
    /// The cookie that says this browser knows the site's password (changes with the password).
    fn pass_token(&self, site: &Site) -> String {
        let h = Sha256::digest(
            format!(
                "{}:{}:{}",
                self.0.secret,
                site.slug,
                site.password.as_deref().unwrap_or("")
            )
            .as_bytes(),
        );
        h.iter().map(|b| format!("{b:02x}")).collect()
    }
}

pub fn router(state: AppState) -> Router {
    Router::new()
        .route("/", get(landing))
        .route("/health", get(|| async { "ok" }))
        .route("/assets/pages.css", get(css))
        .route("/api/sites", get(api_list))
        .route(
            "/api/sites/{slug}",
            get(api_site).put(api_put_site).delete(api_delete_site),
        )
        .route(
            "/api/sites/{slug}/pages/{id}",
            put(api_put_page).delete(api_delete_page),
        )
        .route("/api/sites/{slug}/assets", get(api_assets))
        .route("/api/sites/{slug}/assets/{name}", put(api_put_asset))
        .route("/s/{slug}", get(view_home))
        .route("/s/{slug}/", get(view_home))
        .route("/s/{slug}/unlock", post(unlock))
        .route("/s/{slug}/a/{name}", get(view_asset))
        .route("/s/{slug}/{id}", get(view_page))
        .layer(DefaultBodyLimit::max(MAX_ASSET + 1024 * 1024))
        .with_state(state)
}

fn err(code: StatusCode, msg: &str) -> Response {
    (code, Json(json!({ "error": msg }))).into_response()
}

// ---------------------------------------------------------------- publishing (BrainWaves)

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SiteView<'a> {
    slug: &'a str,
    title: &'a str,
    home: &'a str,
    nav: &'a [NavItem],
    locked: bool,
    expires: Option<u64>,
    created: u64,
    updated: u64,
}
fn view(s: &Site) -> SiteView<'_> {
    SiteView {
        slug: &s.slug,
        title: &s.title,
        home: &s.home,
        nav: &s.nav,
        locked: s.password.is_some(),
        expires: s.expires,
        created: s.created,
        updated: s.updated,
    }
}

async fn api_list(State(s): State<AppState>, headers: HeaderMap) -> Response {
    if !s.is_publisher(&headers) {
        return err(StatusCode::UNAUTHORIZED, "wrong publisher key");
    }
    let sites = s.0.sites.lock().unwrap();
    Json(sites.values().map(view).collect::<Vec<_>>()).into_response()
}

async fn api_site(
    State(s): State<AppState>,
    headers: HeaderMap,
    UrlPath(slug): UrlPath<String>,
) -> Response {
    if !s.is_publisher(&headers) {
        return err(StatusCode::UNAUTHORIZED, "wrong publisher key");
    }
    match s.site(&slug) {
        Some(site) => Json(view(&site)).into_response(),
        None => err(StatusCode::NOT_FOUND, "no such site"),
    }
}

/// Make or change a site: `{ title, home, nav, password?, expires?, assets? }`. A missing
/// `password` keeps it, `null` or `""` removes it; the same for `expires`. Pages no longer in
/// `nav` are removed; with `assets`, pictures not listed are removed too.
async fn api_put_site(
    State(s): State<AppState>,
    headers: HeaderMap,
    UrlPath(slug): UrlPath<String>,
    Json(body): Json<Value>,
) -> Response {
    if !s.is_publisher(&headers) {
        return err(StatusCode::UNAUTHORIZED, "wrong publisher key");
    }
    if !valid_slug(&slug) {
        return err(
            StatusCode::BAD_REQUEST,
            "a site's name is 3 to 64 letters, digits, - or _",
        );
    }
    let nav: Vec<NavItem> = match serde_json::from_value(body["nav"].clone()) {
        Ok(n) => n,
        Err(_) => {
            return err(
                StatusCode::BAD_REQUEST,
                "nav: a list of { id, title, icon, parent }",
            )
        }
    };
    if nav.is_empty()
        || nav.len() > MAX_PAGES
        || nav
            .iter()
            .any(|n| !valid_id(&n.id) || n.title.len() > 500 || n.icon.len() > 200)
    {
        return err(
            StatusCode::BAD_REQUEST,
            "nav: 1 to 3000 pages with valid ids",
        );
    }
    let home = body["home"].as_str().unwrap_or(&nav[0].id).to_string();
    if !nav.iter().any(|n| n.id == home) {
        return err(StatusCode::BAD_REQUEST, "home isn't one of the pages");
    }
    let title = body["title"]
        .as_str()
        .unwrap_or("")
        .chars()
        .take(300)
        .collect::<String>();
    let old = s.site(&slug);
    if old.is_none() && s.0.sites.lock().unwrap().len() >= MAX_SITES {
        return err(
            StatusCode::INSUFFICIENT_STORAGE,
            "this pages server has no room for more sites",
        );
    }
    let password = match body.get("password") {
        None => old.as_ref().and_then(|o| o.password.clone()),
        Some(Value::String(p)) if !p.is_empty() => {
            if p.chars().count() < 4 || p.len() > 200 {
                return err(StatusCode::BAD_REQUEST, "a password is 4 to 200 characters");
            }
            let salt = SaltString::generate(&mut rand::thread_rng());
            match Argon2::default().hash_password(p.as_bytes(), &salt) {
                Ok(h) => Some(h.to_string()),
                Err(e) => return err(StatusCode::INTERNAL_SERVER_ERROR, &e.to_string()),
            }
        }
        Some(_) => None,
    };
    let expires = match body.get("expires") {
        None => old.as_ref().and_then(|o| o.expires),
        Some(v) => v.as_u64(),
    };
    let t = now();
    let site = Site {
        slug: slug.clone(),
        title,
        home,
        nav,
        password,
        expires,
        created: old.as_ref().map_or(t, |o| o.created),
        updated: t,
    };
    if let Err(e) = s.save_site(&site) {
        return err(
            StatusCode::INTERNAL_SERVER_ERROR,
            &format!("could not save: {e}"),
        );
    }
    // Pages and pictures that aren't part of it any more.
    let dir = s.dir(&slug);
    if let Ok(files) = std::fs::read_dir(dir.join("pages")) {
        for f in files.flatten() {
            let name = f.file_name().to_string_lossy().to_string();
            let id = name.strip_suffix(".json").unwrap_or(&name);
            if !site.nav.iter().any(|n| n.id == id) {
                let _ = std::fs::remove_file(f.path());
            }
        }
    }
    if let Some(keep) = body["assets"].as_array() {
        let keep: Vec<&str> = keep.iter().filter_map(Value::as_str).collect();
        if let Ok(files) = std::fs::read_dir(dir.join("assets")) {
            for f in files.flatten() {
                if !keep.contains(&f.file_name().to_string_lossy().as_ref()) {
                    let _ = std::fs::remove_file(f.path());
                }
            }
        }
    }
    s.0.sites.lock().unwrap().insert(slug, site.clone());
    Json(view(&site)).into_response()
}

async fn api_delete_site(
    State(s): State<AppState>,
    headers: HeaderMap,
    UrlPath(slug): UrlPath<String>,
) -> Response {
    if !s.is_publisher(&headers) {
        return err(StatusCode::UNAUTHORIZED, "wrong publisher key");
    }
    if !valid_slug(&slug) {
        return err(StatusCode::BAD_REQUEST, "bad name");
    }
    s.0.sites.lock().unwrap().remove(&slug);
    let _ = std::fs::remove_dir_all(s.dir(&slug));
    StatusCode::NO_CONTENT.into_response()
}

#[derive(Deserialize)]
struct PutPage {
    title: String,
    #[serde(default)]
    icon: String,
    html: String,
}

async fn api_put_page(
    State(s): State<AppState>,
    headers: HeaderMap,
    UrlPath((slug, id)): UrlPath<(String, String)>,
    Json(p): Json<PutPage>,
) -> Response {
    if !s.is_publisher(&headers) {
        return err(StatusCode::UNAUTHORIZED, "wrong publisher key");
    }
    if !valid_slug(&slug) || !valid_id(&id) {
        return err(StatusCode::BAD_REQUEST, "bad name");
    }
    if p.html.len() > MAX_HTML || p.title.len() > 500 || p.icon.len() > 200 {
        return err(
            StatusCode::PAYLOAD_TOO_LARGE,
            "that page is too large to publish",
        );
    }
    let page = Page {
        title: p.title,
        icon: p.icon,
        html: p.html,
        updated: now(),
    };
    match write_atomic(
        &s.dir(&slug).join("pages").join(format!("{id}.json")),
        &serde_json::to_vec(&page).unwrap_or_default(),
    ) {
        Ok(()) => {
            // The site shows when it last changed.
            let mut sites = s.0.sites.lock().unwrap();
            if let Some(site) = sites.get_mut(&slug) {
                site.updated = page.updated;
                let site = site.clone();
                drop(sites);
                let _ = s.save_site(&site);
            }
            StatusCode::NO_CONTENT.into_response()
        }
        Err(e) => err(
            StatusCode::INTERNAL_SERVER_ERROR,
            &format!("could not save: {e}"),
        ),
    }
}

async fn api_delete_page(
    State(s): State<AppState>,
    headers: HeaderMap,
    UrlPath((slug, id)): UrlPath<(String, String)>,
) -> Response {
    if !s.is_publisher(&headers) {
        return err(StatusCode::UNAUTHORIZED, "wrong publisher key");
    }
    if !valid_slug(&slug) || !valid_id(&id) {
        return err(StatusCode::BAD_REQUEST, "bad name");
    }
    let _ = std::fs::remove_file(s.dir(&slug).join("pages").join(format!("{id}.json")));
    StatusCode::NO_CONTENT.into_response()
}

/// The pictures a site has (so BrainWaves uploads only new ones).
async fn api_assets(
    State(s): State<AppState>,
    headers: HeaderMap,
    UrlPath(slug): UrlPath<String>,
) -> Response {
    if !s.is_publisher(&headers) {
        return err(StatusCode::UNAUTHORIZED, "wrong publisher key");
    }
    if !valid_slug(&slug) {
        return err(StatusCode::BAD_REQUEST, "bad name");
    }
    let names: Vec<String> = std::fs::read_dir(s.dir(&slug).join("assets"))
        .map(|d| {
            d.flatten()
                .map(|f| f.file_name().to_string_lossy().to_string())
                .filter(|n| asset_type(n).is_some())
                .collect()
        })
        .unwrap_or_default();
    Json(names).into_response()
}

/// A picture, as raw bytes. Its name is its SHA-256 (checked), so the same picture is kept once.
async fn api_put_asset(
    State(s): State<AppState>,
    headers: HeaderMap,
    UrlPath((slug, name)): UrlPath<(String, String)>,
    body: Bytes,
) -> Response {
    if !s.is_publisher(&headers) {
        return err(StatusCode::UNAUTHORIZED, "wrong publisher key");
    }
    if !valid_slug(&slug) || asset_type(&name).is_none() {
        return err(
            StatusCode::BAD_REQUEST,
            "a picture's name is <sha-256>.<png|jpg|gif|webp|avif|svg>",
        );
    }
    if body.len() > MAX_ASSET {
        return err(StatusCode::PAYLOAD_TOO_LARGE, "that picture is too large");
    }
    let hash: String = Sha256::digest(&body)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    let given = name
        .split_once('.')
        .map(|(h, _)| h.to_ascii_lowercase())
        .unwrap_or_default();
    if !hash.starts_with(&given) {
        return err(
            StatusCode::BAD_REQUEST,
            "the picture doesn't match its name",
        );
    }
    match write_atomic(&s.dir(&slug).join("assets").join(&name), &body) {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(e) => err(
            StatusCode::INTERNAL_SERVER_ERROR,
            &format!("could not save: {e}"),
        ),
    }
}

// ---------------------------------------------------------------- reading (anyone with the link)

fn esc(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// Headers for every page a reader sees.
fn page_headers(status: StatusCode, html: String) -> Response {
    let mut r = (status, html).into_response();
    let h = r.headers_mut();
    h.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("text/html; charset=utf-8"),
    );
    h.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static("default-src 'none'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'self'"),
    );
    h.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    h.insert(
        "x-robots-tag",
        HeaderValue::from_static("noindex, nofollow"),
    );
    h.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    r
}

fn shell(title: &str, body: &str) -> String {
    format!(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><meta name=\"robots\" content=\"noindex, nofollow\"><meta name=\"referrer\" content=\"no-referrer\"><title>{}</title><link rel=\"stylesheet\" href=\"/assets/pages.css\"></head><body>{body}</body></html>",
        esc(title)
    )
}

fn notice(status: StatusCode, title: &str, text: &str) -> Response {
    page_headers(
        status,
        shell(
            title,
            &format!(
                "<main class=\"notice\"><h1>{}</h1><p>{}</p></main>",
                esc(title),
                esc(text)
            ),
        ),
    )
}

fn not_found() -> Response {
    notice(
        StatusCode::NOT_FOUND,
        "Nothing here",
        "This link doesn't lead to a page (any more). Ask whoever shared it for a new one.",
    )
}

/// A date for people: "4 December 2026".
pub fn day(ms: u64) -> String {
    // Days since 1970 → civil date (Howard Hinnant's algorithm).
    let z = (ms / 86_400_000) as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    const MONTHS: [&str; 12] = [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
    ];
    format!("{d} {} {y}", MONTHS[(m - 1) as usize])
}

fn has_cookie(headers: &HeaderMap, name: &str, value: &str) -> bool {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .any(|c| {
            c.trim()
                .split_once('=')
                .is_some_and(|(k, v)| k == name && v == value)
        })
}
fn cookie_name(slug: &str) -> String {
    format!("bwp_{}", slug.replace('-', "_"))
}

enum Access {
    Open(Site),
    Denied(Response),
}

/// Whether this reader may see the site (it exists, hasn't expired, and they know the password).
fn access(s: &AppState, slug: &str, headers: &HeaderMap, next: &str) -> Access {
    let Some(site) = s.site(slug) else {
        return Access::Denied(not_found());
    };
    if site.expires.is_some_and(|e| now() > e) {
        return Access::Denied(notice(
            StatusCode::GONE,
            "This link has expired",
            "Ask whoever shared it for a new one.",
        ));
    }
    if site.password.is_some() && !has_cookie(headers, &cookie_name(slug), &s.pass_token(&site)) {
        return Access::Denied(lock_page(&site, next, ""));
    }
    Access::Open(site)
}

fn lock_page(site: &Site, next: &str, error: &str) -> Response {
    let body = format!(
        "<main class=\"notice lock\"><div class=\"lock-icon\">🔒</div><h1>{}</h1><p>This page is protected. Enter the password you were given.</p>\
         <form method=\"post\" action=\"/s/{}/unlock\"><input type=\"hidden\" name=\"next\" value=\"{}\"><input type=\"password\" name=\"password\" autocomplete=\"current-password\" placeholder=\"Password\" autofocus required>\
         <button type=\"submit\">Open</button></form>{}</main>",
        esc(&site.title),
        esc(&site.slug),
        esc(next),
        if error.is_empty() { String::new() } else { format!("<p class=\"error\">{}</p>", esc(error)) }
    );
    page_headers(StatusCode::UNAUTHORIZED, shell(&site.title, &body))
}

#[derive(Deserialize)]
struct UnlockForm {
    password: String,
    #[serde(default)]
    next: String,
}

async fn unlock(
    State(s): State<AppState>,
    headers: HeaderMap,
    UrlPath(slug): UrlPath<String>,
    Form(f): Form<UnlockForm>,
) -> Response {
    let Some(site) = s.site(&slug) else {
        return not_found();
    };
    let Some(hash) = site.password.clone() else {
        return Redirect::to(&format!("/s/{slug}")).into_response();
    };
    // Ten wrong passwords: wait ten minutes.
    let t = now();
    {
        let mut fails = s.0.fails.lock().unwrap();
        let f = fails.entry(slug.clone()).or_insert((0, t));
        if t - f.1 > 600_000 {
            *f = (0, t);
        }
        if f.0 >= 10 {
            return notice(
                StatusCode::TOO_MANY_REQUESTS,
                "Too many tries",
                "Wait a few minutes, then try the password again.",
            );
        }
    }
    let ok = tokio::task::spawn_blocking(move || {
        PasswordHash::new(&hash).is_ok_and(|h| {
            Argon2::default()
                .verify_password(f.password.as_bytes(), &h)
                .is_ok()
        })
    })
    .await
    .unwrap_or(false);
    let next = if valid_id(&f.next) {
        format!("/s/{slug}/{}", f.next)
    } else {
        format!("/s/{slug}")
    };
    if !ok {
        s.0.fails
            .lock()
            .unwrap()
            .entry(slug.clone())
            .or_insert((0, t))
            .0 += 1;
        return lock_page(&site, &f.next, "That's not the password.");
    }
    let secure = headers
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok())
        == Some("https");
    let cookie = format!(
        "{}={}; Path=/s/{slug}; Max-Age={}; HttpOnly; SameSite=Lax{}",
        cookie_name(&slug),
        s.pass_token(&site),
        COOKIE_DAYS * 86_400,
        if secure { "; Secure" } else { "" }
    );
    let mut r = Redirect::to(&next).into_response();
    if let Ok(v) = HeaderValue::from_str(&cookie) {
        r.headers_mut().insert(header::SET_COOKIE, v);
    }
    r
}

/// The site's menu: the pages as a tree, the open one marked.
fn menu(site: &Site, current: &str) -> String {
    let ids: Vec<&str> = site.nav.iter().map(|n| n.id.as_str()).collect();
    fn items(
        site: &Site,
        ids: &[&str],
        parent: Option<&str>,
        current: &str,
        depth: usize,
    ) -> String {
        let kids: Vec<&NavItem> = site
            .nav
            .iter()
            .filter(|n| match (parent, n.parent.as_deref()) {
                (None, p) => p.is_none_or(|p| !ids.contains(&p)),
                (Some(a), Some(b)) => a == b,
                _ => false,
            })
            .collect();
        if kids.is_empty() || depth > 12 {
            return String::new();
        }
        let mut out = String::from("<ul>");
        for n in kids {
            let icon = if n.icon.is_empty() || n.icon.len() > 16 {
                String::new()
            } else {
                format!("<span class=\"ic\">{}</span>", esc(&n.icon))
            };
            out.push_str(&format!(
                "<li><a href=\"/s/{}/{}\"{}>{icon}<span>{}</span></a>{}</li>",
                esc(&site.slug),
                esc(&n.id),
                if n.id == current {
                    " class=\"on\" aria-current=\"page\""
                } else {
                    ""
                },
                esc(if n.title.is_empty() {
                    "Untitled"
                } else {
                    &n.title
                }),
                items(site, ids, Some(&n.id), current, depth + 1)
            ));
        }
        out.push_str("</ul>");
        out
    }
    items(site, &ids, None, current, 0)
}

fn render(site: &Site, id: &str, page: &Page) -> String {
    let many = site.nav.len() > 1;
    let nav = if many {
        format!("<details class=\"site-menu\" open><summary>Pages</summary><nav aria-label=\"Pages\">{}</nav></details>", menu(site, id))
    } else {
        String::new()
    };
    let title = if page.title.is_empty() {
        "Untitled"
    } else {
        &page.title
    };
    let head = if many {
        format!(
            "<header class=\"site-bar\"><a class=\"site-name\" href=\"/s/{}\">{}</a></header>",
            esc(&site.slug),
            esc(&site.title)
        )
    } else {
        String::new()
    };
    let body = format!(
        "{head}<div class=\"layout{}\">{nav}<main class=\"page\"><article>{}</article><footer class=\"site-foot\">Updated {} · Shared from BrainWaves</footer></main></div>",
        if many { " with-menu" } else { "" },
        page.html,
        day(page.updated.max(1)),
    );
    shell(
        &if many && site.title != title {
            format!("{title} · {}", site.title)
        } else {
            title.to_string()
        },
        &body,
    )
}

async fn view_home(
    State(s): State<AppState>,
    headers: HeaderMap,
    UrlPath(slug): UrlPath<String>,
) -> Response {
    let site = match access(&s, &slug, &headers, "") {
        Access::Open(site) => site,
        Access::Denied(r) => return r,
    };
    match s.page(&slug, &site.home) {
        Some(p) => page_headers(StatusCode::OK, render(&site, &site.home.clone(), &p)),
        None => notice(
            StatusCode::NOT_FOUND,
            &site.title,
            "This page is still being published. Try again in a moment.",
        ),
    }
}

async fn view_page(
    State(s): State<AppState>,
    headers: HeaderMap,
    UrlPath((slug, id)): UrlPath<(String, String)>,
) -> Response {
    if !valid_id(&id) {
        return not_found();
    }
    let site = match access(&s, &slug, &headers, &id) {
        Access::Open(site) => site,
        Access::Denied(r) => return r,
    };
    if !site.nav.iter().any(|n| n.id == id) {
        return not_found();
    }
    match s.page(&slug, &id) {
        Some(p) => page_headers(StatusCode::OK, render(&site, &id, &p)),
        None => not_found(),
    }
}

async fn view_asset(
    State(s): State<AppState>,
    headers: HeaderMap,
    UrlPath((slug, name)): UrlPath<(String, String)>,
) -> Response {
    let Some(mime) = asset_type(&name) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let site = match access(&s, &slug, &headers, "") {
        Access::Open(site) => site,
        Access::Denied(_) => return StatusCode::NOT_FOUND.into_response(),
    };
    match tokio::fs::read(s.dir(&slug).join("assets").join(&name)).await {
        Ok(bytes) => {
            let cache = if site.password.is_some() {
                "private, max-age=86400"
            } else {
                "public, max-age=31536000, immutable"
            };
            let mut r = bytes.into_response();
            let h = r.headers_mut();
            h.insert(header::CONTENT_TYPE, HeaderValue::from_static(mime));
            h.insert(header::CACHE_CONTROL, HeaderValue::from_static(cache));
            h.insert(
                header::X_CONTENT_TYPE_OPTIONS,
                HeaderValue::from_static("nosniff"),
            );
            // A drawing (SVG) is a picture, never a page that runs anything.
            h.insert(
                header::CONTENT_SECURITY_POLICY,
                HeaderValue::from_static(
                    "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox",
                ),
            );
            r
        }
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn css() -> Response {
    (
        [
            (header::CONTENT_TYPE, "text/css; charset=utf-8"),
            (header::CACHE_CONTROL, "public, max-age=3600"),
        ],
        CSS,
    )
        .into_response()
}

async fn landing() -> Response {
    notice(
        StatusCode::OK,
        "BrainWaves pages",
        "Pages shared from BrainWaves live here. Open the link you were given.",
    )
}
