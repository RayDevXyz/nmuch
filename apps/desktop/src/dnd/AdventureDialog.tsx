import { BookOpen, Check, X } from 'lucide-react'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { toast } from '../state/store'
import { adventures, importAdventure, planAdventure, type Adventure, type AdventurePlan, type ImportOptions, type ImportResult } from './adventure'
import { createCampaign, refreshRoles } from './api'
import { openSoon } from './Campaign'

/**
 * "Load an adventure": a published adventure from the DM's 5etools into a campaign (or a new
 * campaign named after it), with a preview of what it makes and what to leave out.
 */

let current: { campaignId: string | null } | null = null
const subs = new Set<() => void>()
/** Open the dialog for a campaign (null: make a new campaign for the adventure). */
export function openAdventure(o: { campaignId: string | null } | null) {
  current = o
  subs.forEach((f) => f())
}

export function AdventureHost() {
  const o = useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => current,
  )
  return o ? <AdventureDialog key={o.campaignId ?? 'new'} campaignId={o.campaignId} /> : null
}

const close = () => openAdventure(null)
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

function AdventureDialog({ campaignId }: { campaignId: string | null }) {
  const [list, setList] = useState<Adventure[] | null>(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [chosen, setChosen] = useState<Adventure | null>(null)
  const [plan, setPlan] = useState<AdventurePlan | null>(null)
  const [opts, setOpts] = useState<ImportOptions>({ npcs: true, locations: true, beats: true, maps: true, pictures: true })
  const [progress, setProgress] = useState<{ msg: string; done: number; total: number } | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)

  useEffect(() => {
    void adventures().then(setList, (e) => setError(String(e).replace(/^Error:\s*/, '')))
  }, [])
  useEffect(() => {
    if (!chosen) return setPlan(null)
    setPlan(null)
    setError('')
    let live = true
    void planAdventure(chosen).then(
      (p) => live && setPlan(p),
      (e) => live && setError(String(e).replace(/^Error:\s*/, '')),
    )
    return () => {
      live = false
    }
  }, [chosen])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !progress && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [progress])

  const shown = useMemo(() => (list ?? []).filter((a) => !q || `${a.name} ${a.storyline ?? ''} ${a.id}`.toLowerCase().includes(q.toLowerCase())), [list, q])

  const go = async () => {
    if (!plan) return
    setProgress({ msg: 'Starting…', done: 0, total: 1 })
    try {
      let id = campaignId
      if (!id) {
        setProgress({ msg: `Founding the campaign ${plan.adventure.name}…`, done: 0, total: 1 })
        id = (await createCampaign(plan.adventure.name)).id
        await refreshRoles()
      }
      const r = await importAdventure(id, plan, opts, (msg, done, total) => setProgress({ msg, done, total }))
      setResult(r)
      setProgress(null)
      if (!campaignId) openSoon(id)
      toast(`${plan.adventure.name} is in the campaign`)
    } catch (e) {
      setProgress(null)
      setError(String(e).replace(/^Error:\s*/, ''))
    }
  }

  const toggle = (k: keyof ImportOptions) => setOpts({ ...opts, [k]: !opts[k] })
  const levels = (a: Adventure) => (a.level?.start ? `levels ${a.level.start}–${a.level.end ?? a.level.start}` : '')

  return createPortal(
    <div className="modal-backdrop" onMouseDown={() => !progress && close()}>
      <div className="fv-compendium cw adv dnd-theme" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Load an adventure">
        <header className="fv-comp-head">
          <BookOpen size={18} />
          <span className="fv-comp-title">{campaignId ? 'Load an adventure into this campaign' : 'New campaign from an adventure'}</span>
          <button className="fv-icon" aria-label="Close" onClick={close} disabled={!!progress}>
            <X size={16} />
          </button>
        </header>
        <div className="cw-body">
          {result ? (
            <section className="cw-step adv-done">
              <h3>
                <Check size={15} /> {plan?.adventure.name} is in your campaign
              </h3>
              <ul>
                <li>{count(result.chapters, 'chapter')} as pages under the adventure's page</li>
                {opts.npcs && <li>{count(result.npcs, 'NPC')}, with their stat blocks</li>}
                {opts.locations && <li>{count(result.locations, 'location')}, with their areas</li>}
                {opts.beats && <li>{count(result.beats, 'story beat')}, an arc per chapter</li>}
                {opts.maps && <li>{count(result.maps, 'battle map')}, their grids lined up</li>}
              </ul>
              <div className="cw-row">
                <button
                  className="fv-btn gold"
                  onClick={() => {
                    openSoon(result.adventurePage)
                    close()
                  }}
                >
                  Open the adventure
                </button>
                <button className="fv-btn" onClick={close}>
                  Done
                </button>
              </div>
            </section>
          ) : progress ? (
            <section className="cw-step adv-progress">
              <h3>Loading {plan?.adventure.name}…</h3>
              <div className="adv-bar">
                <span style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }} />
              </div>
              <p className="cw-detail">{progress.msg}</p>
            </section>
          ) : (
            <>
              {error && <p className="adv-error">{error}</p>}
              <section className="cw-step">
                <h3>
                  The adventure <small>from your 5etools</small>
                </h3>
                {list === null ? (
                  <p className="cw-detail">Reading your 5etools…</p>
                ) : !list.length ? (
                  <p className="cw-detail">Your 5etools has no adventures (data/adventures.json). Set its address under Settings → D&D.</p>
                ) : (
                  <>
                    <input className="cw-filter" placeholder="Find an adventure…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
                    <div className="cw-options adv-list">
                      {shown.map((a) => (
                        <button key={a.id} className={`cw-option ${chosen?.id === a.id ? 'on' : ''}`} onClick={() => setChosen(a)}>
                          <strong>{a.name}</strong>
                          <span>{[a.storyline, levels(a), a.published?.slice(0, 4), a.enabled ? '' : 'book turned off'].filter(Boolean).join(' · ')}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </section>
              {chosen && (
                <section className="cw-step">
                  <h3>
                    What it makes <small>{chosen.name}</small>
                  </h3>
                  {!plan && !error && <p className="cw-detail">Reading the adventure…</p>}
                  {plan && (
                    <>
                      <p className="cw-detail">
                        A page for the adventure, and one for each of its {count(plan.chapters.length, 'chapter')} with the whole text (read-aloud text as quotes). Pages you already have, by name, are kept and linked to.
                      </p>
                      <div className="adv-opts">
                        <label>
                          <input type="checkbox" checked={opts.npcs} onChange={() => toggle('npcs')} />
                          <span>
                            <b>{count(plan.npcs.length, 'NPC')}</b> <small>{plan.npcs.slice(0, 8).map((n) => n.name).join(', ')}{plan.npcs.length > 8 ? '…' : ''}</small>
                          </span>
                        </label>
                        <label>
                          <input type="checkbox" checked={opts.locations} onChange={() => toggle('locations')} />
                          <span>
                            <b>{count(plan.locations.length, 'location')}</b> <small>{plan.locations.slice(0, 8).map((l) => l.name).join(', ')}{plan.locations.length > 8 ? '…' : ''}</small>
                          </span>
                        </label>
                        <label>
                          <input type="checkbox" checked={opts.beats} onChange={() => toggle('beats')} />
                          <span>
                            <b>{count(plan.chapters.reduce((n, c) => n + c.beats.length, 0), 'story beat')}</b> <small>an arc per chapter, to tick off as you play</small>
                          </span>
                        </label>
                        <label>
                          <input type="checkbox" checked={opts.maps} onChange={() => toggle('maps')} />
                          <span>
                            <b>{count(plan.maps.length, 'battle map')}</b> <small>the DM maps, their grids lined up</small>
                          </span>
                        </label>
                        <label>
                          <input type="checkbox" checked={opts.pictures} onChange={() => toggle('pictures')} />
                          <span>
                            <b>{count(plan.pictures, 'picture')}</b> <small>in the pages (maps and art from the book)</small>
                          </span>
                        </label>
                      </div>
                      <ol className="adv-chapters">
                        {plan.chapters.map((c) => (
                          <li key={c.title}>
                            {c.title}
                            {c.beats.length > 0 && <small> · {c.beats.map((b) => b.title).join(', ')}</small>}
                          </li>
                        ))}
                      </ol>
                    </>
                  )}
                </section>
              )}
            </>
          )}
        </div>
        {!result && !progress && (
          <footer className="cw-foot">
            <span className="cw-summary">{chosen && !chosen.enabled ? 'This book is turned off in the compendium’s books: its NPCs’ stat blocks may not show until you turn it on.' : 'Big adventures take a minute or two.'}</span>
            <button className="fv-btn gold" disabled={!plan} onClick={() => void go()}>
              <BookOpen size={14} /> {campaignId ? 'Load into the campaign' : 'Make the campaign'}
            </button>
          </footer>
        )}
      </div>
    </div>,
    document.querySelector('.workspace') ?? document.body,
  )
}
