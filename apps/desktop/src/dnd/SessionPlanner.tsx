import { CalendarClock, Check, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { createRow, queryDatabase } from '../database/api'
import { uid } from '../lib/id'
import { toast } from '../state/store'
import { getPlanner, setPlanner, type Planner } from './hub'

/**
 * The next session: propose dates, see who can come (players answer on the table site), pick
 * one. The chosen date is the prep deadline: a countdown here, and a Session page with its date.
 */

const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
const time = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
const clean = (e: unknown) => String(e).replace(/^Error:\s*/, '')

/** "in 11 days", "tomorrow", "in 5 h". */
export function countdown(ms: number): string {
  const left = ms - Date.now()
  if (left < 0) return 'now'
  const days = Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000)
  if (days >= 2) return `in ${days} days`
  if (days === 1) return 'tomorrow'
  const h = Math.floor(left / 3600000)
  return h > 0 ? `in ${h} h` : 'within the hour'
}

/** Next Saturday at 19:00, as a datetime-local value. */
function suggestion(): string {
  const d = new Date()
  d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7 || 7))
  d.setHours(19, 0, 0, 0)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T19:00`
}

export function SessionPlanner({ campaignId, sessionsDb, panel: Panel }: { campaignId: string; sessionsDb: string; panel: (p: { title: string; icon: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) => React.ReactElement }) {
  const [plan, setPlan] = useState<Planner | null>(null)
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const [when, setWhen] = useState(suggestion)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [, tick] = useState(0)

  const load = () =>
    void getPlanner(campaignId).then(
      (p) => (setPlan(p), setError('')),
      (e) => setError(clean(e)),
    )
  useEffect(() => {
    load()
    // Players' answers arrive on the table server: look again now and then.
    const t = setInterval(load, 30000)
    const m = setInterval(() => tick((n) => n + 1), 60000)
    return () => (clearInterval(t), clearInterval(m))
  }, [campaignId])

  const save = async (proposals: { id?: string; at: number; note: string }[], chosen: Planner['chosen']) => {
    setBusy(true)
    try {
      setPlan(await setPlanner(campaignId, proposals, chosen))
    } catch (e) {
      toast(clean(e))
    } finally {
      setBusy(false)
    }
  }
  const kept = () => (plan?.proposals ?? []).map((p) => ({ id: p.id, at: p.at, note: p.note }))

  const add = async () => {
    const at = new Date(when).getTime()
    if (!Number.isFinite(at)) return toast('Choose a date and time.')
    if (at < Date.now()) return toast('That date has passed.')
    await save([...kept(), { at, note: note.trim() }].sort((a, b) => a.at - b.at), plan?.chosen ?? null)
    setNote('')
    setAdding(false)
  }
  const remove = (id: string) => void save(kept().filter((p) => p.id !== id), plan?.chosen ?? null)
  /** The date for the next session: the deadline, and a Session page with its date. */
  const pick = async (at: number, n: string) => {
    await save(kept(), { at, note: n })
    try {
      const date = new Date(at)
      const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
      const rows = (await queryDatabase(sessionsDb)).rows
      if (!rows.some((r) => String(r.values.date ?? '').slice(0, 10) === iso)) {
        const num = rows.reduce((m, r) => Math.max(m, Number(r.values.number ?? 0)), 0) + 1
        await createRow(sessionsDb, uid(), `Session ${num}`, { number: num, date: iso, ...(n ? { summary: n } : {}) })
      }
      toast(`Next session: ${day(at)}, ${time(at)}. Players see it on the table site.`)
    } catch (e) {
      toast(clean(e))
    }
  }

  const chosen = plan?.chosen && plan.chosen.at > Date.now() - 6 * 3600000 ? plan.chosen : null
  const open = (plan?.proposals ?? []).filter((p) => p.at > Date.now() - 3600000 && (!chosen || p.at !== chosen.at))
  const daysLeft = chosen ? Math.max(0, Math.round((new Date(chosen.at).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000)) : 0

  return (
    <Panel
      title="Next session"
      icon={<CalendarClock size={14} />}
      action={
        <button className="fv-btn" onClick={() => setAdding((a) => !a)} disabled={!!error && !plan}>
          <Plus size={12} /> Propose a date
        </button>
      }
    >
      {error && !plan && <p className="cp-empty">{error.includes('Set up your table server') ? 'Set up the players’ table (below) to plan sessions with your players.' : error}</p>}
      {chosen && (
        <div className={`sp-deadline ${daysLeft <= 2 ? 'urgent' : daysLeft <= 7 ? 'soon' : ''}`}>
          <span className="sp-label">◆ Prep deadline</span>
          <strong>
            {day(chosen.at)}, {time(chosen.at)}
          </strong>
          <span className="sp-count">{countdown(chosen.at)}</span>
          {chosen.note && <span className="sp-note">{chosen.note}</span>}
          <button className="sp-x" title="Unschedule" aria-label="Unschedule" onClick={() => void save(kept(), null)} disabled={busy}>
            <X size={13} />
          </button>
        </div>
      )}
      {adding && (
        <div className="sp-add cw-row">
          <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="Date and time" />
          <input placeholder="Note (optional): where, online…" value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void add()} />
          <button className="fv-btn gold" disabled={busy} onClick={() => void add()}>
            Propose
          </button>
        </div>
      )}
      {plan && !chosen && open.length === 0 && !adding && <p className="cp-empty">No session planned. Propose a few dates: players answer yes, maybe or no on the table site, and you pick one.</p>}
      {open.length > 0 && (
        <ul className="sp-dates">
          {open.map((p) => {
            const count = (a: string) => p.answers.filter((x) => x.answer === a).length
            return (
              <li key={p.id}>
                <div className="sp-when">
                  <b>{day(p.at)}</b> {time(p.at)}
                  {p.note && <small> · {p.note}</small>}
                </div>
                <div className="sp-answers">
                  <span className="sp-tally">
                    <i className="yes">{count('yes')} yes</i> · <i className="maybe">{count('maybe')} maybe</i> · <i className="no">{count('no')} no</i>
                  </span>
                  {p.answers.map((a) => (
                    <span key={a.name} className={`sp-who ${a.answer}`} title={a.answer}>
                      {a.name}
                    </span>
                  ))}
                </div>
                <div className="sp-actions">
                  <button className="fv-btn gold" disabled={busy} onClick={() => void pick(p.at, p.note)} title="The next session: players see it, and it's your prep deadline">
                    <Check size={12} /> Pick
                  </button>
                  <button className="sp-x" disabled={busy} aria-label="Remove this date" title="Remove this date" onClick={() => remove(p.id)}>
                    <Trash2 size={13} />
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}
