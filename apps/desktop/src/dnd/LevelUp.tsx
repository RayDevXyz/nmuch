import { ArrowUpCircle, Dices, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { ABILITIES, ABILITY_NAME, entries, find, levelLabel, mod, signed, type Ability, type Entry, type Raw } from './fivee'
import { Entries } from './render'
import { applyLevelUp, averageHp, slots, type LevelStep, type Sheet } from './rules'

/**
 * Level up, the way it's done at the table: hit points (the average or a roll), the subclass when
 * the class gives one, an Ability Score Improvement or a feat when the level brings one, and the
 * new features and spell slots to read. Nothing changes until "Level up".
 */

interface ClassLevel {
  features: { name: string; entries: unknown; sub?: boolean }[]
  asi: boolean
  /** The class chooses its subclass at this level (and hasn't). */
  chooseSubclass: boolean
  subclassTitle: string
  subclasses: Raw[]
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

function classLevel(cls: Raw | null, s: Sheet, level: number, chosen: string | null): ClassLevel {
  if (!cls) return { features: [], asi: false, chooseSubclass: false, subclassTitle: 'Subclass', subclasses: [] }
  const feats = ((cls.features ?? []) as Raw[]).filter((f) => f.level === level)
  const subLevel = subclassLevel(cls)
  const sub = chosen ?? s.subclass
  const subRaw = ((cls.subclasses ?? []) as Raw[]).find((x) => x.name === sub || x.shortName === sub)
  const subFeats = subRaw ? ((cls.subclassFeatures ?? []) as Raw[]).filter((f) => f.level === level && (f.subclassShortName === subRaw.shortName || f.subclassShortName === subRaw.name) && (!f.subclassSource || f.subclassSource === subRaw.source)) : []
  return {
    // The subclass's own features come in place of the class's "gain a subclass feature" line.
    features: [...feats.filter((f) => !(subFeats.length && /subclass feature/i.test(String(f.name)))).map((f) => ({ name: String(f.name), entries: f.entries })), ...subFeats.map((f) => ({ name: String(f.name), entries: f.entries, sub: true }))],
    asi: feats.some((f) => /ability score improvement/i.test(String(f.name))),
    chooseSubclass: !s.subclass && subLevel === level,
    subclassTitle: String(cls.subclassTitle ?? 'Subclass'),
    subclasses: (cls.subclasses ?? []) as Raw[],
  }
}

export function LevelUpDialog({ sheet: s, onDone, onClose }: { sheet: Sheet; onDone: (next: Sheet) => void; onClose: () => void }) {
  const next = s.level + 1
  const [cls, setCls] = useState<Raw | null>(null)
  const [loading, setLoading] = useState(!!s.class)
  const [hpHow, setHpHow] = useState<'average' | 'roll'>('average')
  const [roll, setRoll] = useState<number | null>(null)
  const [subclass, setSubclass] = useState<string | null>(null)
  const [asiMode, setAsiMode] = useState<'two' | 'split' | 'feat'>('two')
  const [one, setOne] = useState<Ability | null>(null)
  const [two, setTwo] = useState<[Ability | null, Ability | null]>([null, null])
  const [feat, setFeat] = useState<Entry | null>(null)
  const [featQ, setFeatQ] = useState('')
  const [feats, setFeats] = useState<Entry[] | null>(null)

  useEffect(() => {
    if (!s.class) return
    void find({ cat: 'class', name: s.class, source: s.classSource }).then(
      (e) => (setCls(e?.raw ?? null), setLoading(false)),
      () => setLoading(false),
    )
  }, [s.class, s.classSource])
  const lv = useMemo(() => classLevel(cls, s, next, subclass), [cls, s, next, subclass])
  useEffect(() => {
    if (lv.asi && asiMode === 'feat' && !feats) void entries('feat').then(setFeats, () => setFeats([]))
  }, [lv.asi, asiMode, feats])

  const con = mod(s.abilities.con)
  const avg = averageHp(s.hitDie)
  const hpDie = hpHow === 'average' ? avg : roll
  const asi: Partial<Record<Ability, number>> | undefined = !lv.asi
    ? undefined
    : asiMode === 'two' && one
      ? { [one]: 2 }
      : asiMode === 'split' && two[0] && two[1] && two[0] !== two[1]
        ? { [two[0]]: 1, [two[1]]: 1 }
        : undefined
  const asiDone = !lv.asi || (asiMode === 'feat' ? !!feat : !!asi)
  const subDone = !lv.chooseSubclass || !!subclass
  const ready = hpDie != null && asiDone && subDone
  // Con raised now counts for this level's hit points too.
  const conAfter = mod(Math.min(20, s.abilities.con + (asi?.con ?? 0)))
  const hpGain = hpDie == null ? null : Math.max(1, hpDie + con) + (conAfter - con) * next

  const before = slots(s.casting?.progression, s.level)
  const after = slots(s.casting?.progression, next)
  const newSlots = after.counts.map((n, i) => n - (before.counts[i] ?? 0)).map((n, i) => (n > 0 ? `${n} × ${levelLabel(i + 1)}` : '')).filter(Boolean)

  const go = () => {
    if (!ready || hpDie == null) return
    const step: LevelStep = {
      level: next,
      hp: Math.max(1, hpDie + con),
      how: hpHow,
      ...(asi && asiMode !== 'feat' ? { asi } : {}),
      ...(asiMode === 'feat' && feat && lv.asi ? { feat: { name: feat.name, source: feat.source } } : {}),
      ...(subclass ? { subclass } : {}),
    }
    onDone(applyLevelUp(s, step))
  }

  const featList = (feats ?? []).filter((f) => !featQ || f.name.toLowerCase().includes(featQ.toLowerCase())).slice(0, 60)

  return createPortal(
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="fv-compendium cw lu dnd-theme" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Level up">
        <header className="fv-comp-head">
          <ArrowUpCircle size={18} />
          <span className="fv-comp-title">
            Level {next}
            {s.class ? ` ${s.class}` : ''}
          </span>
          <button className="fv-icon" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </header>
        <div className="cw-body">
          <section className="cw-step">
            <h3>
              I · Hit points <small>d{s.hitDie} {signed(con)} Con</small>
            </h3>
            <div className="cw-methods">
              <button className={`fv-chip ${hpHow === 'average' ? 'on' : ''}`} onClick={() => setHpHow('average')}>
                Take the average: {avg}
              </button>
              <button
                className={`fv-chip ${hpHow === 'roll' ? 'on' : ''}`}
                onClick={() => {
                  setHpHow('roll')
                  setRoll(1 + Math.floor(Math.random() * s.hitDie))
                }}
              >
                <Dices size={13} /> Roll d{s.hitDie}
                {hpHow === 'roll' && roll != null ? `: ${roll}` : ''}
              </button>
              {hpHow === 'roll' && (
                <input
                  className="lu-roll"
                  type="number"
                  min={1}
                  max={s.hitDie}
                  value={roll ?? ''}
                  title="Or type the roll from your own dice"
                  onChange={(e) => setRoll(Math.max(1, Math.min(s.hitDie, Number(e.target.value) || 1)))}
                />
              )}
              {hpGain != null && (
                <span className="cw-points">
                  +{hpGain} hit points → {s.hp.max + hpGain}
                </span>
              )}
            </div>
          </section>

          {lv.chooseSubclass && (
            <section className="cw-step">
              <h3>
                II · {lv.subclassTitle} <small>your class chooses its path at level {next}</small>
              </h3>
              <div className="cw-options">
                {lv.subclasses.map((x) => (
                  <button key={`${x.name}|${x.source}`} className={`cw-option ${subclass === x.name ? 'on' : ''}`} onClick={() => setSubclass(x.name)}>
                    <strong>{x.name}</strong>
                    <span>{x.source}</span>
                  </button>
                ))}
              </div>
              {!lv.subclasses.length && <p className="cw-detail">Your 5etools lists no subclasses for this class: type one on the sheet later.</p>}
            </section>
          )}

          {lv.asi && (
            <section className="cw-step">
              <h3>
                {lv.chooseSubclass ? 'III' : 'II'} · Ability Score Improvement <small>or a feat</small>
              </h3>
              <div className="cw-methods">
                <button className={`fv-chip ${asiMode === 'two' ? 'on' : ''}`} onClick={() => setAsiMode('two')}>
                  +2 to one score
                </button>
                <button className={`fv-chip ${asiMode === 'split' ? 'on' : ''}`} onClick={() => setAsiMode('split')}>
                  +1 to two scores
                </button>
                <button className={`fv-chip ${asiMode === 'feat' ? 'on' : ''}`} onClick={() => setAsiMode('feat')}>
                  A feat
                </button>
              </div>
              {asiMode !== 'feat' ? (
                <div className="cw-abilities lu-abilities">
                  {ABILITIES.map((a) => {
                    const picked = asiMode === 'two' ? one === a : two.includes(a)
                    const add = asiMode === 'two' ? (one === a ? 2 : 0) : two.filter((x) => x === a).length
                    const max = s.abilities[a] >= 20
                    return (
                      <button
                        key={a}
                        className={`lu-ability ${picked ? 'on' : ''}`}
                        disabled={max && !picked}
                        title={max ? 'Already 20' : undefined}
                        onClick={() => {
                          if (asiMode === 'two') setOne(one === a ? null : a)
                          else setTwo(two.includes(a) ? (two.map((x) => (x === a ? null : x)) as [Ability | null, Ability | null]) : two[0] ? [two[0], a] : [a, two[1]])
                        }}
                      >
                        <span>{ABILITY_NAME[a].slice(0, 3)}</span>
                        <b>{Math.min(20, s.abilities[a] + add)}</b>
                        <small>{signed(mod(Math.min(20, s.abilities[a] + add)))}</small>
                      </button>
                    )
                  })}
                </div>
              ) : (
                <>
                  <input className="cw-filter" placeholder="Find a feat…" value={featQ} onChange={(e) => setFeatQ(e.target.value)} />
                  {feats === null ? (
                    <p className="cw-detail">Reading your feats…</p>
                  ) : (
                    <div className="cw-options">
                      {featList.map((f) => (
                        <button key={`${f.name}|${f.source}`} className={`cw-option ${feat?.name === f.name && feat.source === f.source ? 'on' : ''}`} onClick={() => setFeat(f)}>
                          <strong>{f.name}</strong>
                          <span>{f.source}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {feat && (
                    <div className="lu-feat">
                      <Entries entries={feat.raw.entries} depth={1} />
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          <section className="cw-step">
            <h3>New at level {next}</h3>
            {loading && <p className="cw-detail">Reading your class from 5etools…</p>}
            {!loading && !lv.features.length && <p className="cw-detail">{s.class ? 'No new class features at this level.' : 'Choose a class on the sheet to see its features.'}</p>}
            {lv.features.map((f, i) => (
              <details key={i} className="cs-feature" open={i === 0}>
                <summary>
                  <span className="fv-level">{next}</span> {f.name}
                  {f.sub && <em className="lu-sub"> {subclass ?? s.subclass}</em>}
                </summary>
                <Entries entries={f.entries} depth={1} />
              </details>
            ))}
            {newSlots.length > 0 && <p className="cw-detail">Spell slots: {newSlots.join(', ')} more.</p>}
            {after.pactLevel && after.pactLevel !== before.pactLevel && <p className="cw-detail">Pact slots are now {levelLabel(after.pactLevel)}.</p>}
            {[5, 9, 13, 17].includes(next) && <p className="cw-detail">Proficiency bonus: +{Math.ceil(next / 4) + 1}.</p>}
          </section>
        </div>
        <footer className="cw-foot">
          <span className="cw-summary">
            {!subDone ? `Choose a ${lv.subclassTitle.toLowerCase()}.` : !asiDone ? (asiMode === 'feat' ? 'Choose a feat.' : asiMode === 'two' ? 'Choose a score for +2.' : 'Choose two different scores.') : hpDie == null ? 'Roll for hit points.' : 'You can undo this on the sheet.'}
          </span>
          <button className="fv-btn gold" disabled={!ready} onClick={go}>
            <ArrowUpCircle size={14} /> Level up to {next}
          </button>
        </footer>
      </div>
    </div>,
    document.querySelector('.workspace') ?? document.body,
  )
}
