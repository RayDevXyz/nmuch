import { ArrowLeft, Check, ChevronDown, ChevronRight, ChevronUp, Dices, Info, Search, Shuffle, X } from 'lucide-react'
import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { openPage } from '../state/actions'
import { getState, toast } from '../state/store'
import { createCharacter, refreshRoles } from './api'
import {
  ALIGNMENTS,
  alignmentName,
  answered,
  bonuses,
  buildCharacter,
  eraOf,
  facts,
  keyOf,
  missing,
  POINT_COST,
  pointsSpent,
  promptsFor,
  randomName,
  rollScore,
  STANDARD_ARRAY,
  STEPS,
  summary,
  totals,
  type Era,
  type Library,
  type Method,
  type Prompt,
  type Selection,
  type Step,
} from './creation'
import { ABILITIES, ABILITY_NAME, entries, mod, signed, type Ability, type Entry, type Raw } from './fivee'
import { levelOptions, loadSpellSources, onList } from './levelOptions'
import { Entries } from './render'
import { emptySheet } from './rules'

/**
 * "New character": six steps, each with the choices it needs in pop-ups: a name and alignment,
 * a background, a class, a species, ability scores, and a review. The rules are in creation.ts.
 */

let request: { campaign?: string | null } | null = null
const listeners = new Set<() => void>()
const set = (r: typeof request) => {
  request = r
  listeners.forEach((l) => l())
}
export const openCharacterWizard = (opts: { campaign?: string | null } = {}) => set(opts)

export function CharacterWizardHost() {
  const r = useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => request)
  return r ? <Wizard campaign={r.campaign ?? null} close={() => set(null)} /> : null
}

// ---------------------------------------------------------------- loading what 5etools has

interface Loaded {
  lib: Library
  backgrounds: Entry[]
  classes: Entry[]
  races: Entry[]
  error: string | null
}

function useLibrary(): Loaded | null {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  useEffect(() => {
    let live = true
    const get = (cat: 'race' | 'class' | 'background' | 'item' | 'feat' | 'spell') => entries(cat).catch((e) => (cat === 'class' ? Promise.reject(e) : ([] as Entry[])))
    Promise.allSettled([get('background'), get('class'), get('race'), get('item'), get('feat'), get('spell'), loadSpellSources()]).then((r) => {
      if (!live) return
      const v = <T,>(i: number, empty: T): T => (r[i].status === 'fulfilled' ? (r[i] as PromiseFulfilledResult<T>).value : empty)
      const sources = v<Raw>(6, {})
      const races = v<Entry[]>(2, [])
      setLoaded({
        backgrounds: v<Entry[]>(0, []),
        classes: v<Entry[]>(1, []),
        races: races.filter((e) => !e.raw.parentRace),
        error: r[1].status === 'rejected' ? String((r[1] as PromiseRejectedResult).reason).replace(/^Error:\s*/, '') : null,
        lib: { races, items: v<Entry[]>(3, []), feats: v<Entry[]>(4, []), spells: v<Entry[]>(5, []), onList: (s, c) => onList(s, c, sources) },
      })
    })
    return () => void (live = false)
  }, [])
  return loaded
}

const fresh = (): Selection => ({
  name: '',
  player: '',
  alignment: '',
  background: null,
  cls: null,
  race: null,
  method: 'standard',
  base: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
  rolled: null,
  answers: {},
  level1: null,
})

// ---------------------------------------------------------------- the wizard

function Wizard({ campaign, close }: { campaign: string | null; close: () => void }) {
  const data = useLibrary()
  const [sel, setSel] = useState<Selection>(fresh)
  const [step, setStep] = useState(0)
  /** Pop-ups to show, one after another (the first is open). */
  const [queue, setQueue] = useState<string[]>([])
  const [about, setAbout] = useState<{ title: string; body: ReactNode } | null>(null)
  const [busy, setBusy] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const lib = data?.lib ?? null
  const id: Step = STEPS[step].id
  const offline = !!data?.error

  const left = lib ? missing(id, sel, lib) : { prompts: [], other: [] }
  // Without 5etools, the lists are empty: the steps that need them can be passed by.
  const skippable = offline && (id === 'background' || id === 'class' || id === 'species')
  const ready = !!lib && (skippable || (left.prompts.length === 0 && left.other.length === 0))

  const prompts = lib ? promptsFor(id, sel, lib) : []
  const open = queue.length ? prompts.find((p) => p.key === queue[0]) ?? (lib ? STEPS.flatMap((s) => promptsFor(s.id, sel, lib)).find((p) => p.key === queue[0]) : undefined) : undefined

  useEffect(() => {
    // (Newer browsers return a promise from scrollTo: not something to hand back to React.)
    body.current?.scrollTo({ top: 0 })
  }, [step])
  // A pop-up that no longer applies (the choice behind it changed) is passed over.
  useEffect(() => {
    if (queue.length && !open) setQueue((q) => q.slice(1))
  }, [queue, open])

  /** Ask for everything still unanswered in a step, one pop-up after another. */
  const askAll = (s: Selection, st: Step) => {
    if (!lib) return
    setQueue(promptsFor(st, s, lib).filter((p) => !answered(p, s.answers[p.key])).map((p) => p.key))
  }

  const choose = async (kind: 'background' | 'cls' | 'race', e: Entry) => {
    const same = sel[kind] && keyOf(sel[kind]!) === keyOf(e)
    let next: Selection = { ...sel, [kind]: e }
    if (kind === 'cls' && !same) {
      // What the class asks at 1st level comes from the level-up rules, for a "level 0" character.
      setBusy(true)
      const s0 = { ...emptySheet(), level: 0, class: e.name, classSource: e.source, ...(e.raw.spellcastingAbility ? { casting: { ability: e.raw.spellcastingAbility as Ability, progression: e.raw.casterProgression ?? 'full' } } : {}) }
      const level1 = await levelOptions(s0).catch(() => null)
      setBusy(false)
      next = { ...next, level1 }
    }
    setSel(next)
    askAll(next, id)
  }

  const answer = (p: Prompt, ids: string[]) => {
    const extra: Record<string, string[]> = {}
    // Gold instead of equipment: rolled now, once.
    if (p.key.endsWith(':gold') && ids[0] === 'gold' && !(sel.answers[`${p.key}Roll`] ?? []).length) {
      const label = p.options.find((o) => o.id === 'gold')?.label ?? ''
      const m = /(\d+)d(\d+)\s*[×x*]\s*(\d+)/.exec(label)
      if (m) extra[`${p.key}Roll`] = [String(Array.from({ length: Number(m[1]) }, () => 1 + Math.floor(Math.random() * Number(m[2]))).reduce((a, b) => a + b, 0) * Number(m[3]))]
    }
    const next = { ...sel, answers: { ...sel.answers, [p.key]: ids, ...extra } }
    setSel(next)
    // Answering can bring new pop-ups (equipment after "starting equipment", a subclass's options).
    const rest = queue.slice(1)
    if (lib) {
      const now = promptsFor(p.step, next, lib).filter((x) => !answered(x, next.answers[x.key]) && x.key !== p.key && !rest.includes(x.key))
      setQueue([...now.filter((x) => !promptsFor(p.step, sel, lib).some((y) => y.key === x.key)).map((x) => x.key), ...rest])
    } else setQueue(rest)
  }

  const create = async () => {
    if (!lib) return
    setBusy(true)
    try {
      const sheet = buildCharacter(sel, lib)
      const name = sel.name.trim() || 'Unnamed hero'
      const id = await createCharacter(name, sheet, campaign)
      await refreshRoles()
      close()
      toast(`${name} is ready`)
      // The new page reaches the app's page list a moment later.
      const go = (tries = 30) => (openWhenReady(id) ? undefined : tries > 0 && setTimeout(() => go(tries - 1), 100))
      go()
    } catch (e) {
      toast(`Could not create the character: ${String(e).replace(/^Error:\s*/, '')}`)
    } finally {
      setBusy(false)
    }
  }

  const next = () => (step === STEPS.length - 1 ? void create() : setStep(step + 1))
  const back = () => (step === 0 ? close() : setStep(step - 1))

  return createPortal(
    <div className="cc-backdrop dnd-theme" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="cc" role="dialog" aria-label="New character">
        <header className="cc-head">
          <div className="cc-top">
            <button className="cc-icon" aria-label={step === 0 ? 'Close' : 'Back'} onClick={back}>
              <ArrowLeft size={20} />
            </button>
            <div className="cc-progress">
              <span className="cc-pill">
                Step {step + 1} of {STEPS.length}
              </span>
              <div className="cc-bar" aria-hidden>
                <i style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
              </div>
            </div>
            <button className="cc-icon" aria-label="Close" onClick={close}>
              <X size={18} />
            </button>
          </div>
          <div className="cc-titlebar">
            <div>
              <h2 className="cc-title">
                {STEPS[step].title}
                {ready && <Check size={22} className="cc-done" aria-label="Done" />}
              </h2>
              <p className={`cc-hint ${ready ? 'ok' : ''}`}>
                {!lib ? 'Loading from 5etools…' : ready ? (step === STEPS.length - 1 ? 'Ready: create your character.' : 'Ready: tap Next to continue.') : left.other[0] ?? 'Complete the required choices to unlock Next.'}
              </p>
            </div>
            <button className="cc-next" disabled={!ready || busy} onClick={next}>
              {step === STEPS.length - 1 ? 'Create' : 'Next'} <ChevronRight size={18} />
            </button>
          </div>
        </header>
        <div className="cc-body" ref={body}>
          {offline && <div className="cc-error">Your 5etools isn't reachable ({data!.error}). You can still make the character and fill in the sheet by hand.</div>}
          {!data ? (
            <div className="cc-empty">Loading races, classes and backgrounds from your 5etools…</div>
          ) : id === 'identity' ? (
            <Identity sel={sel} set={setSel} info={setAbout} />
          ) : id === 'background' || id === 'class' || id === 'species' ? (
            <ListStep
              key={id}
              kind={id === 'species' ? 'race' : id}
              list={id === 'background' ? data.backgrounds : id === 'class' ? data.classes : data.races}
              value={id === 'background' ? sel.background : id === 'class' ? sel.cls : sel.race}
              prompts={prompts}
              sel={sel}
              busy={busy}
              onPick={(e) => void choose(id === 'background' ? 'background' : id === 'class' ? 'cls' : 'race', e)}
              onPrompt={(k) => setQueue([k])}
              onInfo={setAbout}
            />
          ) : id === 'attributes' ? (
            <Attributes sel={sel} set={setSel} lib={data.lib} />
          ) : (
            <Review sel={sel} lib={data.lib} prompts={prompts} onPrompt={(k) => setQueue([k])} set={setSel} />
          )}
        </div>
        {open && <PromptDialog key={open.key} prompt={open} value={sel.answers[open.key] ?? []} onCancel={() => setQueue([])} onOk={(ids) => answer(open, ids)} />}
        {about && (
          <div className="cc-pop-back" onMouseDown={(e) => e.target === e.currentTarget && setAbout(null)}>
            <div className="cc-pop cc-about" role="dialog" aria-label={about.title}>
              <h3 className="cc-pop-title">{about.title}</h3>
              <div className="cc-pop-body">{about.body}</div>
              <div className="cc-pop-foot">
                <button className="cc-ok" onClick={() => setAbout(null)}>
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.querySelector('.workspace') ?? document.body,
  )
}

// ---------------------------------------------------------------- step 1: name and alignment

function Identity({ sel, set, info }: { sel: Selection; set: (s: Selection) => void; info: (a: { title: string; body: ReactNode }) => void }) {
  const tip = (label: string, key: string) => (
    <button className="cc-info" aria-label={`About ${label}`} onClick={() => info({ title: label, body: <p>{ALIGNMENTS.about[key]}</p> })}>
      <Info size={18} />
    </button>
  )
  return (
    <div className="cc-identity">
      <div className="cc-name">
        <input autoFocus placeholder="Character name" aria-label="Character name" value={sel.name} onChange={(e) => set({ ...sel, name: e.target.value })} />
        <button className="cc-icon gold" aria-label="A random name" title="A random name" onClick={() => set({ ...sel, name: randomName() })}>
          <Shuffle size={22} />
        </button>
      </div>
      <input className="cc-player" placeholder="Player (optional)" aria-label="Player" value={sel.player} onChange={(e) => set({ ...sel, player: e.target.value })} />
      <div className="cc-align" role="radiogroup" aria-label="Alignment">
        <span />
        {ALIGNMENTS.cols.map((c) => (
          <div key={c} className="cc-align-head">
            <span>{c}</span>
            {tip(c, c === 'Neutral' ? 'Neutral (law and chaos)' : c)}
          </div>
        ))}
        {ALIGNMENTS.rows.map((r) => (
          <Fragment key={r}>
            <div className="cc-align-row">
              <span>{r}</span>
              {tip(r, r === 'Neutral' ? 'Neutral (good and evil)' : r)}
            </div>
            {ALIGNMENTS.cols.map((c) => {
              const name = alignmentName(c, r)
              const on = sel.alignment === name
              return <button key={c} role="radio" aria-checked={on} aria-label={name} className={`cc-radio ${on ? 'on' : ''}`} onClick={() => set({ ...sel, alignment: on ? '' : name })} />
            })}
          </Fragment>
        ))}
      </div>
      <p className="cc-note">{sel.alignment ? `${sel.alignment}.` : 'Alignment is optional: tap a circle to choose one.'}</p>
    </div>
  )
}

// ---------------------------------------------------------------- steps 2–4: background, class, species

function EraFilter({ value, onChange }: { value: 'all' | Era; onChange: (v: 'all' | Era) => void }) {
  return (
    <div className="cc-eras" role="tablist">
      {(['all', '2024', '2014'] as const).map((v) => (
        <button key={v} role="tab" aria-selected={value === v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>
          {v === 'all' ? 'All' : v}
        </button>
      ))}
    </div>
  )
}

function ListStep({
  kind,
  list,
  value,
  prompts,
  sel,
  busy,
  onPick,
  onPrompt,
  onInfo,
}: {
  kind: 'background' | 'class' | 'race'
  list: Entry[]
  value: Entry | null
  prompts: Prompt[]
  sel: Selection
  busy: boolean
  onPick: (e: Entry) => void
  onPrompt: (key: string) => void
  onInfo: (a: { title: string; body: ReactNode }) => void
}) {
  const [q, setQ] = useState('')
  const [era, setEra] = useState<'all' | Era>('all')
  const shown = useMemo(() => list.filter((e) => (era === 'all' || eraOf(e.raw) === era) && e.name.toLowerCase().includes(q.trim().toLowerCase())), [list, q, era])
  if (!list.length) return <div className="cc-empty">Nothing in your 5etools. You can go on and fill in the sheet by hand.</div>
  return (
    <>
      <label className="cc-search">
        <Search size={20} />
        <input placeholder="Search options" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <EraFilter value={era} onChange={setEra} />
      <ul className="cc-list">
        {shown.map((e) => {
          const on = !!value && keyOf(value) === keyOf(e)
          return (
            <li key={keyOf(e)} className={`cc-card ${on ? 'on' : ''}`}>
              <button className="cc-card-main" onClick={() => onPick(e)} disabled={busy} aria-pressed={on}>
                <span className="cc-card-head">
                  <strong>{e.name}</strong>
                  <em className={eraOf(e.raw) === '2024' ? 'new' : ''}>
                    {e.source} ({eraOf(e.raw)})
                  </em>
                </span>
                {facts(kind, e.raw).map(([k, v]) => (
                  <span key={k} className="cc-fact">
                    <span>{k}:</span> {v}
                  </span>
                ))}
              </button>
              <button className="cc-info" aria-label={`About ${e.name}`} onClick={() => onInfo({ title: e.name, body: <About entry={e} kind={kind} /> })}>
                <Info size={22} />
              </button>
              {on && prompts.length > 0 && <Chosen prompts={prompts} sel={sel} onPrompt={onPrompt} />}
            </li>
          )
        })}
        {!shown.length && <li className="cc-empty">Nothing matches.</li>}
      </ul>
    </>
  )
}

/** Under the chosen card: each pop-up's answer, or what's still to choose. */
function Chosen({ prompts, sel, onPrompt }: { prompts: Prompt[]; sel: Selection; onPrompt: (key: string) => void }) {
  return (
    <div className="cc-chosen">
      {prompts.map((p) => {
        const a = sel.answers[p.key] ?? []
        const done = answered(p, a)
        const text = p.asi
          ? a.map((x) => `${signed(Number(x.split(':')[1]))} ${ABILITY_NAME[x.split(':')[0] as Ability]}`).join(', ')
          : a.map((id) => p.options.find((o) => o.id === id)?.label ?? id).join(', ')
        return (
          <button key={p.key} className={`cc-chosen-row ${done ? '' : 'todo'}`} onClick={() => onPrompt(p.key)}>
            <span>{p.title.replace(/^Choose (your )?/, '').replace(/^./, (m) => m.toUpperCase())}</span>
            <strong>{done ? text || 'Chosen' : `Choose ${p.count > 1 ? p.count : ''}`.trim()}</strong>
            <ChevronRight size={16} />
          </button>
        )
      })}
    </div>
  )
}

const PROF: [string, string][] = [
  ['armor', 'Armor'],
  ['weapons', 'Weapons'],
  ['tools', 'Tools'],
]
/** What 5etools says about a background, a class or a species. */
function About({ entry, kind }: { entry: Entry; kind: 'background' | 'class' | 'race' }) {
  const r = entry.raw
  if (kind === 'class') {
    const sp = r.startingProficiencies ?? {}
    const text = (v: unknown) => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : '')).filter(Boolean).join(', ') : '')
    const first = ((r.features ?? []) as Raw[]).filter((f) => f.level === 1)
    return (
      <div className="cc-about-body">
        <dl className="cc-dl">
          {r.hd && (
            <>
              <dt>Hit points</dt>
              <dd>
                d{r.hd.faces} per level ({r.hd.faces} + Con at 1st level)
              </dd>
            </>
          )}
          {PROF.filter(([k]) => sp[k]?.length).map(([k, label]) => (
            <Fragment key={k}>
              <dt>{label}</dt>
              <dd>
                <Entries entries={[text(sp[k])]} />
              </dd>
            </Fragment>
          ))}
          {r.proficiency && (
            <>
              <dt>Saving throws</dt>
              <dd>{(r.proficiency as string[]).map((a) => ABILITY_NAME[a as Ability] ?? a).join(', ')}</dd>
            </>
          )}
        </dl>
        {first.map((f, i) => (
          <details key={i} className="cs-feature" open={i === 0}>
            <summary>{f.name}</summary>
            <Entries entries={f.entries} depth={1} />
          </details>
        ))}
      </div>
    )
  }
  return <div className="cc-about-body">{r.entries ? <Entries entries={r.entries} depth={1} /> : <p>Your 5etools has no text for {entry.name}.</p>}</div>
}

// ---------------------------------------------------------------- the pop-ups

function PromptDialog({ prompt: p, value, onCancel, onOk }: { prompt: Prompt; value: string[]; onCancel: () => void; onOk: (ids: string[]) => void }) {
  const [picked, setPicked] = useState<string[]>(() => value.filter((id) => p.asi || p.options.some((o) => o.id === id && !o.fixed)))
  const [q, setQ] = useState('')
  const [era, setEra] = useState<'all' | Era>('all')
  const [info, setInfo] = useState<string | null>(null)
  // Ability score increases: +2/+1, or +1/+1/+1.
  const [pattern, setPattern] = useState(() => {
    if (!p.asi) return 0
    const n = value.length
    const i = p.asi.weights.findIndex((w) => w.length === n)
    return i >= 0 ? i : 0
  })
  const weights = p.asi ? [...p.asi.weights[pattern]].sort((a, b) => b - a) : []
  const open = p.options.filter((o) => !o.fixed).length
  const need = p.asi ? weights.length : Math.min(p.count, open)
  const done = p.asi ? answered(p, picked) : picked.length === need
  const toggle = (id: string) => {
    if (p.asi) {
      const at = picked.findIndex((x) => x.startsWith(`${id}:`))
      if (at >= 0) {
        // Taking one back: the rest keep their order, and so their amounts.
        const rest = picked.filter((_, i) => i !== at).map((x) => x.split(':')[0])
        return setPicked(rest.map((a, i) => `${a}:${weights[i]}`))
      }
      if (picked.length >= weights.length) return
      return setPicked([...picked, `${id}:${weights[picked.length]}`])
    }
    if (picked.includes(id)) return setPicked(picked.filter((x) => x !== id))
    if (p.count === 1) return setPicked([id])
    if (picked.length < need) setPicked([...picked, id])
  }
  const shown = p.options.filter((o) => (!q.trim() || o.label.toLowerCase().includes(q.trim().toLowerCase())) && (era === 'all' || !o.note || !/XPHB|PHB/.test(o.note) || (era === '2024') === /XPHB/.test(o.note)))
  const title = p.asi && picked.length < weights.length ? `Choose your ${signed(weights[picked.length])} ability score increase` : p.title
  return (
    <div className="cc-pop-back" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="cc-pop" role="dialog" aria-label={p.title}>
        <h3 className="cc-pop-title">{title}:</h3>
        {p.hint && <p className="cc-pop-hint">{p.hint}</p>}
        {!p.asi && p.count > 1 && <p className="cc-pop-hint">Choose {p.count} options.</p>}
        {p.asi && p.asi.weights.length > 1 && (
          <div className="cc-eras" role="tablist">
            {p.asi.weights.map((w, i) => (
              <button key={i} role="tab" aria-selected={i === pattern} className={i === pattern ? 'on' : ''} onClick={() => (setPattern(i), setPicked([]))}>
                {[...w].sort((a, b) => b - a).map((n) => signed(n)).join(' / ')}
              </button>
            ))}
          </div>
        )}
        {p.searchable && (
          <>
            <label className="cc-search small">
              <Search size={18} />
              <input placeholder="Search options" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            {p.options.some((o) => o.note && /PHB/.test(o.note)) && <EraFilter value={era} onChange={setEra} />}
          </>
        )}
        {p.group && <div className="cc-pop-group">{p.group}</div>}
        <ul className="cc-pop-body cc-opts">
          {shown.map((o) => {
            const amount = p.asi ? picked.find((x) => x.startsWith(`${o.id}:`))?.split(':')[1] : undefined
            const on = o.fixed || (p.asi ? amount != null : picked.includes(o.id))
            const full = !on && !p.asi && p.count > 1 && picked.length >= need
            return (
              <li key={o.id || '-'}>
                <div className={`cc-opt ${on ? 'on' : ''} ${o.fixed ? 'fixed' : ''} ${full ? 'full' : ''}`}>
                  <button className="cc-opt-main" role="checkbox" aria-checked={on} disabled={o.fixed} onClick={() => toggle(o.id)}>
                    <span className="cc-box">{on && <X size={16} />}</span>
                    <span className="cc-opt-text">
                      {o.lines ? o.lines.map((l, i) => <span key={i}>{l}</span>) : <span>{o.label}</span>}
                      {o.note && <small>{o.note}</small>}
                    </span>
                    {amount && <b className="cc-amount">{signed(Number(amount))}</b>}
                  </button>
                  {o.info && (
                    <button className="cc-info" aria-label={`About ${o.label}`} onClick={() => setInfo(info === o.id ? null : o.id)}>
                      <Info size={20} />
                    </button>
                  )}
                </div>
                {info === o.id && <p className="cc-opt-info">{o.info}</p>}
              </li>
            )
          })}
          {!shown.length && <li className="cc-empty">Nothing matches.</li>}
        </ul>
        <div className="cc-pop-foot">
          <button className="cc-cancel" onClick={onCancel}>
            Cancel
          </button>
          <button className="cc-ok" disabled={!done} onClick={() => onOk(picked)}>
            Ok
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- step 5: ability scores

const METHODS: [Method, string][] = [
  ['standard', 'Standard'],
  ['pointbuy', 'Point Buy'],
  ['roll', '4d6 Roll'],
  ['custom', 'Custom'],
]

function Attributes({ sel, set, lib }: { sel: Selection; set: (s: Selection) => void; lib: Library }) {
  const b = bonuses(sel, lib)
  const total = totals(sel, lib)
  const pick = (m: Method) => {
    if (m === sel.method) return
    const base: Record<Ability, number> = m === 'pointbuy' ? { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 } : m === 'standard' ? { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 } : m === 'roll' && sel.rolled ? fromList(sel.rolled) : { ...sel.base }
    set({ ...sel, method: m, base })
  }
  const fromList = (l: number[]) => Object.fromEntries(ABILITIES.map((a, i) => [a, l[i]])) as Record<Ability, number>
  const roll = () => {
    const rolled = ABILITIES.map(() => rollScore()).sort((x, y) => y - x)
    set({ ...sel, method: 'roll', rolled, base: fromList(rolled) })
  }
  // Standard array and rolls: a score moves up or down by trading places with the next one.
  const pool = sel.method === 'standard' ? STANDARD_ARRAY : sel.method === 'roll' ? sel.rolled ?? [] : null
  const move = (a: Ability, dir: 1 | -1) => {
    if (pool) {
      const values = [...new Set(pool)].sort((x, y) => x - y)
      const i = values.indexOf(sel.base[a])
      const target = values[i + dir]
      if (target == null) return
      const other = ABILITIES.find((x) => x !== a && sel.base[x] === target)
      set({ ...sel, base: { ...sel.base, [a]: target, ...(other ? { [other]: sel.base[a] } : {}) } })
      return
    }
    const v = sel.base[a] + dir
    if (sel.method === 'pointbuy') {
      if (v < 8 || v > 15) return
      const next = { ...sel.base, [a]: v }
      if (pointsSpent(next) > 27) return
      return set({ ...sel, base: next })
    }
    if (v < 3 || v > 18) return
    set({ ...sel, base: { ...sel.base, [a]: v } })
  }
  const canMove = (a: Ability, dir: 1 | -1) => {
    if (pool) {
      const values = [...new Set(pool)].sort((x, y) => x - y)
      return values[values.indexOf(sel.base[a]) + dir] != null
    }
    const v = sel.base[a] + dir
    if (sel.method === 'pointbuy') return v >= 8 && v <= 15 && pointsSpent({ ...sel.base, [a]: v }) <= 27
    return v >= 3 && v <= 18
  }
  const by = new Map<string, string[]>()
  for (const x of b) by.set(x.from, [...(by.get(x.from) ?? []), `${signed(x.n)} ${x.ability.toUpperCase()}`])
  return (
    <div className="cc-attrs">
      <h3 className="cc-section">Current bonuses</h3>
      <p className="cc-bonus">{by.size ? [...by].map(([from, l]) => `${l.join(', ')} from ${from}`).join('; ') : 'None yet: your background (2024) or species (2014) gives them.'}</p>
      <div className="cc-tabs" role="tablist">
        {METHODS.map(([m, label]) => (
          <button key={m} role="tab" aria-selected={sel.method === m} className={sel.method === m ? 'on' : ''} onClick={() => pick(m)}>
            {label}
          </button>
        ))}
      </div>
      {sel.method === 'pointbuy' && <p className={`cc-points ${pointsSpent(sel.base) > 27 ? 'over' : ''}`}>{27 - pointsSpent(sel.base)} of 27 points left</p>}
      {sel.method === 'roll' && (
        <div className="cc-roll">
          <button className="cc-ok" onClick={roll}>
            <Dices size={16} /> {sel.rolled ? 'Roll again' : 'Roll 4d6 six times'}
          </button>
          {sel.rolled && <span>Rolled {sel.rolled.join(', ')}: move them where you like.</span>}
        </div>
      )}
      {sel.method === 'custom' && <p className="cc-points">Type in rolled or agreed scores with the arrows (3–18).</p>}
      {(sel.method !== 'roll' || sel.rolled) && (
        <ul className="cc-scores">
          {ABILITIES.map((a) => {
            const extra = b.filter((x) => x.ability === a).reduce((n, x) => n + x.n, 0)
            return (
              <li key={a}>
                <div className="cc-ab">
                  <strong>{a.toUpperCase()}</strong>
                  <span>{ABILITY_NAME[a]}</span>
                </div>
                <div className="cc-score">
                  <b>
                    {total[a]} ({signed(mod(total[a]))})
                  </b>
                  <small>
                    {sel.base[a]}
                    {extra ? ` ${signed(extra)}` : ''}
                    {sel.method === 'pointbuy' ? ` · ${POINT_COST[sel.base[a]] ?? '–'} pt` : ''}
                  </small>
                </div>
                <div className="cc-arrows">
                  <button aria-label={`Raise ${ABILITY_NAME[a]}`} disabled={!canMove(a, 1)} onClick={() => move(a, 1)}>
                    <ChevronUp size={22} />
                  </button>
                  <button aria-label={`Lower ${ABILITY_NAME[a]}`} disabled={!canMove(a, -1)} onClick={() => move(a, -1)}>
                    <ChevronDown size={22} />
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- step 6: review

function Review({ sel, lib, prompts, onPrompt, set }: { sel: Selection; lib: Library; prompts: Prompt[]; onPrompt: (k: string) => void; set: (s: Selection) => void }) {
  const left = STEPS.flatMap((s) => (s.id === 'review' ? [] : missing(s.id, sel, lib).prompts))
  return (
    <div className="cc-review">
      {summary(sel, lib).map((sec) =>
        sec.rows.length ? (
          <section key={sec.title}>
            <h3 className="cc-section">{sec.title}</h3>
            <dl className="cc-dl">
              {sec.rows.map(([k, v]) => (
                <Fragment key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </Fragment>
              ))}
            </dl>
          </section>
        ) : null,
      )}
      <section>
        <h3 className="cc-section">Story</h3>
        <textarea className="cc-backstory" placeholder="A few lines about who they are (optional)" value={(sel.answers.backstory ?? [])[0] ?? ''} onChange={(e) => set({ ...sel, answers: { ...sel.answers, backstory: [e.target.value] } })} />
      </section>
      {(prompts.length > 0 || left.length > 0) && (
        <section>
          <h3 className="cc-section">Choices</h3>
          <Chosen prompts={[...left, ...prompts]} sel={sel} onPrompt={onPrompt} />
        </section>
      )}
    </div>
  )
}

function openWhenReady(id: string): boolean {
  if (!getState().pages[id]) return false
  openPage(id, 'replace')
  return true
}
