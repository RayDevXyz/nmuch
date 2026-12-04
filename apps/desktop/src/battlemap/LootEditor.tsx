import { Coins, Dices, Gem, Minus, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type * as Y from 'yjs'
import { openCompendium } from '../dnd/Compendium'
import { updateElements, type PropEl } from '../edgeless/model'
import { toast } from '../state/store'
import { COINS, emptyLoot, lootTables, mergeLoot, rollTreasure, type Coin, type Loot, type LootTables } from './loot'

/**
 * The loot in a prop (a chest, sacks, a fallen foe): items from the compendium or typed, coins,
 * or treasure rolled on the DMG's tables. Players who find it on the table site take it into
 * their character's inventory.
 */
export function LootEditor({ doc, el }: { doc: Y.Doc; el: PropEl }) {
  const loot = el.loot
  const [custom, setCustom] = useState('')
  const [tables, setTables] = useState<LootTables | null>(null)
  const [roll, setRoll] = useState('')
  useEffect(() => {
    if (loot) void lootTables().then(setTables, () => setTables({ individual: [], hoard: [], magic: [] }))
  }, [!!loot])
  const save = (l: Loot | undefined) => updateElements(doc, { [el.id]: { loot: l } })

  if (!loot)
    return (
      <div className="sc-row">
        <button className="sc-btn" onClick={() => save(emptyLoot())} title="Put treasure in it: players who find it take it into their inventory">
          <Gem size={13} /> Make it loot
        </button>
      </div>
    )
  const setQty = (i: number, qty: number) => save({ ...loot, items: loot.items.map((it, j) => (j === i ? { ...it, qty } : it)).filter((it) => it.qty > 0) })
  const add = (name: string, source?: string) => save(mergeLoot(loot, { items: [{ name, ...(source ? { source } : {}), qty: 1 }], coins: {} }))
  const doRoll = async () => {
    if (!roll) return
    try {
      const got = await rollTreasure(roll)
      save(mergeLoot(loot, got))
      const coins = COINS.filter((c) => got.coins[c]).map((c) => `${got.coins[c]} ${c}`)
      toast(`Rolled: ${[...coins, ...got.items.map((i) => `${i.qty > 1 ? `${i.qty}× ` : ''}${i.name}`)].join(', ') || 'nothing'}`)
    } catch (e) {
      toast(String(e).replace(/^Error:\s*/, ''))
    }
  }
  return (
    <div className="loot-ed">
      <div className="loot-head">
        <b>
          <Gem size={13} /> Loot
        </b>
        <label className="loot-find" title="Players see a glint where it is (once they can see that spot) and take what's in it">
          <input type="checkbox" checked={loot.findable !== false} onChange={(e) => save({ ...loot, findable: e.target.checked })} /> Players can find it
        </label>
      </div>
      <ul className="loot-items">
        {loot.items.map((it, i) => (
          <li key={`${it.name}-${i}`}>
            <span>
              {it.name}
              {it.note && <small> ({it.note})</small>}
            </span>
            <span className="loot-qty">
              <button className="sc-icon" aria-label="One less" onClick={() => setQty(i, it.qty - 1)}>
                <Minus size={11} />
              </button>
              {it.qty}
              <button className="sc-icon" aria-label="One more" onClick={() => setQty(i, it.qty + 1)}>
                <Plus size={11} />
              </button>
            </span>
          </li>
        ))}
        {loot.items.length === 0 && <li className="sc-hint">No items yet.</li>}
      </ul>
      <div className="sc-row">
        <button className="sc-btn" onClick={() => openCompendium({ cats: ['item'], title: 'Put an item in the loot', onPick: (r) => add(r.name, r.source) })}>
          <Plus size={12} /> Item
        </button>
        <input
          className="sc-input"
          placeholder="Or type one (a key, a letter…)"
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && custom.trim()) {
              add(custom.trim())
              setCustom('')
            }
          }}
        />
      </div>
      <div className="loot-coins">
        <Coins size={13} />
        {COINS.map((c) => (
          <label key={c}>
            <input
              type="number"
              min={0}
              value={loot.coins[c] ?? 0}
              onChange={(e) => save({ ...loot, coins: { ...loot.coins, [c]: Math.max(0, Number(e.target.value) || 0) } as Partial<Record<Coin, number>> })}
            />
            <span>{c}</span>
          </label>
        ))}
      </div>
      {tables && (tables.individual.length > 0 || tables.magic.length > 0) && (
        <div className="sc-row">
          <select className="sc-input" value={roll} onChange={(e) => setRoll(e.target.value)} aria-label="Roll treasure">
            <option value="">Roll treasure…</option>
            <optgroup label="Individual treasure (coins)">
              {tables.individual.map((n) => (
                <option key={n} value={`individual|${n}`}>
                  {n}
                </option>
              ))}
            </optgroup>
            <optgroup label="Treasure hoard">
              {tables.hoard.map((n) => (
                <option key={n} value={`hoard|${n}`}>
                  Hoard: {n}
                </option>
              ))}
            </optgroup>
            <optgroup label="Magic items">
              {tables.magic.map((n) => (
                <option key={n} value={`magic|${n}`}>
                  {n}
                </option>
              ))}
            </optgroup>
          </select>
          <button className="sc-btn" disabled={!roll} onClick={() => void doRoll()}>
            <Dices size={12} /> Roll
          </button>
        </div>
      )}
      <div className="sc-row">
        <button className="sc-btn" onClick={() => save(undefined)} title="It's just a prop again">
          <Trash2 size={12} /> No loot
        </button>
      </div>
    </div>
  )
}
