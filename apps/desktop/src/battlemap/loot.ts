import { fetchData, type Raw } from '../dnd/fivee'
import { plainText } from '../dnd/render'

/**
 * Loot on a battle map: a prop (a chest, sacks, a body) that holds items and coins. Players who
 * find it on the table site take them into their character's inventory. Treasure can be rolled
 * from the DM's 5etools loot tables (data/loot.json: the DMG's individual treasure, hoards, gems,
 * art objects and magic item tables A–I).
 */

export type Coin = 'cp' | 'sp' | 'ep' | 'gp' | 'pp'
export const COINS: Coin[] = ['pp', 'gp', 'ep', 'sp', 'cp']

export interface LootItem {
  name: string
  source?: string
  qty: number
  /** A word on it ("worth 50 gp", "engraved"). */
  note?: string
}
export interface Loot {
  items: LootItem[]
  coins: Partial<Record<Coin, number>>
  /** Players can find it (off: it waits, out of sight). */
  findable?: boolean
}

export const emptyLoot = (): Loot => ({ items: [], coins: {}, findable: true })
export const lootCount = (l: Loot | undefined) => (l ? l.items.reduce((n, i) => n + i.qty, 0) + (Object.values(l.coins).some((c) => (c ?? 0) > 0) ? 1 : 0) : 0)

/** Roll "3d6*100", "2d4", "10" (a d100 for tables). */
export function rollDice(expr: string): number {
  const m = /^\s*(\d*)d(\d+)\s*(?:\*\s*(\d+))?\s*$/i.exec(expr)
  if (!m) return Math.max(0, Number(expr) || 0)
  const n = Number(m[1] || 1)
  let t = 0
  for (let i = 0; i < n; i++) t += 1 + Math.floor(Math.random() * Number(m[2]))
  return t * Number(m[3] || 1)
}
const d100 = () => 1 + Math.floor(Math.random() * 100)
const pick = (table: Raw[], r = d100()): Raw | undefined => table.find((x) => r >= x.min && r <= (x.max ?? x.min))

/** "{@item Potion of Healing|DMG}" → its name and source. */
function itemRef(s: string): LootItem {
  const m = /\{@item ([^}|]+)(?:\|([^}|]*))?(?:\|[^}]*)?\}(.*)$/.exec(s)
  if (!m) return { name: plainText(s).trim(), qty: 1 }
  const note = m[3]?.trim().replace(/^\(|\)$/g, '')
  return { name: m[1].trim().replace(/^\w/, (c) => c.toUpperCase()), source: m[2] || 'DMG', qty: 1, ...(note ? { note } : {}) }
}

let tables: Promise<Raw> | null = null
const load = () => (tables ??= (fetchData('data/loot.json') as Promise<Raw>).catch((e) => ((tables = null), Promise.reject(e))))

const dmg = (t: Raw) => t.source === 'DMG'

export interface LootTables {
  individual: string[]
  hoard: string[]
  magic: string[]
}

/** The tables there are to roll on. */
export async function lootTables(): Promise<LootTables> {
  const d = await load()
  return {
    // The 2014 DMG's tables (the 2024 ones come in another shape); hoards roll on its tables A–I.
    individual: ((d.individual ?? []) as Raw[]).filter(dmg).map((t) => String(t.name)),
    hoard: ((d.hoard ?? []) as Raw[]).filter(dmg).map((t) => String(t.name)),
    magic: ((d.magicItems ?? []) as Raw[]).filter((t) => t.source === 'DMG').map((t) => String(t.name)),
  }
}

function rollMagic(d: Raw, type: string): LootItem | null {
  const t = ((d.magicItems ?? []) as Raw[]).find((x) => x.type === type && x.source === 'DMG') ?? ((d.magicItems ?? []) as Raw[]).find((x) => x.type === type)
  const row = t && pick(t.table as Raw[])
  if (!row) return null
  if (row.item) return itemRef(String(row.item))
  if (row.table) {
    const sub = pick(row.table as Raw[])
    if (sub?.item) return itemRef(String(sub.item))
  }
  // "Choose from" a group or a generic variant ("+1 Weapon", "Potion of Resistance").
  const from = (row.choose?.fromGroup ?? row.choose?.fromGeneric ?? []) as string[]
  if (from.length) {
    const [name, source] = String(from[Math.floor(Math.random() * from.length)]).split('|')
    return { name, source: source || 'DMG', qty: 1 }
  }
  return null
}

function rollGems(d: Raw, key: 'gems' | 'artObjects', type: number, amount: string): LootItem[] {
  const t = ((d[key] ?? []) as Raw[]).find((x) => x.type === type && dmg(x)) ?? ((d[key] ?? []) as Raw[]).find((x) => x.type === type)
  if (!t) return []
  const out = new Map<string, LootItem>()
  for (let i = rollDice(amount); i > 0; i--) {
    const it = itemRef(String(t.table[Math.floor(Math.random() * t.table.length)]))
    it.note = [it.note, `${type} gp ${key === 'gems' ? 'gem' : 'art object'}`].filter(Boolean).join(', ')
    const k = it.name
    out.set(k, { ...it, qty: (out.get(k)?.qty ?? 0) + 1 })
  }
  return [...out.values()]
}

/** Roll on a table: "individual|Challenge 0-4", "hoard|Challenge 5-10" or "magic|Magic Item Table A". */
export async function rollTreasure(which: string): Promise<Loot> {
  const d = await load()
  const [kind, name] = which.split('|')
  const loot = emptyLoot()
  const addCoins = (c: Raw | undefined) => {
    for (const [k, v] of Object.entries(c ?? {})) loot.coins[k as Coin] = (loot.coins[k as Coin] ?? 0) + rollDice(String(v))
  }
  if (kind === 'individual') {
    const t = ((d.individual ?? []) as Raw[]).find((x) => x.name === name && dmg(x))
    addCoins(t && pick(t.table as Raw[])?.coins)
  } else if (kind === 'hoard') {
    const t = ((d.hoard ?? []) as Raw[]).find((x) => x.name === name && dmg(x))
    if (t) {
      addCoins(t.coins)
      const row = pick(t.table as Raw[]) ?? {}
      if (row.gems) loot.items.push(...rollGems(d, 'gems', row.gems.type, row.gems.amount))
      if (row.artObjects) loot.items.push(...rollGems(d, 'artObjects', row.artObjects.type, row.artObjects.amount))
      for (const m of (row.magicItems ?? []) as Raw[])
        for (let i = rollDice(String(m.amount ?? '1')); i > 0; i--) {
          const it = rollMagic(d, String(m.type))
          if (it) loot.items.push(it)
        }
    }
  } else if (kind === 'magic') {
    const t = ((d.magicItems ?? []) as Raw[]).find((x) => x.name === name)
    const it = t ? rollMagic(d, String(t.type)) : null
    if (it) loot.items.push(it)
  }
  return loot
}

/** Put loot together: the same item counts up. */
export function mergeLoot(a: Loot, b: Loot): Loot {
  const items = [...a.items.map((i) => ({ ...i }))]
  for (const it of b.items) {
    const same = items.find((x) => x.name === it.name && (x.source ?? '') === (it.source ?? '') && (x.note ?? '') === (it.note ?? ''))
    if (same) same.qty += it.qty
    else items.push({ ...it })
  }
  const coins = { ...a.coins }
  for (const c of COINS) if (b.coins[c]) coins[c] = (coins[c] ?? 0) + (b.coins[c] ?? 0)
  return { ...a, items, coins }
}
