//! The table server end to end: a DM and players over real WebSockets.

use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{connect_async, MaybeTlsStream, WebSocketStream};

type Ws = WebSocketStream<MaybeTlsStream<TcpStream>>;
const KEY: &str = "test-dm-key-123";

async fn start(data: &std::path::Path) -> (String, bw_table::AppState) {
    let state = bw_table::AppState::load(bw_table::Config { data: data.to_path_buf(), dm_key: KEY.into() }).unwrap();
    let app = bw_table::router(state.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (format!("127.0.0.1:{}", addr.port()), state)
}

fn temp() -> std::path::PathBuf {
    let d = std::env::temp_dir().join(format!("bw-table-{}", rand_suffix()));
    std::fs::create_dir_all(&d).unwrap();
    d
}
fn rand_suffix() -> String {
    format!("{:?}", std::time::SystemTime::now()).replace(|c: char| !c.is_ascii_alphanumeric(), "")
}

async fn http(addr: &str, method: &str, path: &str, auth: Option<&str>, body: &str) -> (u16, String) {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let mut s = TcpStream::connect(addr).await.unwrap();
    let auth = auth.map(|k| format!("Authorization: Bearer {k}\r\n")).unwrap_or_default();
    let req = format!("{method} {path} HTTP/1.1\r\nHost: {addr}\r\n{auth}Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
    s.write_all(req.as_bytes()).await.unwrap();
    let mut buf = vec![];
    s.read_to_end(&mut buf).await.unwrap();
    let text = String::from_utf8_lossy(&buf).to_string();
    let code = text.split_whitespace().nth(1).unwrap().parse().unwrap();
    let body = text.split_once("\r\n\r\n").map(|(_, b)| b.to_string()).unwrap_or_default();
    (code, body)
}

async fn room(addr: &str) -> String {
    let (code, body) = http(addr, "POST", "/api/rooms", Some(KEY), r#"{"name":"Goblin ambush"}"#).await;
    assert_eq!(code, 200);
    serde_json::from_str::<Value>(&body).unwrap()["code"].as_str().unwrap().to_string()
}

async fn join(addr: &str, room: &str, q: &str) -> Ws {
    connect_async(format!("ws://{addr}/ws/{room}?{q}")).await.unwrap().0
}

async fn send(ws: &mut Ws, v: Value) {
    ws.send(Message::Text(v.to_string().into())).await.unwrap();
}

/// The next message of type `t` (others are skipped), or None after a short wait.
async fn next(ws: &mut Ws, t: &str) -> Option<Value> {
    let deadline = tokio::time::Instant::now() + Duration::from_millis(1500);
    loop {
        let left = deadline.saturating_duration_since(tokio::time::Instant::now());
        let m = tokio::time::timeout(left, ws.next()).await.ok()??.ok()?;
        if let Message::Text(text) = m {
            let v: Value = serde_json::from_str(&text).unwrap();
            if v["t"] == t {
                return Some(v);
            }
        }
    }
}

/** The next message of type `t` that also passes `ok`. */
async fn next_where(ws: &mut Ws, t: &str, ok: impl Fn(&Value) -> bool) -> Option<Value> {
    for _ in 0..20 {
        let v = next(ws, t).await?;
        if ok(&v) {
            return Some(v);
        }
    }
    None
}

/** Characters in a party message that are this player's own (whole sheets). */
fn own(v: &Value) -> Vec<Value> {
    v.as_array().map(|a| a.iter().filter(|c| c["mine"] == true).cloned().collect()).unwrap_or_default()
}
/** No character in a party message carries a sheet. */
fn no_sheets(v: &Value) -> bool {
    v.as_array().is_some_and(|a| a.iter().all(|c| c.get("sheet").is_none() && c["mine"] == false))
}

fn scene() -> Value {
    json!({
        "title": "Goblin ambush",
        "image": null,
        "grid": { "size": 70, "show": true },
        "fog": true,
        "reveals": [{ "x": 0, "y": 0, "w": 700, "h": 490 }],
        "tokens": [
            { "id": "hero", "name": "Maho", "x": 70, "y": 70, "w": 70, "h": 70, "player": true, "hp": 7, "maxHp": 7 },
            { "id": "gob", "name": "Goblin", "x": 280, "y": 70, "w": 70, "h": 70 }
        ]
    })
}

#[tokio::test]
async fn players_see_the_scene_ping_draw_and_ask_the_dm_to_move() {
    let data = temp();
    let (addr, _) = start(&data).await;

    // Only the DM makes rooms; a wrong key gets nowhere.
    assert_eq!(http(&addr, "POST", "/api/rooms", Some("nope"), "{}").await.0, 401);
    assert_eq!(http(&addr, "POST", "/api/rooms", None, "{}").await.0, 401);
    let code = room(&addr).await;
    assert!(connect_async(format!("ws://{addr}/ws/{code}?key=wrong-key")).await.is_err());
    assert!(connect_async(format!("ws://{addr}/ws/doesnotexist?name=x")).await.is_err());

    let mut dm = join(&addr, &code, &format!("key={KEY}")).await;
    assert_eq!(next(&mut dm, "welcome").await.unwrap()["you"]["dm"], json!(true));
    send(&mut dm, json!({ "t": "scene", "scene": scene() })).await;

    let mut ray = join(&addr, &code, "name=Ray").await;
    let w = next(&mut ray, "welcome").await.unwrap();
    assert_eq!((w["you"]["dm"].clone(), w["room"]["name"].clone(), w["dmOnline"].clone()), (json!(false), json!("Goblin ambush"), json!(true)));
    assert_eq!(w["scene"]["tokens"][0]["name"], json!("Maho"));
    let mut sam = join(&addr, &code, "name=Sam").await;
    next(&mut sam, "welcome").await.unwrap();

    // A player can't change the scene.
    send(&mut ray, json!({ "t": "scene", "scene": { "tokens": [] } })).await;
    assert!(next(&mut sam, "scene").await.is_none());

    // Claim: only player tokens; moves only for your own.
    send(&mut ray, json!({ "t": "claim", "token": "gob" })).await;
    assert!(next(&mut ray, "error").await.unwrap()["message"].as_str().unwrap().contains("player character"));
    send(&mut ray, json!({ "t": "move", "token": "hero", "x": 245, "y": 245 })).await;
    assert!(next(&mut ray, "error").await.is_some(), "no claim yet");
    send(&mut ray, json!({ "t": "claim", "token": "hero" })).await;
    let claimed = |v: &Value| v["players"].as_array().unwrap().iter().any(|x| x["name"] == "Ray" && x["claim"] == "hero");
    assert!(next_where(&mut dm, "players", claimed).await.is_some());
    send(&mut sam, json!({ "t": "move", "token": "hero", "x": 1, "y": 1 })).await;
    assert!(next(&mut sam, "error").await.is_some(), "not Sam's character");

    send(&mut ray, json!({ "t": "move", "token": "hero", "x": 245, "y": 245 })).await;
    let req = next(&mut dm, "request").await.unwrap();
    assert_eq!((req["token"].clone(), req["x"].clone(), req["name"].clone()), (json!("hero"), json!(245.0), json!("Ray")));
    let pending = next(&mut ray, "pending").await.unwrap();
    assert!(next(&mut sam, "request").await.is_none(), "requests go to the DM only");
    send(&mut dm, json!({ "t": "decide", "id": req["id"], "accept": true })).await;
    let d = next(&mut ray, "decided").await.unwrap();
    assert_eq!((d["id"].clone(), d["accept"].clone()), (pending["id"].clone(), json!(true)));

    // Pings and drawings reach everyone, the DM included.
    send(&mut sam, json!({ "t": "ping", "x": 300, "y": 200 })).await;
    assert_eq!(next(&mut dm, "ping").await.unwrap()["name"], json!("Sam"));
    assert_eq!(next(&mut ray, "ping").await.unwrap()["x"], json!(300.0));
    send(&mut sam, json!({ "t": "draw", "points": [[0, 0], [50, 50], [100, 0]] })).await;
    let dr = next(&mut dm, "draw").await.unwrap();
    assert_eq!(dr["points"].as_array().unwrap().len(), 3);
    assert!(dr["until"].as_u64().unwrap() > 0);
    send(&mut sam, json!({ "t": "draw", "points": [[0, 0]] })).await;
    assert!(next(&mut dm, "draw").await.is_none(), "a dot isn't a drawing");

    // Dice are rolled here; everyone sees them. A DM's hidden roll stays with the DM.
    send(&mut ray, json!({ "t": "roll", "expr": "2d6+3", "label": "Damage" })).await;
    let r = next(&mut sam, "roll").await.unwrap();
    assert!((5..=15).contains(&r["total"].as_i64().unwrap()));
    assert_eq!((r["name"].clone(), r["label"].clone()), (json!("Ray"), json!("Damage")));
    send(&mut ray, json!({ "t": "roll", "expr": "lots of dice" })).await;
    assert!(next(&mut ray, "error").await.is_some());
    send(&mut dm, json!({ "t": "roll", "expr": "d20", "private": true })).await;
    assert!(next_where(&mut dm, "roll", |v| v["private"] == json!(true)).await.is_some());
    assert!(next(&mut sam, "roll").await.is_none());

    // When the DM hides Ray's token, Ray's claim goes.
    let mut hidden = scene();
    hidden["tokens"] = json!([hidden["tokens"][1].clone()]);
    send(&mut dm, json!({ "t": "scene", "scene": hidden })).await;
    assert_eq!(next(&mut ray, "scene").await.unwrap()["scene"]["tokens"].as_array().unwrap().len(), 1);
    let none = |v: &Value| v["players"].as_array().unwrap().iter().all(|x| x["claim"].is_null());
    assert!(next_where(&mut ray, "players", none).await.is_some());

    // The DM leaves: players are told.
    drop(dm);
    assert_eq!(next(&mut ray, "dm").await.unwrap()["online"], json!(false));
}

#[tokio::test]
async fn pictures_are_stored_and_rooms_survive_a_restart() {
    let data = temp();
    let (addr, state) = start(&data).await;
    let code = room(&addr).await;
    let mut dm = join(&addr, &code, &format!("key={KEY}")).await;
    next(&mut dm, "welcome").await;

    // A tiny PNG as the map.
    let png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    send(&mut dm, json!({ "t": "image", "hash": "abc123", "data": format!("data:image/png;base64,{png}") })).await;
    assert_eq!(next(&mut dm, "imageStored").await.unwrap()["hash"], json!("abc123"));
    send(&mut dm, json!({ "t": "image", "hash": "bad", "data": "data:text/html;base64,PHNjcmlwdD4=" })).await;
    assert!(next(&mut dm, "error").await.is_some(), "only pictures");
    let (status, body) = http(&addr, "GET", &format!("/api/rooms/{code}/image/abc123"), None, "").await;
    assert_eq!(status, 200);
    assert!(!body.is_empty());
    assert_eq!(http(&addr, "GET", &format!("/api/rooms/{code}/image/ffff"), None, "").await.0, 404);

    let mut s = scene();
    s["image"] = json!({ "hash": "abc123", "x": 0, "y": 0, "w": 700, "h": 490 });
    send(&mut dm, json!({ "t": "scene", "scene": s })).await;
    send(&mut dm, json!({ "t": "roll", "expr": "d20" })).await;
    next(&mut dm, "roll").await;
    state.save();

    // A new server on the same data folder has the room, its scene and its rolls.
    let (addr2, _) = start(&data).await;
    let mut ray = join(&addr2, &code, "name=Ray").await;
    let w = next(&mut ray, "welcome").await.unwrap();
    assert_eq!(w["scene"]["image"]["hash"], json!("abc123"));
    assert_eq!(w["rolls"].as_array().unwrap().len(), 1);
    assert_eq!(http(&addr2, "GET", &format!("/api/rooms/{code}/image/abc123"), None, "").await.0, 200);

    // The player page is served.
    let (status, body) = http(&addr2, "GET", &format!("/join/{code}"), None, "").await;
    assert_eq!(status, 200);
    assert!(body.contains("BrainWaves · Table") && body.contains("/assets/account.js"), "the player page");
    assert_eq!(http(&addr2, "GET", "/assets/table.js", None, "").await.0, 200);
}

#[tokio::test]
async fn players_submit_characters_the_dm_approves_or_sends_back() {
    let data = temp();
    let (addr, state) = start(&data).await;
    let code = room(&addr).await;
    let mut dm = join(&addr, &code, &format!("key={KEY}")).await;
    assert!(next(&mut dm, "welcome").await.is_some());
    send(&mut dm, json!({ "t": "rules", "rules": { "level": 1, "races": [{ "name": "Dwarf", "source": "PHB" }] } })).await;

    let pid = "AbCdEfGhIjKlMnOpQr12";
    let mut p = join(&addr, &code, &format!("name=Mira&pid={pid}")).await;
    let w = next(&mut p, "welcome").await.unwrap();
    assert_eq!(w["rules"]["races"][0]["name"], "Dwarf", "players get the rules");
    assert_eq!(w["submissions"], json!([]));

    // Without a name it's refused; with one, the DM gets it (without the player's browser id).
    send(&mut p, json!({ "t": "submit", "character": { "race": "Dwarf" } })).await;
    assert!(next(&mut p, "error").await.unwrap()["message"].as_str().unwrap().contains("name"));
    send(&mut p, json!({ "t": "submit", "character": { "name": "Thorin", "race": "Dwarf", "class": "Fighter" } })).await;
    let sub = next(&mut dm, "submission").await.unwrap()["submission"].clone();
    assert_eq!(sub["player"], "Mira");
    assert_eq!(sub["status"], "pending");
    assert!(sub.get("pid").is_none(), "player ids stay on the server");
    let sid = sub["id"].as_str().unwrap().to_string();
    let mine = next_where(&mut p, "submissions", |v| v["submissions"][0]["status"] == "pending").await.unwrap();
    assert_eq!(mine["submissions"].as_array().unwrap().len(), 1);

    // Sent back with a note; the player edits and resubmits the same one.
    send(&mut dm, json!({ "t": "review", "id": sid, "approve": false, "note": "No dwarves in the elven court" })).await;
    let back = next_where(&mut p, "submissions", |v| v["submissions"][0]["status"] == "returned").await.unwrap();
    assert_eq!(back["submissions"][0]["note"], "No dwarves in the elven court");
    send(&mut p, json!({ "t": "submit", "id": sid, "character": { "name": "Thorin", "race": "Elf", "class": "Fighter" } })).await;
    let again = next(&mut dm, "submission").await.unwrap()["submission"].clone();
    assert_eq!(again["id"], json!(sid), "a resubmission replaces the old one");

    // A stranger can't touch it.
    let mut other = join(&addr, &code, "name=Eve&pid=ZZZZZZZZZZZZZZZZZZZZ").await;
    send(&mut other, json!({ "t": "withdraw", "id": sid })).await;
    let w2 = next(&mut other, "welcome").await.unwrap();
    assert_eq!(w2["submissions"], json!([]), "others don't see it");

    // Approved: the DM made the character; it's the player's in the party.
    send(&mut dm, json!({ "t": "review", "id": sid, "approve": true, "characterId": "char-1" })).await;
    send(&mut dm, json!({ "t": "party", "party": [{ "id": "char-1", "name": "Thorin", "sheet": { "level": 1 } }, { "id": "char-2", "name": "Elara" }] })).await;
    // Players see their own characters whole, the others as a summary; the DM sees the sheets.
    let party = next_where(&mut p, "party", |v| v["party"].as_array().is_some_and(|a| !a.is_empty())).await.unwrap();
    let mine = own(&party["party"]);
    assert_eq!(mine.len(), 1, "their own, whole");
    assert_eq!(mine[0]["id"], "char-1");
    assert_eq!(mine[0]["sheet"]["level"], 1);
    let elara = party["party"].as_array().unwrap().iter().find(|c| c["id"] == "char-2").unwrap().clone();
    assert!(elara.get("sheet").is_none() && elara["summary"].is_object(), "the others: a summary, no sheet");
    let theirs = next(&mut other, "party").await.unwrap();
    assert!(no_sheets(&theirs["party"]), "a stranger sees no sheets");
    let all = next_where(&mut dm, "party", |v| v["party"].as_array().is_some_and(|a| a.len() == 2)).await;
    assert!(all.is_some(), "the DM sees everyone");

    // It survives a restart, and the player finds their character again by their browser id.
    state.save();
    let (addr2, _) = start(&data).await;
    let mut p2 = join(&addr2, &code, &format!("name=Mira&pid={pid}")).await;
    let w3 = next(&mut p2, "welcome").await.unwrap();
    assert_eq!(w3["party"][0]["mine"], true);
    assert_eq!(w3["submissions"][0]["status"], "approved");
    assert_eq!(w3["submissions"][0]["characterId"], "char-1");
    std::fs::remove_dir_all(&data).ok();
}

#[tokio::test]
async fn the_hub_publishes_a_compendium_and_journal_pages() {
    let data = temp();
    let (addr, state) = start(&data).await;
    let code = room(&addr).await;
    let mut p = join(&addr, &code, "name=Mira&pid=AbCdEfGhIjKlMnOpQr12").await;
    let w = next(&mut p, "welcome").await.unwrap();
    assert_eq!(w["compendium"], Value::Null);
    assert_eq!(w["journal"], json!([]));

    // Only the DM publishes, and never monsters.
    let spells = json!([{ "name": "Fireball", "source": "PHB", "level": 3 }, { "name": "Shield", "source": "PHB", "level": 1 }]).to_string();
    assert_eq!(http(&addr, "PUT", &format!("/api/rooms/{code}/compendium/spell"), Some("nope"), &spells).await.0, 401);
    assert_eq!(http(&addr, "PUT", &format!("/api/rooms/{code}/compendium/monster"), Some(KEY), "[]").await.0, 400);
    assert_eq!(http(&addr, "PUT", &format!("/api/rooms/{code}/compendium/spell"), Some(KEY), "{}").await.0, 400);
    let (c, body) = http(&addr, "PUT", &format!("/api/rooms/{code}/compendium/spell"), Some(KEY), &spells).await;
    assert_eq!(c, 200, "{body}");
    assert_eq!(http(&addr, "PUT", &format!("/api/rooms/{code}/compendium/feat"), Some(KEY), r#"[{"name":"Alert","source":"PHB"}]"#).await.0, 200);
    // Publishing the spells only: the feats sent before are dropped.
    let (c, _) = http(&addr, "PUT", &format!("/api/rooms/{code}/compendium"), Some(KEY), r#"{"sources":["PHB"],"categories":["spell"]}"#).await;
    assert_eq!(c, 200);
    let note = next(&mut p, "compendium").await.unwrap();
    assert_eq!(note["compendium"]["counts"]["spell"], 2);
    assert!(note["compendium"]["counts"].get("feat").is_none());
    let (c, list) = http(&addr, "GET", &format!("/api/rooms/{code}/compendium/spell"), None, "").await;
    assert_eq!(c, 200);
    assert_eq!(serde_json::from_str::<Value>(&list).unwrap()[0]["name"], "Fireball");
    assert_eq!(serde_json::from_str::<Value>(&http(&addr, "GET", &format!("/api/rooms/{code}/compendium/feat"), None, "").await.1).unwrap(), json!([]));
    assert_eq!(http(&addr, "GET", &format!("/api/rooms/{code}/compendium/monster"), None, "").await.0, 404);

    // Journal pages: published, updated, listed, read, unpublished.
    let page = json!({ "title": "Session 1: The road to Phandalin", "icon": "📜", "kind": "log", "html": "<p>We met <b>Sildar</b>.</p>" }).to_string();
    assert_eq!(http(&addr, "PUT", &format!("/api/rooms/{code}/journal/s1"), None, &page).await.0, 401);
    assert_eq!(http(&addr, "PUT", &format!("/api/rooms/{code}/journal/bad%20id"), Some(KEY), &page).await.0, 400);
    assert_eq!(http(&addr, "PUT", &format!("/api/rooms/{code}/journal/s1"), Some(KEY), &page).await.0, 200);
    let j = next(&mut p, "journal").await.unwrap();
    assert_eq!(j["journal"][0]["title"], "Session 1: The road to Phandalin");
    assert_eq!(j["journal"][0]["kind"], "log");
    let story = json!({ "title": "The story so far", "kind": "story", "html": "<p>Act one.</p>" }).to_string();
    assert_eq!(http(&addr, "PUT", &format!("/api/rooms/{code}/journal/story"), Some(KEY), &story).await.0, 200);
    let edited = json!({ "title": "Session 1", "kind": "log", "html": "<p>Edited.</p>" }).to_string();
    assert_eq!(http(&addr, "PUT", &format!("/api/rooms/{code}/journal/s1"), Some(KEY), &edited).await.0, 200);
    let (_, list) = http(&addr, "GET", &format!("/api/rooms/{code}/journal"), None, "").await;
    let list: Value = serde_json::from_str(&list).unwrap();
    assert_eq!(list.as_array().unwrap().len(), 2);
    assert_eq!(list[0]["title"], "Session 1", "an update keeps its place");
    let (_, one) = http(&addr, "GET", &format!("/api/rooms/{code}/journal/s1"), None, "").await;
    assert_eq!(serde_json::from_str::<Value>(&one).unwrap()["html"], "<p>Edited.</p>");

    // Everything survives a restart.
    state.save();
    let (addr2, _) = start(&data).await;
    let (_, list2) = http(&addr2, "GET", &format!("/api/rooms/{code}/journal"), None, "").await;
    assert_eq!(serde_json::from_str::<Value>(&list2).unwrap().as_array().unwrap().len(), 2);
    let (_, meta) = http(&addr2, "GET", &format!("/api/rooms/{code}/compendium"), None, "").await;
    assert_eq!(serde_json::from_str::<Value>(&meta).unwrap()["sources"], json!(["PHB"]));

    assert_eq!(http(&addr2, "DELETE", &format!("/api/rooms/{code}/journal/s1"), Some(KEY), "").await.0, 204);
    assert_eq!(http(&addr2, "GET", &format!("/api/rooms/{code}/journal/s1"), None, "").await.0, 404);
    assert_eq!(http(&addr2, "DELETE", &format!("/api/rooms/{code}/compendium"), Some(KEY), "").await.0, 204);
    assert_eq!(serde_json::from_str::<Value>(&http(&addr2, "GET", &format!("/api/rooms/{code}/compendium/spell"), None, "").await.1).unwrap(), json!([]));
    std::fs::remove_dir_all(&data).ok();
}

#[tokio::test]
async fn players_sign_in_on_any_device_and_answer_the_planner() {
    let data = temp();
    let (addr, _state) = start(&data).await;
    let code = room(&addr).await;
    let mut dm = join(&addr, &code, &format!("key={KEY}")).await;
    assert!(next(&mut dm, "welcome").await.is_some());

    // A character made from this browser, before there were accounts.
    let pid = "BrowserOneBrowserOne1234";
    let mut p = join(&addr, &code, &format!("name=Mira&pid={pid}")).await;
    assert!(next(&mut p, "welcome").await.is_some());
    send(&mut p, json!({ "t": "submit", "character": { "name": "Thorin" } })).await;
    let sid = next(&mut dm, "submission").await.unwrap()["submission"]["id"].as_str().unwrap().to_string();
    send(&mut dm, json!({ "t": "review", "id": sid, "approve": true, "characterId": "char-1" })).await;
    send(&mut dm, json!({ "t": "party", "party": [{ "id": "char-1", "name": "Thorin", "sheet": { "level": 3, "classLabel": "Fighter 3" } }] })).await;

    // Sign up from that browser: the account keeps its id, so Thorin comes along.
    let (st, body) = http(&addr, "POST", "/api/accounts", None, &json!({ "name": "Mira", "password": "short" }).to_string()).await;
    assert_eq!(st, 400, "short passwords are refused: {body}");
    let (st, body) = http(&addr, "POST", "/api/accounts", None, &json!({ "name": "Mira", "password": "correct horse", "pid": pid }).to_string()).await;
    assert_eq!(st, 200, "{body}");
    let acc: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(acc["pid"], pid);
    let token = acc["token"].as_str().unwrap().to_string();

    // Another device signs in, connects with the token only, and has Thorin.
    let (st, body) = http(&addr, "POST", "/api/login", None, &json!({ "name": "mira", "password": "correct horse" }).to_string()).await;
    assert_eq!(st, 200, "{body}");
    let token2 = serde_json::from_str::<Value>(&body).unwrap()["token"].as_str().unwrap().to_string();
    let mut phone = join(&addr, &code, &format!("token={token2}")).await;
    let w = next(&mut phone, "welcome").await.unwrap();
    assert_eq!(w["you"]["name"], "Mira", "the account's name");
    assert_eq!(w["party"][0]["name"], "Thorin", "their character, on the new device");
    // Knowing the browser id without the session isn't enough.
    let mut thief = join(&addr, &code, &format!("name=Eve&pid={pid}")).await;
    let w = next(&mut thief, "welcome").await.unwrap();
    assert!(no_sheets(&w["party"]), "an account's id needs its session");
    let (st, _) = http(&addr, "POST", "/api/login", None, &json!({ "name": "Mira", "password": "wrong guess" }).to_string()).await;
    assert_eq!(st, 401);

    // Their campaigns.
    let (st, body) = http(&addr, "GET", "/api/me", Some(&token), "").await;
    assert_eq!(st, 200, "{body}");
    let me: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(me["campaigns"][0]["code"], json!(code));
    assert_eq!(me["campaigns"][0]["name"], "Goblin ambush");
    assert_eq!(me["campaigns"][0]["dmOnline"], true);
    assert_eq!(me["campaigns"][0]["characters"][0]["classLabel"], "Fighter 3");
    assert_eq!(http(&addr, "GET", "/api/me", Some("nonsense"), "").await.0, 401);

    // The DM proposes two dates; players answer; the DM sees who can come.
    let soon = 4_000_000_000_000u64; // year 2096: always in the future
    let plan = json!({ "proposals": [{ "at": soon, "note": "Saturday evening" }, { "at": soon + 86_400_000 }] });
    assert_eq!(http(&addr, "PUT", &format!("/api/rooms/{code}/planner"), None, &plan.to_string()).await.0, 401, "only the DM");
    let (st, body) = http(&addr, "PUT", &format!("/api/rooms/{code}/planner"), Some(KEY), &plan.to_string()).await;
    assert_eq!(st, 200, "{body}");
    let p1 = next_where(&mut phone, "planner", |v| v["planner"]["proposals"].as_array().is_some_and(|a| a.len() == 2)).await.unwrap();
    let first = p1["planner"]["proposals"][0]["id"].as_str().unwrap().to_string();
    let second = p1["planner"]["proposals"][1]["id"].as_str().unwrap().to_string();
    let (_, body) = http(&addr, "GET", "/api/me", Some(&token), "").await;
    assert_eq!(serde_json::from_str::<Value>(&body).unwrap()["campaigns"][0]["unanswered"], 2);
    send(&mut phone, json!({ "t": "vote", "id": first, "answer": "yes" })).await;
    send(&mut thief, json!({ "t": "vote", "id": first, "answer": "maybe" })).await;
    assert!(next(&mut thief, "error").await.is_some(), "without an id of their own they can't answer");
    // A guest (no account) can, with their own browser id.
    let mut eve = join(&addr, &code, "name=Eve&pid=GuestGuestGuestGuest12").await;
    assert!(next(&mut eve, "welcome").await.is_some());
    send(&mut eve, json!({ "t": "vote", "id": first, "answer": "maybe" })).await;
    send(&mut phone, json!({ "t": "vote", "id": second, "answer": "no" })).await;
    let mine = next_where(&mut phone, "planner", |v| v["planner"]["proposals"][1]["mine"] == "no").await.unwrap();
    assert_eq!(mine["planner"]["proposals"][0]["mine"], "yes");
    assert!(mine.to_string().find(pid).is_none(), "browser ids never leave the server");
    let (_, body) = http(&addr, "GET", &format!("/api/rooms/{code}/planner"), Some(KEY), "").await;
    let seen: Value = serde_json::from_str(&body).unwrap();
    let answers = seen["proposals"][0]["answers"].as_array().unwrap();
    assert!(answers.contains(&json!({ "name": "Mira", "answer": "yes" })));
    assert!(answers.contains(&json!({ "name": "Eve", "answer": "maybe" })));

    // The DM picks the first: it's the next session; the other date goes, with its answers.
    let pick = json!({ "proposals": [{ "id": first, "at": soon, "note": "Saturday evening" }], "chosen": { "at": soon, "note": "Saturday evening" } });
    assert_eq!(http(&addr, "PUT", &format!("/api/rooms/{code}/planner"), Some(KEY), &pick.to_string()).await.0, 200);
    let (_, body) = http(&addr, "GET", "/api/me", Some(&token), "").await;
    let me: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(me["campaigns"][0]["next"]["at"], json!(soon));
    assert_eq!(me["campaigns"][0]["unanswered"], 0);
    let (_, body) = http(&addr, "GET", &format!("/api/rooms/{code}/planner"), Some(KEY), "").await;
    assert_eq!(serde_json::from_str::<Value>(&body).unwrap()["proposals"][0]["answers"].as_array().unwrap().len(), 2, "answers to kept dates stay");

    // Signing out ends that session only.
    assert_eq!(http(&addr, "POST", "/api/logout", Some(&token2), "").await.0, 204);
    assert_eq!(http(&addr, "GET", "/api/me", Some(&token2), "").await.0, 401);
    assert_eq!(http(&addr, "GET", "/api/me", Some(&token), "").await.0, 200);
}

#[tokio::test]
async fn the_dm_gives_a_character_to_a_player() {
    let data = temp();
    let (addr, _state) = start(&data).await;
    let code = room(&addr).await;
    let mut dm = join(&addr, &code, &format!("key={KEY}")).await;
    assert!(next(&mut dm, "welcome").await.is_some());
    // A character the DM made in BrainWaves: nobody's yet.
    send(&mut dm, json!({ "t": "party", "party": [{ "id": "npc-hero", "name": "Sildar", "sheet": { "level": 2 } }] })).await;

    // Mira (an account) and a guest join.
    let (_, body) = http(&addr, "POST", "/api/accounts", None, &json!({ "name": "Mira", "password": "correct horse" }).to_string()).await;
    let token = serde_json::from_str::<Value>(&body).unwrap()["token"].as_str().unwrap().to_string();
    let mut mira = join(&addr, &code, &format!("token={token}")).await;
    assert!(no_sheets(&next(&mut mira, "welcome").await.unwrap()["party"]), "not hers yet");
    let mut guest = join(&addr, &code, "name=Bram&pid=GuestBramGuestBram1234").await;
    assert!(next(&mut guest, "welcome").await.is_some());

    // BrainWaves sees who joined (no browser ids), and gives Sildar to Mira.
    assert_eq!(http(&addr, "GET", &format!("/api/rooms/{code}/players"), None, "").await.0, 401, "only the DM");
    let (st, body) = http(&addr, "GET", &format!("/api/rooms/{code}/players"), Some(KEY), "").await;
    assert_eq!(st, 200, "{body}");
    assert!(!body.contains("GuestBram"), "browser ids stay on the server");
    let view: Value = serde_json::from_str(&body).unwrap();
    let members = view["members"].as_array().unwrap();
    let mira_id = members.iter().find(|m| m["name"] == "Mira").unwrap()["id"].as_str().unwrap().to_string();
    let bram = members.iter().find(|m| m["name"] == "Bram").unwrap();
    assert_eq!(bram["account"], false);
    assert_eq!(members.iter().find(|m| m["name"] == "Mira").unwrap()["account"], true);
    let (st, body) = http(&addr, "PUT", &format!("/api/rooms/{code}/players"), Some(KEY), &json!({ "character": "npc-hero", "member": mira_id }).to_string()).await;
    assert_eq!(st, 200, "{body}");
    assert_eq!(serde_json::from_str::<Value>(&body).unwrap()["owners"]["npc-hero"], json!(mira_id));
    let got = next_where(&mut mira, "party", |v| !own(&v["party"]).is_empty()).await.unwrap();
    assert_eq!(got["party"][0]["name"], "Sildar", "hers now, on her page at once");
    let (_, body) = http(&addr, "GET", "/api/me", Some(&token), "").await;
    assert_eq!(serde_json::from_str::<Value>(&body).unwrap()["campaigns"][0]["characters"][0]["name"], "Sildar");

    // Moved to the guest, then to nobody.
    let bram_id = bram["id"].as_str().unwrap();
    http(&addr, "PUT", &format!("/api/rooms/{code}/players"), Some(KEY), &json!({ "character": "npc-hero", "member": bram_id }).to_string()).await;
    assert!(next_where(&mut guest, "party", |v| own(&v["party"]).first().is_some_and(|c| c["name"] == "Sildar")).await.is_some());
    assert!(next_where(&mut mira, "party", |v| own(&v["party"]).is_empty()).await.is_some(), "no longer hers");
    let (st, _) = http(&addr, "PUT", &format!("/api/rooms/{code}/players"), Some(KEY), &json!({ "character": "npc-hero", "member": "nobody-like-this" }).to_string()).await;
    assert_eq!(st, 400);
    let (_, body) = http(&addr, "PUT", &format!("/api/rooms/{code}/players"), Some(KEY), &json!({ "character": "npc-hero", "member": null }).to_string()).await;
    assert_eq!(serde_json::from_str::<Value>(&body).unwrap()["owners"], json!({}));
}

#[tokio::test]
async fn players_write_their_own_background_and_notes() {
    let data = temp();
    let (addr, _state) = start(&data).await;
    let code = room(&addr).await;
    let mut dm = join(&addr, &code, &format!("key={KEY}")).await;
    assert!(next(&mut dm, "welcome").await.is_some());
    let mut p = join(&addr, &code, "name=Mira&pid=MiraMiraMiraMira1234").await;
    assert!(next(&mut p, "welcome").await.is_some());
    send(&mut p, json!({ "t": "submit", "character": { "name": "Thorin" } })).await;
    let sid = next(&mut dm, "submission").await.unwrap()["submission"]["id"].as_str().unwrap().to_string();
    send(&mut dm, json!({ "t": "review", "id": sid, "approve": true, "characterId": "char-1" })).await;
    send(&mut dm, json!({ "t": "party", "party": [{ "id": "char-1", "name": "Thorin", "sheet": { "level": 1, "hp": { "current": 9, "max": 9 } } }, { "id": "char-2", "name": "Elara", "sheet": {} }] })).await;
    assert!(next_where(&mut p, "party", |v| !own(&v["party"]).is_empty()).await.is_some());

    // Only these fields, only their own character.
    send(&mut p, json!({ "t": "sheetEdit", "id": "char-2", "patch": { "backstory": "Not mine" } })).await;
    assert!(next(&mut p, "error").await.is_some(), "someone else's character");
    send(&mut p, json!({ "t": "sheetEdit", "id": "char-1", "patch": { "backstory": "Forged in Mithral Hall.", "personality": { "traits": "Quiet" }, "hp": { "current": 99, "max": 99 } } })).await;
    let edit = next(&mut dm, "sheetEdit").await.unwrap();
    assert_eq!(edit["patch"]["backstory"], "Forged in Mithral Hall.");
    assert!(edit["patch"].get("hp").is_none(), "hit points stay the DM's");
    let mine = next_where(&mut p, "party", |v| own(&v["party"]).first().is_some_and(|c| c["sheet"]["backstory"] == "Forged in Mithral Hall.")).await.unwrap();
    assert_eq!(own(&mine["party"])[0]["sheet"]["hp"]["max"], 9);

    // BrainWaves away: an old party doesn't undo it, and the DM gets it on coming back.
    send(&mut dm, json!({ "t": "party", "party": [{ "id": "char-1", "name": "Thorin", "sheet": { "level": 1 } }] })).await;
    assert!(next_where(&mut p, "party", |v| own(&v["party"]).first().is_some_and(|c| c["sheet"]["personality"]["traits"] == "Quiet")).await.is_some());
    let mut dm2 = join(&addr, &code, &format!("key={KEY}")).await;
    let w = next(&mut dm2, "welcome").await.unwrap();
    assert_eq!(w["edits"]["char-1"]["backstory"], "Forged in Mithral Hall.");
    // Saved in BrainWaves: nothing waits any more.
    send(&mut dm2, json!({ "t": "sheetEditDone", "id": "char-1" })).await;
    tokio::time::sleep(Duration::from_millis(200)).await;
    let mut dm3 = join(&addr, &code, &format!("key={KEY}")).await;
    assert_eq!(next(&mut dm3, "welcome").await.unwrap()["edits"], json!({}));
}

#[tokio::test]
async fn players_take_loot_they_can_see_for_their_own_character() {
    let data = temp();
    let (addr, _state) = start(&data).await;
    let code = room(&addr).await;
    let mut dm = join(&addr, &code, &format!("key={KEY}")).await;
    assert!(next(&mut dm, "welcome").await.is_some());
    let mut p = join(&addr, &code, "name=Mira&pid=MiraMiraMiraMira1234").await;
    assert!(next(&mut p, "welcome").await.is_some());
    send(&mut p, json!({ "t": "submit", "character": { "name": "Thorin" } })).await;
    let sid = next(&mut dm, "submission").await.unwrap()["submission"]["id"].as_str().unwrap().to_string();
    send(&mut dm, json!({ "t": "review", "id": sid, "approve": true, "characterId": "char-1" })).await;
    let mut s = scene();
    s["loot"] = json!([{ "id": "chest", "name": "Chest", "x": 140, "y": 140, "w": 70, "h": 70, "items": [{ "name": "Dagger", "qty": 2 }], "coins": { "gp": 12 } }]);
    send(&mut dm, json!({ "t": "scene", "scene": s })).await;
    assert!(next_where(&mut p, "scene", |v| v["scene"]["loot"][0]["id"] == "chest").await.is_some());

    // Not someone else's character, not loot out of sight.
    send(&mut p, json!({ "t": "takeLoot", "loot": "chest", "character": "char-2", "items": null, "coins": true })).await;
    assert!(next(&mut p, "error").await.is_some());
    send(&mut p, json!({ "t": "takeLoot", "loot": "hidden-hoard", "character": "char-1", "items": null, "coins": true })).await;
    assert!(next(&mut p, "error").await.is_some());

    // BrainWaves does it: the DM gets the ask, and everyone hears what was taken.
    send(&mut p, json!({ "t": "takeLoot", "loot": "chest", "character": "char-1", "items": [0], "coins": false })).await;
    let ask = next(&mut dm, "takeLoot").await.unwrap();
    assert_eq!((ask["character"].as_str(), ask["items"].clone(), ask["coins"].clone(), ask["player"].as_str()), (Some("char-1"), json!([0]), json!(false), Some("Mira")));
    send(&mut dm, json!({ "t": "lootTaken", "player": "Mira", "character": "Thorin", "what": ["2 × Dagger"] })).await;
    assert_eq!(next(&mut p, "lootTaken").await.unwrap()["what"][0], "2 × Dagger");
    send(&mut dm, json!({ "t": "lootError", "to": ask["from"], "message": "Someone took it first." })).await;
    assert_eq!(next(&mut p, "error").await.unwrap()["message"], "Someone took it first.");

    // No DM at the table: nothing happens.
    drop(dm);
    tokio::time::sleep(Duration::from_millis(200)).await;
    send(&mut p, json!({ "t": "takeLoot", "loot": "chest", "character": "char-1", "items": null, "coins": true })).await;
    assert!(next(&mut p, "error").await.unwrap()["message"].as_str().unwrap().contains("DM"));
}

#[tokio::test]
async fn the_dm_sends_the_character_builders_data() {
    let data = temp();
    let (addr, state) = start(&data).await;
    let code = room(&addr).await;
    let mut p = join(&addr, &code, "name=Mira&pid=AbCdEfGhIjKlMnOpQr12").await;
    let w = next(&mut p, "welcome").await.unwrap();
    assert_eq!(w["creation"], 0, "nothing sent yet");
    assert_eq!(http(&addr, "GET", &format!("/api/rooms/{code}/creation"), None, "").await.0, 404);

    let pack = json!({ "classes": [{ "name": "Bard", "source": "XPHB" }], "level1": {} }).to_string();
    assert_eq!(http(&addr, "PUT", &format!("/api/rooms/{code}/creation"), None, &pack).await.0, 401);
    assert_eq!(http(&addr, "PUT", &format!("/api/rooms/{code}/creation"), Some(KEY), "[]").await.0, 400);
    assert_eq!(http(&addr, "PUT", &format!("/api/rooms/{code}/creation"), Some(KEY), &pack).await.0, 200);
    let note = next(&mut p, "creation").await.unwrap();
    assert!(note["at"].as_u64().unwrap() > 0);
    let (c, body) = http(&addr, "GET", &format!("/api/rooms/{code}/creation?v=1"), None, "").await;
    assert_eq!(c, 200);
    assert_eq!(serde_json::from_str::<Value>(&body).unwrap()["classes"][0]["name"], "Bard");

    // Kept over a restart, and players hear when it was sent.
    state.save();
    let (addr2, _) = start(&data).await;
    let mut p2 = join(&addr2, &code, "name=Mira&pid=AbCdEfGhIjKlMnOpQr12").await;
    assert_eq!(next(&mut p2, "welcome").await.unwrap()["creation"], note["at"]);
    assert_eq!(http(&addr2, "GET", &format!("/api/rooms/{code}/creation"), None, "").await.0, 200);
    std::fs::remove_dir_all(&data).ok();
}
