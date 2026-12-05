import type { Library } from './creation'
import type { Entry, Raw } from './fivee'
import type { LevelOptions } from './levelOptions'

/**
 * What the character builder chooses from. BrainWaves loads it from 5etools; the table site gets
 * it as a "creation pack" the DM's BrainWaves sends (see creationLibrary.ts), so players build
 * with the same rules without 5etools.
 */
export interface Loaded {
  lib: Library
  backgrounds: Entry[]
  classes: Entry[]
  /** The species to pick from (subraces and lineages are chosen in a pop-up). */
  races: Entry[]
  error: string | null
}

export interface CreationPack {
  v: 1
  backgrounds: Entry[]
  classes: Entry[]
  /** Every species, subraces included. */
  races: Entry[]
  /** Mundane items (starting equipment). */
  items: Entry[]
  feats: Entry[]
  /** Cantrips and 1st-level spells, each with the classes whose list has it (`raw.classes.fromClassList`). */
  spells: Entry[]
  /** What each class asks for at 1st level, by "name|source". */
  level1: Record<string, LevelOptions | null>
}

const onPackList = (spell: Entry, className: string) => ((spell.raw.classes?.fromClassList ?? []) as Raw[]).some((c) => c.name === className)

export function loadedFromPack(p: CreationPack): Loaded {
  return {
    backgrounds: p.backgrounds,
    classes: p.classes,
    races: p.races.filter((e) => !e.raw.parentRace),
    error: null,
    lib: { races: p.races, items: p.items, feats: p.feats, spells: p.spells, onList: onPackList },
  }
}
