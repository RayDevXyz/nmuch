import { ABILITIES, ABILITY_NAME, mod, signed, type Ability, type Entry, type Raw } from './fivee'
import type { LevelOptions } from './levelOptions'
import { plainText } from './render'
import { emptySheet, SKILLS, type LevelStep, type Sheet } from './rules'

/**
 * Making a character in six steps (identity, background, class, species, ability scores, a
 * review): the choices each step asks for, worked out from the DM's 5etools, and the level-1
 * sheet they make. Plain data and functions, so the wizard is only the screens.
 *
 * A choice is a `Prompt` (a pop-up: "Choose 3 skills"); what was picked is kept in `Answers` by
 * the prompt's key. Keys carry what they belong to (`bg:Criminal|XPHB:asi`), so changing the
 * background leaves no stale answers behind.
 */

export type Era = '2024' | '2014'
export const eraOf = (raw: Raw): Era => (raw.edition === 'one' ? '2024' : '2014')
export const keyOf = (e: { name: string; source: string }) => `${e.name}|${e.source}`

export interface Opt {
  id: string
  label: string
  /** Under the label: "From background", "XPHB". */
  note?: string
  /** Equipment bundles: what's in it, a line each. */
  lines?: string[]
  /** Already had from elsewhere: shown ticked, can't be picked. */
  fixed?: boolean
  /** Text for the ⓘ button. */
  info?: string
  /** Something the option is (a spell's level: 0 = cantrip). */
  level?: number
}

export interface Prompt {
  key: string
  title: string
  hint?: string
  /** How many to pick. */
  count: number
  options: Opt[]
  /** Ability score increases: pick an amount for each ability, as one of `weights` (+2/+1 or +1/+1/+1). */
  asi?: { weights: number[][] }
  /** Many options: show a search box and edition filter. */
  searchable?: boolean
  /** Where the pop-up belongs: the step that asks for it. */
  step: Step
  /** The equipment groups of one choice show as "Selection group n". */
  group?: string
}

export type Step = 'identity' | 'background' | 'class' | 'species' | 'attributes' | 'review'
export const STEPS: { id: Step; title: string }[] = [
  { id: 'identity', title: 'Basic identity' },
  { id: 'background', title: 'Background' },
  { id: 'class', title: 'Class' },
  { id: 'species', title: 'Species' },
  { id: 'attributes', title: 'Attributes' },
  { id: 'review', title: 'Review' },
]

export type Answers = Record<string, string[]>

/** What 5etools has, loaded once when the wizard opens. */
export interface Library {
  races: Entry[]
  items: Entry[]
  feats: Entry[]
  spells: Entry[]
  /** Spells on a class's list (the 2014 and 2024 books put it in different places). */
  onList: (spell: Entry, className: string) => boolean
}

export type Method = 'standard' | 'pointbuy' | 'roll' | 'custom'

export interface Selection {
  name: string
  player: string
  alignment: string
  background: Entry | null
  cls: Entry | null
  race: Entry | null
  method: Method
  base: Record<Ability, number>
  /** 4d6 drop lowest, six times: the scores to place. */
  rolled: number[] | null
  answers: Answers
  /** What the class asks for at 1st level (its options, spells, subclass), once worked out. */
  level1: LevelOptions | null
}

/** A selection as it travels (from the table site to the DM): entries by name and source. */
export interface SentSelection {
  name: string
  alignment: string
  background: { name: string; source: string } | null
  cls: { name: string; source: string } | null
  race: { name: string; source: string } | null
  method: Method
  base: Record<Ability, number>
  rolled: number[] | null
  answers: Answers
}

const refOf = (e: Entry | null) => (e ? { name: e.name, source: e.source } : null)
export const toSent = (sel: Selection): SentSelection => ({
  name: sel.name,
  alignment: sel.alignment,
  background: refOf(sel.background),
  cls: refOf(sel.cls),
  race: refOf(sel.race),
  method: sel.method,
  base: sel.base,
  rolled: sel.rolled,
  answers: sel.answers,
})

/** A sent selection with its entries found again (null where the list doesn't have one). */
export function fromSent(s: SentSelection, lists: { backgrounds: Entry[]; classes: Entry[]; races: Entry[] }, level1: LevelOptions | null = null, player = ''): Selection {
  const get = (l: Entry[], r: { name: string; source: string } | null) => (r ? (l.find((e) => e.name === r.name && e.source === r.source) ?? null) : null)
  const base = Object.fromEntries(ABILITIES.map((a) => [a, Math.max(1, Math.min(30, Number(s.base?.[a]) || 10))])) as Record<Ability, number>
  const answers: Answers = {}
  for (const [k, v] of Object.entries(s.answers ?? {})) if (Array.isArray(v)) answers[String(k).slice(0, 200)] = v.slice(0, 40).map((x) => String(x).slice(0, 4000))
  return {
    name: String(s.name ?? ''),
    player,
    alignment: String(s.alignment ?? ''),
    background: get(lists.backgrounds, s.background),
    cls: get(lists.classes, s.cls),
    race: get(lists.races, s.race),
    method: (['standard', 'pointbuy', 'roll', 'custom'] as Method[]).includes(s.method) ? s.method : 'custom',
    base,
    rolled: Array.isArray(s.rolled) ? s.rolled.slice(0, 6).map(Number) : null,
    answers,
    level1,
  }
}

/** A "level 0" character of a class: what its 1st level asks for comes from the level-up rules. */
export function level0Sheet(e: Entry): Sheet {
  return { ...emptySheet(), level: 0, class: e.name, classSource: e.source, ...(e.raw.spellcastingAbility ? { casting: { ability: e.raw.spellcastingAbility as Ability, progression: e.raw.casterProgression ?? 'full' } } : {}) }
}

// ---------------------------------------------------------------- small helpers

const title = (s: string) => s.replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(Of|The|And|In|With)\b/g, (m) => m.toLowerCase()).replace(/^./, (m) => m.toUpperCase())
const ref = (s: string) => {
  const [name, source] = String(s).split('#')[0].split('|')
  return { name: name.trim(), source: (source ?? '').toUpperCase() }
}
const NUMBER = ['zero', 'one', 'two', 'three', 'four', 'five', 'six']
const words = (n: number) => NUMBER[n] ?? String(n)
export const coins = (cp: number) => {
  const gp = Math.floor(cp / 100)
  const sp = Math.floor((cp % 100) / 10)
  const c = cp % 10
  return [gp ? `${gp} GP` : '', sp ? `${sp} SP` : '', c ? `${c} CP` : ''].filter(Boolean).join(' ') || '0 GP'
}
const skillLabel = (k: string) => SKILLS.find(([x]) => x === k)?.[1] ?? title(k)
const short = (raw: Raw | undefined, max = 400) => {
  const out: string[] = []
  const walk = (v: unknown, d: number) => {
    if (out.join(' ').length > max || d > 4) return
    if (typeof v === 'string') out.push(plainText(v))
    else if (Array.isArray(v)) v.forEach((x) => walk(x, d + 1))
    else if (v && typeof v === 'object') {
      const o = v as Raw
      if (o.type === 'table') return
      if (typeof o.name === 'string' && d > 1) out.push(`${o.name}.`)
      walk(o.entries ?? o.items, d + 1)
    }
  }
  walk(raw?.entries, 0)
  const t = out.join(' ').replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max).replace(/\s+\S*$/, '')}…` : t
}

/** The entry of a 5etools reference ("dagger|xphb"), the edition's own first. */
function findEntry(list: Entry[], r: { name: string; source: string }): Entry | null {
  const n = r.name.toLowerCase()
  const same = list.filter((e) => e.name.toLowerCase() === n)
  return same.find((e) => e.source.toUpperCase() === r.source) ?? same.find((e) => e.source === 'XPHB') ?? same.find((e) => e.source === 'PHB') ?? same[0] ?? null
}

// ---------------------------------------------------------------- the six steps' summary lines

/** A few facts about a background, a class or a species for its card in the list. */
export function facts(kind: 'background' | 'class' | 'race', raw: Raw): [string, string][] {
  const out: [string, string][] = []
  const list = (v: unknown) => profText(v)
  if (kind === 'background') {
    const asi = (raw.ability ?? []).find((a: Raw) => a?.choose?.weighted)?.choose.weighted
    if (asi) out.push(['Ability', `+2 ${asi.from.map(abShort).join(', ')} | +1 ${asi.from.map(abShort).join(', ')}`])
    const sk = list(raw.skillProficiencies)
    if (sk) out.push(['Skills', sk])
    const tools = list(raw.toolProficiencies)
    if (tools) out.push(['Proficiencies', tools])
    const lang = list(raw.languageProficiencies)
    if (lang) out.push(['Languages', lang])
    const feats = (raw.feats ?? []).flatMap((f: Raw) => Object.keys(f).filter((k) => f[k] === true).map((k) => title(ref(k).name.split(';')[0])))
    if (feats.length) out.push(['Feats', feats.join(', ')])
  } else if (kind === 'class') {
    if (raw.hd) out.push(['Hit Die', `d${raw.hd.faces}`])
    const primary = (raw.primaryAbility ?? []).flatMap((o: Raw) => Object.keys(o).map((k) => ABILITY_NAME[k as Ability] ?? k))
    if (primary.length) out.push(['Primary ability', primary.join(' or ')])
    if (raw.proficiency) out.push(['Saves', (raw.proficiency as string[]).map(abShort).join(', ')])
    const sp = raw.startingProficiencies ?? {}
    if (sp.armor?.length) out.push(['Armor', (sp.armor as unknown[]).map((x) => (typeof x === 'string' ? plainText(x) : '')).join(', ')])
    if (sp.weapons?.length) out.push(['Weapons', (sp.weapons as unknown[]).map((x) => (typeof x === 'string' ? plainText(x) : '')).join(', ')])
  } else {
    const fixed = Object.entries(fixedRaceBonus(raw)).map(([a, n]) => `${signed(n)} ${abShort(a)}`)
    if (fixed.length || (raw.ability ?? []).some((a: Raw) => a?.choose)) out.push(['Ability', [...fixed, (raw.ability ?? []).some((a: Raw) => a?.choose) ? 'and a choice' : ''].filter(Boolean).join(', ')])
    const sizes = (Array.isArray(raw.size) ? raw.size : [raw.size]).filter(Boolean).map((s: string) => SIZE_NAME[s] ?? s)
    if (sizes.length) out.push(['Size', sizes.join(' or ')])
    const speed = typeof raw.speed === 'number' ? raw.speed : raw.speed?.walk
    if (speed) out.push(['Speed', `${speed} ft.`])
    if (raw.darkvision) out.push(['Senses', `Darkvision ${raw.darkvision} ft.`])
    const res = (raw.resist ?? []).filter((r: unknown) => typeof r === 'string')
    if (res.length) out.push(['Resistances', res.map(title).join(', ')])
    const lang = list(raw.languageProficiencies)
    if (lang) out.push(['Languages', lang])
  }
  return out
}

const SIZE_NAME: Record<string, string> = { T: 'Tiny', S: 'Small', M: 'Medium', L: 'Large', H: 'Huge', G: 'Gargantuan', V: 'Varies' }
const abShort = (a: string) => title(a.slice(0, 3))

function profText(v: unknown): string {
  const out: string[] = []
  for (const block of (Array.isArray(v) ? v : []) as Raw[]) {
    if (typeof block === 'string') {
      out.push(plainText(block))
      continue
    }
    for (const [k, on] of Object.entries(block ?? {})) {
      if (!on) continue
      if (k === 'any' || k === 'anyStandard') out.push(`${title(words(on === true ? 1 : Number(on)))} of your choice`)
      else if (k === 'anyGamingSet') out.push('Choose one kind of Gaming Set')
      else if (k === 'anyArtisansTool') out.push(`Choose ${words(Number(on) || 1)} kind of Artisan's Tools`)
      else if (k === 'anyMusicalInstrument') out.push(`Choose ${words(Number(on) || 1)} Musical Instrument${Number(on) > 1 ? 's' : ''}`)
      else if (k === 'choose') out.push(`Choose ${words((on as Raw).count ?? 1)}: ${((on as Raw).from ?? []).map((x: string) => title(ref(x).name)).join(', ')}`)
      else if (k !== 'other') out.push(title(ref(k).name))
    }
  }
  return out.join(', ')
}

function fixedRaceBonus(raw: Raw): Partial<Record<Ability, number>> {
  const out: Partial<Record<Ability, number>> = {}
  for (const a of raw.ability ?? []) for (const ab of ABILITIES) if (typeof a?.[ab] === 'number') out[ab] = (out[ab] ?? 0) + a[ab]
  return out
}

// ---------------------------------------------------------------- choices of each kind

const ab = (a: Ability): Opt => ({ id: a, label: ABILITY_NAME[a] })

/** Skills already had from elsewhere: shown ticked in a skill choice. */
function skillPrompt(key: string, step: Step, count: number, from: string[], had: Map<string, string>): Prompt {
  return {
    key,
    step,
    title: `Choose ${count} skill${count > 1 ? 's' : ''}`,
    count,
    options: from.map((k) => (had.has(k) ? { id: k, label: skillLabel(k), note: `From ${had.get(k)}.`, fixed: true } : { id: k, label: skillLabel(k) })),
  }
}

function skillChoices(raw: Raw | null, key: string, step: Step, had: Map<string, string>): Prompt[] {
  const out: Prompt[] = []
  ;((raw?.skillProficiencies ?? []) as Raw[]).forEach((block, i) => {
    if (block?.choose) out.push(skillPrompt(`${key}:skills${i}`, step, block.choose.count ?? 1, block.choose.from ?? SKILLS.map((s) => s[0]), had))
    else if (block?.any) out.push(skillPrompt(`${key}:skills${i}`, step, Number(block.any), SKILLS.map((s) => s[0]), had))
  })
  return out
}

function fixedSkills(raw: Raw | null): string[] {
  const out: string[] = []
  for (const block of (raw?.skillProficiencies ?? []) as Raw[]) for (const [k, v] of Object.entries(block ?? {})) if (v === true) out.push(k)
  return out
}

function featPrompts(raw: Raw | null, key: string, step: Step, lib: Library): Prompt[] {
  const out: Prompt[] = []
  ;((raw?.feats ?? []) as Raw[]).forEach((block, i) => {
    const cat = block?.anyFromCategory
    const n = cat ? cat.count ?? 1 : block?.any ? Number(block.any) : 0
    if (!n) return
    const cats: string[] = cat ? (Array.isArray(cat.category) ? cat.category : [cat.category]) : []
    const options = lib.feats
      .filter((f) => !cats.length || cats.includes(String(f.raw.category ?? '')))
      .filter((f) => !f.raw.prerequisite || cats.length)
      .map((f) => ({ id: keyOf(f), label: f.name, note: f.source, info: short(f.raw, 600) }))
    out.push({ key: `${key}:feat${i}`, step, title: cats.includes('O') ? 'Choose your origin feat' : `Choose ${n === 1 ? 'a feat' : `${n} feats`}`, count: n, options, searchable: options.length > 12 })
  })
  return out
}

function fixedFeats(raw: Raw | null, lib: Library): { name: string; source: string }[] {
  const out: { name: string; source: string }[] = []
  for (const block of (raw?.feats ?? []) as Raw[])
    for (const [k, v] of Object.entries(block ?? {})) {
      if (v !== true) continue
      const r = ref(k)
      const e = findEntry(lib.feats, { name: r.name.split(';')[0].trim(), source: r.source })
      out.push(e ? { name: e.name, source: e.source } : { name: title(r.name.split(';')[0]), source: r.source })
    }
  return out
}

// ---------------------------------------------------------------- equipment

type Gear = string | Raw

/** What an item of equipment says, for a bundle's lines. */
function gearLine(g: Gear, lib: Library): string {
  if (typeof g === 'string') return itemName(ref(g), lib)
  const q = g.quantity && g.quantity > 1 ? `${g.quantity} x ` : ''
  if (g.item) {
    const name = g.displayName ? title(String(g.displayName)) : itemName(ref(g.item), lib)
    return `${q}${name}${g.containsValue ? ` (with ${coins(g.containsValue)})` : ''}`
  }
  if (g.special) return `${q}${title(String(g.special))}`
  if (g.value != null) return coins(Number(g.value))
  if (g.equipmentType) return `${q}${EQUIPMENT_TYPE[g.equipmentType]?.label ?? title(String(g.equipmentType))}`
  return ''
}
const itemName = (r: { name: string; source: string }, lib: Library) => findEntry(lib.items, r)?.name ?? title(r.name)

const EQUIPMENT_TYPE: Record<string, { label: string; title: string; test: (raw: Raw) => boolean }> = {
  instrumentMusical: { label: 'Musical Instrument', title: 'Choose your Musical Instrument', test: (r) => code(r.type) === 'INS' },
  setGaming: { label: 'Gaming Set', title: 'Choose your Gaming Set', test: (r) => code(r.type) === 'GS' },
  toolArtisan: { label: "Artisan's Tools", title: "Choose your Artisan's Tools", test: (r) => code(r.type) === 'AT' },
  weaponSimple: { label: 'Simple weapon', title: 'Choose a simple weapon', test: (r) => r.weaponCategory === 'simple' },
  weaponSimpleMelee: { label: 'Simple melee weapon', title: 'Choose a simple melee weapon', test: (r) => r.weaponCategory === 'simple' && code(r.type) === 'M' },
  weaponMartial: { label: 'Martial weapon', title: 'Choose a martial weapon', test: (r) => r.weaponCategory === 'martial' },
  weaponMartialMelee: { label: 'Martial melee weapon', title: 'Choose a martial melee weapon', test: (r) => r.weaponCategory === 'martial' && code(r.type) === 'M' },
  focusSpellcastingArcane: { label: 'Arcane focus', title: 'Choose your arcane focus', test: (r) => code(r.type) === 'SCF' && r.scfType === 'arcane' },
  focusSpellcastingDruidic: { label: 'Druidic focus', title: 'Choose your druidic focus', test: (r) => code(r.type) === 'SCF' && r.scfType === 'druid' },
  focusSpellcastingHoly: { label: 'Holy symbol', title: 'Choose your holy symbol', test: (r) => code(r.type) === 'SCF' && r.scfType === 'holy' },
}
const code = (v: unknown) => String(v ?? '').split('|')[0]

/** Mundane items of a kind, one per name (the edition's own). */
function itemsOf(test: (raw: Raw) => boolean, era: Era, lib: Library): Entry[] {
  const by = new Map<string, Entry>()
  for (const e of lib.items) {
    if ((e.raw.rarity && e.raw.rarity !== 'none') || !test(e.raw)) continue
    const k = e.name.toLowerCase()
    const prev = by.get(k)
    const mine = era === '2024' ? e.source === 'XPHB' : e.source === 'PHB'
    if (!prev || (mine && !(era === '2024' ? prev.source === 'XPHB' : prev.source === 'PHB'))) by.set(k, e)
  }
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** A background's or a class's starting equipment as choices: one per group with options. */
function equipmentPrompts(raw: Raw | null, key: string, step: Step, lib: Library, answers: Answers): Prompt[] {
  if (!raw) return []
  const groups: Raw[] = step === 'class' ? (raw.startingEquipment?.defaultData ?? []) : (raw.startingEquipment ?? [])
  if (!groups.length) return []
  const out: Prompt[] = []
  // The 2014 classes: the equipment, or gold instead.
  const gold = step === 'class' ? (raw.startingEquipment?.goldAlternative as string | undefined) : undefined
  if (gold) {
    const dice = (/\{@dice ([^|}]+)/.exec(gold)?.[1] ?? plainText(gold)).replace(/\s+/g, ' ').trim()
    out.push({ key: `${key}:gold`, step, title: 'Equipment', hint: 'Take the starting equipment, or gold to buy your own.', count: 1, options: [{ id: 'gear', label: 'Starting equipment' }, { id: 'gold', label: `${dice} GP instead`, note: 'Rolled when you choose it.' }] })
    if ((answers[`${key}:gold`] ?? [])[0] !== 'gear') return out
  }
  groups.forEach((g, i) => {
    const letters = Object.keys(g).filter((k) => k !== '_')
    if (!letters.length) return
    out.push({
      key: `${key}:equip${i}`,
      step,
      title: 'Equipment',
      hint: letters.some((l) => (g[l] as Gear[]).every((x) => typeof x === 'object' && x.value != null)) ? 'Choose one option in each equipment group, or switch to the gold alternative.' : undefined,
      group: groups.filter((x) => Object.keys(x).some((k) => k !== '_')).length > 1 ? `Selection group ${i + 1}` : 'Selection group 1',
      count: 1,
      options: letters.map((l) => ({ id: l, label: (g[l] as Gear[]).map((x) => gearLine(x, lib)).filter(Boolean).join(', '), lines: (g[l] as Gear[]).map((x) => gearLine(x, lib)).filter(Boolean) })),
    })
  })
  return out
}

/** The equipment picked (or fixed): items, coins, and kinds still to choose ("a musical instrument"). */
function equipmentTaken(raw: Raw | null, key: string, step: Step, answers: Answers): { gear: Gear[]; gold: number } {
  if (!raw) return { gear: [], gold: 0 }
  const groups: Raw[] = step === 'class' ? (raw.startingEquipment?.defaultData ?? []) : (raw.startingEquipment ?? [])
  const goldAlt = step === 'class' ? raw.startingEquipment?.goldAlternative : undefined
  if (goldAlt && (answers[`${key}:gold`] ?? [])[0] === 'gold') return { gear: [], gold: Number((answers[`${key}:goldRoll`] ?? [])[0]) || 0 }
  const gear: Gear[] = []
  groups.forEach((g, i) => {
    if (g._) gear.push(...(g._ as Gear[]))
    const pick = (answers[`${key}:equip${i}`] ?? [])[0]
    if (pick && g[pick]) gear.push(...(g[pick] as Gear[]))
  })
  return { gear, gold: 0 }
}

// ---------------------------------------------------------------- tools and languages

const TOOL_KIND: Record<string, { label: string; test: (r: Raw) => boolean }> = {
  anyMusicalInstrument: { label: 'Musical Instrument', test: (r) => code(r.type) === 'INS' },
  anyGamingSet: { label: 'Gaming Set', test: (r) => code(r.type) === 'GS' },
  anyArtisansTool: { label: "Artisan's Tools", test: (r) => code(r.type) === 'AT' },
  any: { label: 'tool', test: (r) => ['AT', 'INS', 'GS', 'T'].includes(code(r.type)) },
  anyTool: { label: 'tool', test: (r) => ['AT', 'INS', 'GS', 'T'].includes(code(r.type)) },
}

function toolPrompts(raw: Raw | null, key: string, from: string, era: Era, lib: Library): Prompt[] {
  const out: Prompt[] = []
  const blocks = [...((raw?.toolProficiencies ?? []) as Raw[]), ...((raw?.skillToolLanguageProficiencies ?? []) as Raw[]).map((b) => (b?.anyTool ? { anyTool: b.anyTool } : {}))]
  const fromClass = !!raw?.startingProficiencies
  const list = fromClass ? ((raw!.startingProficiencies.toolProficiencies ?? []) as Raw[]) : blocks
  list.forEach((block, i) => {
    for (const [k, v] of Object.entries(block ?? {})) {
      const kind = TOOL_KIND[k]
      if (kind) {
        const n = v === true ? 1 : Number(v) || 1
        const options = itemsOf(kind.test, era, lib).map((e) => ({ id: e.name, label: e.name, note: e.source }))
        out.push({ key: `${key}:tool${i}${k}`, step: 'review', title: n > 1 ? `Choose ${words(n)} ${kind.label}s` : `Choose your ${kind.label}`, hint: `From your ${from}.`, count: n, options })
      } else if (k === 'choose') {
        const c = v as Raw
        out.push({ key: `${key}:tool${i}choose`, step: 'review', title: `Choose ${words(c.count ?? 1)} tool proficienc${(c.count ?? 1) > 1 ? 'ies' : 'y'}`, hint: `From your ${from}.`, count: c.count ?? 1, options: ((c.from ?? []) as string[]).map((x) => ({ id: title(ref(x).name), label: title(ref(x).name) })) })
      }
    }
  })
  return out
}

const STANDARD_2014 = ['Common', 'Dwarvish', 'Elvish', 'Giant', 'Gnomish', 'Goblin', 'Halfling', 'Orc']
const EXOTIC_2014 = ['Abyssal', 'Celestial', 'Deep Speech', 'Draconic', 'Infernal', 'Primordial', 'Sylvan', 'Undercommon']
const STANDARD_2024 = ['Common', 'Common Sign Language', 'Draconic', 'Dwarvish', 'Elvish', 'Giant', 'Gnomish', 'Goblin', 'Halfling', 'Orc']
const RARE_2024 = ['Abyssal', 'Celestial', 'Deep Speech', 'Druidic', 'Infernal', 'Primordial', 'Sylvan', "Thieves' Cant", 'Undercommon']

/** Languages a race or background gives outright. */
function fixedLanguages(raw: Raw | null): string[] {
  const out: string[] = []
  for (const block of (raw?.languageProficiencies ?? []) as Raw[]) for (const [k, v] of Object.entries(block ?? {})) if (v === true && !k.startsWith('any') && k !== 'other') out.push(title(k))
  return out
}
function languageCount(raw: Raw | null): { n: number; exotic: boolean; from?: string[] } {
  let n = 0
  let exotic = false
  let from: string[] | undefined
  for (const block of (raw?.languageProficiencies ?? []) as Raw[]) {
    if (block?.anyStandard) n += Number(block.anyStandard)
    if (block?.any) (n += Number(block.any)), (exotic = true)
    if (block?.choose) (n += block.choose.count ?? 1), (from = (block.choose.from ?? []).map(title))
  }
  for (const block of (raw?.skillToolLanguageProficiencies ?? []) as Raw[]) if (block?.anyLanguage) (n += Number(block.anyLanguage)), (exotic = true)
  return { n, exotic, from }
}

// ---------------------------------------------------------------- species: subraces, lineages, size

/** A species' variants: its named subraces (2014), or the lineages and ancestries it chooses from (2024). */
export function variantsOf(race: Raw, lib: Library): { title: string; required: boolean; options: { id: string; label: string; note?: string; info?: string; raw: Raw }[] } | null {
  const subs = lib.races.filter((e) => e.raw.parentRace === race.name && e.raw.parentSource === race.source)
  if (subs.length)
    return {
      title: 'Choose your subrace',
      required: !race.baseSubrace,
      options: subs.map((e) => ({ id: keyOf(e), label: subraceLabel(e.name, race.name), note: e.source, info: short({ entries: (e.raw.entries ?? []).slice(-3) }, 500), raw: e.raw })),
    }
  const versions = (race._versions ?? []) as Raw[]
  if (!versions.length) return null
  const options: { id: string; label: string; note?: string; info?: string; raw: Raw }[] = []
  let noun = ''
  for (const v of versions) {
    if (v._abstract && Array.isArray(v._implementations)) {
      const removed = (v._abstract._mod?.entries ?? []) as Raw[]
      const gone = (Array.isArray(removed) ? removed : [removed]).find((m) => m?.mode === 'removeArr')?.names
      noun ||= Array.isArray(gone) ? gone[0] : gone || ''
      for (const impl of v._implementations as Raw[]) {
        const vars = impl._variables ?? {}
        const first = String(Object.values(vars)[0] ?? '')
        const label = noun ? `${first} ${noun.split(' ').pop()}` : String(v._abstract.name ?? '').replace(/\{\{(\w+)\}\}/g, (_: string, k: string) => String(vars[k] ?? ''))
        options.push({ id: `${v._abstract.name}:${first}`, label, note: String(v._abstract.source ?? race.source), info: Object.entries(vars).map(([k, x]) => `${title(k.replace(/([A-Z])/g, ' $1'))}: ${x}`).join('. '), raw: { ...impl, name: label } })
      }
    } else if (v.name) {
      const label = String(v.name).split(';').pop()!.trim()
      noun ||= /lineage|legacy|ancestry/i.test(label) ? label.split(' ').pop()! : ''
      const extra = [v.darkvision ? `Darkvision ${v.darkvision} ft.` : '', v.speed ? `Speed ${typeof v.speed === 'number' ? v.speed : v.speed.walk} ft.` : '', ...(v.resist ?? []).filter((r: unknown) => typeof r === 'string').map((r: string) => `Resistant to ${r}`)].filter(Boolean)
      options.push({ id: String(v.name), label, note: String(v.source ?? race.source), info: extra.join('. ') || undefined, raw: v })
    }
  }
  if (!options.length) return null
  const adj: Record<string, string> = { Elf: 'Elven', Gnome: 'Gnomish', Tiefling: 'Fiendish', Dragonborn: 'Draconic', Goliath: 'Giant' }
  const t = noun ? (noun.includes(' ') ? noun : `${adj[race.name] ?? race.name} ${noun}`) : `${race.name} variant`
  return { title: `Choose your ${t}`, required: true, options }
}

/** "High Elf" stays; "Variant; Drow Descent Half-Elf" becomes "Drow Descent"; "Variant Human" stays. */
function subraceLabel(name: string, parent: string): string {
  const own = name.endsWith(` ${parent}`) ? name.slice(0, -parent.length - 1) : name
  return own.includes(';') ? own.split(';').pop()!.trim() : name
}

/** The species as played: a chosen subrace's entry, or the species with its lineage's fields. */
export function resolvedRace(sel: Selection, lib: Library): { raw: Raw | null; variant: Raw | null; variantLabel?: string } {
  const race = sel.race?.raw ?? null
  if (!race) return { raw: null, variant: null }
  const v = variantsOf(race, lib)
  const pick = (sel.answers[`race:${keyOf(sel.race!)}:variant`] ?? [])[0]
  const o = v?.options.find((x) => x.id === pick)
  if (!v || !o) return { raw: race, variant: null }
  if (v.title === 'Choose your subrace') return { raw: o.raw, variant: null }
  return { raw: { ...race, ...Object.fromEntries(Object.entries(o.raw).filter(([k]) => !k.startsWith('_') && k !== 'name' && k !== 'source')) }, variant: o.raw, variantLabel: o.label }
}

// ---------------------------------------------------------------- what each step asks

const SKILL_FROM = (sel: Selection, lib: Library, but: 'background' | 'race' | 'class') => {
  const had = new Map<string, string>()
  if (but !== 'background') for (const k of [...fixedSkills(sel.background?.raw ?? null), ...chosen(sel.answers, `bg:${sel.background ? keyOf(sel.background) : ''}:skills`)]) had.set(k, 'background')
  if (but !== 'race') {
    const r = resolvedRace(sel, lib).raw
    for (const k of [...fixedSkills(r), ...chosen(sel.answers, `race:${sel.race ? keyOf(sel.race) : ''}:skills`)]) if (!had.has(k)) had.set(k, 'species')
  }
  if (but !== 'class') for (const k of chosen(sel.answers, `class:${sel.cls ? keyOf(sel.cls) : ''}:skills`)) if (!had.has(k)) had.set(k, 'class')
  return had
}
/** Every answer under a key prefix. */
const chosen = (answers: Answers, prefix: string) => Object.entries(answers).flatMap(([k, v]) => (k.startsWith(prefix) ? v : []))

/** The pop-ups a step asks for, given what's chosen so far. */
export function promptsFor(step: Step, sel: Selection, lib: Library): Prompt[] {
  if (step === 'background' && sel.background) {
    const raw = sel.background.raw
    const key = `bg:${keyOf(sel.background)}`
    const out: Prompt[] = []
    const w = (raw.ability ?? []).filter((a: Raw) => a?.choose?.weighted).map((a: Raw) => a.choose.weighted)
    if (w.length)
      out.push({ key: `${key}:asi`, step, title: 'Choose your background ability score increases', hint: 'Raise one score by 2 and another by 1, or three scores by 1.', count: w[0].weights.length, options: (w[0].from as Ability[]).map(ab), asi: { weights: w.map((x: Raw) => x.weights) } })
    out.push(...skillChoices(raw, key, step, SKILL_FROM(sel, lib, 'background')))
    out.push(...featPrompts(raw, key, step, lib))
    out.push(...equipmentPrompts(raw, key, step, lib, sel.answers))
    return out
  }
  if (step === 'class' && sel.cls) {
    const raw = sel.cls.raw
    const key = `class:${keyOf(sel.cls)}`
    const out: Prompt[] = []
    for (const s of (raw.startingProficiencies?.skills ?? []) as Raw[]) {
      const c = s.choose ?? (s.any ? { from: SKILLS.map((x) => x[0]), count: s.any } : null)
      if (c) out.push(skillPrompt(`${key}:skills`, step, c.count ?? 2, c.from ?? SKILLS.map((x) => x[0]), SKILL_FROM(sel, lib, 'class')))
    }
    out.push(...equipmentPrompts(raw, key, step, lib, sel.answers))
    out.push(...levelOnePrompts(sel, lib))
    return out
  }
  if (step === 'species' && sel.race) {
    const key = `race:${keyOf(sel.race)}`
    const out: Prompt[] = []
    const v = variantsOf(sel.race.raw, lib)
    if (v) {
      const opts = v.options.map(({ raw: _r, ...o }) => o)
      out.push({ key: `${key}:variant`, step, title: v.title, count: 1, options: v.required ? opts : [{ id: '', label: `${sel.race.name} (no subrace)`, note: sel.race.source }, ...opts], searchable: opts.length > 12 })
    }
    const { raw, variant } = resolvedRace(sel, lib)
    const sizes = (Array.isArray(raw?.size) ? raw!.size : []) as string[]
    if (sizes.length > 1) out.push({ key: `${key}:size`, step, title: 'Choose your size', count: 1, options: sizes.map((s) => ({ id: s, label: SIZE_NAME[s] ?? s })) })
    // Ability scores: a choice ("+1 to two others"), or any (the newer books' flexible scores).
    ;((raw?.ability ?? []) as Raw[]).forEach((a, i) => {
      if (a?.choose?.from) {
        const n = a.choose.count ?? 1
        const amt = a.choose.amount ?? 1
        out.push({ key: `${key}:ab${i}`, step, title: `Choose ${words(n)} abilit${n > 1 ? 'ies' : 'y'} to raise by ${amt}`, count: n, options: (a.choose.from as Ability[]).map(ab) })
      } else if (a?.choose?.weighted) out.push({ key: `${key}:asi`, step, title: 'Choose your ability score increases', count: a.choose.weighted.weights.length, options: (a.choose.weighted.from as Ability[]).map(ab), asi: { weights: [a.choose.weighted.weights] } })
    })
    if (raw?.lineage && !(raw.ability ?? []).length) out.push({ key: `${key}:asi`, step, title: 'Choose your ability score increases', hint: 'Raise one score by 2 and another by 1, or three scores by 1.', count: 2, options: ABILITIES.map(ab), asi: { weights: [[2, 1], [1, 1, 1]] } })
    out.push(...skillChoices(raw, key, step, SKILL_FROM(sel, lib, 'race')))
    out.push(...featPrompts(raw, key, step, lib))
    ;((raw?.resist ?? []) as Raw[]).forEach((r, i) => {
      if (r && typeof r === 'object' && r.choose && !variant && !v) out.push({ key: `${key}:resist${i}`, step, title: 'Choose your damage resistance', count: 1, options: (r.choose.from as string[]).map((d) => ({ id: d, label: title(d) })) })
    })
    // A cantrip the lineage lets you choose ("one wizard cantrip").
    ;((raw?.additionalSpells ?? []) as Raw[]).forEach((s, i) => {
      const at1 = s?.known?.['1']
      const list = Array.isArray(at1) ? at1 : at1?._ ?? []
      for (const x of list as unknown[]) {
        const c = typeof x === 'object' && x ? (x as Raw).choose : null
        if (typeof c !== 'string') continue
        const lvl = /level=(\d)/.exec(c)?.[1]
        const cls = /class=([A-Za-z]+)/.exec(c)?.[1]
        const options = lib.spells.filter((e) => (lvl == null || String(e.raw.level) === lvl) && (!cls || lib.onList(e, cls))).map((e) => ({ id: keyOf(e), label: e.name, note: e.source, info: short(e.raw, 400) }))
        out.push({ key: `${key}:spell${i}`, step, title: lvl === '0' ? `Choose your ${cls ? `${cls.toLowerCase()} ` : ''}cantrip` : 'Choose your spell', count: 1, options, searchable: true })
      }
    })
    return out
  }
  if (step === 'review') return reviewPrompts(sel, lib)
  return []
}

/** What the class asks at 1st level: a subclass (some 2014 classes), class options, spells, expertise. */
function levelOnePrompts(sel: Selection, lib: Library): Prompt[] {
  const o = sel.level1
  if (!o || !sel.cls) return []
  const key = `class:${keyOf(sel.cls)}:l1`
  const out: Prompt[] = []
  if (o.subclass) {
    out.push({ key: `${key}:subclass`, step: 'class', title: `Choose your ${o.subclass.title.toLowerCase()}`, count: 1, options: o.subclass.options.map((x) => ({ id: keyOf(x), label: x.name, note: x.source, info: x.text })) })
    const sub = o.subclass.options.find((x) => keyOf(x) === (sel.answers[`${key}:subclass`] ?? [])[0])
    for (const c of sub?.choices ?? []) out.push(choicePrompt(`${key}:sub:${c.feature}`, c))
  }
  for (const c of o.choices) out.push(choicePrompt(`${key}:opt:${c.feature}`, c))
  // The 2024 classes' fighting styles are feats ("featProgression").
  for (const p of (sel.cls.raw.featProgression ?? []) as Raw[]) {
    const n = Number(Array.isArray(p.progression) ? p.progression[0] : p.progression?.['1']) || 0
    if (!n) continue
    const cats: string[] = p.category ?? []
    const options = lib.feats.filter((f) => cats.includes(String(f.raw.category ?? ''))).map((f) => ({ id: keyOf(f), label: f.name, note: f.source, info: short(f.raw, 500) }))
    out.push({ key: `${key}:feat:${p.name}`, step: 'class', title: `Choose your ${String(p.name).toLowerCase()}`, count: n, options })
  }
  if (o.expertise) {
    const had = new Set([...SKILL_FROM(sel, lib, 'class').keys(), ...chosen(sel.answers, `class:${keyOf(sel.cls)}:skills`)])
    out.push({ key: `${key}:expertise`, step: 'class', title: `Choose ${words(o.expertise.count)} skills for expertise`, hint: 'Your proficiency bonus is doubled for them.', count: o.expertise.count, options: SKILLS.filter(([k]) => had.has(k)).map(([k, l]) => ({ id: k, label: l })) })
  }
  if (o.spells) {
    // A spell in both books: the class's own edition's.
    const era = eraOf(sel.cls.raw)
    const own = (src: string) => (era === '2024' ? src === 'XPHB' : src === 'PHB')
    const list = o.spells.options.filter((x) => own(x.source) || !o.spells!.options.some((y) => y !== x && y.name === x.name && own(y.source)))
    const opts = (lvl0: boolean) => list.filter((x) => (x.level === 0) === lvl0).map((x) => ({ id: keyOf(x), label: x.name, note: x.level ? `${x.level}${x.level === 1 ? 'st' : x.level === 2 ? 'nd' : x.level === 3 ? 'rd' : 'th'} level · ${x.source}` : x.source, level: x.level, info: spellInfo(x, lib) }))
    if (o.spells.cantrips) out.push({ key: `${key}:cantrips`, step: 'class', title: `Choose ${words(o.spells.cantrips)} cantrip${o.spells.cantrips > 1 ? 's' : ''}`, count: o.spells.cantrips, options: opts(true), searchable: true })
    if (o.spells.spells) out.push({ key: `${key}:spells`, step: 'class', title: `Choose ${words(o.spells.spells)} 1st-level spell${o.spells.spells > 1 ? 's' : ''}`, hint: sel.cls.raw.spellsKnownProgressionFixed ? 'For your spellbook.' : undefined, count: o.spells.spells, options: opts(false), searchable: true })
  }
  return out
}
const spellInfo = (x: { name: string; source: string }, lib: Library) => {
  const e = findEntry(lib.spells, x)
  return e ? short(e.raw, 500) : undefined
}
const choicePrompt = (key: string, c: LevelOptions['choices'][number]): Prompt => ({
  key,
  step: 'class',
  title: `Choose ${c.count > 1 ? `${words(c.count)} ` : 'your '}${c.feature.toLowerCase()}${c.count > 1 && !/s$/.test(c.feature) ? 's' : ''}`,
  count: c.count,
  options: c.options.map((x) => ({ id: keyOf(x), label: x.name, note: [x.prereq, x.source].filter(Boolean).join(' · '), info: x.text })),
  searchable: c.options.length > 12,
})

/** Asked at the end: tools and languages to choose, and equipment "of your choice". */
function reviewPrompts(sel: Selection, lib: Library): Prompt[] {
  const out: Prompt[] = []
  const era = sel.background ? eraOf(sel.background.raw) : sel.cls ? eraOf(sel.cls.raw) : '2024'
  const race = resolvedRace(sel, lib).raw
  // Tools
  if (sel.background) out.push(...toolPrompts(sel.background.raw, `bg:${keyOf(sel.background)}`, 'background', era, lib))
  if (sel.cls) out.push(...toolPrompts(sel.cls.raw, `class:${keyOf(sel.cls)}`, 'class', era, lib))
  if (race && sel.race) out.push(...toolPrompts(race, `race:${keyOf(sel.race)}`, 'species', era, lib))
  // Equipment "of your choice"
  const kinds: { key: string; type: string }[] = []
  for (const [step, e, k] of [
    ['background', sel.background, 'bg'],
    ['class', sel.cls, 'class'],
  ] as const) {
    if (!e) continue
    const { gear } = equipmentTaken(e.raw, `${k}:${keyOf(e)}`, step, sel.answers)
    gear.forEach((g, i) => {
      if (typeof g === 'object' && g.equipmentType && EQUIPMENT_TYPE[g.equipmentType]) for (let q = 0; q < (g.quantity ?? 1); q++) kinds.push({ key: `${k}:${keyOf(e)}:kind${i}-${q}`, type: g.equipmentType })
    })
  }
  for (const { key, type } of kinds) {
    const t = EQUIPMENT_TYPE[type]
    out.push({ key, step: 'review', title: t.title, hint: 'Part of your starting equipment.', count: 1, options: itemsOf(t.test, era, lib).map((e) => ({ id: keyOf(e), label: e.name, note: e.source, info: short(e.raw, 300) || undefined })), searchable: true })
  }
  // Languages
  const known = languagesKnown(sel, lib)
  const lr = languageCount(race)
  const lb = languageCount(sel.background?.raw ?? null)
  const rule2024 = sel.background && eraOf(sel.background.raw) === '2024' ? 2 : 0
  const n = lr.n + lb.n + rule2024
  if (n) {
    const exotic = lr.exotic || lb.exotic
    const base = era === '2024' ? STANDARD_2024 : STANDARD_2014
    const more = exotic ? (era === '2024' ? RARE_2024 : EXOTIC_2014) : []
    const list = lb.from && !lr.n && !rule2024 ? lb.from : [...base, ...more]
    out.push({
      key: 'languages',
      step: 'review',
      title: `Choose ${words(n)} language${n > 1 ? 's' : ''}`,
      hint: rule2024 ? 'You know Common and two standard languages of your choice; your species or background may add more.' : undefined,
      count: n,
      options: list.map((l) => (known.includes(l) ? { id: l, label: l, note: 'Known already.', fixed: true } : { id: l, label: l, note: more.includes(l) ? (era === '2024' ? 'Rare' : 'Exotic') : undefined })),
    })
  }
  return out
}

function languagesKnown(sel: Selection, lib: Library): string[] {
  const race = resolvedRace(sel, lib).raw
  const out = [...fixedLanguages(race), ...fixedLanguages(sel.background?.raw ?? null)]
  if (sel.background && eraOf(sel.background.raw) === '2024' && !out.includes('Common')) out.unshift('Common')
  return [...new Set(out)]
}

// ---------------------------------------------------------------- is it done?

/** Is a pop-up answered? */
export function answered(p: Prompt, a: string[] | undefined): boolean {
  const picked = (a ?? []).filter((id) => p.options.some((o) => o.id === id && !o.fixed) || (p.asi && p.options.some((o) => id.startsWith(`${o.id}:`))))
  if (p.asi) {
    const amounts = picked.map((x) => Number(x.split(':')[1])).sort((x, y) => y - x)
    const abilities = new Set(picked.map((x) => x.split(':')[0]))
    return abilities.size === picked.length && p.asi.weights.some((w) => [...w].sort((x, y) => y - x).join() === amounts.join())
  }
  const open = p.options.filter((o) => !o.fixed).length
  if (p.options.some((o) => o.id === '') && (a ?? []).includes('')) return true
  return picked.length === Math.min(p.count, open)
}

/** The step's pop-ups still to answer, and what else is missing. */
export function missing(step: Step, sel: Selection, lib: Library): { prompts: Prompt[]; other: string[] } {
  const other: string[] = []
  if (step === 'identity' && !sel.name.trim()) other.push('Give your character a name.')
  if (step === 'background' && !sel.background) other.push('Choose a background.')
  if (step === 'class' && !sel.cls) other.push('Choose a class.')
  if (step === 'species' && !sel.race) other.push('Choose a species.')
  if (step === 'attributes') other.push(...scoreProblems(sel))
  const prompts = promptsFor(step, sel, lib).filter((p) => !answered(p, sel.answers[p.key]))
  return { prompts, other }
}

// ---------------------------------------------------------------- ability scores

export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8]
export const POINT_COST: Record<number, number> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 }
export const pointsSpent = (base: Record<Ability, number>) => ABILITIES.reduce((n, a) => n + (POINT_COST[base[a]] ?? 99), 0)

export function scoreProblems(sel: Selection): string[] {
  const v = ABILITIES.map((a) => sel.base[a])
  if (sel.method === 'standard' && [...v].sort().join() !== [...STANDARD_ARRAY].sort().join()) return ['Use each of 15, 14, 13, 12, 10 and 8 once.']
  if (sel.method === 'pointbuy' && pointsSpent(sel.base) > 27) return [`${pointsSpent(sel.base) - 27} points too many.`]
  if (sel.method === 'roll' && !sel.rolled) return ['Roll your scores.']
  if (sel.method === 'roll' && sel.rolled && [...v].sort().join() !== [...sel.rolled].sort().join()) return ['Place each rolled score once.']
  if (v.some((n) => n < 1 || n > 30)) return ['Scores go from 1 to 30.']
  return []
}

/** 4d6, the lowest die dropped. */
export function rollScore(rand = Math.random): number {
  const d = [0, 0, 0, 0].map(() => 1 + Math.floor(rand() * 6)).sort((a, b) => a - b)
  return d[1] + d[2] + d[3]
}

/** Every bonus to the scores, and where each comes from. */
export function bonuses(sel: Selection, lib: Library): { ability: Ability; n: number; from: string }[] {
  const out: { ability: Ability; n: number; from: string }[] = []
  const add = (list: string[], from: string, amount = 1) => {
    for (const x of list) {
      const [a, n] = x.split(':')
      if ((ABILITIES as readonly string[]).includes(a)) out.push({ ability: a as Ability, n: n ? Number(n) : amount, from })
    }
  }
  if (sel.background) add(sel.answers[`bg:${keyOf(sel.background)}:asi`] ?? [], sel.background.name)
  if (sel.race) {
    const { raw } = resolvedRace(sel, lib)
    const name = raw?.name ?? sel.race.name
    for (const [a, n] of Object.entries(fixedRaceBonus(raw ?? {}))) out.push({ ability: a as Ability, n: n!, from: name })
    ;((raw?.ability ?? []) as Raw[]).forEach((x, i) => x?.choose?.from && add(sel.answers[`race:${keyOf(sel.race!)}:ab${i}`] ?? [], name, x.choose.amount ?? 1))
    add(sel.answers[`race:${keyOf(sel.race)}:asi`] ?? [], name)
  }
  return out
}

export function totals(sel: Selection, lib: Library): Record<Ability, number> {
  const t = { ...sel.base }
  for (const b of bonuses(sel, lib)) t[b.ability] += b.n
  for (const a of ABILITIES) t[a] = Math.min(sel.background && eraOf(sel.background.raw) === '2024' ? 20 : 30, t[a])
  return t
}

// ---------------------------------------------------------------- identity

export const ALIGNMENTS = {
  rows: ['Good', 'Neutral', 'Evil'] as const,
  cols: ['Lawful', 'Neutral', 'Chaotic'] as const,
  about: {
    Lawful: 'Keeps their word, respects order, tradition and authority, and acts by a code.',
    Chaotic: 'Follows their own conscience and freedom, and distrusts rules and those who make them.',
    'Neutral (law and chaos)': 'Neither bound by rules nor against them: does what seems best at the time.',
    Good: 'Cares for others, protects the weak, and does the right thing even at a cost.',
    Evil: 'Takes what they want, and harms others when it serves them.',
    'Neutral (good and evil)': 'Looks after themselves and their own, without cruelty or self-sacrifice.',
  } as Record<string, string>,
}
export const alignmentName = (col: string, row: string) => (col === 'Neutral' && row === 'Neutral' ? 'Neutral' : `${col} ${row}`)

const SYL = {
  start: ['Ae', 'Bra', 'Cor', 'Da', 'El', 'Fen', 'Ga', 'Hal', 'Il', 'Jor', 'Ka', 'Lir', 'Mor', 'Nym', 'Or', 'Per', 'Quel', 'Ra', 'Syl', 'Tor', 'Ul', 'Val', 'Wy', 'Xan', 'Yr', 'Zel', 'Bre', 'Thal', 'Ves', 'Drak'],
  mid: ['', '', 'a', 'e', 'i', 'o', 'ar', 'en', 'il', 'or', 'ry', 'la', 'ri', 'than', 'wen'],
  end: ['n', 'th', 'ra', 'ric', 'wyn', 'dor', 'mir', 'iel', 'ak', 'is', 'os', 'ian', 'a', 'eth', 'grim', 'na', 'ros', 'vin'],
  family: ['Ashford', 'Blackwood', 'Brightwater', 'Copperkettle', 'Dawnbringer', 'Emberfall', 'Frostmantle', 'Greymoor', 'Hollowell', 'Ironhide', 'Lightfoot', 'Moonwhisper', 'Oakenshield', 'Ravencrest', 'Stormwind', 'Thornfield', 'Underbough', 'Wintersong'],
}
/** A name that sounds like a fantasy name. */
export function randomName(rand = Math.random): string {
  const p = (l: string[]) => l[Math.floor(rand() * l.length)]
  const first = (p(SYL.start) + p(SYL.mid) + p(SYL.end)).replace(/(.)\1\1/, '$1$1')
  return `${first} ${p(SYL.family)}`
}

// ---------------------------------------------------------------- the sheet

/** The level-1 sheet the choices make. */
export function buildCharacter(sel: Selection, lib: Library): Sheet {
  const s = emptySheet()
  const A = sel.answers
  const bg = sel.background?.raw ?? null
  const cls = sel.cls?.raw ?? null
  const { raw: race, variantLabel } = resolvedRace(sel, lib)
  s.player = sel.player.trim() || undefined
  s.alignment = sel.alignment || undefined
  const story = (sel.answers.backstory ?? [])[0]?.trim()
  if (story) s.backstory = story.slice(0, 4000)
  s.abilities = totals(sel, lib)

  if (race && sel.race) {
    const rk = `race:${keyOf(sel.race)}`
    s.race = race.parentRace ? String(race.name) : sel.race.name
    s.raceSource = race.parentRace ? String(race.source) : sel.race.source
    if (variantLabel) s.lineage = variantLabel
    s.speed = typeof race.speed === 'number' ? race.speed : (race.speed?.walk ?? 30)
    const sizes = (Array.isArray(race.size) ? race.size : []) as string[]
    const size = (A[`${rk}:size`] ?? [])[0] ?? sizes[0]
    if (size) s.size = SIZE_NAME[size] ?? size
    const resist = [...((race.resist ?? []) as unknown[]).filter((r): r is string => typeof r === 'string' && !(sel.race!.raw.resist ?? []).includes(r)), ...chosen(A, `${rk}:resist`)]
    if (resist.length) s.defenses = resist.map((r) => `Resistant to ${r}`)
  }
  if (cls && sel.cls) {
    s.class = sel.cls.name
    s.classSource = sel.cls.source
    s.classLabel = `${sel.cls.name} 1`
    s.hitDie = cls.hd?.faces ?? 8
    s.saves = (cls.proficiency ?? []).filter((a: string): a is Ability => (ABILITIES as readonly string[]).includes(a))
    if (cls.spellcastingAbility) s.casting = { ability: cls.spellcastingAbility, progression: cls.casterProgression ?? 'full' }
  }
  if (bg && sel.background) {
    s.background = sel.background.name
    s.backgroundSource = sel.background.source
  }

  // Skills: fixed and chosen, from all three; expertise from the class.
  const bk = sel.background ? `bg:${keyOf(sel.background)}` : '-'
  const ck = sel.cls ? `class:${keyOf(sel.cls)}` : '-'
  const rk = sel.race ? `race:${keyOf(sel.race)}` : '-'
  for (const k of [...fixedSkills(bg), ...fixedSkills(race), ...chosen(A, `${bk}:skills`), ...chosen(A, `${rk}:skills`), ...(A[`${ck}:skills`] ?? [])]) if (SKILLS.some(([x]) => x === k)) s.skills[k] = 1
  for (const k of A[`${ck}:l1:expertise`] ?? []) if (s.skills[k]) s.skills[k] = 2

  // Feats: the background's, and those chosen (origin feats, 2024 fighting styles).
  const feats = [...fixedFeats(bg, lib), ...fixedFeats(race, lib)]
  for (const id of [...chosen(A, `${bk}:feat`), ...chosen(A, `${rk}:feat`), ...chosen(A, `${ck}:l1:feat:`)]) {
    const [name, source] = id.split('|')
    if (name) feats.push({ name, source: source ?? '' })
  }
  if (feats.length) s.feats = feats.filter((f, i) => feats.findIndex((g) => g.name === f.name && g.source === f.source) === i)

  // Proficiencies chosen (the fixed ones come from the background, class and species themselves).
  const tools = [...chosen(A, `${bk}:tool`), ...chosen(A, `${ck}:tool`), ...chosen(A, `${rk}:tool`)]
  const languages = [...languagesKnown(sel, lib).filter((l) => l === 'Common' && !fixedLanguages(race).includes('Common') && !fixedLanguages(bg).includes('Common')), ...(A.languages ?? [])]
  if (tools.length || languages.length) s.proficiencies = { ...(tools.length ? { tools } : {}), ...(languages.length ? { languages } : {}) }

  // Equipment: items into the inventory, coins into the purse.
  let cp = 0
  const inv: Sheet['inventory'] = []
  const addItem = (name: string, source: string | undefined, qty: number) => {
    const have = inv.find((x) => x.name === name && x.source === source)
    if (have) have.qty += qty
    else inv.push({ name, ...(source ? { source } : {}), qty })
  }
  for (const [step, e, k] of [
    ['background', sel.background, 'bg'],
    ['class', sel.cls, 'class'],
  ] as const) {
    if (!e) continue
    const key = `${k}:${keyOf(e)}`
    const { gear, gold } = equipmentTaken(e.raw, key, step, A)
    cp += gold * 100
    gear.forEach((g, i) => {
      if (typeof g === 'string') {
        const it = findEntry(lib.items, ref(g))
        return addItem(it?.name ?? title(ref(g).name), it?.source ?? ref(g).source, 1)
      }
      const q = Number(g.quantity) || 1
      if (g.item) {
        const it = findEntry(lib.items, ref(g.item))
        addItem(g.displayName ? title(String(g.displayName)) : (it?.name ?? title(ref(g.item).name)), g.displayName ? undefined : (it?.source ?? ref(g.item).source), q)
        cp += Number(g.containsValue) || 0
      } else if (g.special) addItem(title(String(g.special)), undefined, q)
      else if (g.value != null) cp += Number(g.value) || 0
      else if (g.equipmentType)
        for (let n = 0; n < q; n++) {
          const pick = (A[`${key}:kind${i}-${n}`] ?? [])[0]
          if (pick) addItem(pick.split('|')[0], pick.split('|')[1], 1)
        }
    })
  }
  // Wear the armor and hold the weapons and shield.
  for (const it of inv) {
    const raw = findEntry(lib.items, { name: it.name, source: (it.source ?? '').toUpperCase() })?.raw
    if (raw && ['LA', 'MA', 'HA', 'S', 'M', 'R'].includes(code(raw.type))) it.equipped = true
  }
  s.inventory = inv
  s.currency = { cp: cp % 10, sp: Math.floor((cp % 100) / 10), ep: 0, gp: Math.floor(cp / 100), pp: 0 }
  s.ac = armorClass(s, lib)

  // Spells: chosen at 1st level, and those the class or lineage simply gives.
  const spells: Sheet['spells'] = []
  const addSpell = (id: string, prepared?: boolean) => {
    const r = id.includes('#') || /\|[a-z]/.test(id) ? ref(id) : { name: id.split('|')[0], source: id.split('|')[1] ?? '' }
    const e = findEntry(lib.spells, { name: r.name, source: r.source.toUpperCase() })
    const sp = e ? { name: e.name, source: e.source } : { name: title(r.name), source: r.source }
    if (!spells.some((x) => x.name === sp.name && x.source === sp.source)) spells.push(prepared ? { ...sp, prepared } : sp)
  }
  for (const id of [...(A[`${ck}:l1:cantrips`] ?? []), ...(A[`${ck}:l1:spells`] ?? [])]) addSpell(id, cls?.preparedSpellsProgression ? true : undefined)
  for (const x of (cls?.additionalSpells ?? []) as Raw[]) for (const id of [...((x.prepared?.['1'] ?? []) as unknown[]), ...((x.known?.['1'] ?? []) as unknown[])]) if (typeof id === 'string') addSpell(id, true)
  for (const x of (race?.additionalSpells ?? []) as Raw[]) {
    const at1 = x.known?.['1']
    for (const id of (Array.isArray(at1) ? at1 : at1?._ ?? []) as unknown[]) if (typeof id === 'string') addSpell(id)
  }
  for (const id of chosen(A, `${rk}:spell`)) addSpell(id)
  s.spells = spells

  // Hit points: the class's die and Constitution.
  const hp = Math.max(1, s.hitDie + mod(s.abilities.con))
  s.hp = { current: hp, max: hp, temp: 0 }

  // What 1st level chose, recorded like a level up (the sheet shows the picks).
  const o = sel.level1
  if (o && sel.cls) {
    const subclass = o.subclass?.options.find((x) => keyOf(x) === (A[`${ck}:l1:subclass`] ?? [])[0])
    if (subclass) s.subclass = subclass.name
    const picks = [...chosen(A, `${ck}:l1:opt:`), ...chosen(A, `${ck}:l1:sub:`)].map((id) => {
      const [name, source] = id.split('|')
      const feature = [...o.choices, ...(subclass?.choices ?? [])].find((c) => c.options.some((x) => keyOf(x) === id))?.feature ?? ''
      return { feature, name, source: source ?? '' }
    })
    const step: LevelStep = {
      level: 1,
      hp,
      how: 'average',
      ...(subclass ? { subclass: subclass.name } : {}),
      ...(picks.length ? { picks } : {}),
      ...((A[`${ck}:l1:expertise`] ?? []).length ? { expertise: A[`${ck}:l1:expertise`] } : {}),
      ...(spells.length ? { spells: spells.map(({ name, source }) => ({ name, source })) } : {}),
      features: o.features.map((f) => f.name),
    }
    s.levels = [step]
  }
  return s
}

/** Armor class from what's worn: armor and a shield, or the class's unarmored defense. */
export function armorClass(s: Sheet, lib: Library): number {
  const dex = mod(s.abilities.dex)
  let armor: Raw | null = null
  let shield = 0
  for (const it of s.inventory) {
    if (!it.equipped) continue
    const raw = findEntry(lib.items, { name: it.name, source: (it.source ?? '').toUpperCase() })?.raw
    const t = code(raw?.type)
    if (t === 'S') shield = Number(raw?.ac) || 2
    else if (['LA', 'MA', 'HA'].includes(t) && (!armor || Number(raw!.ac) > Number(armor.ac))) armor = raw!
  }
  if (armor) {
    const t = code(armor.type)
    return Number(armor.ac) + (t === 'LA' ? dex : t === 'MA' ? Math.min(2, dex) : 0) + shield
  }
  if (s.class === 'Barbarian') return 10 + dex + mod(s.abilities.con) + shield
  if (s.class === 'Monk' && !shield) return 10 + dex + mod(s.abilities.wis)
  return 10 + dex + shield
}

/** The review's summary: each section a list of label, value. */
export function summary(sel: Selection, lib: Library): { title: string; rows: [string, string][] }[] {
  const s = buildCharacter(sel, lib)
  const race = resolvedRace(sel, lib)
  const lang = [...languagesKnown(sel, lib), ...(sel.answers.languages ?? [])]
  const skills = Object.keys(s.skills).map((k) => `${skillLabel(k)}${s.skills[k] === 2 ? ' (expertise)' : ''}`)
  const raw = sel.cls?.raw?.startingProficiencies ?? {}
  const txt = (v: unknown) => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? plainText(x) : '')).filter(Boolean).join(', ') : '')
  const tools = [...profText(sel.background?.raw?.toolProficiencies).split(', ').filter((x) => x && !/choose|of your choice/i.test(x)), ...(s.proficiencies?.tools ?? [])]
  return [
    {
      title: 'Build',
      rows: [
        ['Background', sel.background ? `${sel.background.name} (${sel.background.source})` : '—'],
        ['Class', sel.cls ? `${sel.cls.name} 1${s.subclass ? `, ${s.subclass}` : ''}` : '—'],
        ['Species', race.raw ? `${race.raw.parentRace ? race.raw.name : sel.race!.name}${race.variantLabel ? ` (${race.variantLabel})` : ''}` : '—'],
        ['Attributes', ABILITIES.map((a) => `${a.toUpperCase()} ${s.abilities[a]}`).join(', ')],
        ['Hit points', String(s.hp.max)],
        ['Armor class', String(s.ac)],
        ['Size', s.size ?? '—'],
        ['Speed', `${s.speed} ft.`],
      ],
    },
    {
      title: 'Proficiencies',
      rows: [
        ['Skills', skills.join(', ') || '—'],
        ['Saving throws', s.saves.map((a) => ABILITY_NAME[a]).join(', ') || '—'],
        ['Armor', txt(raw.armor) || '—'],
        ['Weapons', txt(raw.weapons) || '—'],
        ['Tools', [...new Set(tools)].join(', ') || '—'],
        ['Languages', [...new Set(lang)].join(', ') || '—'],
      ],
    },
    {
      title: 'Equipment',
      rows: [
        ['Items', s.inventory.map((i) => `${i.qty > 1 ? `${i.qty} x ` : ''}${i.name}`).join(', ') || '—'],
        ['Coins', coins(s.currency.gp * 100 + s.currency.sp * 10 + s.currency.cp)],
      ],
    },
    { title: 'Feats', rows: (s.feats ?? []).map((f) => [f.name, f.source] as [string, string]) },
    ...(s.spells.length ? [{ title: 'Spells', rows: s.spells.map((x) => [x.name, x.source] as [string, string]) }] : []),
    {
      title: 'Details',
      rows: [
        ['Name', sel.name || '—'],
        ['Alignment', sel.alignment || '—'],
        ['Player', sel.player || '—'],
      ],
    },
  ]
}
