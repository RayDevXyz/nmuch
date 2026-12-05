import { about } from './tableCharacters'
import { fromSent, keyOf, level0Sheet, type SentSelection } from './creation'
import type { CreationPack, Loaded } from './creationData'
import { entries, type Entry, type Raw } from './fivee'
import { levelOptions, loadSpellSources, onList, type LevelOptions } from './levelOptions'
import type { CharacterRules } from './live'

/** Everything the character builder chooses from, from the DM's 5etools. */
export async function loadLibrary(): Promise<Loaded> {
  const get = (cat: 'race' | 'class' | 'background' | 'item' | 'feat' | 'spell') => entries(cat).catch((e) => (cat === 'class' ? Promise.reject(e) : ([] as Entry[])))
  const r = await Promise.allSettled([get('background'), get('class'), get('race'), get('item'), get('feat'), get('spell'), loadSpellSources()])
  const v = <T,>(i: number, empty: T): T => (r[i].status === 'fulfilled' ? (r[i] as PromiseFulfilledResult<T>).value : empty)
  const sources = v<Raw>(6, {})
  const races = v<Entry[]>(2, [])
  return {
    backgrounds: v<Entry[]>(0, []),
    classes: v<Entry[]>(1, []),
    races: races.filter((e) => !e.raw.parentRace),
    error: r[1].status === 'rejected' ? String((r[1] as PromiseRejectedResult).reason).replace(/^Error:\s*/, '') : null,
    lib: { races, items: v<Entry[]>(3, []), feats: v<Entry[]>(4, []), spells: v<Entry[]>(5, []), onList: (s, c) => onList(s, c, sources) },
  }
}

/** What a class asks for at 1st level. */
export const levelOne = (e: Entry): Promise<LevelOptions | null> => levelOptions(level0Sheet(e)).catch(() => null)

const allowed = (rules: CharacterRules) => (e: { source: string }) => !rules.sources || rules.sources.map((s) => s.toLowerCase()).includes(e.source.toLowerCase())
/** The entry with its long text cut to a few sentences. */
const brief = (e: Entry, max: number): Entry => ({ ...e, raw: { ...e.raw, entries: e.raw.entries ? [about(e.raw, max)] : undefined, fluff: undefined } })

/** The creation pack the table site's builder uses: the options the campaign allows, and what they refer to. */
export async function creationPack(rules: CharacterRules): Promise<CreationPack> {
  const l = await loadLibrary()
  if (l.error) throw new Error(`your 5etools isn't reachable: ${l.error}`)
  const ok = allowed(rules)
  const classes = l.classes.filter(ok)
  if (!classes.length) throw new Error(l.classes.length ? 'the books your rules allow have no classes' : 'your 5etools has no classes')
  const backgrounds = l.backgrounds.filter(ok)
  const top = l.races.filter(ok)
  const tops = new Set(top.map(keyOf))
  // Subraces and lineages of the allowed species come along (their own book may differ).
  const races = l.lib.races.filter((e) => (e.raw.parentRace ? tops.has(`${e.raw.parentRace}|${e.raw.parentSource}`) : tops.has(keyOf(e))))
  // Classes: what the builder reads (proficiencies, equipment, 1st-level features), not every level.
  const slimClass = (e: Entry): Entry => ({ ...e, raw: { ...e.raw, subclasses: undefined, subclassFeatures: undefined, classFeatures: undefined, fluff: undefined, features: ((e.raw.features ?? []) as Raw[]).filter((f) => f.level === 1) } })
  const level1: Record<string, LevelOptions | null> = {}
  for (const c of classes) level1[keyOf(c)] = await levelOne(c)
  const names = [...new Set(l.classes.map((c) => c.name))]
  const spells = l.lib.spells
    .filter((e) => Number(e.raw.level) <= 1)
    .map((e) => {
      const b = brief(e, 400)
      return { ...b, raw: { name: e.raw.name, source: e.raw.source, level: e.raw.level, school: e.raw.school, entries: b.raw.entries, classes: { fromClassList: names.filter((n) => l.lib.onList(e, n)).map((name) => ({ name })) } } }
    })
  return {
    v: 1,
    backgrounds,
    classes: classes.map(slimClass),
    races,
    items: l.lib.items.filter((e) => !e.raw.rarity || e.raw.rarity === 'none').map((e) => brief(e, 200)),
    feats: l.lib.feats.map((e) => brief(e, 500)),
    spells,
    level1,
  }
}

/** A selection sent from the table site, with its entries found again in the DM's 5etools. */
export async function selectionFrom(sent: SentSelection, player: string) {
  const l = await loadLibrary()
  const sel = fromSent(sent, l, null, player)
  if (sel.cls) sel.level1 = await levelOne(sel.cls)
  return { sel, lib: l.lib }
}
