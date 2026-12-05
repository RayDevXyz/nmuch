//! The pages server over real HTTP: publishing, reading, menus, passwords, expiry, pictures.

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

const KEY: &str = "publisher-key-for-tests";

async fn start() -> String {
    let data = std::env::temp_dir().join(format!(
        "bw-pages-{}",
        format!("{:?}", std::time::SystemTime::now())
            .replace(|c: char| !c.is_ascii_alphanumeric(), "")
    ));
    let state = bw_pages::AppState::load(bw_pages::Config {
        data,
        key: KEY.into(),
    })
    .unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(listener, bw_pages::router(state))
            .await
            .unwrap()
    });
    addr.to_string()
}

struct Res {
    code: u16,
    head: String,
    body: String,
}

async fn req(addr: &str, method: &str, path: &str, headers: &[(&str, &str)], body: &[u8]) -> Res {
    let mut s = TcpStream::connect(addr).await.unwrap();
    let extra: String = headers
        .iter()
        .map(|(k, v)| format!("{k}: {v}\r\n"))
        .collect();
    let head = format!("{method} {path} HTTP/1.1\r\nHost: {addr}\r\n{extra}Content-Length: {}\r\nConnection: close\r\n\r\n", body.len());
    s.write_all(head.as_bytes()).await.unwrap();
    s.write_all(body).await.unwrap();
    let mut buf = vec![];
    s.read_to_end(&mut buf).await.unwrap();
    let text = String::from_utf8_lossy(&buf).to_string();
    let (head, body) = text
        .split_once("\r\n\r\n")
        .map(|(h, b)| (h.to_string(), b.to_string()))
        .unwrap_or_default();
    Res {
        code: head.split_whitespace().nth(1).unwrap().parse().unwrap(),
        head,
        body,
    }
}

const AUTH: (&str, &str) = ("Authorization", "Bearer publisher-key-for-tests");
const JSON: (&str, &str) = ("Content-Type", "application/json");

async fn put(addr: &str, path: &str, v: Value) -> Res {
    req(addr, "PUT", path, &[AUTH, JSON], v.to_string().as_bytes()).await
}
async fn get(addr: &str, path: &str) -> Res {
    req(addr, "GET", path, &[], b"").await
}

#[tokio::test]
async fn publish_a_section_and_read_it_without_an_account() {
    let addr = start().await;
    // Only BrainWaves (the key) publishes.
    assert_eq!(
        req(
            &addr,
            "PUT",
            "/api/sites/campaign-x",
            &[("Authorization", "Bearer nope"), JSON],
            b"{}"
        )
        .await
        .code,
        401
    );
    assert_eq!(req(&addr, "GET", "/api/sites", &[], b"").await.code, 401);

    let nav = json!([
        { "id": "home-1", "title": "Lost Mine", "icon": "🐉" },
        { "id": "npc-2", "title": "Sildar <script>", "parent": "home-1" },
        { "id": "loc-3", "title": "Phandalin", "parent": "home-1" },
    ]);
    let r = put(
        &addr,
        "/api/sites/campaign-x",
        json!({ "title": "Lost Mine", "home": "home-1", "nav": nav }),
    )
    .await;
    assert_eq!(r.code, 200, "{}", r.body);
    assert_eq!(
        serde_json::from_str::<Value>(&r.body).unwrap()["locked"],
        false
    );
    // Still being published: the page isn't there yet.
    assert_eq!(get(&addr, "/s/campaign-x").await.code, 404);
    for (id, html) in [
        (
            "home-1",
            "<h1 class=\"bw-title\">Lost Mine</h1><p>Our story.</p>",
        ),
        ("npc-2", "<p>A knight.</p>"),
        ("loc-3", "<p>A town.</p>"),
    ] {
        assert_eq!(
            put(
                &addr,
                &format!("/api/sites/campaign-x/pages/{id}"),
                json!({ "title": id, "html": html })
            )
            .await
            .code,
            204
        );
    }
    let home = get(&addr, "/s/campaign-x").await;
    assert_eq!(home.code, 200);
    assert!(home.body.contains("Our story."));
    // The menu: every page, titles escaped, the open one marked.
    assert!(home.body.contains("href=\"/s/campaign-x/npc-2\""));
    assert!(home.body.contains("Sildar &lt;script&gt;"));
    assert!(home.body.contains("class=\"on\""));
    // Safe to hand out: no scripts, no referrer, not indexed.
    let h = home.head.to_lowercase();
    assert!(h.contains("content-security-policy: default-src 'none'"));
    assert!(h.contains("referrer-policy: no-referrer"));
    assert!(h.contains("x-robots-tag: noindex"));
    assert_eq!(get(&addr, "/s/campaign-x/loc-3").await.code, 200);
    assert!(get(&addr, "/s/campaign-x/loc-3")
        .await
        .body
        .contains("A town."));
    assert_eq!(get(&addr, "/s/campaign-x/nope").await.code, 404);
    assert_eq!(get(&addr, "/s/other-site").await.code, 404);
    assert_eq!(get(&addr, "/assets/pages.css").await.code, 200);

    // A page left out of the menu is gone.
    let nav2 = json!([{ "id": "home-1", "title": "Lost Mine" }, { "id": "npc-2", "title": "Sildar", "parent": "home-1" }]);
    assert_eq!(
        put(
            &addr,
            "/api/sites/campaign-x",
            json!({ "title": "Lost Mine", "home": "home-1", "nav": nav2 })
        )
        .await
        .code,
        200
    );
    assert_eq!(get(&addr, "/s/campaign-x/loc-3").await.code, 404);
    // One page alone: no menu.
    put(
        &addr,
        "/api/sites/solo-page-1",
        json!({ "title": "Recipe", "nav": [{ "id": "p1", "title": "Recipe" }] }),
    )
    .await;
    put(
        &addr,
        "/api/sites/solo-page-1/pages/p1",
        json!({ "title": "Recipe", "html": "<p>Flour.</p>" }),
    )
    .await;
    let solo = get(&addr, "/s/solo-page-1").await;
    assert!(solo.body.contains("Flour.") && !solo.body.contains("site-menu"));

    let list: Value =
        serde_json::from_str(&req(&addr, "GET", "/api/sites", &[AUTH], b"").await.body).unwrap();
    assert_eq!(list.as_array().unwrap().len(), 2);
    assert_eq!(
        req(&addr, "DELETE", "/api/sites/solo-page-1", &[AUTH], b"")
            .await
            .code,
        204
    );
    assert_eq!(get(&addr, "/s/solo-page-1").await.code, 404);

    // Bad names never reach the disk.
    assert_eq!(
        put(
            &addr,
            "/api/sites/ab",
            json!({ "nav": [{ "id": "x", "title": "x" }] })
        )
        .await
        .code,
        400
    );
    assert_eq!(
        put(
            &addr,
            "/api/sites/campaign-x/pages/..%2Fx",
            json!({ "title": "x", "html": "" })
        )
        .await
        .code,
        400
    );
}

#[tokio::test]
async fn pictures_are_kept_by_their_hash() {
    let addr = start().await;
    put(
        &addr,
        "/api/sites/pics-site",
        json!({ "title": "P", "nav": [{ "id": "p", "title": "P" }] }),
    )
    .await;
    let png = b"\x89PNG\r\n\x1a\nnot really a png";
    let hash: String = Sha256::digest(png)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    let name = format!("{}.png", &hash[..32]);
    assert_eq!(
        req(
            &addr,
            "PUT",
            &format!("/api/sites/pics-site/assets/{name}"),
            &[AUTH],
            png
        )
        .await
        .code,
        204
    );
    // A name that isn't its content's hash.
    assert_eq!(
        req(
            &addr,
            "PUT",
            "/api/sites/pics-site/assets/0000000000000000aaaa.png",
            &[AUTH],
            png
        )
        .await
        .code,
        400
    );
    assert_eq!(
        req(
            &addr,
            "PUT",
            &format!("/api/sites/pics-site/assets/{}.html", &hash[..32]),
            &[AUTH],
            png
        )
        .await
        .code,
        400
    );
    let have: Value = serde_json::from_str(
        &req(&addr, "GET", "/api/sites/pics-site/assets", &[AUTH], b"")
            .await
            .body,
    )
    .unwrap();
    assert_eq!(have, json!([name]));
    let r = get(&addr, &format!("/s/pics-site/a/{name}")).await;
    assert_eq!(r.code, 200);
    assert!(r.head.to_lowercase().contains("content-type: image/png"));
    // Not listed when the site is published again: removed.
    put(
        &addr,
        "/api/sites/pics-site",
        json!({ "title": "P", "nav": [{ "id": "p", "title": "P" }], "assets": [] }),
    )
    .await;
    assert_eq!(
        get(&addr, &format!("/s/pics-site/a/{name}")).await.code,
        404
    );
}

#[tokio::test]
async fn passwords_and_expiry() {
    let addr = start().await;
    let nav = json!([{ "id": "p", "title": "Secret plans" }]);
    let r = put(
        &addr,
        "/api/sites/locked-site",
        json!({ "title": "Secret plans", "nav": nav, "password": "mellon" }),
    )
    .await;
    assert_eq!(
        serde_json::from_str::<Value>(&r.body).unwrap()["locked"],
        true
    );
    assert!(
        !r.body.contains("argon2"),
        "the hash never leaves the server"
    );
    put(
        &addr,
        "/api/sites/locked-site/pages/p",
        json!({ "title": "Secret plans", "html": "<p>Attack at dawn.</p>" }),
    )
    .await;
    let r = get(&addr, "/s/locked-site/p").await;
    assert_eq!(r.code, 401);
    assert!(r.body.contains("type=\"password\"") && !r.body.contains("Attack at dawn"));

    let form = ("Content-Type", "application/x-www-form-urlencoded");
    let wrong = req(
        &addr,
        "POST",
        "/s/locked-site/unlock",
        &[form],
        b"password=friend&next=p",
    )
    .await;
    assert_eq!(wrong.code, 401);
    assert!(wrong.body.contains("not the password"));
    let right = req(
        &addr,
        "POST",
        "/s/locked-site/unlock",
        &[form],
        b"password=mellon&next=p",
    )
    .await;
    assert_eq!(right.code, 303);
    assert!(right.head.contains("location: /s/locked-site/p"));
    let cookie = right
        .head
        .lines()
        .find(|l| l.to_lowercase().starts_with("set-cookie:"))
        .unwrap()
        .split_once(':')
        .unwrap()
        .1
        .trim()
        .split(';')
        .next()
        .unwrap()
        .to_string();
    assert!(right.head.to_lowercase().contains("httponly"));
    let open = req(
        &addr,
        "GET",
        "/s/locked-site/p",
        &[("Cookie", &cookie)],
        b"",
    )
    .await;
    assert_eq!(open.code, 200);
    assert!(open.body.contains("Attack at dawn."));
    // A new password: the old cookie stops working.
    put(
        &addr,
        "/api/sites/locked-site",
        json!({ "title": "Secret plans", "nav": nav, "password": "speak-friend" }),
    )
    .await;
    assert_eq!(
        req(
            &addr,
            "GET",
            "/s/locked-site/p",
            &[("Cookie", &cookie)],
            b""
        )
        .await
        .code,
        401
    );
    // No password: open to anyone with the link; republishing without `password` keeps that.
    put(
        &addr,
        "/api/sites/locked-site",
        json!({ "title": "Secret plans", "nav": nav, "password": null }),
    )
    .await;
    assert_eq!(get(&addr, "/s/locked-site/p").await.code, 200);

    // Expired: gone, for everyone. Clearing the date opens it again.
    put(
        &addr,
        "/api/sites/locked-site",
        json!({ "title": "Secret plans", "nav": nav, "expires": bw_pages::now() - 1000 }),
    )
    .await;
    let r = get(&addr, "/s/locked-site/p").await;
    assert_eq!(r.code, 410);
    assert!(r.body.contains("expired"));
    put(
        &addr,
        "/api/sites/locked-site",
        json!({ "title": "Secret plans", "nav": nav, "expires": bw_pages::now() + 86_400_000 }),
    )
    .await;
    assert_eq!(get(&addr, "/s/locked-site/p").await.code, 200);
}

#[test]
fn dates_for_people() {
    assert_eq!(bw_pages::day(0), "1 January 1970");
    assert_eq!(bw_pages::day(1_796_342_400_000), "4 December 2026");
}
