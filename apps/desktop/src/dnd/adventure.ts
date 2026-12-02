import { createRow, queryDatabase } from '../database/api'
import { addElement } from '../edgeless/model'
import { markdownToContent } from '../lib/convert'
import { uid } from '../lib/id'
import { createPage, withPage } from '../state/actions'
import { asFile, picture } from '../battlemap/fivee-art'
import { titlesIn, waitFor } from '../gemini/create'
import { dndCampaign } from './api'
import { allEntries, enabledSources, fetchData, type Raw } from './fivee'
import { createScene, getScene, listScenes, setScene } from './live'
import { getState } from '../state/store'
import { plainText } from './render'

/**
 * A published adventure from the DM's 5etools, loaded into a campaign: the book as pages (the
 * adventure, then a page per chapter, read-aloud text as quotes), its named NPCs as rows of the
 * campaign's NPCs (with their stat block), its places as Locations (with their numbered areas and
 * maps), each chapter as an arc of story beats, and its DM maps as battle maps with their grids.
 *
 * 5etools keeps adventures in `data/adventures.json` (the list, with chapters) and
 * `data/adventure/adventure-<id>.json` (the text, one section per chapter).
 */

export interface Adventure {
  id: string
  name: string
  source: string
  storyline?: string
  level?: { start?: number; end?: number }
  published?: string
  /** Turned on in the compendium's books. */
  enabled: boolean
  chapters: { name: string; ordinal?: { type?: string; identifier?: string | number } }[]
}

export interface PlanChapter {
  title: string
  /** Story beats: the chapter's main parts. */
  beats: { title: string; notes: string; npcs: string[]; locations: string[] }[]
}
export interface PlanNpc {
  name: string
  source: string
  /** Where they appear (chapter titles). */
  chapters: string[]
  /** The sentence that first mentions them. */
  intro: string
}
export interface PlanLocation {
  name: string
  kind: 'region' | 'city' | 'village' | 'dungeon' | 'wilderness' | 'landmark'
  chapter: string
  areas: number
  maps: number
  /** The whole chapter is this place (its page links to the chapter). */
  whole?: boolean
}
export interface PlanMap {
  title: string
  path: string
  chapter: string
  width?: number
  height?: number
  grid?: { type?: string; size: number; offsetX?: number; offsetY?: number }
}

export interface AdventurePlan {
  adventure: Adventure
  chapters: PlanChapter[]
  npcs: PlanNpc[]
  locations: PlanLocation[]
  maps: PlanMap[]
  pictures: number
  /** Raw sections, one per chapter (for the import). */
  sections: Raw[]
}

export interface ImportOptions {
  npcs: boolean
  locations: boolean
  beats: boolean
  maps: boolean
  pictures: boolean
}

const optional = async (path: string): Promise<Raw> => {
  try {
    return ((await fetchData(path)) as Raw) ?? {}
  } catch {
    return {}
  }
}

/** The adventures in the DM's 5etools, newest first. */
export async function adventures(): Promise<Adventure[]> {
  const [index, on] = await Promise.all([optional('data/adventures.json'), enabledSources()])
  return ((index.adventure ?? []) as Raw[])
    .filter((a) => a.id && a.name)
    .map((a) => ({
      id: String(a.id),
      name: String(a.name),
      source: String(a.source ?? a.id),
      storyline: a.storyline ? String(a.storyline) : undefined,
      level: a.level,
      published: a.published ? String(a.published) : undefined,
      enabled: !on || on.has(String(a.source ?? a.id).toUpperCase()) || on.has(String(a.id).toUpperCase()),
      chapters: ((a.contents ?? []) as Raw[]).map((c) => ({ name: String(c.name ?? ''), ordinal: c.ordinal })),
    }))
    .sort((a, b) => (b.published ?? '').localeCompare(a.published ?? '') || a.name.localeCompare(b.name))
}

/**
 * The adventure's text: one section per chapter. 5etools keeps it in
 * `data/adventure/adventure-<id>.json`, as `data` (or, in some versions and in homebrew,
 * `adventureData[0].data`). Says why when it can't be read.
 */
async function adventureText(a: Adventure): Promise<Raw[]> {
  const names = [...new Set([a.id.toLowerCase(), a.source.toLowerCase(), a.id])].map((n) => `data/adventure/adventure-${n}.json`)
  const problems: string[] = []
  for (const path of names) {
    let file: Raw
    try {
      file = ((await fetchData(path)) as Raw) ?? {}
    } catch (e) {
      problems.push(String(e).replace(/^Error:\s*/, ''))
      continue
    }
    const data = file.data ?? file.adventureData?.find?.((x: Raw) => String(x.id).toLowerCase() === a.id.toLowerCase())?.data ?? file.adventureData?.[0]?.data
    if (Array.isArray(data) && data.length) return data as Raw[]
    problems.push(`${path} has no chapters in it (keys: ${Object.keys(file).slice(0, 6).join(', ') || 'none'})`)
  }
  const missing = problems.every((p) => /isn't on your 5etools site/.test(p))
  throw new Error(
    missing
      ? `Your 5etools lists ${a.name}, but not its text: ${names[0]} isn't on the site. Some copies of 5etools leave the adventures' and books' text out (the data/adventure folder); use a copy that has it, then try again.`
      : `Couldn't read ${a.name} from your 5etools: ${problems[0]}`,
  )
}

/** "Chapter 1: Goblin Arrows", "Appendix A: Magic Items", or the name as it is. */
function chapterTitle(a: Adventure, i: number, section: Raw): string {
  const name = String(section.name ?? a.chapters[i]?.name ?? `Part ${i + 1}`)
  const o = a.chapters[i]?.ordinal
  // Some books name their appendices "Appendix A: …" already.
  if (!o?.type || o.identifier == null || /^(chapter|appendix|part|episode)\b/i.test(name)) return name
  const kind = String(o.type)
  const label = kind === 'chapter' ? 'Chapter' : kind === 'appendix' ? 'Appendix' : kind === 'part' ? 'Part' : kind === 'episode' ? 'Episode' : kind[0].toUpperCase() + kind.slice(1)
  return `${label} ${o.identifier}: ${name}`
}

/** Chapters that aren't the story: no places or beats from them (the appendix's monsters, say). */
function storyChapter(a: Adventure, i: number, section: Raw): boolean {
  if (a.chapters[i]?.ordinal?.type === 'appendix') return false
  return !/^(appendix|credits|introduction|preface|foreword|index|acknowledg|about the|afterword|welcome to|how to (use|run)|poster maps?|handouts?|printable|sidekicks?|creatures|monsters|magic items|dramatis personae|running the adventure|maps?$)/i.test(String(section.name ?? a.chapters[i]?.name ?? ''))
}

/** Parts of a chapter that are about running it, not places or events in the story. */
const GENERIC = /^(what'?s next\??|where to go from here|the dungeon master|town description|wandering monsters|random encounters|experience( point)? awards?|(important|notable) (npcs|characters|people)|encounters?|finding .*|overview|introduction|background|running (this|the) (chapter|adventure)|adventure (hooks?|summary|synopsis|overview)|character (advancement|level)|conclusion|development|developments|treasure|rewards?|experience|xp awards?|what (happens )?next|aftermath|using this|how to use|general features|appendix|credits|contents|preface|foreword|dm'?s? notes?|summary|scaling|level advancement|milestones?|roleplaying .*|.* tactics|tactics)$/i
const PLACE = /\b(town|village|city|hamlet|keep|castle|fort|fortress|hideout|lair|cave|caves|cavern|caverns|crypt|tomb|temple|shrine|tower|manor|mansion|ruins?|mine|mines|dungeon|inn|tavern|camp|outpost|citadel|palace|abbey|monastery|library|forest|woods|swamp|marsh|mountain|peak|island|harbor|harbour|port|sewers?|barrow|vault|hall|halls|estate|farm|mill|bridge|gate|pass|road|trail|valley|lake|river|sanctum|ship|wreck|spire|pit|lighthouse|catacombs?|graveyard|cemetery|market|square|district|quarter)\b/i
const AREA = /^[A-Z]{0,2}\d{1,3}[a-z]?\.\s/

const isSection = (e: unknown): e is Raw => !!e && typeof e === 'object' && ['entries', 'section', 'inset'].includes(String((e as Raw).type ?? 'entries')) && Array.isArray((e as Raw).entries)
const named = (e: unknown): e is Raw => isSection(e) && typeof (e as Raw).name === 'string' && !!(e as Raw).name.trim()

function walk(x: unknown, f: (o: Raw) => void) {
  if (Array.isArray(x)) return x.forEach((y) => walk(y, f))
  if (!x || typeof x !== 'object') return
  f(x as Raw)
  for (const v of Object.values(x as Raw)) if (v && typeof v === 'object') walk(v, f)
}

/** Every string in a part of the book. */
function strings(x: unknown, out: string[] = []): string[] {
  if (typeof x === 'string') out.push(x)
  else if (Array.isArray(x)) x.forEach((y) => strings(y, out))
  else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x as Raw)) if (k !== 'href' && k !== 'name') strings(v, out)
  return out
}

const CREATURE = /\{@creature ([^}|]+)(?:\|([^}|]*))?(?:\|([^}]*))?\}/g

function creaturesIn(x: unknown): { name: string; source: string; text: string }[] {
  const out: { name: string; source: string; text: string }[] = []
  for (const s of strings(x)) for (const m of s.matchAll(CREATURE)) out.push({ name: m[1].trim(), source: (m[2] || 'MM').trim(), text: s })
  return out
}

function mapsIn(x: unknown): Raw[] {
  const out: Raw[] = []
  walk(x, (o) => o.type === 'image' && o.imageType === 'map' && o.href?.type === 'internal' && out.push(o))
  return out
}

function locationKind(name: string, s: Raw): PlanLocation['kind'] {
  if (/\b(town|city|port|harbou?r|district|quarter|market)\b/i.test(name)) return 'city'
  if (/\b(village|hamlet|farm|ranch|mill|inn|tavern)\b/i.test(name)) return 'village'
  if (/\b(forest|woods|swamp|marsh|mountain|peak|valley|lake|river|island|trail|road|pass)\b/i.test(name)) return 'wilderness'
  if (mapsIn(s).length || (s.entries as unknown[]).some((e) => named(e) && AREA.test(e.name))) return 'dungeon'
  if (/\b(keep|castle|fort|fortress|hold|hideout|lair|caves?|caverns?|crypt|tomb|temple|tower|manor|mansion|manse|lodge|ruins?|mines?|excavation|dungeon|citadel|vault|barrow|catacombs?|sewers?|sanctum|wreck|pit)\b/i.test(name)) return 'dungeon'
  return 'landmark'
}

/** Is this part of a chapter a place (it has a map, numbered areas, or a place's name)? */
/** Headings that tell what happens or how to run it, not where: "Starting the Adventure", "Life in the Citadel". */
const NOT_A_PLACE =
  /^(welcome|starting|entering|exploring|using|life|groups|traveling|travelling|venturing|returning|revealing|visiting|mayhem|chaos|peril|death|fire|night|on the|to the|to |in the|back|beyond|arrival|after|before|across|into|leaving|escaping|meeting|legends|features|noteworthy|concord|surprise|storm|lingering|spirit of|cycle|the way)\b|\b(adventures?|defenses|investigations|games|sites|features|lore|expedition|plot|identity|plea|fate|challenge|confrontation|ambush|attack|battle|fight|encounters?|showdown|chase|heist|rescue|escape|assault|raid|duel|trap)$|^(bound|reaching|survivors|the (return|end|journey)|encounter \d+|approaching|travel|traveling|travelling|arrival|navigating|inside|destroy|dying|setting|your|surviving|outside|card|where|when|leaving|counterattack|preparations|the city's|history|infiltrating|quest|conquering|airship|path to|rise of|dwellers)\b|^navigation$|\b(guardians|keys|splendors|proper|map|brawl|reading|events|denizens|inhabitants|roster|reinforcements|interior|begins|clue|watch|celebrations)$|\blocation in\b/i

/** Sections that hold the chapter's own place: "Areas of Vallaki", "Location Overview", "Camp Locations". */
const CHAPTER_PLACE = /^((areas?|locations?) (of|in)\b.+|location overview|keyed locations|.+\blocations|.+\bdescriptions)$/i
const GENERIC_PLACE = /^(village|town|city|castle|windmill|mansion|tower|temple|hill|den|pass|ruins|winery|alley|manor|keep|caves?|camp|mine|lodge|hold|ranch|barrow|excavation|shrine|lighthouse|manse|vineyard|hideout|lair|dungeon|complex|estate|villa|fortress|citadel)$/i

/** The page title of a place, in a chapter: "Areas of Vallaki" is Vallaki, "Location Overview" the chapter's place. */
function placeTitle(p: Raw, chapterName: string): string {
  const name = String(p.name).trim()
  const areas = /^(?:areas?|locations?) (?:of|in) (?:the )?(.+)$/i.exec(name)
  const chapterPlace = chapterName.replace(/^(chapter|part|episode)\s+\S+:\s*/i, '').trim()
  if (areas) return GENERIC_PLACE.test(areas[1].trim()) ? chapterPlace : areas[1].trim()
  if (CHAPTER_PLACE.test(name)) return chapterPlace
  return placeName(name)
}

function isPlace(s: Raw): boolean {
  if (named(s) && CHAPTER_PLACE.test(s.name.trim())) return true
  if (!named(s) || GENERIC.test(s.name.trim()) || AREA.test(s.name) || /^(the )?(dungeon master|forgotten realms|sword coast)$/i.test(s.name.trim())) return false
  // A gazetteer is a land: its region.
  if (/\sgazetteer$/i.test(s.name.trim())) return true
  if (NOT_A_PLACE.test(s.name.trim().replace(/\s*\([^)]*\)$/, ''))) return false
  const areas = (s.entries as unknown[]).filter((e) => named(e) && AREA.test(e.name)).length
  return mapsIn(s).length > 0 || areas >= 2 || PLACE.test(s.name)
}

/** A place's name as its page is titled: "Siabsungkoh Gazetteer" is Siabsungkoh, "Old Tower: Spring" the Old Tower. */
const placeName = (name: string) =>
  name
    .trim()
    .replace(/\s*\((day|night|dawn|dusk|spring|summer|autumn|fall|winter|[^)]*version)\)$/i, '')
    .replace(/:\s*(spring|summer|autumn|fall|winter|day|night|dawn|dusk)$/i, '')
    .replace(/\s+gazetteer$/i, '')
    .trim()

/** The places in a chapter: its parts (and their parts) that are places, outermost first. */
/** A place's name for matching: "The Stonehill Inn" is "Stonehill Inn". */
const placeKey = (name: string) => placeName(name).toLowerCase().replace(/^the\s+/, '')

function placesIn(chapter: Raw): Raw[] {
  const out: Raw[] = []
  const visit = (list: unknown[], depth: number) => {
    for (const e of list) {
      if (!named(e)) continue
      if (isPlace(e)) out.push(e)
      else if (depth < 2) visit(e.entries as unknown[], depth + 1)
    }
  }
  visit((chapter.entries ?? []) as unknown[], 0)
  return out
}

const firstSentence = (x: unknown, max = 220) => {
  const t = plainText(strings(x).find((s) => s.trim().length > 20) ?? '').trim()
  const m = t.match(/^(.{20,}?[.!?])(\s|$)/)
  const s = m ? m[1] : t
  return s.length > max ? `${s.slice(0, max).replace(/\s+\S*$/, '')}…` : s
}

/** The sentence of a text that mentions a creature (the text's first, if none does). */
function sentenceWith(text: string, name: string): string {
  const sentences = text.match(/[^.!?]+(?:[.!?]+|$)/g) ?? [text]
  const hit = sentences.find((x) => x.toLowerCase().includes(`{@creature ${name.toLowerCase()}`)) ?? sentences[0]
  return hit.trim().slice(0, 400)
}

/** What loading an adventure will make (for the preview), read from 5etools. */
export async function planAdventure(a: Adventure): Promise<AdventurePlan> {
  const [text, monsters] = await Promise.all([adventureText(a), allEntries('monster').catch(() => [])])
  const sections = text.filter((s) => s && typeof s === 'object')
  const bySource = new Map(monsters.map((m) => [`${m.name.toLowerCase()}|${m.source.toLowerCase()}`, m]))
  // This book's own creatures, by name (their sections aren't story beats).
  const creatureNames = new Set(monsters.filter((m) => m.source.toLowerCase() === a.source.toLowerCase()).map((m) => m.name.toLowerCase()))
  const npcs = new Map<string, PlanNpc>()
  const locations: PlanLocation[] = []
  const maps: PlanMap[] = []
  let pictures = 0
  const chapters: PlanChapter[] = sections.map((sec, i) => {
    const title = chapterTitle(a, i, sec)
    // Named creatures of the book (5etools marks them as NPCs or named creatures) become NPCs.
    for (const c of storyChapter(a, i, sec) ? creaturesIn(sec) : []) {
      const m = bySource.get(`${c.name.toLowerCase()}|${c.source.toLowerCase()}`)
      if (!m || !(m.raw.isNpc || m.raw.isNamedCreature)) continue
      const key = m.name.toLowerCase()
      const n = npcs.get(key) ?? { name: m.name, source: m.source, chapters: [], intro: sentenceWith(c.text, c.name) }
      if (!n.chapters.includes(title)) n.chapters.push(title)
      npcs.set(key, n)
    }
    const story = storyChapter(a, i, sec)
    const places = story ? placesIn(sec) : []
    for (const p of places)
      if (!locations.some((l) => placeKey(l.name) === placeKey(placeTitle(p, String(sec.name)))))
        locations.push({ name: placeTitle(p, String(sec.name)), kind: /\sgazetteer$/i.test(p.name.trim()) ? 'region' : locationKind(CHAPTER_PLACE.test(String(p.name).trim()) ? `${placeTitle(p, String(sec.name))} ${String(sec.name)}` : placeTitle(p, String(sec.name)), p), chapter: title, areas: (p.entries as unknown[]).filter((e) => named(e) && AREA.test(e.name)).length, maps: mapsIn(p).length })
    for (const m of mapsIn(sec)) maps.push({ title: String(m.title ?? 'Map'), path: String(m.href.path), chapter: title, width: m.width, height: m.height, grid: m.grid?.size ? m.grid : undefined })
    walk(sec, (o) => o.type === 'image' && o.href?.type === 'internal' && o.imageType !== 'mapPlayer' && pictures++)
    // The chapter's main parts are its beats, with who and where they involve.
    // Not a gazetteer, nor a creature's own section (its lore and stat block).
    const parts = story
      ? ((sec.entries ?? []) as unknown[]).filter((e): e is Raw => named(e) && !GENERIC.test(e.name.trim()) && !AREA.test(e.name) && !/\sgazetteer$/i.test(e.name.trim()) && !creatureNames.has(e.name.trim().toLowerCase()) && !creatureNames.has(e.name.trim().toLowerCase().replace(/s$/, '')) && !creatureNames.has(e.name.trim().toLowerCase().replace(/es$/, '')))
      : []
    const beats = parts.slice(0, 16).map((p) => ({
      title: String(p.name).trim(),
      notes: firstSentence(p),
      npcs: [...new Set(creaturesIn(p).map((c) => bySource.get(`${c.name.toLowerCase()}|${c.source.toLowerCase()}`)).filter((m) => m && (m.raw.isNpc || m.raw.isNamedCreature)).map((m) => m!.name))],
      locations: [...(isPlace(p) ? [placeTitle(p, String(sec.name))] : []), ...placesIn({ entries: p.entries }).map((x) => placeTitle(x, String(sec.name)))].map((n) => locations.find((l) => placeKey(l.name) === placeKey(n))?.name ?? n),
    }))
    // A chapter that is one place (all numbered areas, like a dungeon): the place, and one beat.
    const whole = story && !places.length && isPlace(sec)
    if (whole && !locations.some((l) => placeKey(l.name) === placeKey(String(sec.name))))
      locations.push({ name: String(sec.name).trim(), kind: locationKind(String(sec.name), sec), chapter: title, areas: ((sec.entries ?? []) as unknown[]).filter((e) => named(e) && AREA.test(e.name)).length, maps: mapsIn(sec).length, whole: true })
    if (story && !beats.length)
      beats.push({
        title: String(sec.name).trim(),
        notes: firstSentence(sec),
        npcs: [...new Set(creaturesIn(sec).map((c) => bySource.get(`${c.name.toLowerCase()}|${c.source.toLowerCase()}`)).filter((m) => m && (m.raw.isNpc || m.raw.isNamedCreature)).map((m) => m!.name))],
        locations: whole ? [String(sec.name).trim()] : [],
      })
    return { title, beats }
  })
  return { adventure: a, chapters, npcs: [...npcs.values()], locations, maps, pictures, sections }
}

// ---------------------------------------------------------------- the book as Markdown

interface Md {
  /** Lower-case name → page title, for [[links]] (NPCs and places). */
  links: Map<string, string>
  /** Places written to their own pages: in a chapter they become a link. */
  places: Set<Raw>
  pictures: boolean
  /** Pictures to fetch: `bwimg:n` in the Markdown. */
  images: { path: string; title: string }[]
}

/** 5etools' inline tags as Markdown: bold, italic, links to the campaign's NPCs, the rest as text. */
function inline(text: string, md: Md): string {
  let s = text
  for (let i = 0; i < 6 && /\{@/.test(s); i++) {
    s = s.replace(/\{@(\w+) ([^{}]*)\}/g, (all, tag: string, body: string) => {
      const parts = body.split('|')
      if (tag === 'b' || tag === 'bold') return `**${body}**`
      if (tag === 'i' || tag === 'italic') return `*${body}*`
      if (tag === 'creature') {
        const shown = parts[2] || parts[0]
        const page = md.links.get(parts[0].trim().toLowerCase())
        return page && shown.toLowerCase() === page.toLowerCase() ? `[[${page}]]` : shown
      }
      return plainText(all)
    })
  }
  return s.replace(/\s+/g, ' ').trim()
}

function toMarkdown(x: unknown, md: Md, depth: number, out: string[] = []): string[] {
  if (typeof x === 'string') {
    const t = inline(x, md)
    if (t) out.push(t.replace(/^([#>*+-]|\d+\.)\s/, '\\$1 '), '')
    return out
  }
  if (Array.isArray(x)) {
    for (const y of x) toMarkdown(y, md, depth, out)
    return out
  }
  if (!x || typeof x !== 'object') return out
  const o = x as Raw
  // A place with a page of its own: a link here.
  if (md.places.has(o)) {
    const title = md.links.get(String(o.name).trim().toLowerCase())
    out.push(`${'#'.repeat(Math.min(3, depth + 1))} ${inline(String(o.name), md)}`, '', `See [[${title}]]: ${firstSentence(o, 180)}`, '')
    return out
  }
  switch (o.type) {
    case 'insetReadaloud':
    case 'quote':
      for (const s of strings(o.entries)) {
        const t = inline(s, md)
        if (t) out.push(`> ${t}`, '')
      }
      if (o.by) out.push(`> — ${inline(String(o.by), md)}`, '')
      return out
    case 'list':
      for (const it of (o.items ?? []) as unknown[]) {
        if (typeof it === 'string') out.push(`- ${inline(it, md)}`)
        else if (it && typeof it === 'object') {
          const i = it as Raw
          const body = strings(i.entry ?? i.entries ?? []).map((s) => inline(s, md)).join(' ')
          out.push(`- ${i.name ? `**${inline(String(i.name), md)}** ` : ''}${body}`)
        }
      }
      out.push('')
      return out
    case 'table': {
      const cell = (c: unknown) => strings(c).map((s) => inline(s, md)).join(' ').replace(/\|/g, '\\|') || ' '
      const head = ((o.colLabels ?? []) as unknown[]).map(cell)
      const rows = ((o.rows ?? []) as unknown[]).map((r) => (Array.isArray(r) ? r : ((r as Raw)?.row ?? [])) as unknown[]).map((r) => r.map(cell))
      const n = Math.max(head.length, ...rows.map((r) => r.length), 1)
      const pad = (r: string[]) => [...r, ...Array(n - r.length).fill(' ')]
      if (o.caption) out.push(`**${inline(String(o.caption), md)}**`, '')
      out.push(`| ${pad(head.length ? head : Array(n).fill(' ')).join(' | ')} |`, `| ${Array(n).fill('---').join(' | ')} |`, ...rows.map((r) => `| ${pad(r).join(' | ')} |`), '')
      return out
    }
    case 'image':
      if (md.pictures && o.href?.type === 'internal' && o.imageType !== 'mapPlayer') {
        md.images.push({ path: String(o.href.path), title: String(o.title ?? '') })
        out.push(`![${String(o.title ?? '').replace(/[[\]]/g, '')}](bwimg:${md.images.length - 1})`, '')
      }
      return out
    case 'statblock':
    case 'statblockInline':
      out.push(`*Stat block: ${inline(String(o.name ?? o.data?.name ?? ''), md)}*`, '')
      return out
    case 'inset':
    case 'insetReadaloudRaw':
      if (o.name) out.push(`> **${inline(String(o.name), md)}**`)
      for (const s of strings(o.entries)) out.push(`> ${inline(s, md)}`)
      out.push('')
      return out
    default:
      if (o.name && Array.isArray(o.entries)) out.push(`${'#'.repeat(Math.min(3, depth + 1))} ${inline(String(o.name), md)}`, '')
      if (o.entries) toMarkdown(o.entries, md, o.name ? depth + 1 : depth, out)
      else if (o.entry) toMarkdown(o.entry, md, depth, out)
      return out
  }
}

/** A picture from 5etools, small enough for a page. */
async function pagePicture(path: string): Promise<string | null> {
  try {
    const src = await picture(path)
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image()
      i.onload = () => res(i)
      i.onerror = () => rej(new Error('unreadable'))
      i.src = src
    })
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(img.naturalWidth * k))
    c.height = Math.max(1, Math.round(img.naturalHeight * k))
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    const webp = c.toDataURL('image/webp', 0.85)
    return webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/jpeg', 0.85)
  } catch {
    return null
  }
}

/** Write Markdown (with its pictures) and blocks after it into a page. */
async function writePage(pageId: string, markdown: string, md: Md, titles: Map<string, string>, extra: unknown[] = []) {
  let text = markdown.replace(/\n{3,}/g, '\n\n')
  const wanted = [...text.matchAll(/\(bwimg:(\d+)\)/g)].map((m) => Number(m[1]))
  for (const n of wanted) {
    const src = await pagePicture(md.images[n].path)
    text = src ? text.replace(`(bwimg:${n})`, `(${src})`) : text.replace(new RegExp(`!\\[[^\\]]*\\]\\(bwimg:${n}\\)`), '')
  }
  const content = markdownToContent(text, (t) => titles.get(t.toLowerCase()) ?? null) ?? []
  await withPage(pageId, (s) => {
    s.setContent({ type: 'doc', content: [...content, ...(extra as typeof content)] })
    return s.flush()
  })
}

export interface ImportResult {
  adventurePage: string
  chapters: number
  npcs: number
  locations: number
  beats: number
  maps: number
}

/** Load the adventure into the campaign. Pages already there (by title) are kept, not made twice. */
export async function importAdventure(campaignId: string, plan: AdventurePlan, opts: ImportOptions, progress: (msg: string, done: number, total: number) => void): Promise<ImportResult> {
  const a = plan.adventure
  const camp = await dndCampaign(campaignId)
  const parts = camp.parts
  if (!parts) throw new Error('This campaign has no NPC, location and story databases.')
  const titles = titlesIn(campaignId)
  const has = (t: string) => titles.get(t.toLowerCase())
  const total = 1 + plan.chapters.length + (opts.npcs ? plan.npcs.length : 0) + (opts.locations ? plan.locations.length : 0) + (opts.maps ? plan.maps.length : 0)
  let done = 0
  const step = (msg: string) => progress(msg, ++done, total)
  const md: Md = { links: new Map(), places: new Set(), pictures: opts.pictures, images: [] }

  // 1. The pages, empty, so every [[link]] has somewhere to go.
  const bookId = has(a.name) ?? (await createPage({ parentId: campaignId, title: a.name, icon: '📖', open: false })).id
  titles.set(a.name.toLowerCase(), bookId)
  const npcRows = await queryDatabase(parts.npcs).catch(() => null)
  const locRel = npcRows?.properties.find((p) => p.type === 'relation' && p.name === 'Location')?.id
  const npcIds = new Map<string, string>()
  const made: { id: string; write: () => Promise<void> }[] = []

  // Each place's sections (a chapter's "Location Overview" and its "Camp Locations" are one place).
  const locSections = new Map<string, { raws: Raw[]; chapter: string }>()
  plan.sections.forEach((sec, i) => {
    if (!storyChapter(a, i, sec)) return
    for (const p of placesIn(sec)) {
      const k = placeKey(placeTitle(p, String(sec.name)))
      const at = locSections.get(k)
      if (at) at.raws.push(p)
      else locSections.set(k, { raws: [p], chapter: plan.chapters[i].title })
    }
  })
  const locIds = new Map<string, string>()
  if (opts.locations)
    for (const l of plan.locations) {
      const key = placeKey(l.name)
      const sec = locSections.get(key)
      if (sec)
        for (const raw of sec.raws) {
          md.places.add(raw)
          md.links.set(String(raw.name).trim().toLowerCase(), l.name)
        }
      md.links.set(l.name.toLowerCase(), l.name)
      const existing = has(l.name)
      if (existing) {
        locIds.set(key, existing)
        continue
      }
      const id = uid()
      await createRow(parts.locations, id, l.name, { kind: l.kind })
      titles.set(l.name.toLowerCase(), id)
      locIds.set(key, id)
      made.push({
        id,
        write: async () => {
          step(`Writing ${l.name}`)
          if (sec)
            await writePage(
              id,
              [`*${sec.chapter}, [[${a.name}]]*`, '', ...sec.raws.flatMap((raw) => (sec.raws.length > 1 || placeKey(String(raw.name)) !== placeKey(l.name) ? [`## ${inline(String(raw.name), md)}`, '', ...toMarkdown(raw.entries, md, 1)] : toMarkdown(raw.entries, md, 0)))].join('\n'),
              md,
              titles,
            )
          // A whole chapter: its page holds the text, this one points to it.
          else if (l.whole) await writePage(id, [`*[[${l.chapter}]] of [[${a.name}]] takes place here: ${l.areas} areas${l.maps ? `, ${l.maps} map${l.maps > 1 ? 's' : ''}` : ''}.*`, ''].join('\n'), md, titles)
        },
      })
    }
  if (opts.npcs)
    for (const n of plan.npcs) {
      const key = n.name.toLowerCase()
      md.links.set(key, n.name)
      const existing = has(n.name)
      if (existing) {
        npcIds.set(key, existing)
        continue
      }
      const id = uid()
      // Where they're first met, when that's one of the places.
      const where = [...locSections.entries()].find(([, s]) => s.raws.some((raw) => creaturesIn(raw).some((c) => c.name.toLowerCase() === key)))
      const values: Record<string, unknown> = {}
      if (where && locRel && locIds.get(where[0])) values[locRel] = [locIds.get(where[0])]
      await createRow(parts.npcs, id, n.name, values)
      titles.set(key, id)
      npcIds.set(key, id)
      made.push({
        id,
        write: async () => {
          step(`Writing ${n.name}`)
          const text = [`*From [[${a.name}]]: ${n.chapters.map((c) => `[[${c}]]`).join(', ')}.*`, '', inline(n.intro, md), '']
          // The stat block, as a card from the compendium.
          const card = { type: 'widget', attrs: { widget: 'dnd:card', settings: JSON.stringify({ cat: 'monster', name: n.name, source: n.source }) } }
          await writePage(id, text.join('\n'), md, titles, [card, { type: 'paragraph' }])
        },
      })
    }

  // Chapters: pages under the adventure's.
  const chapterIds: string[] = []
  for (const c of plan.chapters) {
    const id = has(c.title) ?? (await createPage({ parentId: bookId, title: c.title, icon: '📜', open: false })).id
    titles.set(c.title.toLowerCase(), id)
    chapterIds.push(id)
  }
  for (const m of made) await waitFor(m.id)
  for (const id of chapterIds) await waitFor(id)
  await waitFor(bookId)

  // 2. The text.
  step(`Writing ${a.name}`)
  const lv = a.level?.start ? `Levels ${a.level.start}–${a.level.end ?? a.level.start}` : ''
  await writePage(
    bookId,
    [
      `*${[a.storyline, lv, a.published ? `published ${a.published.slice(0, 4)}` : ''].filter(Boolean).join(' · ')}*`,
      '',
      `Loaded from 5etools (${a.source}). Chapters:`,
      '',
      ...plan.chapters.map((c) => `- [[${c.title}]]`),
      '',
    ].join('\n'),
    md,
    titles,
  )
  for (const [i, c] of plan.chapters.entries()) {
    step(`Writing ${c.title}`)
    await writePage(chapterIds[i], toMarkdown(plan.sections[i].entries ?? [], md, 0).join('\n'), md, titles)
  }
  for (const m of made) await m.write()

  // 3. Story beats: an arc per chapter.
  let beats = 0
  if (opts.beats) {
    const existing = await queryDatabase(parts.beats).catch(() => null)
    const arcs = new Set((existing?.rows ?? []).map((r) => String(r.values.arc ?? '')))
    for (const c of plan.chapters) {
      if (!c.beats.length || arcs.has(c.title)) continue
      for (const [n, b] of c.beats.entries()) {
        const id = uid()
        const values: Record<string, unknown> = { status: 'planned', arc: c.title, order: n + 1, notes: b.notes }
        const who = b.npcs.map((x) => npcIds.get(x.toLowerCase())).filter(Boolean)
        const where = b.locations.map((x) => locIds.get(placeKey(x))).filter(Boolean)
        if (who.length) values[parts.beatNpcs] = who
        if (where.length) values[parts.beatLocations] = where
        await createRow(parts.beats, id, b.title, values)
        beats++
      }
    }
  }

  // 4. Battle maps: each DM map, its grid lined up with the battle map's.
  let maps = 0
  // Battle maps already there (by title) aren't made twice.
  const scenes = new Set((await listScenes(campaignId).catch(() => [] as string[])).map((id) => (getState().pages[id]?.title ?? '').toLowerCase()))
  if (opts.maps)
    for (const m of plan.maps) {
      step(`Battle map: ${m.title}`)
      if (scenes.has(m.title.toLowerCase())) continue
      try {
        // The picture first: no empty battle map when it can't be read.
        const src = await picture(m.path)
        const { fitImage } = await import('../edgeless/Canvas')
        const fitted = await fitImage(await asFile(src, m.title))
        const sceneId = await createScene(campaignId, m.title)
        await waitFor(sceneId)
        const scene = await getScene(sceneId)
        const g = scene.grid
        const natural = { w: m.width ?? fitted.w, h: m.height ?? fitted.h }
        const k = m.grid?.size ? g.size / m.grid.size : 1
        const W = Math.round(natural.w * k)
        const H = Math.round(natural.h * k)
        const x = -Math.round(((m.grid?.offsetX ?? 0) * k) % g.size)
        const y = -Math.round(((m.grid?.offsetY ?? 0) * k) % g.size)
        if (m.grid?.type?.startsWith('hex')) await setScene(sceneId, { grid: { ...g, type: 'hex' } as typeof g })
        await withPage(sceneId, (s) => {
          addElement(s.doc, { type: 'image', xywh: [x, y, W, H], src: fitted.src, layer: 'terrain', text: m.title } as Parameters<typeof addElement>[1])
          return s.flush()
        })
        scenes.add(m.title.toLowerCase())
        maps++
      } catch {
        /* a map that can't be read is left out */
      }
    }

  return { adventurePage: bookId, chapters: plan.chapters.length, npcs: npcIds.size, locations: locIds.size, beats, maps }
}
