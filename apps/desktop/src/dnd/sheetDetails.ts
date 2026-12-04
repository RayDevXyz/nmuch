import { entries, find, mod, signed, type Ability, type Entry, type Raw } from './fivee'
import { plainText } from './render'
import { profBonus, SKILLS, skillBonus, spellAttack, spellDc, type Sheet } from './rules'
import { featuresAt } from './levelOptions'

/**
 * Everything a full character sheet shows, worked out from the sheet and the DM's 5etools, as
 * plain data: attacks (weapons and attack spells, with their bonuses), what the character can do
 * in a turn (from their features), spells with their details, items with weight and attunement,
 * features and traits with their text, proficiencies and languages, senses and defenses.
 * BrainWaves' sheet shows it, and it goes to the table site with the party.
 */

export interface Attack {
  name: string
  kind: 'weapon' | 'spell' | 'unarmed'
  range: string
  /** "+5", or "DC 13 Dex" for a spell with a save. */
  hit: string
  damage: string
  notes: string
}
export interface TurnAction {
  name: string
  when: 'action' | 'bonus' | 'reaction' | 'other'
  from: string
  text: string
}
export interface FeatureText {
  name: string
  from: 'class' | 'subclass' | 'race' | 'background' | 'feat'
  level?: number
  text: string
}
export interface SpellInfo {
  name: string
  source: string
  level: number
  school: string
  time: string
  range: string
  components: string
  duration: string
  concentration: boolean
  ritual: boolean
  prepared?: boolean
  /** The attack or save it asks for, and its damage. */
  hit?: string
  damage?: string
  text: string
}
export interface ItemInfo {
  name: string
  qty: number
  equipped: boolean
  attuned: boolean
  /** Needs attunement (true, or "by a wizard"). */
  attune: boolean | string
  weight: number
  kind: string
  value: string
  note: string
  text: string
}
export interface Details {
  attacks: Attack[]
  actions: TurnAction[]
  features: FeatureText[]
  spells: SpellInfo[]
  spellcasting: { ability: string; dc: number; attack: string } | null
  items: ItemInfo[]
  carry: { weight: number; capacity: number }
  attuned: number
  proficiencies: { armor: string[]; weapons: string[]; tools: string[]; languages: string[] }
  senses: { name: string; value: string }[]
  defenses: string[]
  /** The background's suggested personality traits, ideals, bonds and flaws. */
  suggestions: { traits: string[]; ideals: string[]; bonds: string[]; flaws: string[] }
}

const ABILITY_SHORT: Record<string, string> = { str: 'Str', dex: 'Dex', con: 'Con', int: 'Int', wis: 'Wis', cha: 'Cha', strength: 'Str', dexterity: 'Dex', constitution: 'Con', intelligence: 'Int', wisdom: 'Wis', charisma: 'Cha' }
const DMG: Record<string, string> = { S: 'slashing', P: 'piercing', B: 'bludgeoning', N: 'necrotic', R: 'radiant', F: 'fire', C: 'cold', L: 'lightning', T: 'thunder', O: 'force', I: 'poison', Y: 'psychic', A: 'acid' }
const PROPERTY: Record<string, string> = { F: 'Finesse', L: 'Light', H: 'Heavy', R: 'Reach', T: 'Thrown', V: 'Versatile', '2H': 'Two-handed', A: 'Ammunition', LD: 'Loading', S: 'Special', RLD: 'Reload', BF: 'Burst fire' }
const SCHOOL: Record<string, string> = { A: 'Abjuration', C: 'Conjuration', D: 'Divination', E: 'Enchantment', V: 'Evocation', I: 'Illusion', N: 'Necromancy', T: 'Transmutation' }
const ITEM_KIND: Record<string, string> = { M: 'Melee weapon', R: 'Ranged weapon', A: 'Ammunition', LA: 'Light armor', MA: 'Medium armor', HA: 'Heavy armor', S: 'Shield', G: 'Gear', AT: "Artisan's tools", T: 'Tools', INS: 'Instrument', GS: 'Gaming set', P: 'Potion', SC: 'Scroll', WD: 'Wand', RD: 'Rod', RG: 'Ring', SCF: 'Spellcasting focus', $: 'Treasure', MNT: 'Mount', VEH: 'Vehicle', FD: 'Food and drink', TG: 'Trade good' }

const code = (v: unknown) => String(v ?? '').split('|')[0]

/** 5etools entries as text: paragraphs (blank line between), lists as bullets, named parts in bold-ish "Name." */
export function entriesText(x: unknown, out: string[] = [], depth = 0): string[] {
  if (typeof x === 'string') out.push(plainText(x))
  else if (Array.isArray(x)) x.forEach((y) => entriesText(y, out, depth))
  else if (x && typeof x === 'object') {
    const o = x as Raw
    if (o.type === 'list')
      for (const it of (o.items ?? []) as unknown[]) {
        if (typeof it === 'string') out.push(`• ${plainText(it)}`)
        else if (it && typeof it === 'object') {
          const i = it as Raw
          out.push(`• ${i.name ? `${i.name}. ` : ''}${entriesText(i.entries ?? i.entry ?? [], [], depth + 1).join(' ')}`)
        }
      }
    else if (o.type === 'table') {
      if (o.caption) out.push(String(o.caption))
      for (const r of (o.rows ?? []) as unknown[][]) out.push(`  ${(Array.isArray(r) ? r : []).map((c) => entriesText(c, [], depth + 1).join(' ')).join(' — ')}`)
    } else if (o.name && (o.entries || o.entry)) {
      const inner = entriesText(o.entries ?? o.entry, [], depth + 1)
      out.push(`${o.name}. ${inner.shift() ?? ''}`.trim(), ...inner)
    } else if (o.entries || o.entry) entriesText(o.entries ?? o.entry, out, depth + 1)
  }
  return out
}
const text = (x: unknown, max = 6000) => {
  const t = entriesText(x).filter(Boolean).join('\n\n')
  return t.length > max ? `${t.slice(0, max).replace(/\s+\S*$/, '')}…` : t
}

/** Proficiency lists as 5etools writes them ([{ "common": true, "anyStandard": 1 }], "light", "{@item shield|phb|shields}"). */
function profList(list: unknown): string[] {
  const out: string[] = []
  for (const v of (Array.isArray(list) ? list : []) as unknown[]) {
    if (typeof v === 'string') out.push(plainText(v))
    else if (v && typeof v === 'object')
      for (const [k, on] of Object.entries(v as Raw)) {
        if (!on) continue
        if (k === 'anyStandard' || k === 'any') out.push(`${on === true ? 1 : on} of your choice`)
        else if (k === 'choose') out.push(`choose ${(on as Raw).count ?? 1}: ${((on as Raw).from ?? []).map((x: string) => code(x)).join(', ')}`)
        else if (k !== 'other') out.push(code(k))
      }
  }
  return out.map((s) => s.charAt(0).toUpperCase() + s.slice(1))
}

const uniq = (l: string[]) => [...new Set(l.filter(Boolean))]

function weaponAttack(s: Sheet, it: Raw, profWeapons: string[]): Attack | null {
  if (!it.dmg1 && !(it.type && ['M', 'R'].includes(code(it.type)))) return null
  const props: string[] = ((it.property ?? []) as unknown[]).map((p) => code(typeof p === 'object' ? (p as Raw).uid ?? (p as Raw).name : p))
  const ranged = code(it.type) === 'R'
  const finesse = props.includes('F')
  const str = mod(s.abilities.str)
  const dex = mod(s.abilities.dex)
  const m = ranged ? dex : finesse ? Math.max(str, dex) : str
  const cat = String(it.weaponCategory ?? '').toLowerCase()
  const name = String(it.name).toLowerCase()
  const proficient = profWeapons.some((w) => {
    const x = w.toLowerCase()
    return (cat && (x.includes(`${cat} weapon`) || x === cat)) || x.includes(name) || x.replace(/s$/, '') === name
  })
  const hit = m + (proficient ? profBonus(s.level) : 0)
  const dmg = (d: unknown) => (d ? `${code(d)}${m ? signed(m) : ''}` : '')
  const type = DMG[code(it.dmgType)] ?? ''
  const range = it.range ? `${it.range} ft.` : props.includes('R') ? '10 ft.' : '5 ft.'
  const notes = props.map((p) => PROPERTY[p] ?? p).join(', ')
  return {
    name: String(it.name),
    kind: 'weapon',
    range,
    hit: signed(hit),
    damage: [dmg(it.dmg1), type].filter(Boolean).join(' ') + (it.dmg2 ? ` (${dmg(it.dmg2)} two-handed)` : ''),
    notes: [notes, proficient ? '' : 'not proficient'].filter(Boolean).join(' · '),
  }
}

/** A cantrip's damage dice at the character's level. */
function scaled(sp: Raw, level: number): string {
  const sc = Array.isArray(sp.scalingLevelDice) ? sp.scalingLevelDice[0] : sp.scalingLevelDice
  if (sc?.scaling) {
    let at = ''
    for (const [l, d] of Object.entries(sc.scaling as Record<string, string>)) if (Number(l) <= level) at = d
    if (at) return at
  }
  const m = /\{@damage ([^}|]+)/.exec(JSON.stringify(sp.entries ?? []))
  return m ? m[1] : ''
}

function timeText(t: unknown): string {
  const x = Array.isArray(t) ? (t[0] as Raw) : null
  if (!x) return ''
  const unit = String(x.unit ?? '').replace('bonus', 'bonus action')
  // A reaction's trigger ("which you take when…") is in the spell's text.
  return `${x.number ?? 1} ${unit}${(x.number ?? 1) > 1 ? 's' : ''}`
}
function rangeText(r: Raw | undefined): string {
  if (!r) return ''
  const d = r.distance ?? {}
  if (r.type === 'special') return 'Special'
  if (d.type === 'self') return r.type && r.type !== 'point' ? `Self (${d.amount ?? ''}-${d.type === 'feet' ? 'ft.' : ''} ${r.type})`.replace(/\(-/, '(') : 'Self'
  if (d.type === 'touch') return 'Touch'
  if (d.type === 'sight') return 'Sight'
  if (d.type === 'unlimited') return 'Unlimited'
  return d.amount ? `${d.amount} ${d.type === 'feet' ? 'ft.' : d.type}${r.type && r.type !== 'point' ? ` (${r.type})` : ''}` : String(r.type ?? '')
}
function durationText(d: unknown): { text: string; concentration: boolean } {
  const x = Array.isArray(d) ? (d[0] as Raw) : null
  if (!x) return { text: '', concentration: false }
  if (x.type === 'instant') return { text: 'Instantaneous', concentration: false }
  if (x.type === 'permanent') return { text: 'Until dispelled', concentration: false }
  if (x.type === 'special') return { text: 'Special', concentration: false }
  const t = x.duration ? `${x.duration.amount} ${x.duration.type}${x.duration.amount > 1 ? 's' : ''}` : ''
  return { text: x.concentration ? `Concentration, up to ${t}` : t, concentration: !!x.concentration }
}

/** "Action", "Bonus action" or "Reaction", read from a feature's text. */
function whenOf(t: string): TurnAction['when'] | null {
  const s = t.toLowerCase()
  if (/\bas a bonus action\b|\bbonus action to\b|\buse a bonus action\b|\bon your turn,? you can use a bonus action\b/.test(s)) return 'bonus'
  if (/\bas a reaction\b|\buse your reaction\b|\byour reaction to\b/.test(s)) return 'reaction'
  if (/\bas an action\b|\buse your action\b|\bspend your action\b|\btake the [a-z]+ action\b|\byou can use an action\b/.test(s)) return 'action'
  if (/\bonce per turn\b|\bwhen you hit\b|\bon your turn\b/.test(s)) return 'other'
  return null
}

let itemIndex: Promise<Map<string, Entry>> | null = null
let spellIndex: Promise<Map<string, Entry>> | null = null
const index = (cat: 'item' | 'spell') =>
  entries(cat)
    .catch(() => [] as Entry[])
    .then((l) => {
      const m = new Map<string, Entry>()
      for (const e of l) {
        m.set(`${e.name.toLowerCase()}|${e.source.toLowerCase()}`, e)
        if (!m.has(e.name.toLowerCase())) m.set(e.name.toLowerCase(), e)
      }
      return m
    })
const lookup = (m: Map<string, Entry>, name: string, source?: string) => m.get(`${name.toLowerCase()}|${(source ?? '').toLowerCase()}`) ?? m.get(name.toLowerCase()) ?? null

/** Look again (after the DM's 5etools books change). */
export function forgetDetails() {
  itemIndex = null
  spellIndex = null
}

export async function sheetDetails(s: Sheet): Promise<Details> {
  itemIndex ??= index('item')
  spellIndex ??= index('spell')
  const get = (cat: 'class' | 'race' | 'background', name?: string, source?: string) => (name ? find({ cat, name, source }).then((e) => e?.raw ?? null, () => null) : Promise.resolve(null))
  const [cls, race, bg, items, spells] = await Promise.all([get('class', s.class, s.classSource), get('race', s.race, s.raceSource), get('background', s.background, s.backgroundSource), itemIndex, spellIndex])

  // ---- proficiencies and languages
  const sp = cls?.startingProficiencies ?? {}
  const extra = s.proficiencies ?? {}
  const proficiencies = {
    armor: uniq([...profList(sp.armor), ...profList(race?.armorProficiencies), ...(extra.armor ?? [])].map((x) => x.replace(/^Light$/, 'Light armor').replace(/^Medium$/, 'Medium armor').replace(/^Heavy$/, 'Heavy armor').replace(/^Shield$/, 'Shields'))),
    weapons: uniq([...profList(sp.weapons), ...profList(race?.weaponProficiencies), ...(extra.weapons ?? [])].map((x) => x.replace(/^Simple$/, 'Simple weapons').replace(/^Martial$/, 'Martial weapons'))),
    tools: uniq([...profList(sp.tools), ...profList(race?.toolProficiencies), ...profList(bg?.toolProficiencies), ...(extra.tools ?? [])]),
    languages: uniq([...profList(race?.languageProficiencies), ...profList(bg?.languageProficiencies), ...(extra.languages ?? [])]),
  }

  // ---- features and traits, with their text
  const features: FeatureText[] = []
  if (cls) {
    for (let l = 1; l <= s.level; l++)
      for (const f of featuresAt(cls, s.subclass, l)) if (!/^ability score improvement$/i.test(f.name)) features.push({ name: f.name, from: f.sub ? 'subclass' : 'class', level: l, text: '' })
    // featuresAt gives short text: the whole of each feature from the class itself.
    const all = [...((cls.features ?? []) as Raw[]), ...((cls.subclassFeatures ?? []) as Raw[])]
    for (const f of features) {
      const raw = all.find((x) => x.name === f.name && x.level === f.level)
      f.text = raw ? text(raw.entries) : ''
    }
  }
  for (const t of ((race?.entries ?? []) as Raw[]).filter((e) => e && typeof e === 'object' && e.name)) features.push({ name: String(t.name), from: 'race', text: text(t.entries) })
  for (const t of ((bg?.entries ?? []) as Raw[]).filter((e) => e && typeof e === 'object' && e.name && !/suggested characteristics/i.test(String(e.name))))
    if (/^feature/i.test(String(t.name)) || !t.type || t.type === 'entries') features.push({ name: String(t.name).replace(/^Feature:\s*/i, ''), from: 'background', text: text(t.entries) })
  for (const f of s.feats ?? []) {
    const e = await find({ cat: 'feat', name: f.name, source: f.source }).catch(() => null)
    features.push({ name: f.name, from: 'feat', text: e ? text(e.raw.entries) : '' })
  }

  // ---- what they can do in a turn, from their features
  const actions: TurnAction[] = []
  for (const f of features) {
    const when = whenOf(f.text)
    if (!when || f.from === 'background') continue
    const sentence = f.text.split(/(?<=[.!?])\s+/).find((x) => whenOf(x)) ?? f.text
    actions.push({ name: f.name, when, from: f.from === 'feat' ? 'Feat' : f.from === 'race' ? s.race ?? 'Race' : f.from === 'subclass' ? s.subclass ?? 'Subclass' : s.class ?? 'Class', text: sentence.slice(0, 300) })
  }

  // ---- items: weight, attunement, attacks
  const profWeapons = proficiencies.weapons
  const itemInfos: ItemInfo[] = []
  const attacks: Attack[] = []
  for (const it of s.inventory) {
    const raw = lookup(items, it.name, it.source)?.raw ?? null
    const kind = raw ? (ITEM_KIND[code(raw.type)] ?? (raw.wondrous ? 'Wondrous item' : raw.rarity && raw.rarity !== 'none' ? `${raw.rarity} item` : 'Gear')) : ''
    const value = raw?.value ? (raw.value >= 100 ? `${raw.value / 100} gp` : raw.value >= 10 ? `${raw.value / 10} sp` : `${raw.value} cp`) : ''
    itemInfos.push({
      name: it.name,
      qty: it.qty,
      equipped: !!it.equipped,
      attuned: !!it.attuned,
      attune: raw?.reqAttune ? (typeof raw.reqAttune === 'string' ? plainText(raw.reqAttune) : true) : false,
      weight: Number(raw?.weight ?? 0),
      kind: [kind, raw?.ac ? `AC ${raw.ac}` : '', raw?.rarity && raw.rarity !== 'none' ? raw.rarity : ''].filter(Boolean).join(' · '),
      value,
      note: it.note ?? '',
      text: raw ? text(raw.entries ?? [], 1500) : '',
    })
    const atk = raw && (it.equipped || !s.inventory.some((x) => x.equipped)) ? weaponAttack(s, raw, profWeapons) : null
    if (atk) attacks.push(atk)
  }
  const str = mod(s.abilities.str)
  attacks.push({ name: 'Unarmed strike', kind: 'unarmed', range: '5 ft.', hit: signed(str + profBonus(s.level)), damage: `${Math.max(0, 1 + str)} bludgeoning`, notes: '' })

  // ---- spells with their details; attack spells among the attacks
  const dc = spellDc(s)
  const atkBonus = spellAttack(s)
  const spellInfos: SpellInfo[] = []
  for (const x of s.spells) {
    const raw = lookup(spells, x.name, x.source)?.raw ?? null
    if (!raw) {
      spellInfos.push({ name: x.name, source: x.source, level: 0, school: '', time: '', range: '', components: '', duration: '', concentration: false, ritual: false, prepared: x.prepared, text: '' })
      continue
    }
    const c = raw.components ?? {}
    const dur = durationText(raw.duration)
    const save = (raw.savingThrow ?? [])[0]
    const hit = raw.spellAttack?.length && atkBonus != null ? signed(atkBonus) : save && dc != null ? `DC ${dc} ${ABILITY_SHORT[save] ?? save}` : undefined
    const dmgType = (raw.damageInflict ?? [])[0]
    const dice = scaled(raw, s.level)
    const damage = dice || dmgType ? [dice, dmgType].filter(Boolean).join(' ') : undefined
    const info: SpellInfo = {
      name: String(raw.name),
      source: String(raw.source),
      level: Number(raw.level) || 0,
      school: SCHOOL[raw.school] ?? String(raw.school ?? ''),
      time: timeText(raw.time),
      range: rangeText(raw.range),
      components: [c.v ? 'V' : '', c.s ? 'S' : '', c.m ? `M (${typeof c.m === 'string' ? c.m : c.m.text ?? ''})` : ''].filter(Boolean).join(', '),
      duration: dur.text,
      concentration: dur.concentration,
      ritual: !!raw.meta?.ritual,
      prepared: x.prepared,
      hit,
      damage,
      text: text(raw.entries, 3000) + (raw.entriesHigherLevel ? `\n\n${text(raw.entriesHigherLevel, 800)}` : ''),
    }
    spellInfos.push(info)
    if (hit && damage && (info.level === 0 || x.prepared !== false)) attacks.push({ name: info.name, kind: 'spell', range: info.range, hit, damage, notes: info.level ? `${info.level}${['st', 'nd', 'rd'][info.level - 1] ?? 'th'} level` : 'Cantrip' })
  }
  spellInfos.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))

  // ---- senses and defenses
  const passive = (skill: string) => {
    const sk = SKILLS.find((x) => x[0] === skill)!
    return 10 + skillBonus(s, sk[0], sk[2] as Ability)
  }
  const senses = [
    { name: 'Passive Perception', value: String(passive('perception')) },
    { name: 'Passive Investigation', value: String(passive('investigation')) },
    { name: 'Passive Insight', value: String(passive('insight')) },
    ...(race?.darkvision ? [{ name: 'Darkvision', value: `${race.darkvision} ft.` }] : []),
  ]
  const defenses = uniq([...((race?.resist ?? []) as unknown[]).map((r) => (typeof r === 'string' ? `Resistant to ${r}` : '')), ...((race?.immune ?? []) as unknown[]).map((r) => (typeof r === 'string' ? `Immune to ${r}` : '')), ...(s.defenses ?? [])])

  // ---- the background's suggestions for who they are
  const suggestions = { traits: [] as string[], ideals: [] as string[], bonds: [] as string[], flaws: [] as string[] }
  const walk = (x: unknown) => {
    if (Array.isArray(x)) return x.forEach(walk)
    if (!x || typeof x !== 'object') return
    const o = x as Raw
    if (o.type === 'table' && Array.isArray(o.colLabels)) {
      const label = String(o.colLabels[1] ?? o.colLabels[0] ?? '').toLowerCase()
      const key = /trait/.test(label) ? 'traits' : /ideal/.test(label) ? 'ideals' : /bond/.test(label) ? 'bonds' : /flaw/.test(label) ? 'flaws' : null
      if (key) for (const r of (o.rows ?? []) as unknown[][]) suggestions[key].push(entriesText(r[r.length - 1]).join(' '))
    }
    for (const v of Object.values(o)) if (v && typeof v === 'object') walk(v)
  }
  walk(bg?.entries)

  const weight = itemInfos.reduce((n, i) => n + i.weight * (i.qty || 1), 0)
  const coins = Object.values(s.currency ?? {}).reduce((n, c) => n + (Number(c) || 0), 0)
  return {
    attacks,
    actions,
    features,
    spells: spellInfos,
    spellcasting: s.casting && dc != null && atkBonus != null ? { ability: ABILITY_SHORT[s.casting.ability] ?? s.casting.ability, dc, attack: signed(atkBonus) } : null,
    items: itemInfos,
    carry: { weight: Math.round((weight + coins / 50) * 10) / 10, capacity: s.abilities.str * 15 },
    attuned: s.inventory.filter((i) => i.attuned).length,
    proficiencies,
    senses,
    defenses,
    suggestions,
  }
}

/** The standard actions everyone has, in a turn. */
export const STANDARD_ACTIONS: [string, string][] = [
  ['Attack', 'Make one weapon attack (more with Extra Attack).'],
  ['Cast a Spell', 'Cast a spell with a casting time of 1 action.'],
  ['Dash', 'Gain extra movement equal to your speed this turn.'],
  ['Disengage', 'Your movement doesn’t provoke opportunity attacks this turn.'],
  ['Dodge', 'Attacks against you have disadvantage; you make Dex saves with advantage.'],
  ['Help', 'Give an ally advantage on their next ability check or attack.'],
  ['Hide', 'Make a Dexterity (Stealth) check to hide.'],
  ['Ready', 'Choose a trigger and a reaction to take when it happens.'],
  ['Search', 'Make a Wisdom (Perception) or Intelligence (Investigation) check.'],
  ['Use an Object', 'Interact with a second object, or use one that takes an action.'],
  ['Opportunity Attack (reaction)', 'When a creature you can see leaves your reach, make one melee attack against it.'],
]
