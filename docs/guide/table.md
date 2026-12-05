# The table: your players' hub, with battle maps they join

BrainWaves is where you, the DM, prepare and run a fight: the dungeon picture, the grid, who
stands where, what's still hidden in the fog. **The table** is a small server you run on your
home server. Players open its link in any browser (laptop, tablet, phone) and see the battle map
live, with only what you've revealed.

![The DM's battle map in BrainWaves](../images/table-dm.png)

![What a player sees](../images/table-player.png)

What players can do at the table:

- **Look**: pan and zoom the map (drag, wheel, or pinch).
- **Ping** a spot: a ring flashes there for everyone, you included.
- **Draw** on the map for a few seconds: show a route, mark a door.
- **Move** their own character. They drag it to where it should go, and the move waits for you.
  You accept it (the token moves, snapped to the grid) or decline it.
- **Roll dice**: d4 to d100, or anything like `2d6+3`, `d20 adv`, `4d6kh3`. Everyone sees
  the rolls.
- **Build characters** for the campaign, which you approve or send back, and read their own
  sheets.
- **Read the journal** you publish: expedition logs, the story so far, handouts.
- **Look things up** in the compendium you publish: spells, items, races, classes,
  backgrounds, feats and conditions from your 5etools.

The table site is the players' **hub**: four tabs, **Table** (the battle map), **Journal**,
**Compendium** and **Characters**. See [The players' hub](#the-players-hub) below.
- See their character's hit points, the initiative order, and who else is at the table.

The hub looks like an old book: parchment pages with ink and red headings in a leather cover.
On a phone the tabs sit at the bottom: **Map** (the whole screen, with its tools above the
tabs), **Character** (opens on the player's own sheet, with its picture), **Party** (dice,
initiative and who's on the map, which sit beside the map on a bigger screen), **Journal** and
**Compendium**. Reading pages show one at a time, with a back bar at the top.

They can't see hidden tokens, creatures standing in the fog, monsters' hit points (only
*bloodied* or *down*), your notes, or anything else in BrainWaves. BrainWaves decides what to
send, so nothing hidden reaches the server.

## 1. Run the table on your home server (Docker)

On the server, from a copy of this repository:

```sh
cd deploy/table
echo "BW_TABLE_DM_KEY=$(openssl rand -hex 16)" > .env   # your DM key: keep it to yourself
docker compose up -d --build
docker compose logs table                             # shows the address and the DM key
```

On Windows (PowerShell), make the `.env` file this way instead: PowerShell's `>` saves it as
UTF-16, which Docker Compose can't read (`unexpected character "�" in variable name`).

```powershell
cd deploy\table
$key = -join ((1..32) | ForEach-Object { '{0:x}' -f (Get-Random -Maximum 16) })
[IO.File]::WriteAllText("$PWD\.env", "BW_TABLE_DM_KEY=$key`n")
docker compose up -d --build
```

The table listens on port **8090**. Rooms and map pictures live in the `table-data` Docker
volume, so they survive restarts and upgrades. To upgrade, `git pull` and run
`docker compose up -d --build` again.

Without Docker, build and run it directly:

```sh
cargo build --release -p bw-table
BW_TABLE_DM_KEY=your-long-key BW_TABLE_DATA=/srv/table ./target/release/bw-table
```

| Setting | Default | |
| --- | --- | --- |
| `BW_TABLE_PORT` | `8090` | The port. |
| `BW_TABLE_DATA` | `table-data` (Docker: `/data`) | Rooms (`rooms/<code>.json`) and their pictures. |
| `BW_TABLE_DM_KEY` | generated | The key BrainWaves uses to open rooms and run them (8+ characters). If unset, one is made, saved in `dm-key.txt` in the data folder, and printed at startup. |

Check it's running: `http://<server>:8090/health` answers `ok`.

## 2. Make a battle map

1. Open a campaign. In **Battle maps**, click **+ Battle map**. It opens as a canvas.
2. Put the dungeon on it. Either:
   - **draw it or generate it:** rooms, walls, doors, props and lights. See
     [battle maps](battlemap.md); or
   - **use a picture:** the **Image** tool (`I`), then click where it goes. Battle maps keep the
     picture at its own size and on the grid, so a map drawn at 70 px per square lines up with
     the default grid.
3. The map's settings are in the right panel's **Map** tab. Under **Grid & fog**:
   - set the square size to your picture's squares;
   - nudge **Shift x / y** until the grid lines sit on the picture's lines;
   - set the feet per square (5 by default).

   Going live, players, initiative and dice are in the **Table** tab.
4. Place tokens with the **Token** tool (`K`), then click where the creature stands:
   - **Party**: your characters, with their hit points and AC from their sheets. These are
     the tokens players can claim and move.
   - **Monster**: anything from your 5etools compendium. It gets its average hit points, its
     AC and its size (large creatures take 2×2 squares, and so on).
   - **Other**: a name, hit points and a size, for anything else.

   Monsters start **hidden** (dashed and see-through for you, absent for players). Select a
   token and click **Hidden / Visible** to show it.
5. **Fog of war** is on by default: players see only the areas you clear. Use the **Reveal**
   tool (`E`) to drag over a room. Each cleared area has a small ◌ handle: drag it to move the
   area, or select it and press Delete to fog it again. **Reveal all** and **Fog all** are in
   the panel.

Tokens snap to the grid when you drop them. Select one to edit its name, AC and hit points, or
type a number in **±HP** and press **Damage** or **Heal**. You can also change its size, and
whether it's a player character or a creature.

## 3. Go live

The first time, the panel asks for your table server: its address (for example
`http://192.168.1.20:8090`) and the DM key. BrainWaves keeps them in this workspace.

Click **Go live**. BrainWaves opens the campaign's room and shows this map in it, and the panel
shows the join link. Copy it (⧉) and send it to your players. They type a name, take a seat,
and click their character under **On the map** (their own character is picked for them).

**One link per campaign.** The room belongs to the campaign, not to one map, so players keep
the same link from session to session. On another battle map, **Show this map** switches what
players see; **Hide** shows them no map. You can also go live from the campaign page (the
**Players' table** panel) before there's any map, for example so players can build their
characters.

While you're live:

- Every change on the map (a token moved, an area revealed, hit points) reaches the players
  within a moment.
- **Move requests** appear in the panel, and as a dashed ghost on the map where the player wants
  to go. ✓ moves the token, ✕ declines. Each player has one open request at a time.
- Players' pings and drawings show on your map too. **Alt-click** the map to ping for
  everyone.
- **Initiative**: **Add tokens** puts every token on the map in the list (monsters get a
  rolled d20). Type the players' rolls, and the list sorts. **Next turn** moves the marker and
  counts rounds. Players see the order without hidden creatures.
- **Dice**: your rolls are **secret** by default (only you see them). Untick *secret* to roll
  in the open.

![A move request waiting for the DM](../images/table-request.png)

**End** closes your connection; the room stays, so **Go live** later re-opens the same room with
the same link. Players who stay connected see "DM away" in the meantime.

## 4. Players build their characters

Under **Characters** on the table site, players click **Create a character** and get the same
six-step builder as BrainWaves' own **New character** ([D&D guide](dnd.md#4-for-players-characters)):
identity and alignment, background, class, species, ability scores, and a review, with pop-ups for
every choice (ability increases, equipment or gold, skills, subraces and lineages, 1st-level
spells, instruments, languages). It fills the screen on a phone. The last button is **Send**:
nothing joins the campaign until you approve it. A character that's waiting or was sent back
reopens with everything chosen, to change and **Resend**.

| ![Step 1, with your note](../images/table-builder-identity.webp) | ![Class choices](../images/table-builder-class.webp) | ![Waiting for the DM](../images/table-builder-sent.webp) |
|---|---|---|

**Where the options come from.** When you go live (and when you change the rules), BrainWaves
sends the table server what the builder needs: the backgrounds, classes and species your rules
allow, with the items, feats and spells they refer to and what each class asks for at 1st level.
Players don't need 5etools. It's about 2 MB, sent compressed. Until it has arrived (or with an
older BrainWaves), players get the earlier short form.

- **In BrainWaves**, under **Character rules**, a line says whether it arrived: "Players build
  with the step-by-step builder", or why not (for example, your 5etools isn't reachable), with
  **Send again**.
- **On the table site**, **Create a character** is under your characters, and **✦ New
  character** is above your sheet (on a phone the Character tab opens on your sheet). When your
  DM's BrainWaves has no classes to offer, players see why instead of the button.

**The rules** are in the campaign's **Players' table** panel, under **Character rules**:

- whether players may submit characters now;
- the starting level (the character gets average hit points for each level above 1);
- how ability scores are made: standard array, point buy, rolled (players enter what they
  rolled), or the player's choice;
- which books races, classes and backgrounds may come from;
- a note shown above the builder (house rules, what fits the setting).
- With **one** method, the builder offers only that one ("rolled" offers 4d6 and custom scores).

**Reviewing.** Submissions wait under **Characters to review**, on the campaign page and on
battle maps, while you're live, and they wait on the server while you're not. Click one to see
the character: its scores and the sheet it will get, its backstory, and any problems BrainWaves
finds against your rules (a race from a book you don't allow, a point buy over 27 points, a
choice the builder still needs, and so on). BrainWaves checks the choices against your own
5etools, not what the player's browser sent.

- **Approve** makes the character in your Characters database, linked to the campaign, with
  the same rules as BrainWaves' own **New character**. It joins **The party** on the campaign
  page, and the player sees it under **Characters**.
- **Send back** needs a note telling the player what to change. They see the note, edit the
  character and resend it.

![Reviewing a submitted character](../images/table-character-review.png)

**Seeing their character.** The table site opens on **Character**, laid out like the D&D
Beyond app, on parchment:

- **The header:** portrait, name, level, race, class and subclass, and hit points (temporary in
  green).
- **The stats row:** proficiency bonus, walking speed, initiative and armor class, plus
  inspiration when they have it.
- **Abilities, Saves, Senses:** the six abilities as shields (the modifier big, the score
  below), saving throws as pills (● proficient), and the passive senses and darkvision.
  Defenses, proficiencies and languages, and skills (● proficient, red ● expertise) follow.
- **The tabs:**

| Tab | What it shows |
|---|---|
| **Actions** | Attacks with their range, hit bonus (or save DC) and damage: equipped weapons (finesse, ranged and proficiency counted), attack cantrips and spells, an unarmed strike. Then what their features let them do in a turn, sorted into actions, bonus actions, reactions and other. |
| **Spells** | The spellcasting ability, save DC and attack; spells by level, each opening to its casting time, range, components, duration and full text. |
| **Inventory** | Weight carried against what they can carry (Str × 15), attunement (x/3), each item with its kind, weight, value and text; money. |
| **Features & Traits** | Class and subclass features by level, racial traits, the background's feature and feats, each with its full text; class options picked and each level's choices. |
| **Background** | Personality traits, ideals, bonds and flaws (with the background's suggestions), appearance, faith, backstory. |
| **Notes** | Organizations, allies, enemies, other notes. |

Players write **Background** and **Notes** themselves (**Save**); the rest is yours, in
BrainWaves. What they write goes into the sheet in BrainWaves: at once while you're live, else
the next time you go live. The details (attacks, spell and item texts…) come from your 5etools
with the party, so they show once you've been live with the campaign.

**Party** (the second tab) shows everyone's character as a card: portrait, level, race, class,
hit points, passive perception, investigation and insight, and armor class. Players see the
others' cards, never their sheets. Below are the dice and who's on the map. **Map** is third.

**☾** in the top bar turns the pages dark (night mode); **☀** turns them back. Each device
remembers it.

When you put their character's token on the map you're showing, their page picks that token
for them.

![A player's character sheet on the table site](../images/table-character-sheet.png)

### Leveling up

Players can level up their own characters on the table site, and you approve it, the same way
as a new character.

1. **Let them.** On the campaign's page, under **Players' table → Level ups**, choose **Let the
   party level up**. Or let one character: **Let the player level up** under the level on its
   sheet. **Close level ups** takes it back.
2. **They choose.** The player's sheet shows **✦ Level up to N**. The window asks for what that
   level brings: hit points (the average, or a roll), a subclass, an Ability Score Improvement or
   a feat, the class's options (eldritch invocations, fighting styles, maneuvers…), expertise and
   new spells. It also shows the new features to read. They can't send it until everything is
   chosen.
3. **You approve.** It waits under **Level ups**. Open it to see what they chose, checked against
   the class in your 5etools. **Approve: level up** applies it to the sheet (you can still undo it
   there). **Send back** returns it with your note: they change it and resend.

The players' sheet lists the class's features level by level, the options they picked, their
feats and expertise, and what each level up brought.

### Players' accounts

The table site is always open, not only while you play. Players sign in at your table's
address (`https://table.example.com/`) and see **Your campaigns**: every campaign they've
joined, with their characters, a "level up!" mark when you've opened one, **● Live now** while
you're playing, the next session, and the dates still waiting for their answer. A campaign
opens its hub (character, journal, compendium, sessions). The map is live while you play; in
between it shows the last map.

- **The first time,** a player follows your invite link (`/join/<room>`) and makes an account:
  a name and a password of at least 8 characters, then **Make my account and sit down**.
- **On another device,** they sign in with the same name and password and find everything
  there. **⌂** (top left in a campaign) goes back to their campaigns.
- **Guests** can still join with just a name. Their browser keeps their characters, and
  another device won't have them. A guest who makes an account later, in the same browser,
  keeps their characters and campaigns.
- **Sign out** is at the bottom of **Your campaigns**.

**Giving characters to players.** A character you approve belongs to the player who built it.
To give a player any other character (one you built in BrainWaves, one from a guest's old
browser) or to move one to someone else, use **Players' table → Players & characters** on the
campaign's page:

- It lists the players who joined the campaign on the table site, marked *account* or *guest*.
- Each of the campaign's characters has **who plays it**: choose a player, or **Nobody**.

The player sees the sheet at once: on every device they sign in on, or, for a guest, on the
browser they joined with. The sheet's **Player** field is filled in too. You don't need to be
live: the campaign's characters go to the table server with the change.

Accounts are kept by the table server, in `accounts.json` in its data folder; passwords are
stored as argon2 hashes. Accounts belong to the table server, not to BrainWaves: one account
works for every campaign on that server.

### Planning the next session

On the campaign's page, **Next session → Propose a date**: a date and time, and a note if you
like (where you play, online…). Propose a few. Players see them under **Sessions** on the
table site, with a dot on the tab and "✋ 2 dates to answer" on their campaigns, and answer
each one **Yes**, **Maybe** or **No**. They see who else can come.

Your panel shows, for each date, how many said yes, maybe and no, and who. It refreshes every
half minute. **Pick** makes it the next session:

- **The prep deadline:** the panel shows the date and a countdown ("in 11 days"). It turns gold
  in the last week and red in the last two days.
- **A Session page** with that date in the campaign's Sessions (unless one has that date already).
- **Players** see it as **The next session**, with a countdown and **Add to my calendar** (a
  calendar file for Google Calendar, Outlook or Apple Calendar). It's on their campaigns list too.

🗑 removes a date (and its answers); ✕ on the deadline unschedules the session. Planning needs
the campaign's room on the table server: going live once makes it.

## The players' hub

Everything here is published from BrainWaves, so players can read it any time, even when your
BrainWaves and your 5etools aren't running.

**The compendium.** On the campaign's page, in the **Players' table** panel, under **Players'
compendium**:

1. Choose which kinds of entries players get: spells, items, races, classes, backgrounds, feats,
   conditions. Monsters are never sent, so stat blocks aren't spoiled.
2. It uses the books turned on in the compendium's settings (Ctrl Shift D → ⚙ → **Books to
   use**), so turn off the ones you don't play with first.
3. **Publish compendium.** **Publish again** after changing books; 🗑 takes it off the table site.

Players search it, filter by kind, read each entry as a card and follow its links. 5e cards in a
journal page, and spells and equipment on a character sheet, open there too.

**The journal.** Open any page (a session's notes, the story so far, a letter the party found)
and choose **⋯ → Publish to table**. Pick the campaign (the page's own campaign is chosen for
you) and what it is:

| Kind | Shown under |
|---|---|
| Expedition log | Expedition logs, newest first |
| Story so far | The story so far, at the top |
| Page | Handouts & pages |
| Shown at the table | Shown at the table (pages you put on [the screen](#the-tables-screen)) |

The page goes as it is at that moment: publish it again after you edit it (**Update on the
table**), or **Unpublish** it. Links to other pages show as their titles, 5e cards open in the
players' compendium, and databases, buttons and other BrainWaves-only blocks are left out.
Players see new pages arrive while they're on the site, with a dot on the Journal tab.

**Characters.** Each player sees only their own characters (built and approved as above), as a
read-only sheet. You keep the sheet in BrainWaves; changes show up within a few seconds.

## The table's screen

A TV or a second monitor at the table that everyone looks at: show an NPC's portrait, a place, a
letter, or let the campaign's pictures drift by with rain or falling leaves over them. Open it with
**Table screen** on the campaign's page, or **⋯ → Show on the table's screen** on any page.

**Where it shows.** Use one of these, or both at once (they always show the same thing):

- **Popup window**: a window of BrainWaves' own. Drag it to the second monitor, or to a TV on HDMI or
  screen mirroring (AirPlay, Miracast), then double-click it or press **F** for full screen.
- **Cast to a TV**: the table server's TV page, `http://<table>/screen/<room>`. In Chrome and Edge,
  **Cast** offers your Chromecast or smart TV right away. On any other TV, open the address shown
  in its browser (it has a copy button), then press **OK** or click for full screen. The TV page
  stays awake, hides the pointer, and reconnects by itself. A TV that joins late shows what's on
  now. Players' phones never see this page; it shows only what you put on it.

**What it shows.**

- **A page as a slide**: its title, what it is (a character, a location, a faction…), short
  facts from its database row (a hero's race, class and level), its first picture (a hero's
  portrait first) and its text, on parchment. Long pages scroll slowly by themselves. With **Put
  shown pages in the players' journal** on, it is also published under **Shown at the table**, so
  players can read it again later.
- **Screensaver**: every picture in the campaign (images in its pages, pictures on its maps and
  canvases, its heroes' portraits), one after another, slowly panning and zooming, with the
  page's name as a caption. Choose 6 to 40 seconds a picture.
- **Blank**: the campaign's name on dark leather, for between scenes.

**Weather** goes over whatever is showing, on both outputs: rain, a thunderstorm with lightning,
snow, a blizzard, falling leaves, blossoms, embers, fireflies, fog, a sandstorm, ashfall, magic
sparkles, underwater bubbles or a meteor shower. **Strength** sets how much. Changing the
weather never interrupts the slide or picture showing.

The preview in the dialog is the screen itself, scaled down.

## 5. Reaching the table from outside your home

On your home network, players use your server's LAN address. For players elsewhere, put the
table behind something that gives it a public **https** address:

- **Tailscale** (players join your tailnet, or use Tailscale Funnel), or
- **Cloudflare Tunnel** (`cloudflared tunnel --url http://localhost:8090`), or
- your reverse proxy (Caddy, nginx, Traefik) with a certificate. Forward WebSocket upgrades
  for `/ws/`.

Then use the https address in BrainWaves too. The links and the live connection follow it
(`wss://` for the live link).

> If BrainWaves can't reach the server, the panel says so. Check the address, that port 8090
> is open on the server's firewall, and the DM key. A wrong key shows "The table server refused
> the DM key."

## 6. How it's built

```
BrainWaves (the DM)                          bw-table (your home server)            players' browsers
──────────────────                          ────────────────────────────            ─────────────────
battle map page (a canvas)                   POST /api/rooms  (Bearer DM key)
  tokens, reveals, image  ── projection ──▶  /ws/<code>?key=…  ── scene ──────────▶  /join/<code>
  dnd.scene: grid, fog,      (only what                         ◀─ ping, draw,       canvas page
  initiative                  players may see)                     move, roll, claim,
campaign page             ── rules, party sheets ──────────────────────────────▶     submit
  dnd.table: room, rules  ◀── requests, pings, rolls, players, submissions ──
```

- **The battle map** is an ordinary BrainWaves page with the D&D role `scene`, under its
  campaign. Tokens (`token`) and cleared areas (`reveal`) are canvas elements in the page,
  with the map picture (`image`), so they sync, undo and back up like everything else
  (`crates/bw-core/src/surface.rs`). The grid, fog switch and initiative are the page's
  `dnd.scene` property; the campaign's room code and character rules are the campaign's
  `dnd.table` property (`crates/bw-core/src/dnd.rs`).
- **What players see** is computed in BrainWaves (`apps/desktop/src/dnd/live.ts`, `project`).
  It includes the largest picture, the grid, the cleared areas, and tokens that aren't hidden.
  Player characters are always included; other tokens only when their center is in a cleared
  area. Hit points are sent for player characters only, and monsters get a status instead. The
  initiative leaves out tokens players can't see. The picture is sent once (by its SHA-256);
  the rest is re-sent shortly after each change.
- **Characters** (`apps/desktop/src/dnd/tableCharacters.ts`): BrainWaves sends players the
  options the rules allow (just what the form needs: names, sources, ability bonuses, hit die,
  skill choices). Players send back their choices, not a sheet. On approval, BrainWaves looks
  the choices up in your 5etools again and builds the sheet itself. The sheet follows your
  books, not the player's page, and anything outside your rules (a made-up race, scores no
  method allows) is flagged before you approve.
- **The server** (`crates/bw-table`, Rust: axum and tokio) relays and remembers. It keeps
  each room's last scene, its pictures (the last 6), its last 60 rolls, the rules, the party
  and the submissions on disk. Players' browser ids never leave the server, and players see
  only their own submissions. It rolls
  the dice itself so nobody can fake a roll. Only someone with the DM key can open rooms, send
  scenes and answer move requests. Players can only claim and request moves for player
  characters, and the server limits each connection to 20 messages a second.
- **The player page** (`apps/table`) is plain HTML, CSS and JavaScript served by the table
  server itself, in the same campaign look (Cinzel and EB Garamond, bundled under the SIL Open
  Font License).

### The protocol

JSON messages over the WebSocket `/ws/<code>?key=<DM key or empty>&name=<name>&pid=<browser id>`.
A signed-in player adds `&token=<session>`: the account's id and name are used instead of the
page's. Accounts: `POST /api/accounts` `{ name, password, pid? }` and `POST /api/login`
`{ name, password }` (both answer `{ token, name, pid }`), `POST /api/logout`, `GET /api/me`
(the player's campaigns), all with `Authorization: Bearer <token>`. Planner (DM key):
`GET|PUT /api/rooms/<code>/creation` (the character builder's data: PUT with the DM key, a JSON
object; GET is gzipped and cached, asked for with `?v=<when it was sent>`, which `welcome` and a
`creation` message give players);
`GET|PUT /api/rooms/<code>/planner` (`{ proposals: [{ id?, at, note }], chosen }`, `at` in ms);
`GET|PUT /api/rooms/<code>/players` (who joined, as `{ id, name, account }` without browser ids,
and `owners`; a PUT `{ character, member, party? }` gives a character to a player, or to
nobody with `member: null`);
players get `planner` messages (each date with names and answers, and their own as `mine`).
The TV page (`/screen/<code>`) connects with `?screen=1`: it only listens, gets `welcome` (with the
stored `screen`) and `screen`, and doesn't count as a player.

| From | Message | |
| --- | --- | --- |
| DM | `{t:"scene", scene}` | The player-safe scene (stored, sent to players). |
| DM | `{t:"image", hash, data}` | A map picture as a data URL; players fetch `/api/rooms/<code>/image/<hash>`. |
| DM | `{t:"decide", id, accept}` | Answer a move request. |
| DM | `{t:"rules", rules}` | The character rules, with the options players choose from. |
| DM | `{t:"party", party}` | The campaign's characters and their sheets; each player sees which are theirs (`mine`). |
| DM | `{t:"review", id, approve, note, characterId?}` | Approve a submission (BrainWaves made `characterId`) or send it back. |
| player | `{t:"takeLoot", loot, character, items, coins}` | Take loot shown on the map (`scene.loot`) for their own character: `items` are indices (`null` for all), `coins` true or false. Sent on to the DM's BrainWaves, which answers `lootTaken` (to everyone) or `lootError`. |
| DM | `{t:"lootTaken", player, character, what}` / `{t:"lootError", to, message}` | Loot moved into a sheet / why not (to that player only). |
| player | `{t:"vote", id, answer}` | Answer a proposed date: `yes`, `maybe`, `no` (or `""` to take it back). |
| DM | `{t:"levelupReviewed", id, approve, note}` | Answer a player's level up (approved: BrainWaves applied it and sends the party). |
| player | `{t:"levelup", id, choice}` | A level up for their own character, when its sheet has `levelUpReady` (the DM let it). |
| DM | `{t:"screen", screen}` | What the TV page shows: `{mode: "blank"\|"slide"\|"saver", title, slide, saver, effect}`; pictures as `{hash}` (sent as `image` first). Stored, sent to screens only. |
| player | `{t:"submit", id?, character}` | Submit a character, or resubmit one that's waiting or was sent back. From the builder, `character.selection` holds every choice (entries by name and source); BrainWaves builds the sheet from it. |
| player | `{t:"withdraw", id}` | Take back a submission that isn't approved yet. |
| player | `{t:"claim", token}` | "This one's me" (player characters only). |
| player | `{t:"move", token, x, y}` | Ask to move their character (x, y: the token's new center). |
| anyone | `{t:"ping", x, y}` / `{t:"draw", points}` | A ping, or a drawing that fades after 8 seconds. |
| anyone | `{t:"roll", expr, label?, private?}` | Roll dice (`private` only for the DM). |
| server | `welcome`, `scene`, `players`, `dm`, `ping`, `draw`, `roll`, `request` (DM only), `pending`, `decided`, `rules`, `party`, `submissions` (a player's own), `submission` / `reviewed` / `withdrawn` (DM only), `levelups` (a player's own), `levelup` / `levelupDone` (DM only), `creation` (`{at}`: new builder data), `error` | |

### Tests

- `cargo test -p bw-table`: the dice roller; a DM and players over real WebSockets (claims,
  move requests, decisions, pings, rolls, the DM key); pictures and persistence
  across a restart; characters submitted, sent back, resubmitted and approved, ownership, and
  a player finding their character again after a restart; loot taken only for a player's own
  character, only when it's on the map and the DM is there.
- `cargo test -p bw-core --test dnd`: battle map pages, scene settings, token and reveal
  validation; a campaign's room and character rules.
- End to end (Playwright, a DM in BrainWaves and a player in a second browser) for a battle map,
  tokens from the party and the compendium, fog, going live, a move request accepted, pings and
  drawings, hit points, initiative and dice. It also checks that a hidden creature never reaches
  the server. A second run covers characters: rules set in BrainWaves, a player building a
  character, the DM sending it back with a note, the player fixing it, approval into the party,
  the player's sheet, and their token picked for them on the map.

### Limits and next steps

- One picture per battle map is sent to players (the largest); other images stay with you.
- Cleared areas are rectangles (the format also takes polygons, for a future freehand tool).
- No dynamic lighting, line of sight or walls, measurement, or area templates yet.
- Players can't move NPCs or monsters; the DM moves everything else.
- Players can't edit an approved character (equipment, hit points): the DM does it in
  BrainWaves. They can level up when you let them, and you approve it.
- Level ups don't check spell or pact prerequisites of class options (Agonizing Blast needs
  *eldritch blast*): the options show what they need, and you decide when you approve.
- Hit point changes on a player character's token aren't written back to the character
  sheet.
