import { Cast, Check, Copy, ExternalLink, Image as ImageIcon, MonitorUp, Presentation, Square, Tv, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import '../../../table/effects.js'
import { descendants } from '../state/actions'
import { toast, useApp } from '../state/store'
import { screen, useScreen } from './screen'
import './screen-dialog.css'

/**
 * The DM's screen controller: what the table's TV or second monitor shows (a page as a slide,
 * the screensaver, nothing), the weather over it, and where it goes (a popup window on this
 * computer, or the table server's TV page for a smart TV, a Chromecast or another computer).
 */

interface Effect {
  id: string
  label: string
  icon: string
}
const EFFECTS: Effect[] = (window as unknown as { BWEffects?: { EFFECTS: Effect[] } }).BWEffects?.EFFECTS ?? [{ id: 'none', label: 'Clear', icon: '☀' }]

let current: { campaignId: string; pageId?: string } | null = null
const subs = new Set<() => void>()
/** Open the controller for a campaign; with a page, ready to show it. */
export function openScreen(o: { campaignId: string; pageId?: string } | null) {
  current = o
  if (o) screen.use(o.campaignId)
  subs.forEach((f) => f())
}

export function ScreenHost() {
  const o = useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => current,
  )
  return o ? <ScreenDialog key={o.campaignId + (o.pageId ?? '')} campaignId={o.campaignId} pageId={o.pageId} /> : null
}

type Presenter = { start(): Promise<{ terminate(): void }> }
const presentationApi = () => (window as unknown as { PresentationRequest?: new (urls: string[]) => Presenter }).PresentationRequest

function ScreenDialog({ campaignId, pageId }: { campaignId: string; pageId?: string }) {
  const { state, outputs } = useScreen()
  const pages = useApp((s) => s.pages)
  const [query, setQuery] = useState('')
  const [journal, setJournal] = useState(true)
  const [seconds, setSeconds] = useState(12)
  const [busy, setBusy] = useState('')
  const [tvUrl, setTvUrl] = useState('')
  const [copied, setCopied] = useState(false)
  const close = () => openScreen(null)
  const previewBox = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = previewBox.current
    if (!box) return
    const fit = () => {
      const frame = box.querySelector('iframe')
      if (frame) frame.style.transform = `scale(${box.clientWidth / 1280})`
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(box)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return descendants(campaignId)
      .map((id) => pages[id])
      .filter((p) => p && !p.archived && (!q || (p.title || '').toLowerCase().includes(q)))
      .sort((a, b) => Number(b.id === pageId) - Number(a.id === pageId))
      .slice(0, 80)
  }, [campaignId, pages, query, pageId])

  const run = async (what: string, f: () => Promise<unknown>) => {
    setBusy(what)
    try {
      await f()
    } catch (e) {
      toast(String(e).replace(/^Error:\s*/, ''))
    } finally {
      setBusy('')
    }
  }
  const show = (id: string) =>
    run(id, async () => {
      await screen.showPage(id, { journal })
      if (!outputs.popup && !outputs.tv) toast('Shown. Open the popup window or cast to a TV to see it there.')
      else if (journal) toast('On the screen, and in the players’ journal')
    })
  const cast = () =>
    run('tv', async () => {
      const url = await screen.startTv()
      setTvUrl(url)
      // Chrome and Edge can send a page to a Chromecast or a smart TV themselves.
      const Request = presentationApi()
      if (Request) await new Request([url]).start().catch(() => {})
    })

  const shownTitle = state.mode === 'slide' ? state.slide?.title : state.mode === 'saver' ? 'The screensaver' : 'Nothing (a blank screen)'
  const effect = state.effect

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="account scr-dialog" role="dialog" aria-label="The table's screen">
        <header>
          <span>
            <Tv size={15} /> The table's screen
          </span>
          <button className="icon-button" aria-label="Close" onClick={close}>
            <X size={16} />
          </button>
        </header>
        <section className="scr-dialog-body">
          <div className="scr-col">
            <div className="scr-preview" aria-label="Preview" ref={previewBox}>
              <iframe title="Preview" src={new URL('screen.html?preview', window.location.href).toString()} tabIndex={-1} />
              <span className="scr-now">Showing: {shownTitle}</span>
            </div>

            <h4>Where</h4>
            <div className="scr-outputs">
              <div className={`scr-out ${outputs.popup ? 'on' : ''}`}>
                <MonitorUp size={18} />
                <div>
                  <b>Popup window</b>
                  <small>Drag it to a second monitor, or to a TV on HDMI or screen mirroring.</small>
                </div>
                {outputs.popup ? (
                  <button className="setting-action" onClick={() => screen.closePopup()}>
                    Close
                  </button>
                ) : (
                  <button className="setting-action primary" onClick={() => void run('popup', () => screen.openPopup())}>
                    <ExternalLink size={13} /> Open
                  </button>
                )}
              </div>
              <div className={`scr-out ${outputs.tv ? 'on' : ''}`}>
                <Cast size={18} />
                <div>
                  <b>Cast to a TV</b>
                  <small>{presentationApi() ? 'Chrome and Edge cast it to a Chromecast or smart TV.' : 'Open the address on the TV’s browser.'} Players’ phones never see it.</small>
                </div>
                {outputs.tv ? (
                  <button className="setting-action" onClick={() => (screen.stopTv(), setTvUrl(''))}>
                    Stop
                  </button>
                ) : (
                  <button className="setting-action primary" disabled={busy === 'tv'} onClick={() => void cast()}>
                    <Cast size={13} /> {busy === 'tv' ? 'Connecting…' : 'Cast'}
                  </button>
                )}
              </div>
              {outputs.tv && tvUrl && (
                <div className="scr-url">
                  <code>{tvUrl}</code>
                  <button
                    className="icon-button"
                    aria-label="Copy the address"
                    onClick={() => void navigator.clipboard?.writeText(tvUrl).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))}
                  >
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                </div>
              )}
            </div>

            <h4>Weather</h4>
            <div className="scr-fx-chips" role="radiogroup" aria-label="Weather">
              {EFFECTS.map((e) => (
                <button key={e.id} role="radio" aria-checked={effect.type === e.id} className={effect.type === e.id ? 'on' : ''} onClick={() => screen.set({ effect: { ...effect, type: e.id } })}>
                  <span>{e.icon}</span> {e.label}
                </button>
              ))}
            </div>
            <label className="scr-range">
              <span>Strength</span>
              <input type="range" min={0.1} max={1} step={0.05} value={effect.intensity} disabled={effect.type === 'none'} onChange={(e) => screen.set({ effect: { ...effect, intensity: Number(e.target.value) } })} />
            </label>
          </div>

          <div className="scr-col">
            <h4>What</h4>
            <div className="scr-modes">
              <button className={state.mode === 'blank' ? 'on' : ''} onClick={() => screen.set({ mode: 'blank' })}>
                <Square size={15} /> Blank
              </button>
              <button className={state.mode === 'saver' ? 'on' : ''} disabled={busy === 'saver'} onClick={() => void run('saver', async () => (await screen.screensaver(seconds)) === 0 && toast('No pictures in this campaign yet: add images to its pages or maps.'))}>
                <ImageIcon size={15} /> {busy === 'saver' ? 'Gathering pictures…' : 'Screensaver'}
              </button>
              <select value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} aria-label="Seconds per picture">
                {[6, 12, 20, 40].map((s) => (
                  <option key={s} value={s}>
                    {s} s a picture
                  </option>
                ))}
              </select>
            </div>
            <label className="scr-journal">
              <input type="checkbox" checked={journal} onChange={(e) => setJournal(e.target.checked)} /> Put shown pages in the players’ journal
            </label>
            <input className="scr-search" placeholder="Find a page: an NPC, a place, a handout…" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus={!pageId} />
            <ul className="scr-pages">
              {pageId && pages[pageId] && !list.some((p) => p.id === pageId) && <PageRow id={pageId} onShow={show} busy={busy} live={state.mode === 'slide' ? state.slide?.pageId : undefined} first />}
              {list.map((p) => (
                <PageRow key={p.id} id={p.id} onShow={show} busy={busy} live={state.mode === 'slide' ? state.slide?.pageId : undefined} first={p.id === pageId} />
              ))}
              {list.length === 0 && <li className="scr-empty">No pages match.</li>}
            </ul>
          </div>
        </section>
      </div>
    </div>
  )
}

function PageRow({ id, onShow, busy, live, first }: { id: string; onShow: (id: string) => void; busy: string; live?: string; first?: boolean }) {
  const p = useApp((s) => s.pages[id])
  if (!p) return null
  return (
    <li className={`${live === id ? 'live' : ''} ${first ? 'first' : ''}`}>
      <span className="scr-page-title">
        {p.icon || '📄'} {p.title || 'Untitled'}
      </span>
      <button className="setting-action" disabled={busy === id} onClick={() => onShow(id)}>
        <Presentation size={13} /> {busy === id ? 'Preparing…' : live === id ? 'Show again' : 'Show'}
      </button>
    </li>
  )
}
