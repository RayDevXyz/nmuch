import { useSyncExternalStore } from 'react'
import { queryDatabase } from '../database/api'
import { readElements } from '../edgeless/model'
import { descendants, withPage } from '../state/actions'
import { getState } from '../state/store'
import { getRoles, getSheet } from '../dnd/api'
import { pageHtml, publishPage } from '../dnd/hub'
import { getTable, liveFor } from '../dnd/live'
import { loadParty } from '../dnd/tableCharacters'

/**
 * The DM's screen: a TV or second monitor that shows the table a page (an NPC, a location, a
 * handout), the screensaver (the campaign's pictures) or nothing, with weather over it. Two
 * outputs show the same state: a popup window on this computer (screen.html, fed over a
 * BroadcastChannel) and the table server's TV page (/screen/<room>, fed through the live room).
 * The drawing is apps/table/screen-view.js and effects.js, shared by both.
 */

export interface ScreenImage {
  /** A data URL or a web address (the TV gets data URLs as hashes, see Live.screen). */
  src?: string
  hash?: string
}
export interface Slide {
  pageId?: string
  title: string
  icon?: string
  kind?: string
  facts?: string[]
  image?: ScreenImage | null
  html?: string
}
export interface SaverPicture {
  img: ScreenImage
  caption?: string
}
export interface ScreenState {
  mode: 'blank' | 'slide' | 'saver'
  /** The campaign's name, shown small in a corner. */
  title?: string
  slide?: Slide | null
  saver?: { images: SaverPicture[]; seconds: number } | null
  effect: { type: string; intensity: number }
}

import { CHANNEL } from './channel'
export { CHANNEL }

/** What a page is, in the words a slide shows above its title. */
const KIND: Record<string, string> = {
  npc: 'Character',
  npcs: 'Character',
  location: 'Location',
  locations: 'Location',
  faction: 'Faction',
  factions: 'Faction',
  session: 'Session',
  character: 'Hero',
  characters: 'Hero',
  campaign: 'Campaign',
  map: 'Map',
  scene: 'Battle map',
}

const isPicture = (src: unknown): src is string => typeof src === 'string' && /^(data:image\/|https?:\/\/|blob:)/.test(src)

/** The pictures in a page: its image blocks, then the canvas's pictures (largest first). */
export async function pagePictures(pageId: string): Promise<{ src: string; caption: string }[]> {
  try {
    return await withPage(pageId, (s) => {
      const out: { src: string; caption: string }[] = []
      const walk = (n: { type?: string; attrs?: Record<string, unknown>; content?: unknown[] }) => {
        if (n.type === 'image' && isPicture(n.attrs?.src)) out.push({ src: n.attrs!.src as string, caption: String(n.attrs?.caption ?? '') })
        for (const c of (n.content ?? []) as (typeof n)[]) walk(c)
      }
      for (const n of s.notesJSON(true) as (Parameters<typeof walk>[0])[]) walk(n)
      const canvas = readElements(s.doc)
        .filter((e): e is Extract<typeof e, { type: 'image' }> => e.type === 'image' && isPicture((e as { src?: string }).src))
        .sort((a, b) => b.xywh[2] * b.xywh[3] - a.xywh[2] * a.xywh[3])
      for (const e of canvas) out.push({ src: e.src, caption: (e as { text?: string }).text ?? '' })
      return out
    })
  } catch {
    return []
  }
}

/** A row's short values (its select, number, text and date properties) as facts for a slide. */
async function rowFacts(pageId: string): Promise<string[]> {
  const page = getState().pages[pageId]
  const parent = page?.databaseId ?? page?.parentId
  if (!parent) return []
  try {
    const db = await queryDatabase(parent)
    const row = db.rows.find((r) => r.id === pageId)
    if (!row) return []
    const out: string[] = []
    for (const p of db.properties) {
      const v = row.values[p.id]
      if (v == null || v === '') continue
      const name = (id: unknown) => p.options?.find((o) => o.id === id || o.name === id)?.name ?? String(id)
      let text = ''
      if (p.type === 'select') text = name(v)
      else if (p.type === 'multiSelect' && Array.isArray(v)) text = v.map(name).join(', ')
      else if (p.type === 'number') text = `${p.name}: ${v}`
      else if (p.type === 'text' && typeof v === 'string' && v.length <= 60) text = /^(status|role|race|class|type|kind)$/i.test(p.name) ? v : `${p.name}: ${v}`
      if (text && !/^(secret|dm|notes?|hidden)/i.test(p.name)) out.push(text)
    }
    return out.slice(0, 6)
  } catch {
    return []
  }
}

/** A page as a slide: its title, what it is, its facts, its first picture and its text. */
export async function slideFor(pageId: string): Promise<Slide> {
  const page = getState().pages[pageId]
  const roles = getRoles()
  const role = roles[pageId] ?? roles[page?.databaseId ?? ''] ?? roles[page?.parentId ?? ''] ?? ''
  const [html, pictures, facts, sheet] = await Promise.all([
    pageHtml(pageId).catch(() => ''),
    pagePictures(pageId),
    rowFacts(pageId),
    role === 'characters' || role === 'character' ? getSheet(pageId).catch(() => null) : Promise.resolve(null),
  ])
  // A hero's portrait before anything else in the page.
  const hero = sheet?.portrait && isPicture(sheet.portrait) ? sheet.portrait : pictures[0]?.src
  // The hero picture isn't shown twice: once beside the text, not again in it.
  const body = hero ? html.replace(new RegExp(`<img[^>]*src="${hero.slice(0, 60).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^"]*"[^>]*>`), '') : html
  return {
    pageId,
    title: page?.title || 'Untitled',
    icon: page?.icon || '',
    kind: KIND[role] ?? '',
    facts: sheet ? [sheet.race ?? '', sheet.class ? `${sheet.class} ${sheet.level ?? ''}`.trim() : ''].filter(Boolean).concat(facts) : facts,
    image: hero ? { src: hero } : null,
    html: body,
  }
}

/** Every picture in the campaign (its pages, maps, and its heroes' portraits), for the screensaver. */
export async function campaignPictures(campaignId: string, max = 80): Promise<SaverPicture[]> {
  const pages = getState().pages
  const ids = [campaignId, ...descendants(campaignId)].slice(0, 400)
  const out: SaverPicture[] = []
  const seen = new Set<string>()
  const add = (src: string, caption: string) => {
    const key = src.length > 200 ? `${src.length}:${src.slice(-120)}` : src
    if (seen.has(key) || out.length >= max) return
    seen.add(key)
    out.push({ img: { src }, caption })
  }
  for (const id of ids) {
    if (out.length >= max) break
    for (const p of await pagePictures(id)) add(p.src, p.caption || pages[id]?.title || '')
  }
  for (const c of await loadParty(campaignId).catch(() => [])) if (c.sheet?.portrait && isPicture(c.sheet.portrait)) add(c.sheet.portrait, c.name)
  return out
}

// ---------------------------------------------------------------- the controller

export interface Outputs {
  popup: boolean
  tv: boolean
}

class ScreenControl {
  campaignId: string | null = null
  state: ScreenState = { mode: 'blank', effect: { type: 'none', intensity: 0.6 } }
  outputs: Outputs = { popup: false, tv: false }
  private channel: BroadcastChannel | null = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL) : null
  private popup: Window | null = null
  private listeners = new Set<() => void>()
  private snapshot = { state: this.state, outputs: this.outputs, campaignId: this.campaignId }
  private watch: ReturnType<typeof setInterval> | undefined

  constructor() {
    // A popup that (re)loads asks for what to show.
    if (this.channel)
      this.channel.onmessage = (e) => {
        if (e.data?.t === 'hello') {
          this.setOutputs({ popup: true })
          this.post()
        } else if (e.data?.t === 'peek') this.post()
        else if (e.data?.t === 'bye') this.setOutputs({ popup: false })
      }
  }

  subscribe = (l: () => void) => (this.listeners.add(l), () => this.listeners.delete(l))
  getSnapshot = () => this.snapshot
  private changed() {
    this.snapshot = { state: this.state, outputs: this.outputs, campaignId: this.campaignId }
    this.listeners.forEach((l) => l())
  }
  private setOutputs(patch: Partial<Outputs>) {
    this.outputs = { ...this.outputs, ...patch }
    this.changed()
  }

  /** Which campaign the screen is for (its name in the corner, its room for the TV). */
  use(campaignId: string) {
    if (this.campaignId !== campaignId) {
      this.campaignId = campaignId
      this.state = { ...this.state, title: getState().pages[campaignId]?.title || '' }
      if (this.outputs.tv) this.setOutputs({ tv: false })
      this.changed()
    }
  }

  /** Change what the screens show. */
  set(patch: Partial<ScreenState>) {
    this.state = { ...this.state, ...patch }
    this.changed()
    this.post()
  }

  private post() {
    this.channel?.postMessage({ t: 'screen', screen: this.state })
    if (this.outputs.tv && this.campaignId) void liveFor(this.campaignId).screen(this.state)
  }

  /** Open the popup window (another monitor, or a TV on HDMI or screen mirroring). */
  async openPopup() {
    const url = new URL('screen.html', window.location.href).toString()
    if ('__TAURI_INTERNALS__' in window) {
      const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow')
      const existing = await WebviewWindow.getByLabel('screen')
      if (existing) return void existing.setFocus()
      new WebviewWindow('screen', { url: 'screen.html', title: `${this.state.title || 'BrainWaves'}: the table's screen`, width: 1280, height: 720 })
      return
    }
    if (this.popup && !this.popup.closed) return void this.popup.focus()
    this.popup = window.open(url, 'bw-screen', 'popup,width=1280,height=720')
    if (!this.popup) throw new Error('The browser blocked the popup. Allow popups for BrainWaves and try again.')
    // A popup closed with its own window button says nothing in some browsers: check.
    clearInterval(this.watch)
    this.watch = setInterval(() => {
      if (this.popup?.closed) {
        clearInterval(this.watch)
        this.popup = null
        this.setOutputs({ popup: false })
      }
    }, 1000)
  }
  closePopup() {
    this.channel?.postMessage({ t: 'close' })
    this.popup?.close()
    this.popup = null
    this.setOutputs({ popup: false })
  }

  /** Feed the table server's TV page (/screen/<room>); returns its address. */
  async startTv(): Promise<string> {
    if (!this.campaignId) throw new Error('Open the screen from a campaign.')
    const table = await getTable()
    if (!table?.server) throw new Error('Set up the table server first: Settings → Players’ table.')
    const live = liveFor(this.campaignId)
    const code = live.state.status === 'live' && live.state.room ? live.state.room : await live.start({ ...table }, getState().pages[this.campaignId]?.title || 'Campaign')
    this.setOutputs({ tv: true })
    await live.screen(this.state)
    return `${table.server.replace(/\/+$/, '')}/screen/${code}`
  }
  stopTv() {
    if (this.campaignId) void liveFor(this.campaignId).screen({ mode: 'blank', title: this.state.title, effect: { type: 'none', intensity: 0 } })
    this.setOutputs({ tv: false })
  }

  /** Show a page on the screens, and put it in the players' journal ("Shown at the table"). */
  async showPage(pageId: string, opts: { journal: boolean }) {
    const slide = await slideFor(pageId)
    this.set({ mode: 'slide', slide })
    if (opts.journal && this.campaignId) await publishPage(pageId, this.campaignId, 'shown')
  }

  async screensaver(seconds: number) {
    if (!this.campaignId) return
    const images = await campaignPictures(this.campaignId)
    this.set({ mode: 'saver', saver: { images, seconds } })
    return images.length
  }
}

export const screen = new ScreenControl()

export function useScreen() {
  return useSyncExternalStore(screen.subscribe, screen.getSnapshot)
}
