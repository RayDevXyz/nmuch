//! Player accounts on the table site: a name and a password, so a player can sign in on any
//! device and find every campaign they've joined.
//!
//! An account carries one browser id (`pid`): the id the player's characters belong to in each
//! room (rooms know players by pid). Signing up from a browser that already has characters
//! keeps that browser's pid, so those characters come along; signing in on another device hands
//! that device the account's pid. A pid that belongs to an account is only accepted with the
//! account's session token, so knowing it isn't enough.
//!
//! Saved in `accounts.json` in the data folder: accounts (with argon2 password hashes) and
//! sessions (random tokens, 180 days).

use std::collections::BTreeMap;
use std::path::PathBuf;

use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::Argon2;
use rand::Rng;
use serde::{Deserialize, Serialize};

const SESSION_DAYS: u64 = 180;
const MAX_ACCOUNTS: usize = 5000;

#[derive(Clone, Serialize, Deserialize)]
pub struct Account {
    pub id: String,
    pub name: String,
    hash: String,
    pub pid: String,
    /// Rooms (campaigns) this player has joined, most recent first.
    #[serde(default)]
    pub rooms: Vec<String>,
    pub created: u64,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Store {
    accounts: BTreeMap<String, Account>,
    /// Token → (account id, expires at, in ms).
    sessions: BTreeMap<String, (String, u64)>,
    #[serde(skip)]
    path: PathBuf,
}

fn random(n: usize) -> String {
    rand::thread_rng().sample_iter(&rand::distributions::Alphanumeric).take(n).map(char::from).collect()
}

/// A display name: 2–40 characters, letters, digits, spaces and a few marks.
pub fn valid_name(name: &str) -> bool {
    let n = name.trim();
    (2..=40).contains(&n.chars().count()) && n.chars().all(|c| c.is_alphanumeric() || " -_.'".contains(c))
}

impl Store {
    pub fn load(path: PathBuf) -> Self {
        let mut s: Store = std::fs::read(&path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        s.path = path;
        s
    }

    fn save(&self) {
        let tmp = self.path.with_extension("json.tmp");
        if serde_json::to_vec(self).ok().and_then(|b| std::fs::write(&tmp, b).ok()).and_then(|_| std::fs::rename(&tmp, &self.path).ok()).is_none() {
            eprintln!("could not save accounts");
        }
    }

    fn by_name(&self, name: &str) -> Option<&Account> {
        let key = name.trim().to_lowercase();
        self.accounts.values().find(|a| a.name.to_lowercase() == key)
    }

    /// Whether a browser id belongs to an account.
    pub fn owns_pid(&self, pid: &str) -> bool {
        self.accounts.values().any(|a| a.pid == pid)
    }

    fn session(&mut self, account: &str, now: u64) -> String {
        let token = random(40);
        // Old sessions go first.
        self.sessions.retain(|_, (_, until)| *until > now);
        self.sessions.insert(token.clone(), (account.to_string(), now + SESSION_DAYS * 86_400_000));
        token
    }

    /// A new account. `pid`: this browser's id, kept when no account has it yet.
    pub fn create(&mut self, name: &str, password: &str, pid: Option<&str>, now: u64) -> Result<(Account, String), String> {
        let name = name.trim();
        if !valid_name(name) {
            return Err("Choose a name of 2 to 40 letters or digits.".into());
        }
        if password.chars().count() < 8 {
            return Err("Choose a password of at least 8 characters.".into());
        }
        if self.by_name(name).is_some() {
            return Err("That name is taken: sign in, or choose another.".into());
        }
        if self.accounts.len() >= MAX_ACCOUNTS {
            return Err("This table server has no room for more accounts.".into());
        }
        let salt = SaltString::generate(&mut rand::thread_rng());
        let hash = Argon2::default().hash_password(password.as_bytes(), &salt).map_err(|e| e.to_string())?.to_string();
        let pid = match pid {
            Some(p) if !self.owns_pid(p) => p.to_string(),
            _ => random(32),
        };
        let account = Account { id: random(16), name: name.to_string(), hash, pid, rooms: vec![], created: now };
        self.accounts.insert(account.id.clone(), account.clone());
        let token = self.session(&account.id, now);
        self.save();
        Ok((account, token))
    }

    pub fn login(&mut self, name: &str, password: &str, now: u64) -> Option<(Account, String)> {
        let a = self.by_name(name)?.clone();
        let ok = PasswordHash::new(&a.hash).is_ok_and(|h| Argon2::default().verify_password(password.as_bytes(), &h).is_ok());
        if !ok {
            return None;
        }
        let token = self.session(&a.id, now);
        self.save();
        Some((a, token))
    }

    pub fn logout(&mut self, token: &str) {
        if self.sessions.remove(token).is_some() {
            self.save();
        }
    }

    /// The account a session token belongs to.
    pub fn by_token(&self, token: &str, now: u64) -> Option<&Account> {
        if token.is_empty() {
            return None;
        }
        let (id, until) = self.sessions.get(token)?;
        (*until > now).then(|| self.accounts.get(id)).flatten()
    }

    /// Remember that the account joined a room (it shows in their campaigns).
    pub fn joined(&mut self, account: &str, room: &str) {
        let Some(a) = self.accounts.get_mut(account) else { return };
        if a.rooms.first().map(String::as_str) == Some(room) {
            return;
        }
        a.rooms.retain(|r| r != room);
        a.rooms.insert(0, room.to_string());
        a.rooms.truncate(100);
        self.save();
    }

    /// Forget a room in the account's list (it no longer exists).
    pub fn forget(&mut self, account: &str, room: &str) {
        if let Some(a) = self.accounts.get_mut(account) {
            let before = a.rooms.len();
            a.rooms.retain(|r| r != room);
            if a.rooms.len() != before {
                self.save();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accounts_sign_up_sign_in_and_keep_the_browser() {
        let dir = std::env::temp_dir().join(format!("bw-acc-{}", random(8)));
        std::fs::create_dir_all(&dir).unwrap();
        let mut s = Store::load(dir.join("accounts.json"));
        let pid = "abcdefghijklmnopqrstuvwx";
        let (a, t) = s.create("Mira", "correct horse", Some(pid), 1).unwrap();
        assert_eq!(a.pid, pid, "the browser's characters come along");
        assert_eq!(s.by_token(&t, 2).unwrap().name, "Mira");
        assert!(s.create("mira", "another one!", None, 3).is_err(), "names are unique, whatever the case");
        let (b, _) = s.create("Thorin", "oakenshield", Some(pid), 4).unwrap();
        assert_ne!(b.pid, pid, "a pid already taken isn't given again");
        assert!(s.login("Mira", "wrong password", 5).is_none());
        let (_, t2) = s.login("MIRA", "correct horse", 6).unwrap();
        s.joined(&a.id, "room1");
        s.joined(&a.id, "room2");
        s.joined(&a.id, "room1");
        assert_eq!(s.by_token(&t2, 7).unwrap().rooms, vec!["room1", "room2"]);
        // Saved and read back.
        let again = Store::load(dir.join("accounts.json"));
        assert!(again.by_token(&t2, 8).is_some());
        assert!(again.owns_pid(pid));
        s.logout(&t2);
        assert!(s.by_token(&t2, 9).is_none());
        assert!(s.create("x", "longenough", None, 10).is_err(), "names have 2 or more characters");
        assert!(s.create("Elara", "short", None, 11).is_err(), "passwords have 8 or more");
    }
}
