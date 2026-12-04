# Hosting BrainWaves on your server

BrainWaves runs as a web app on your own server (a VPS), like Burrow: one Docker image with the
app and its server (`bw-server`), your own login, and your workspace in a Docker volume. You open
it in any browser at your own address, e.g. `https://notes.example.com`. The desktop app keeps
working as before, with its own local workspace.

![The first visit: make your account](../images/hosted-setup.png)

## On a VPS with Cosmos Cloud

GitHub Actions builds the images on pushes to `main`: `ghcr.io/raydevxyz/nmuch` (BrainWaves) on
every push (`.github/workflows/docker.yml`), and `ghcr.io/raydevxyz/nmuch-table` (the D&D table)
only when the table's own files change (`.github/workflows/docker-table.yml`: `crates/bw-table`,
`apps/table`, `deploy/table/Dockerfile`, `Cargo.toml`/`Cargo.lock`), and
`ghcr.io/raydevxyz/nmuch-pages` (the [pages server for shared links](sharing.md)) when
`crates/bw-pages` or `deploy/pages` change (`.github/workflows/docker-pages.yml`). A `v*` tag builds them all; to
rebuild the table image by hand, open **Actions → Build & publish the table image → Run workflow**.

1. **Make the images public** (once): on GitHub, go to your profile → **Packages** → `nmuch`
   (and `nmuch-table`, `nmuch-pages`) → **Package settings** → **Change visibility** → Public. Otherwise the
   server needs a GitHub login to pull them.
2. **Point your domain** at the VPS: a DNS **A record** for `notes.example.com` (and
   `table.example.com` if you use the table, `pages.example.com` if you share pages).
3. In Cosmos, open **ServApps**, **import a compose file**, and paste
   [`deploy/brainwaves/cosmos-compose.yml`](../../deploy/brainwaves/cosmos-compose.yml). Set
   `BW_TABLE_DM_KEY` to a long random key, or delete the `brainwaves-table` service if you don't
   use the D&D table. Set `BW_PAGES_KEY` to another long random key (the *publisher key*), or
   delete the `brainwaves-pages` service if you don't share pages.
4. In Cosmos **URLs**, create:
   - `notes.example.com` with target **`http://brainwaves:8080`**;
   - `table.example.com` with target **`http://brainwaves-table:8090`** (optional);
   - `pages.example.com` with target **`http://brainwaves-pages:8095`** (optional).

   Cosmos provides the HTTPS certificates. Turn **off** Cosmos's own "Authentication required"
   for all of them: BrainWaves has its own login, and players and readers must reach the table
   and the shared pages without one.
5. Open `https://notes.example.com` **right away** and make your account. The first account
   becomes the owner and nobody else can sign up afterwards, so don't leave a fresh install
   waiting.

To update, push to `main`, wait for the GitHub Action, then update or recreate the containers in
Cosmos so they pull the new `latest` images.

## Updates

BrainWaves checks for a new version when it opens, every half hour, and when you come back to
it. **Check for updates** is in the app menu (the logo at the top left; on a phone, ↻ in the
menu), with the version you run beside it.

- **"A new version of BrainWaves is ready" → Update now:** your server already runs a newer
  version than the window you have open. Update now reloads into it. This works the same in
  the browser, in the app installed on your desktop and on Android.
- **"A new version of BrainWaves is on GitHub":** `main` has changes your server hasn't
  installed yet. **What's new** shows them. The app can't update your server: update or
  recreate the BrainWaves container in Cosmos (or `docker compose pull && docker compose up -d`).
  If your setup can update containers automatically, a tool such as Watchtower does this.
  After that, the app offers **Update now**.

✕ hides the message for 12 hours. The version is the commit the image was built from: the
GitHub Action passes it in as `GIT_SHA`, and the server publishes it at `/version.json`.
GitHub's main branch is read from `api.github.com` (no login, so the repository must be
public). To check another repository, such as your fork, build with `VITE_UPDATE_REPO=owner/name`.
Self-built images without `GIT_SHA` don't check GitHub.

## With Docker Compose (any server)

```sh
git clone https://github.com/RayDevXyz/nmuch && cd nmuch/deploy/brainwaves
docker compose up -d --build
```

It listens on port 8080. Put it behind HTTPS (Caddy, Traefik, nginx) and set `TRUST_PROXY=true`:

```
notes.example.com {
  reverse_proxy localhost:8080
}
```

Without Docker: build the web app (`pnpm install && pnpm --filter @brainwaves/desktop build`) and
the server (`cargo build --release -p bw-server`), then run
`WEB_DIR=apps/desktop/dist DATA_DIR=/srv/brainwaves ./target/release/bw-server`.

| Setting | Default | |
|---|---|---|
| `PORT` | `8080` | The port. |
| `DATA_DIR` | `./data` (Docker: `/data`) | The workspace (`brainwaves.db`) and the login (`auth.json`). |
| `WEB_DIR` | `./web` (Docker: `/app/web`) | The built web app. |
| `TRUST_PROXY` | `false` | `true` behind an HTTPS reverse proxy: secure cookies, and the client's address from `X-Forwarded-For` (for the sign-in limits). |

## On your phone

Open it in Chrome on Android and **Install app**: an app icon, and BrainWaves in the share menu.
See [android.md](android.md).

## Your account

- **Settings → Account and API tokens…**: sign out, change the password (other browsers are
  signed out), and make **API tokens** for other apps (Burrow, scripts). A token is shown once;
  it can use BrainWaves' API (`Authorization: Bearer …`, `POST /api/<command>`) but not the
  account itself.
- After 5 wrong passwords from one address, sign-in waits 15 minutes.
- Forgot the password? On the server, stop the container and delete `auth.json` from the data
  volume; the next visit makes the account again. Your pages are untouched.

## Syncing the desktop app

The desktop app can sync its workspace with your server, both ways and offline-friendly: Settings → **Sync with a server…**, with an API token from **Account and API tokens**. See [sync.md](sync.md).

## When something doesn't work

**"Can't reach the table server"**

BrainWaves makes rooms on the table server from its own side: the BrainWaves server, or the desktop app's core. The browser doesn't make that request, so a reverse proxy that mishandles the browser's cross-site (CORS) check can't break it. The live connection is a WebSocket, which that check doesn't affect.

So this message means the BrainWaves container itself can't reach the table URL. Check these:
- Open `https://<your table URL>/health` in a browser. It should show `ok`.
  - If you get a login page, turn off **Authentication required** for that URL in Cosmos, and also SmartShield or restricting it to your constellation. Players need to reach it without a login too.
  - If you get an error (502, 404), the URL's target must be `http://brainwaves-table:8090` and the container must be healthy.
- If `/health` works in your browser but the error stays, the BrainWaves container can't reach the table's public address. Some VPS networks don't let a server reach its own public address.

**Edits save but the window doesn't update**

The app gets "something changed" notices through a long-lived stream, `GET /api/events`. Some reverse proxies hold such a stream back. The server now asks them not to (`Cache-Control: no-transform`, `X-Accel-Buffering: no`). The app also refreshes after its own changes either way. If changes made in another window still only show after a reload, turn off compression or buffering for the BrainWaves URL in your proxy.

## Backups

Everything is in the data volume: `brainwaves.db` (every page and its history) and `auth.json`.
Back up the volume, or copy `brainwaves.db` while the container is stopped (or use
`sqlite3 brainwaves.db ".backup backup.db"` while it runs).

## How it's built

- `crates/bw-server`: axum. `POST /api/<command>` runs the same `bw_api::dispatch` as the desktop
  app; `GET /api/events` streams changes (Server-Sent Events); `/api/auth/*` is the account;
  everything else serves the web app (`index.html` for app routes).
- **Login** (`auth.rs`): one owner. Passwords are hashed with Argon2id; sessions (30 days) and
  API tokens are random and stored only as SHA-256 hashes. The session cookie is `HttpOnly`,
  `SameSite=Lax`, and `Secure` behind a proxy. Every API call needs the session or a token.
- **The web app** asks `/api/auth/state` first and shows the sign-in when needed
  (`apps/desktop/src/auth/`). With the desktop app or the dev server there's no sign-in.
- **What differs from the desktop app:** the server never opens files in desktop apps, and the
  folder features (courses from a folder) read folders on the server.
- `#/p/<page id>` opens a page (links from Burrow and other apps).
- Tests: `cargo test -p bw-server` (the account, sessions, wrong passwords, tokens, the protected
  API over real HTTP).
