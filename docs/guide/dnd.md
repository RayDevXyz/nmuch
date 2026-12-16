# Dungeons & Dragons in BrainWaves

A campaign manager for the dungeon master, character sheets for the players, and a 5e compendium.
The content comes from your own self-hosted **5etools**. Campaign pages and character sheets get
a dark fantasy look of their own; the rest of BrainWaves keeps its normal style.

![A campaign](../images/dnd-3-campaign.png)

---

## 1. Connect your 5etools (once)

BrainWaves reads 5e content (spells, monsters, items, races, classes, backgrounds, feats,
conditions) from your running 5etools site.

1. Start your 5etools as usual, for example at `http://localhost:5050/`.
2. Press **Ctrl Shift D** to open the compendium, then the **⚙** in its corner.
3. Enter the address and press **Save & test**. You should see "Connected: N spells found".

**What is stored and what isn't**
- **Nothing from 5etools is copied into your notes.** Pages keep only references such as
  "Fireball, PHB", and the text is read from your 5etools when you look at it.
- **If 5etools isn't running**, cards say they can't reach it. Your campaign and characters
  themselves don't depend on it.

**How it's fetched.** The desktop app fetches the files itself, so the browser's cross-site
rules (CORS) don't get in the way. It only fetches files under `data/` from that one address.

---

## 2. The compendium

![The compendium](../images/dnd-1-compendium.png)

- **Books to use:** 5etools loads every book. In the compendium's ⚙, under **Books to use**, turn
  off the ones you don't play with (**Core only**, **All** and **None** are quick choices). Search,
  the character builder and the players' compendium on the table use only these; cards already
  in your pages keep working.
- **Search** across everything at once, or narrow it with the category chips.
- **Read** an entry: monsters get a full stat block; spells, items, races, classes (with their
  features by level) and the rest get their own card.
- **Follow links:** a link in the text (a spell, an item, a condition) opens that entry, and
  **←** takes you back.
- **Put an entry in a page** as a parchment card:
  - `/spell`, `/monster` or `/item` choose from just that category;
  - `/compendium entry` chooses from everything.
- **Cards can be folded** with the arrow above them, and **📖** opens the card's entry in the
  compendium.

![A stat block in a page](../images/dnd-7-card.png)

---

## 3. For the dungeon master: campaigns

Type **`/campaign`** in any page (or press **New campaign** on the Campaigns database) and give it
a name. The campaign gets its own page, with these sub-pages all linked to each other:

| Part | What it holds |
|---|---|
| **NPCs** | Role, attitude, alive/dead/missing. Linked to their location and faction. |
| **Locations** | Region, city, village, dungeon, wilderness, landmark. Lists the NPCs found there. |
| **Factions** | Their goal and members. |
| **Sessions** | Number, date, summary. Each session has a page for your notes. |
| **Story beats** | The plot (see below). |
| **World map** | A canvas for your map. |

Every NPC, location, faction, session and beat is a page. Write on it freely, and link it with
`[[` like anything else in BrainWaves.

The **campaign page** shows the overview:
- **The party:** each character's race, class, HP and AC.
- **Story beats:** grouped by arc, with the **current objective** (the next planned or
  foreshadowed beat).
- **Recent sessions.**
- **Buttons** to every part of the campaign, and to the compendium.

### A published adventure from your 5etools

Play a published adventure (*Lost Mine of Phandelver*, *Curse of Strahd*…) from the copy in your
5etools, with the whole book in the campaign.

- **A new campaign:** **Import adventure** on the Campaigns database (next to **New
  campaign**), or type **`/adventure`** (**New campaign from an adventure**) in any page. The
  campaign is named after the adventure.
- **The campaign you're in:** **Load an adventure** on the campaign's page.

Choose the adventure (its storyline, levels and year show beside it). Before loading, a preview
shows what will be made, and you can leave any part out:

| Made | From the book |
|---|---|
| **The adventure's page** | Its storyline and levels, and a link to every chapter. |
| **A page per chapter** | The whole text, under the adventure's page: headings, read-aloud text as quotes, lists and tables. NPCs and places link to their pages. |
| **NPCs** | The book's named characters (5etools marks them as NPCs or named creatures). Each page says where they appear, quotes the sentence that introduces them, and has their stat block as a card. They're linked to the place they're first met. |
| **Locations** | The places in each chapter: parts with a map, numbered areas ("1. Cave Mouth") or a place's name (inn, manor, cave, town…). Each page holds that part of the book, areas and all; the chapter links to it. Kind: dungeon, village, city, wilderness or landmark. |
| **Story beats** | An arc per chapter, a beat for each of its main parts, linked to their NPCs and locations, all *planned*: tick them off as you play. |
| **Battle maps** | Each DM map in the book, as a battle map with its grid lined up with the squares. |
| **Pictures** | The book's art and maps in the pages, made smaller to keep pages light. |

Loading again (after turning on more parts, say) keeps what's there: pages, arcs and battle maps
with the same name aren't made twice. A big adventure takes a minute or two. If the book is
turned off in the compendium's books, NPCs' stat blocks may not show until you turn it on.

### Story beats

Beats are **persistent**: they stay in the campaign until you mark them, so nothing you set up
gets lost between sessions. Each beat:
- has a **status**: *planned*, *foreshadowed*, *happened* or *skipped*;
- belongs to an **arc**;
- links the **NPCs, locations and factions** involved;
- links the **session** it happened in, so you can see what happened when.

**To plan an arc from a template**, press **Plan an arc** on the campaign page, choose a
template and name the arc. Its beats are added as *planned*, in order, each with a prompt:

| Template | Beats |
|---|---|
| **Three acts** | Hook, point of no return, rising trouble, midpoint twist, darkest hour, climax, resolution |
| **Hero's journey** | Ordinary world, call to adventure, mentor, threshold, tests, ordeal, reward, road back, return |
| **Five-room dungeon** | Guardian, puzzle, setback, climax, reward and revelation |
| **Mystery** | Crime, first clues, suspects, red herring, real lead, confrontation, aftermath |
| **Heist** | The job, casing, plan, complication, score, double-cross, getaway |

**To move a beat along**, click its status: planned → foreshadowed → happened → skipped.

**The Story beats database** is still there for everything else: a **Board** grouped by status,
and a table sorted by arc and order.

### World maps

![A world map](../images/dnd-6-map.png)

Open **World map** from the campaign page (it opens as a canvas). Then:

| To | Do |
|---|---|
| Add the map | Press **I** (or the picture button) and click where it goes, then choose the image. A very large scan is shrunk to at most 4096 px. |
| Mark a place | Press **P** (or the pin button), click a spot, then choose the page it marks. Type to search, or create a new page there. |
| Open a pinned page | Double-click the pin, or select it and press **Open page**. |
| Draw a route | Press **C** and drag from one pin to another. |
| Group a region | Draw a **frame** (**F**) around it, then present your frames like slides. |

**Pins always show the page's current title.** A pinned page lists the map in its **backlinks**,
and the map shows up in the **graph view** too.

### A whole world from Azgaar's Fantasy Map Generator

[Azgaar's Fantasy Map Generator](https://azgaar.github.io/Fantasy-Map-Generator/) builds entire
worlds: continents, realms, cities, religions and landmarks with their own stories. BrainWaves can
turn one into your campaign.

**1. Make and export your world.** Shape it in the generator (the **Open the generator** button in
the import window takes you there). Then, in its **Export** menu, save two files:
- the map picture, **.png** (or .svg);
- the world data, **JSON → Full** (Minimal works too).

To set up the whole world at once (terrain, climate, peoples, realms, gods, troops, units) and fill it
with D&D adventure sites, each with a tier, levels, CR and a hook, use the
[D&D world generator script](../../integrations/azgaar/README.md).

**2. Import it.** On the campaign page, or on the World map itself, press **Import Azgaar world**.
Choose the JSON and the picture, choose which settlements to bring in, and press **Import world**.

![Importing a world](../images/dnd-azgaar-import.png)

| In Azgaar | Becomes in the campaign |
|---|---|
| Realms (states) | **Locations** of kind *region*, with their form, capital, settlements and culture |
| Settlements | **Locations** of kind *city* or *village*, with a **pin**. Capitals get gold pins. A city's page records its population, province, culture, religion and features (walls, citadel, temple, port), and links its region. |
| Landmarks (markers) | **Locations** of kind *landmark*, with a purple pin and the generator's note as their text |
| Religions | **Factions**, with their form and deity |
| The picture | The World map's background, at the map's own size, with every pin at its exact spot |

A big world has hundreds of settlements. **"Capitals, ports and the 60 largest"** keeps the
Locations list useful; **All** brings in every hamlet.

**3. Play.**
- When zoomed out, only capital names show; zoom in for all of them.
- Double-click any pin to open its page. Add NPCs there, link story beats, write about it: it's
  an ordinary page.

![The imported world](../images/dnd-azgaar-map.png)

**4. Change the world and import again.** Rename a city, move a border, add a landmark in Azgaar,
then import again:
- names, pin positions and the picture update in place;
- new places are added;
- pins of places you dropped are removed (their pages stay);
- **nothing is duplicated, and nothing you wrote on those pages is touched.**

The real test: I generated a world in the generator ("Bonyland": 23 realms, 730 settlements, 78
landmarks, 27 religions), exported it, and imported it through the app. It produced 239
locations, 216 pins and 27 factions in about two seconds. A second import changed nothing.

---

### Battle maps at the table

Run fights on a battle map your players join from their own screens: tokens, fog of war, move
requests you accept, pings, drawings, dice and initiative. The table server runs on your home
server (Docker). See [the table](table.md).

## 4. For players: characters

Type **`/character`** in any page (or press **New character** on the Characters database, or
**+ Character** on a campaign page). The builder takes six steps. It fills the whole screen on a
phone, and **Next** stays locked until the step's required choices are made. The arrow at the top
goes back a step without losing anything.

1. **Basic identity.** A name (the shuffle button suggests one), the player, and an alignment on a
   Lawful / Neutral / Chaotic × Good / Neutral / Evil grid. Each ⓘ explains that part of it.
2. **Background.** Search, and filter by **All**, **2024** or **2014** rules. Each card lists the
   ability scores, skills, tools and feat it gives. Picking one asks for what it leaves open:
   - **Ability score increases** (2024): +2 to one and +1 to another, or +1 to three.
   - **Equipment:** the bundle (option A) or the gold (option B).
   - Any skill, tool or feat choices.
3. **Class.** Pop-ups for its skills (your background's are marked and can't be picked twice),
   its starting equipment or the gold instead, and what it chooses at 1st level: a subclass if it
   gets one then, a fighting style, expertise, cantrips and spells.
4. **Species.** Pop-ups for a subrace, lineage or ancestry (a dragonborn's Draconic Ancestry, an
   elf's lineage), a size where there's a choice, and any ability, skill or feat it lets you pick.
5. **Attributes.** **Standard** array, **Point Buy** (27 points), **4d6 Roll** (drop the lowest)
   or **Custom**. The arrows swap scores in the standard array and in a roll, or add and take
   points otherwise. **Current bonuses** shows what your background and species add, and each row
   shows the final score and modifier.
6. **Review & finalize.** The build, proficiencies, equipment, feats, spells and details on one
   page, room for a backstory, and the choices still left (a bard's musical instruments, extra
   languages). **Create** makes the character.

| ![Identity](../images/create-identity.webp) | ![Ability score pop-up](../images/create-asi.webp) | ![Class choices](../images/create-class.webp) |
|---|---|---|
| ![Attributes](../images/create-attributes.webp) | ![Review](../images/create-review.webp) | |

Every ⓘ opens what your 5etools says about the option: a species' traits, a background's
features, a class's proficiencies, saving throws, subclasses and 1st-level features.

The sheet starts complete: scores with every bonus, hit points, armor class (worn armor, a shield,
or a barbarian's or monk's unarmored defense), saves, skills and expertise, tools and languages,
feats, resistances, the starting gear (armor and weapons equipped) and coins, and the spells you
chose, prepared.

Players build with the same builder on the table site, and you approve what they send: see
[the table](table.md#4-players-build-their-characters).

The character gets a page with the **sheet** at the top, and room for backstory and notes below
it.

![A character sheet](../images/dnd-5-sheet.png)

- **Picture:** click the frame beside the name.
  - **Upload a picture…** (or drop one on the frame). It's cropped to a square around the face and
    kept small in the sheet.
  - **Draw it with Gemini…** draws the character from the sheet (race, class, subclass,
    background, backstory) and how you say they look. It needs a [Gemini](gemini.md) key whose
    plan includes a model that draws.
  - The picture shows on the players' sheet at the table, and becomes the character's token when
    you place it on a battle map.
- **Level up:** a window for the next level.
  - **Hit points:** take the average, or roll (or type your own dice's roll). Constitution is
    added.
  - **Subclass:** chosen when the class gets it (a wizard's Arcane Tradition at 2, a fighter's
    Archetype at 3), from your 5etools. A character still without one (a warlock or cleric, whose
    class chooses at 1st level) is asked at its next level up.
  - **Ability Score Improvement:** at the levels the class gets one, +2 to one score, +1 to two,
    or a feat from your 5etools. A higher Constitution raises the hit points of every level, as
    the rules say.
  - **Class options:** what the class (or subclass) lets you pick at this level, from your
    5etools' optional features: eldritch invocations, fighting styles, metamagic, a battle
    master's maneuvers… Ones you already have, and ones needing a higher level, aren't offered.
  - **Expertise:** when the level brings it (a rogue's 6th, a bard's 3rd and 10th), two skills
    you're proficient in.
  - **Spells:** new cantrips, and the spells a known caster learns (a warlock, a sorcerer, a
    bard) or a wizard writes in the spellbook, from the class's list, up to the highest level of
    slot the character has.
  - **What's new:** the class's and subclass's new features to read, and the new spell slots.
  - **Undo** under the level takes the last level up back (spells and expertise included).
  - **Let the player level up:** under the level, lets the player choose all of this themselves
    on the table site; you approve it. See [the table](table.md#leveling-up).
  - Subclass features and feats are listed on the sheet's Features & Traits tab.
- **The tabs**, as on D&D Beyond: **Actions** (attacks worked out from equipped weapons and
  attack spells, and what features let the character do as an action, bonus action or reaction),
  **Spells** (each opens to its details), **Inventory** (weight carried, attunement up to 3,
  notes on items), **Features & Traits** (full text), **Background** (personality traits,
  ideals, bonds and flaws with the background's suggestions, appearance, faith, backstory) and
  **Notes**. Under the skills: proficiencies and languages (from race, class and background;
  type to add more), senses, and defenses. The player may write Background and Notes on the
  table site; it comes into the sheet here.
- **Status:** HP, XP and hit-dice bars.
  - Type an amount, then **Damage**, **Heal** or **Temp** (temporary hit points absorb damage
    first).
  - **Short rest** brings warlock pact slots back.
  - **Long rest** restores HP and slots, and half your hit dice.
  - At 0 HP, **death saves** appear.
- **Combat numbers:**
  - **Armor class** can be edited.
  - **Initiative**, **proficiency** and **passive Perception** are worked out for you.
- **Inspiration and conditions:** a toggle and chips. Each condition links to its rules.
- **Abilities:** change a score and everything that depends on it updates.
- **Saving throws and skills:** click the ◆ to make a skill proficient, again for expertise, a
  third time to clear it.
- **Features:** your class features up to your level, plus your race's traits and your
  background's feature, read from 5etools.
- **Spells:**
  - Spellcasting ability, save DC and attack bonus.
  - **Spell slots** for full, half, third and pact casters. Click a slot to spend it.
  - Your spells by level, with a *prepared* toggle. **Add spell** opens the compendium.
- **Inventory:** items from the compendium or typed in, quantities, *equipped*, and coins.
- **Level up:** adds the average hit points for your hit die plus your Constitution modifier.
  Spell slots, proficiency bonus and features follow from the new level.

![Spells on the sheet](../images/dnd-8-sheet-spells.png)

The **Characters** database shows every character's race, class, level, HP and AC. Its **Party**
view is a gallery. A character's **Campaign** puts it in that campaign's party.

---

## 5. How it's built

BrainWaves' module system (phase 6) runs the D&D module as a first-party module,
`brainwaves.dnd`.

**Core (`crates/bw-core/src/dnd.rs`)**
- **The databases** (Campaigns, Characters, and each campaign's parts) are created through the
  module's owned-database capability. Story-beat templates live here too.
- **A character sheet** is one JSON prop on the character's page, `dnd.sheet`. Its headline
  values (race, class, level, HP, AC) are copied into the Characters columns, so tables and the
  party panel can show them.
- **The 5etools address** is checked before it's saved: it must be http(s).

**Azgaar import (`crates/bw-core/src/azgaar.rs`, `apps/desktop/src/dnd/azgaar.ts`)**
- **The app reads the export.** It can be tens of megabytes of terrain, so the app keeps only the
  states, settlements, markers and religions it needs. It handles both the newer format (marker
  notes on the marker, terrain cells as a list) and the older one.
- **The core creates or updates the rows.** Each one remembers its Azgaar id (`dnd.azgaar`,
  e.g. `burg:12`). The core places the picture and pins with fixed element ids, so re-imports
  replace rather than duplicate.
- **Generated text only goes onto new pages.**

**Canvas (`crates/bw-core/src/surface.rs`)**
- **`image` elements** keep their picture in the page. The search index records only that there
  is one.
- **`pin` elements** refer to a page, which is how backlinks and the graph find them.

**Hosts (`crates/bw-api/src/fivee.rs`)**
- 5etools files are fetched and cached in memory without holding the core's lock, so a large
  bestiary doesn't pause the app.
- Only `data/*.json` paths are allowed.
- The desktop app's commands now run off the main thread.

**App (`apps/desktop/src/dnd/`)**

| File | What it does |
|---|---|
| `fivee.ts` | Loads content (including `_copy` entries and subraces) and searches it |
| `render.tsx` | Renders 5etools' entry format and `{@tags}` |
| `Statblock.tsx` | The parchment cards |
| `Compendium.tsx` | The compendium window |
| `rules.ts` | 5e rules: proficiency, saves, skills, spell slot tables, level-up |
| `CharacterSheet.tsx`, `CharacterWizard.tsx` | The sheet and the creation wizard's screens (`builder.css`, colors in `palette.css`) |
| `creation.ts`, `creationLibrary.ts`, `creationData.ts` | The builder's rules; loading them from 5etools, and the pack sent to the table site |
| `CharacterWizardHost.tsx`, `tableBuilder.tsx` | The wizard in BrainWaves, and on the table site (`pnpm build:table` writes `apps/table/builder.js` and `builder.css`; commit them) |
| `Campaign.tsx` | The campaign overview |
| `theme.css` | The look: Cinzel and EB Garamond fonts (installed with the app), parchment, gold trim |

**The theme:**
- **Where it applies:** to a campaign page, everything under it (NPC pages, session notes, the
  world map) and every character.
- **How:** it re-skins the app's own colors, so tables, notes and the canvas all follow.

### Tests

**Rust (`crates/bw-core/tests/dnd.rs`)**

| Test | What it proves |
|---|---|
| A campaign gets its linked databases and a map | The databases live under the campaign, aren't created twice, and beats link to NPCs on both sides. |
| Templates add a planned arc | An unknown template is refused. |
| Characters keep a sheet and join a party | Headline values are copied into the columns and follow damage. Only character pages take a sheet. Theming finds campaigns and characters. There is one Campaigns/Characters pair per workspace. |
| The 5etools address is checked | `file:` and `javascript:` addresses are refused. |
| An Azgaar world becomes locations, factions and pins, and re-imports in place | Regions are linked from their cities, pins are placed at their map spot, and points off the map are skipped. On re-import, notes you wrote survive, renamed places update, and a dropped place loses its pin. A map without a size is refused. |
| Map pins and images | Pins make backlinks and are searchable. The picture stays out of the index. Bad images and pins without a page are refused. |

**Browser (scripted, against a small 5etools-format site I built from the free SRD content)**
- **Compendium:** search, a stat block, following a link.
- **Campaign:** a five-room arc, the current objective, cycling a beat's status.
- **Character builder** (phone size and desktop): all six steps with Criminal (2024, +2 DEX
  +1 INT), Bard, Blue dragonborn and the standard array, plus point buy and 4d6 swaps along the
  way. The sheet has STR 15, DEX 16, CON 13, INT 13, WIS 10, CHA 8; 9 HP; AC 14 (leather);
  Alert; lightning resistance; 35 GP; two cantrips and four 1st-level spells, all from the 2024
  book. Rules were also checked for a 2014 half-elf soldier fighter, elf subraces, 2024 elf
  lineages and a 2024 human (size, skill and origin feat).
- **Character (older test):** High Elf, Wizard, Acolyte, standard array and two skills. The
  results checked against the rules:

  | Value | Result |
  |---|---|
  | INT / DEX | 16 / 16 |
  | HP | 7 |
  | INT / WIS saves | +5 / +2 |
  | Spell save DC | 13 |
  | Level-1 slots | 2 |

- **Damage and level-up:** 3 damage leaves 4/7; levelling up gives 9/12, 3 slots, and *Arcane
  Tradition* appears.
- **World map:** picture, two pins (an existing page and a new one), a route between them,
  backlinks, opening a pin.
- **A real Azgaar export** (generated and exported from the live generator): import, a re-import,
  labels when zoomed out and in.
- **A monster card** in a campaign page; adding a spell from the compendium.
- **Persistence:** everything is still there after a reload.
- **No console errors.**

### Limits and next steps

- **The character builder** covers what a level-1 character chooses. Starting above 1st level
  means creating at 1st and using **Level up**. Choices that only change the text (a trinket, a
  personality trait) are left to the backstory.
- **5etools `_mod` edits** (used by some variant monsters and items) aren't applied. The copy's
  own fields win.
- **Multiclassing** isn't modelled.
- **Loading an adventure:** factions aren't recognised in the text (add them yourself), NPCs
  without a stat block in the book stay in the chapter's text, and parts are sorted into places
  and beats by their headings, so a few may land on the wrong side.
- **Encounters** (prepared groups of monsters) aren't modelled yet. Initiative is tracked on a
  battle map's table: see [the table](table.md).
