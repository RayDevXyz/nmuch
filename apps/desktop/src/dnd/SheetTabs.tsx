import { Plus, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { sheetDetails, STANDARD_ACTIONS, type Details } from './sheetDetails'
import type { Sheet } from './rules'

/**
 * The full character sheet's own parts (D&D Beyond style): Actions, the Background and Notes
 * tabs, and the proficiencies, senses and defenses beside the skills. The details come from
 * sheetDetails.ts (worked out from the DM's 5etools).
 */

type Update = (fn: (s: Sheet) => Sheet) => void

/** The sheet's details, worked out again a moment after it changes. */
export function useDetails(s: Sheet | null): Details | null {
  const [d, setD] = useState<Details | null>(null)
  const key = s ? JSON.stringify([s.class, s.subclass, s.race, s.background, s.level, s.abilities, s.skills, s.inventory, s.spells, s.feats, s.proficiencies, s.defenses, s.casting]) : ''
  useEffect(() => {
    if (!s) return
    let live = true
    const t = setTimeout(() => void sheetDetails(s).then((x) => live && setD(x), () => {}), 150)
    return () => {
      live = false
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return d
}

// ---------------------------------------------------------------- Actions

const WHEN: Record<string, string> = { action: 'Actions', bonus: 'Bonus actions', reaction: 'Reactions', other: 'Other (once per turn, on a hit…)' }

export function ActionsTab({ details: d }: { details: Details | null }) {
  if (!d) return <p className="cs-empty">Working out the attacks…</p>
  return (
    <div className="cs-actions">
      <h4 className="cs-h">Attacks</h4>
      <table className="cs-attacks">
        <thead>
          <tr>
            <th>Attack</th>
            <th>Range</th>
            <th>Hit / DC</th>
            <th>Damage</th>
          </tr>
        </thead>
        <tbody>
          {d.attacks.map((a, i) => (
            <tr key={`${a.name}-${i}`} className={`atk-${a.kind}`}>
              <td>
                <b>{a.name}</b>
                {a.notes && <small>{a.notes}</small>}
              </td>
              <td>{a.range}</td>
              <td className="cs-atk-hit">{a.hit}</td>
              <td>{a.damage}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {d.spellcasting && (
        <p className="cs-casting-line">
          Spellcasting ({d.spellcasting.ability}): save DC <b>{d.spellcasting.dc}</b>, attack <b>{d.spellcasting.attack}</b>
        </p>
      )}
      {(['action', 'bonus', 'reaction', 'other'] as const).map((w) => {
        const list = d.actions.filter((a) => a.when === w)
        if (!list.length) return null
        return (
          <div key={w}>
            <h4 className="cs-h">{WHEN[w]}</h4>
            {list.map((a, i) => (
              <div key={`${a.name}-${i}`} className="cs-action">
                <b>{a.name}</b> <small>{a.from}</small>
                <p>{a.text}</p>
              </div>
            ))}
          </div>
        )
      })}
      <details className="cs-feature">
        <summary>Actions anyone can take in combat</summary>
        <ul className="cs-standard">
          {STANDARD_ACTIONS.map(([n, t]) => (
            <li key={n}>
              <b>{n}.</b> {t}
            </li>
          ))}
        </ul>
      </details>
    </div>
  )
}

// ---------------------------------------------------------------- proficiencies, senses, defenses

function TagList({ label, items, onAdd, onRemove, extra }: { label: string; items: string[]; extra: string[]; onAdd?: (v: string) => void; onRemove?: (v: string) => void }) {
  const [v, setV] = useState('')
  return (
    <div className="cs-tags">
      <span className="cs-tags-label">{label}</span>
      <span className="cs-tags-list">
        {items.length === 0 && <em className="cs-faint">—</em>}
        {items.map((x) => (
          <span key={x} className="cs-tag">
            {x}
            {onRemove && extra.includes(x) && (
              <button aria-label={`Remove ${x}`} onClick={() => onRemove(x)}>
                <X size={10} />
              </button>
            )}
          </span>
        ))}
        {onAdd && (
          <input
            className="cs-tag-add"
            placeholder="+ add"
            value={v}
            onChange={(e) => setV(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && v.trim()) {
                onAdd(v.trim())
                setV('')
              }
            }}
          />
        )}
      </span>
    </div>
  )
}

export function ProfBox({ sheet: s, details: d, update, editable }: { sheet: Sheet; details: Details | null; update: Update; editable: boolean }) {
  if (!d) return null
  const edit = (k: 'armor' | 'weapons' | 'tools' | 'languages') =>
    editable
      ? {
          onAdd: (v: string) => update((x) => ({ ...x, proficiencies: { ...x.proficiencies, [k]: [...new Set([...(x.proficiencies?.[k] ?? []), v])] } })),
          onRemove: (v: string) => update((x) => ({ ...x, proficiencies: { ...x.proficiencies, [k]: (x.proficiencies?.[k] ?? []).filter((y) => y !== v) } })),
        }
      : {}
  return (
    <>
      <div className="cs-parch-title">✦ Proficiencies &amp; Languages</div>
      <TagList label="Armor" items={d.proficiencies.armor} extra={s.proficiencies?.armor ?? []} {...edit('armor')} />
      <TagList label="Weapons" items={d.proficiencies.weapons} extra={s.proficiencies?.weapons ?? []} {...edit('weapons')} />
      <TagList label="Tools" items={d.proficiencies.tools} extra={s.proficiencies?.tools ?? []} {...edit('tools')} />
      <TagList label="Languages" items={d.proficiencies.languages} extra={s.proficiencies?.languages ?? []} {...edit('languages')} />
      <div className="cs-parch-title">✦ Senses</div>
      <ul className="cs-checks cs-senses">
        {d.senses.map((x) => (
          <li key={x.name}>
            <span>{x.name}</span>
            <b>{x.value}</b>
          </li>
        ))}
      </ul>
      <div className="cs-parch-title">✦ Defenses</div>
      <TagList
        label=""
        items={d.defenses}
        extra={s.defenses ?? []}
        {...(editable
          ? {
              onAdd: (v: string) => update((x) => ({ ...x, defenses: [...new Set([...(x.defenses ?? []), v])] })),
              onRemove: (v: string) => update((x) => ({ ...x, defenses: (x.defenses ?? []).filter((y) => y !== v) })),
            }
          : {})}
      />
    </>
  )
}

// ---------------------------------------------------------------- Background and Notes

function Field({ label, value, onChange, rows = 3, suggestions, placeholder }: { label: string; value: string; onChange?: (v: string) => void; rows?: number; suggestions?: string[]; placeholder?: string }) {
  return (
    <label className="cs-field">
      <span className="cs-field-label">
        {label}
        {onChange && suggestions && suggestions.length > 0 && (
          <select
            className="cs-suggest"
            value=""
            aria-label={`Suggested ${label.toLowerCase()}`}
            onChange={(e) => e.target.value && onChange(value ? `${value}\n${e.target.value}` : e.target.value)}
          >
            <option value="">Suggestions…</option>
            {suggestions.map((x, i) => (
              <option key={i} value={x}>
                {x.length > 90 ? `${x.slice(0, 90)}…` : x}
              </option>
            ))}
          </select>
        )}
      </span>
      {onChange ? <textarea rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} /> : <p className="cs-field-text">{value || <em className="cs-faint">—</em>}</p>}
    </label>
  )
}

export function BackgroundTab({ sheet: s, details: d, update, editable }: { sheet: Sheet; details: Details | null; update: Update; editable: boolean }) {
  const p = s.personality ?? {}
  const a = s.appearance ?? {}
  const setP = (k: keyof NonNullable<Sheet['personality']>) => (editable ? (v: string) => update((x) => ({ ...x, personality: { ...x.personality, [k]: v } })) : undefined)
  const setA = (k: keyof NonNullable<Sheet['appearance']>) => (v: string) => update((x) => ({ ...x, appearance: { ...x.appearance, [k]: v } }))
  return (
    <div className="cs-background">
      <p className="cs-bg-line">
        <b>{s.background || 'No background'}</b>
        {s.alignment && <> · {s.alignment}</>}
        {s.faith && <> · {s.faith}</>}
      </p>
      <div className="cs-bg-grid">
        <Field label="Personality traits" value={p.traits ?? ''} onChange={setP('traits')} suggestions={d?.suggestions.traits} />
        <Field label="Ideals" value={p.ideals ?? ''} onChange={setP('ideals')} suggestions={d?.suggestions.ideals} />
        <Field label="Bonds" value={p.bonds ?? ''} onChange={setP('bonds')} suggestions={d?.suggestions.bonds} />
        <Field label="Flaws" value={p.flaws ?? ''} onChange={setP('flaws')} suggestions={d?.suggestions.flaws} />
      </div>
      <h4 className="cs-h">Appearance</h4>
      <div className="cs-appearance">
        {(['gender', 'age', 'height', 'weight', 'eyes', 'hair', 'skin'] as const).map((k) => (
          <label key={k}>
            <span>{k[0].toUpperCase() + k.slice(1)}</span>
            {editable ? <input value={a[k] ?? ''} onChange={(e) => setA(k)(e.target.value)} /> : <b>{a[k] || '—'}</b>}
          </label>
        ))}
        <label>
          <span>Faith</span>
          {editable ? <input value={s.faith ?? ''} onChange={(e) => update((x) => ({ ...x, faith: e.target.value }))} /> : <b>{s.faith || '—'}</b>}
        </label>
      </div>
      <Field label="Backstory" rows={8} value={s.backstory ?? ''} onChange={editable ? (v) => update((x) => ({ ...x, backstory: v })) : undefined} placeholder="Where they come from, what they want…" />
    </div>
  )
}

export function NotesTab({ sheet: s, update, editable }: { sheet: Sheet; update: Update; editable: boolean }) {
  const n = s.notes ?? {}
  const set = (k: keyof NonNullable<Sheet['notes']>) => (editable ? (v: string) => update((x) => ({ ...x, notes: { ...x.notes, [k]: v } })) : undefined)
  return (
    <div className="cs-notes">
      <Field label="Organizations" value={n.organizations ?? ''} onChange={set('organizations')} />
      <Field label="Allies" value={n.allies ?? ''} onChange={set('allies')} />
      <Field label="Enemies" value={n.enemies ?? ''} onChange={set('enemies')} />
      <Field label="Other notes" rows={6} value={n.other ?? ''} onChange={set('other')} />
    </div>
  )
}

/** An item's or a spell's line, opened to read its details. */
export function DetailLine({ title, meta, text, children }: { title: React.ReactNode; meta?: string; text?: string; children?: React.ReactNode }) {
  return (
    <details className="cs-detail">
      <summary>
        {title}
        {meta && <small className="cs-detail-meta">{meta}</small>}
      </summary>
      {children}
      {text && (
        <div className="cs-detail-text">
          {text.split('\n\n').map((t, i) => (
            <p key={i}>{t}</p>
          ))}
        </div>
      )}
    </details>
  )
}

export { Plus }
