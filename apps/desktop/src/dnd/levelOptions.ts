import { entries, fetchData, find, mod, type Ability, type Entry, type Raw } from './fivee'
import { about } from './tableCharacters'
import { averageHp, SKILLS, slots, type LevelStep, type Sheet } from './rules'

/**
 * What a level up asks of a character, worked out from the DM's 5etools: the new features to read,
 * hit points, a subclass, an Ability Score Improvement or a feat, the class's own options (eldritch
 * invocations, fighting styles, metamagic, maneuvers…), expertise and new spells. Plain data, so
 * BrainWaves' level-up window and the players' table site both use it, and the DM's copy checks
 * what a player sends back.
 */

export interface Option {
  name: string
  source: string
  /** A few sentences to read before choosing. */
  text?: string
  /** What it needs, in words ("5th level", "Pact of the Blade"). */
  prereq?: string
  /** Spells: their level (0 = cantrip). */
  level?: number
  /** Subclasses: the options choosing it brings at this level (a Battle Master's maneuvers). */
  choices?: LevelOptions['choices']
}

export interface LevelOptions {
  /** The level reached. */
  level: number
  className: string
  hitDie: number
  avgHp: number
  /** The Constitution modifier now (hit points add it). */
  con: number
  features: { name: string; text: string; sub?: boolean }[]
  asi: boolean
  /** Feats to take instead of the increase (only with `asi`). */
  feats: Option[]
  /** The class chooses its subclass now. */
  subclass: { title: string; options: Option[] } | null
  /** Class options to pick: count new ones from options. */
  choices: { feature: string; count: number; options: Option[] }[]
  /** Skills to raise to expertise (from the proficient ones). */
  expertise: { count: number; from: string[] } | null
  /** New cantrips and spells, with what may be learned. */
  spells: { cantrips: number; spells: number; maxLevel: number; options: Option[] } | null
}

/** What was chosen (the level-up window's, or a player's on the table site). */
export interface LevelChoice {
  hp: number
  how: 'average' | 'roll'
  asi?: Partial<Record<Ability, number>>
  feat?: { name: string; source: string }
  subclass?: string
  picks?: { feature: string; name: string; source: string }[]
  expertise?: string[]
  spells?: { name: string; source: string }[]
}

const short = (raw: Raw, max = 320) => about(raw, max)

/** Optional features (invocations, fighting styles, maneuvers, metamagic…), loaded once. */
let optionalFeatures: Promise<Raw[]> | null = null
function loadOptionalFeatures(): Promise<Raw[]> {
  if (!optionalFeatures) {
    optionalFeatures = (fetchData('data/optionalfeatures.json') as Promise<Raw>).then((d) => (Array.isArray(d?.optionalfeature) ? d.optionalfeature : []), () => [])
    optionalFeatures.then((l) => !l.length && (optionalFeatures = null))
  }
  return optionalFeatures
}

/** Which classes have each spell, from 5etools' spells/sources.json (newer versions keep it there). */
let spellSources: Promise<Raw> | null = null
export function loadSpellSources(): Promise<Raw> {
  if (!spellSources) spellSources = (fetchData('data/spells/sources.json') as Promise<Raw>).catch(() => ({}) as Raw)
  return spellSources
}

/** A progression as 5etools writes it (20 numbers, or { level: count }) at a level. */
function countAt(p: unknown, level: number): number {
  if (Array.isArray(p)) return Number(p[Math.min(p.length, level) - 1]) || 0
  if (p && typeof p === 'object') {
    let n = 0
    for (const [k, v] of Object.entries(p as Record<string, number>)) if (Number(k) <= level) n = Math.max(n, Number(v) || 0)
    return n
  }
  return 0
}

/** An optional feature's prerequisites, in words, and whether the character meets the level ones. */
function prereq(o: Raw, level: number, className: string): { text: string; ok: boolean } {
  const parts: string[] = []
  let ok = true
  for (const p of (o.prerequisite ?? []) as Raw[]) {
    if (p.level) {
      const l = typeof p.level === 'number' ? p.level : Number(p.level.level)
      const cls = typeof p.level === 'object' ? p.level.class?.name : null
      if (!cls || cls === className) {
        if (l > level) ok = false
        parts.push(`${l}th level`.replace(/^1th/, '1st').replace(/^2th/, '2nd').replace(/^3th/, '3rd'))
      }
    }
    if (p.pact) parts.push(`Pact of the ${p.pact}`)
    if (p.patron) parts.push(`${p.patron} patron`)
    if (Array.isArray(p.spell)) parts.push(p.spell.map((x: unknown) => String(x).split('#')[0].split('|')[0]).join(', '))
    if (Array.isArray(p.feature)) parts.push(p.feature.join(', '))
  }
  return { text: parts.join('; '), ok }
}

/** A class's progression of optional features (the class's and its subclass's). */
function progressions(cls: Raw, sub: Raw | null): { name: string; featureType: string[]; progression: unknown }[] {
  return [...((cls.optionalfeatureProgression ?? []) as Raw[]), ...((sub?.optionalfeatureProgression ?? []) as Raw[])].filter((p) => p && Array.isArray(p.featureType)) as { name: string; featureType: string[]; progression: unknown }[]
}

const subOf = (cls: Raw, name: string | null | undefined) => (name ? (((cls.subclasses ?? []) as Raw[]).find((x) => x.name === name || x.shortName === name) ?? null) : null)

function subFeatures(cls: Raw, sub: Raw | null, level: number): Raw[] {
  if (!sub) return []
  return ((cls.subclassFeatures ?? []) as Raw[]).filter((f) => f.level === level && (f.subclassShortName === sub.shortName || f.subclassShortName === sub.name) && (!f.subclassSource || f.subclassSource === sub.source))
}

/** The level a class gains its subclass at (its first "gainSubclassFeature"). */
export function subclassLevel(cls: Raw): number | null {
  for (const f of (cls.classFeatures ?? []) as (string | Raw)[]) {
    if (typeof f === 'object' && f?.gainSubclassFeature) {
      const lvl = Number(String(f.classFeature ?? '').split('|')[3])
      if (lvl) return lvl
    }
  }
  return null
}

/** Is a spell on the class's list? (Older 5etools keep the list in the spell, newer in sources.json.) */
export function onList(spell: Entry, className: string, sources: Raw): boolean {
  const from = (spell.raw.classes?.fromClassList ?? []) as Raw[]
  if (from.some((c) => c.name === className)) return true
  const s = sources?.[spell.source]?.[spell.name]
  return ((s?.class ?? []) as Raw[]).some((c) => c.name === className)
}

/** The class's features at a level, for reading (and the subclass's, once there is one). */
export function featuresAt(cls: Raw, subclass: string | null | undefined, level: number): { name: string; text: string; sub?: boolean }[] {
  const feats = ((cls.features ?? []) as Raw[]).filter((f) => f.level === level)
  const subFeats = subFeatures(cls, subOf(cls, subclass), level)
  return [
    // The subclass's own features come in place of the class's "gain a subclass feature" line.
    ...feats.filter((f) => !(subFeats.length && /subclass feature/i.test(String(f.name)))).map((f) => ({ name: String(f.name), text: short(f, 600) })),
    ...subFeats.map((f) => ({ name: String(f.name), text: short(f, 600), sub: true })),
  ]
}

/** Everything a character chooses and learns at its next level. `subclass`: the one being chosen now. */
export async function levelOptions(s: Sheet, subclass?: string | null): Promise<LevelOptions> {
  const level = s.level + 1
  const base: LevelOptions = {
    level,
    className: s.class ?? '',
    hitDie: s.hitDie,
    avgHp: averageHp(s.hitDie),
    con: mod(s.abilities.con),
    features: [],
    asi: false,
    feats: [],
    subclass: null,
    choices: [],
    expertise: null,
    spells: null,
  }
  if (!s.class) return base
  const cls = (await find({ cat: 'class', name: s.class, source: s.classSource }).catch(() => null))?.raw ?? null
  if (!cls) return base
  const chosen = subclass ?? s.subclass ?? null
  const features = featuresAt(cls, chosen, level)
  const asi = features.some((f) => /ability score improvement/i.test(f.name))
  // Its subclass level, or later when it has none yet (a class that chooses at 1st level, say).
  const subLevel = subclassLevel(cls)
  const chooseSub = !s.subclass && subLevel != null && subLevel <= level

  // Class options: what the progression adds at this level.
  const choices = await choicesFor(s, cls, subOf(cls, chosen), level)

  // Expertise: each "Expertise" feature this level raises two proficient skills.
  const expertiseN = features.filter((f) => /^expertise$/i.test(f.name.trim())).length * 2
  const proficient = SKILLS.map(([k]) => k).filter((k) => s.skills[k] === 1)

  // Spells: new cantrips, and spells learned (known casters) or written in the spellbook.
  let spells: LevelOptions['spells'] = null
  const cantrips = Math.max(0, countAt(cls.cantripProgression, level) - countAt(cls.cantripProgression, level - 1))
  // Spells learned: a spellbook's fixed number, spells known (2014), or spells prepared (2024 classes).
  const progression = cls.spellsKnownProgression ?? cls.preparedSpellsProgression
  const known = cls.spellsKnownProgressionFixed
    ? countAt(cls.spellsKnownProgressionFixed, level)
    : Math.max(0, countAt(progression, level) - countAt(progression, level - 1))
  if (cantrips + known > 0) {
    const sl = slots(s.casting?.progression, level)
    const maxLevel = sl.pactLevel ?? sl.counts.reduce((m, n, i) => (n > 0 ? i + 1 : m), 0)
    const [list, sources] = await Promise.all([entries('spell').catch(() => [] as Entry[]), loadSpellSources()])
    const have = new Set(s.spells.map((x) => `${x.name}|${x.source}`))
    const options = list
      .filter((e) => onList(e, s.class!, sources) && !have.has(`${e.name}|${e.source}`))
      .map((e) => ({ name: e.name, source: e.source, level: Number(e.raw.level) || 0 }))
      .filter((e) => (e.level === 0 ? cantrips > 0 : known > 0 && e.level <= maxLevel))
      .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
    spells = { cantrips, spells: known, maxLevel, options }
  }

  return {
    ...base,
    features,
    asi,
    feats: asi
      ? (await entries('feat').catch(() => [] as Entry[])).filter((f) => !(s.feats ?? []).some((x) => x.name === f.name && x.source === f.source)).map((f) => ({ name: f.name, source: f.source, text: short(f.raw, 260) }))
      : [],
    subclass: chooseSub
      ? {
          title: String(cls.subclassTitle ?? 'Subclass'),
          options: await Promise.all(
            ((cls.subclasses ?? []) as Raw[]).map(async (x) => {
              // Only what this subclass adds (the class's own options are in `choices`).
              const own = (await choicesFor(s, cls, x, level)).filter((c) => !choices.some((y) => y.feature === c.feature))
              return { name: String(x.name), source: String(x.source ?? ''), text: subFeatures(cls, x, level).map((f) => `${f.name}: ${short(f, 200)}`).join(' ') || undefined, ...(own.length ? { choices: own } : {}) }
            }),
          ),
        }
      : null,
    choices,
    expertise: expertiseN ? { count: expertiseN, from: proficient } : null,
    spells,
  }
}

/** The class's (and subclass's) options a level adds: invocations, fighting styles, maneuvers… */
async function choicesFor(s: Sheet, cls: Raw, sub: Raw | null, level: number): Promise<LevelOptions['choices']> {
  const progs = progressions(cls, sub)
  const out: LevelOptions['choices'] = []
  if (!progs.length) return out
  const taken = new Set((s.levels ?? []).flatMap((l) => l.picks ?? []).map((p) => `${p.name}|${p.source}`))
  const all = await loadOptionalFeatures()
  for (const p of progs) {
    const count = countAt(p.progression, level) - countAt(p.progression, level - 1)
    if (count <= 0) continue
    const options = all
      .filter((o) => (o.featureType as string[] | undefined)?.some((t) => p.featureType.includes(t)) && !taken.has(`${o.name}|${o.source}`))
      .map((o) => ({ o, pre: prereq(o, level, s.class!) }))
      .filter((x) => x.pre.ok)
      .map(({ o, pre }) => ({ name: String(o.name), source: String(o.source ?? ''), text: short(o), prereq: pre.text || undefined }))
      .sort((a, b) => a.name.localeCompare(b.name))
    out.push({ feature: String(p.name), count, options })
  }
  return out
}

/** What's wrong with a choice (empty: it can be applied). */
export function checkChoice(o: LevelOptions, c: LevelChoice): string[] {
  const out: string[] = []
  // Hit points: the die (1 to its size) plus Constitution, at least 1.
  const lo = Math.max(1, 1 + o.con)
  const hi = Math.max(1, o.hitDie + o.con)
  if (!Number.isFinite(c.hp) || c.hp < lo || c.hp > hi) out.push(`${c.hp} hit points isn't possible with a d${o.hitDie} (${lo}–${hi}).`)
  if (o.subclass && !o.subclass.options.some((x) => x.name === c.subclass)) out.push(`Choose your ${o.subclass.title.toLowerCase()}.`)
  if (o.asi) {
    const total = Object.values(c.asi ?? {}).reduce((n, v) => n + (v ?? 0), 0)
    const feat = c.feat && o.feats.some((f) => f.name === c.feat!.name && f.source === c.feat!.source)
    if (!feat && (total !== 2 || Object.values(c.asi ?? {}).some((v) => (v ?? 0) > 2 || (v ?? 0) < 0))) out.push('Raise one score by 2 or two by 1, or take a feat.')
  }
  for (const ch of o.choices) {
    const picked = (c.picks ?? []).filter((p) => p.feature === ch.feature)
    if (picked.length !== ch.count) out.push(`Choose ${ch.count} of ${ch.feature}.`)
    if (picked.some((p) => !ch.options.some((x) => x.name === p.name && x.source === p.source))) out.push(`An option of ${ch.feature} isn't available.`)
  }
  if (o.expertise) {
    const ex = c.expertise ?? []
    if (ex.length !== Math.min(o.expertise.count, o.expertise.from.length) || ex.some((k) => !o.expertise!.from.includes(k)) || new Set(ex).size !== ex.length) out.push(`Choose ${o.expertise.count} skills for expertise.`)
  }
  if (o.spells) {
    const picked = (c.spells ?? []).map((x) => o.spells!.options.find((y) => y.name === x.name && y.source === x.source))
    if (picked.some((x) => !x)) out.push('A spell isn’t on the class’s list.')
    const nC = picked.filter((x) => x && x.level === 0).length
    const nS = picked.filter((x) => x && (x.level ?? 0) > 0).length
    if (nC !== Math.min(o.spells.cantrips, o.spells.options.filter((x) => x.level === 0).length)) out.push(`Choose ${o.spells.cantrips} cantrip${o.spells.cantrips > 1 ? 's' : ''}.`)
    if (nS !== Math.min(o.spells.spells, o.spells.options.filter((x) => (x.level ?? 0) > 0).length)) out.push(`Choose ${o.spells.spells} spell${o.spells.spells > 1 ? 's' : ''}.`)
  }
  return out
}

/** A checked choice as the level step the sheet records. */
export function stepFrom(o: LevelOptions, c: LevelChoice): LevelStep {
  const takeFeat = o.asi && c.feat && o.feats.some((f) => f.name === c.feat!.name && f.source === c.feat!.source)
  return {
    level: o.level,
    hp: Math.max(1, Math.round(c.hp)),
    how: c.how === 'roll' ? 'roll' : 'average',
    ...(o.asi && !takeFeat && c.asi ? { asi: c.asi } : {}),
    ...(takeFeat ? { feat: { name: c.feat!.name, source: c.feat!.source } } : {}),
    ...(o.subclass && c.subclass ? { subclass: c.subclass } : {}),
    ...(c.picks?.length ? { picks: c.picks.map((p) => ({ feature: p.feature, name: p.name, source: p.source })) } : {}),
    ...(c.expertise?.length ? { expertise: [...c.expertise] } : {}),
    ...(c.spells?.length ? { spells: c.spells.map((x) => ({ name: x.name, source: x.source })) } : {}),
    features: o.features.map((f) => f.name),
  }
}

/** Every class and subclass feature a character has, by level (for the players' sheet). */
export async function allFeatures(s: Sheet): Promise<{ level: number; name: string; sub?: boolean }[]> {
  if (!s.class) return []
  const cls = (await find({ cat: 'class', name: s.class, source: s.classSource }).catch(() => null))?.raw ?? null
  if (!cls) return []
  const out: { level: number; name: string; sub?: boolean }[] = []
  for (let l = 1; l <= s.level; l++) for (const f of featuresAt(cls, s.subclass, l)) if (!/ability score improvement/i.test(f.name)) out.push({ level: l, name: f.name, sub: f.sub })
  return out
}
