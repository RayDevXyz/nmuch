# Sharing pages

Any page in BrainWaves can be shared as a **read-only link**: a clean web page on your own
**pages server** that anyone with the link can open, without an account. Share one page, or a
page **with all its sub-pages** as a small website with a menu. A share can have a **password**,
can **stop working** on a date, and can **keep itself up to date** while you write.

![A campaign shared as a site](../images/share-site.webp)

## Set up the pages server (once)

The pages server is a small program of its own (`crates/bw-pages`, the image
`ghcr.io/raydevxyz/nmuch-pages`). It only serves what you publish to it; your workspace stays in
BrainWaves.

- **With Cosmos:** the `brainwaves-pages` service in
  [`deploy/brainwaves/cosmos-compose.yml`](../../deploy/brainwaves/cosmos-compose.yml). Set
  `BW_PAGES_KEY` to a long random key and add the URL `pages.example.com` →
  `http://brainwaves-pages:8095` (see [Hosting](hosting.md)).
- **On its own:** `cd deploy/pages && docker compose up -d --build`, with `BW_PAGES_KEY=…` in a
  `.env` file next to it. Put it behind HTTPS.

| Setting | Default | |
| --- | --- | --- |
| `BW_PAGES_KEY` | generated | The *publisher key* BrainWaves publishes with (8+ characters). If empty, one is made and shown in the logs. |
| `BW_PAGES_PORT` | `8095` | |
| `BW_PAGES_DATA` | `/data` | Where shared sites and their pictures are kept. |

Then, in BrainWaves, click **Share** (the globe at the top of a page, or **Share…** in the page's
menu). The first time it asks for the server's **address** (`https://pages.example.com`) and the
**publisher key**, and checks them when you click **Connect**. The key stays in your workspace
on the BrainWaves side: the browser never sees it, and only the address is shown again.

## Share a page

![The Share dialog](../images/share-dialog.webp)

- **With its sub-pages:** share the page and every page under it (rows of its databases
  included) as one site. A menu on the left (at the top on a phone) links them, and links
  between them keep working. Pages outside the share show as plain text, so nothing you didn't
  share is reachable.
- **Keep it up to date:** a few seconds after you change a shared page, it's published again.
  A new, moved or removed sub-page republishes the whole site. This happens while BrainWaves is
  open (in any window signed in to your workspace).
- **Password (optional):** readers type it once; their browser then remembers it for that link.
  After 10 wrong tries in 10 minutes it waits.
- **Link stops working:** never, or in a day, a week, a month or a year. After that the link
  says it has expired.
- **Choose a name:** the link ends in a random name nobody can guess
  (`https://pages.example.com/s/yRph4vJhxeiNFz`). You can choose your own, like `/s/wave-echo`,
  but then anyone who guesses it can read it, unless it has a password.

Click **Share**: the link is copied, ready to paste.

![A page that's shared](../images/share-shared.webp)

The page's shares are listed in the same dialog: copy or open the link, **Update now**, change the
**Password & expiry**, or **Stop sharing** (the link stops working at once, and the pages and
pictures are removed from the server).

## What a shared page shows

It looks like the page: its cover, icon, title and properties, then the text with headings,
lists, quotes, callouts, columns, toggles, tables, code and pictures.

- **Databases** show as tables of their rows; the rows are pages of the site when they're
  shared with it.
- **Canvases** and **battle maps** become a picture. A battle map shows what the players may
  see: tokens on the GM layer and hidden tokens are left out.
- **Characters** show their sheet: abilities, saves, skills, attacks, actions, spells,
  inventory, features and background.
- Buttons, formulas and other things you can only use inside BrainWaves are left out.

![A battle map, shared](../images/share-map.webp)

Shared pages have no scripts, can't be framed by other sites, and ask search engines not to
list them (`noindex`). Links from them don't tell other sites which page they came from.

![A share with a password](../images/share-password.webp)

## For developers

The pages server's API takes the publisher key as `Authorization: Bearer <key>`:

| | |
| --- | --- |
| `GET /api/sites` | the sites |
| `PUT /api/sites/{slug}` | make or change a site: `{title, home, nav: [{id, title, icon, parent}], password?, expires?, assets?}`. Pages no longer in `nav` are removed, and with `assets` pictures not in it. `password`: left out keeps it, `""` or `null` removes it. |
| `GET`, `DELETE /api/sites/{slug}` | read or remove a site |
| `PUT`, `DELETE /api/sites/{slug}/pages/{id}` | a page: `{title, icon, html}` |
| `GET /api/sites/{slug}/assets` | the pictures it has |
| `PUT /api/sites/{slug}/assets/{sha256}.{png,jpg,gif,webp,avif,svg}` | a picture, named by the SHA-256 of its bytes |

Readers get `/s/{slug}` (the home page), `/s/{slug}/{id}` and `/s/{slug}/a/{name}`. BrainWaves
renders pages in `apps/desktop/src/share/` and sends them through its own server
(`pagesSend` in `crates/bw-api/src/pages.rs`), which adds the key.
