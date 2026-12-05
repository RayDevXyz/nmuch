import { coreClient } from '../lib/storage'
import { getState, subscribeApp } from '../state/store'
import { renderPage, type RenderCtx } from './render'

/**
 * Sharing pages on your own pages server (`crates/bw-pages`, the `nmuch-pages` image).
 *
 * A **share** is one site there: a page, or a page with all its sub-pages (a menu links them),
 * at `<server>/s/<slug>`. The slug is random unless you choose one. A share can have a password
 * and a date it stops working, and can keep itself up to date: when a shared page changes, it's
 * published again a few seconds later (a new or removed sub-page republishes the whole site).
 *
 * BrainWaves' own side talks to the pages server (`pagesSend`), so the publisher key never
 * reaches the browser. What's shared is remembered in the workspace (`pagesShares`).
 */

export interface Share {
  slug: string
  /** The page that was shared. */
  root: string
  title: string
  /** Its sub-pages go along. */
  subtree: boolean
  /** Published again when it changes. */
  auto: boolean
  locked: boolean
  expires: number | null
  /** Last published. */
  at: number
  /** What was published: pages and pictures. */
  pages: string[]
  assets: string[]
}

const call = <T>(command: string, args: Record<string, unknown> = {}) => coreClient().call<T>(command, args)
const send = <T>(method: 'GET' | 'PUT' | 'DELETE', path: string, body?: unknown) =>
  call<T>('pagesSend', { method, path, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })

// ---------------------------------------------------------------- the server

export const pagesServer = () => call<{ url: string } | null>('pagesServer')
export const setPagesServer = (url: string, key: string) => call<void>('pagesSetServer', { url, key })
export const testPagesServer = () => call<{ ok: boolean; sites: number }>('pagesTest')

// ---------------------------------------------------------------- what's shared

let cache: Record<string, Share> | null = null
const subs = new Set<() => void>()
export function onShares(f: () => void) {
  subs.add(f)
  return () => void subs.delete(f)
}
export async function shares(): Promise<Record<string, Share>> {
  cache ??= await call<Record<string, Share>>('pagesShares').catch(() => ({}))
  return cache
}
async function remember(slug: string, share: Share | null) {
  cache = await call<Record<string, Share>>('pagesSetShare', { slug, share })
  subs.forEach((f) => f())
}
/** The shares a page is the root of. */
export async function sharesOf(pageId: string): Promise<Share[]> {
  return Object.values(await shares()).filter((s) => s.root === pageId)
}
/** The shares a page is published in (as their root or a sub-page). */
export async function sharesWith(pageId: string): Promise<Share[]> {
  return Object.values(await shares()).filter((s) => s.pages.includes(pageId))
}

export async function shareUrl(s: Share): Promise<string> {
  const server = await pagesServer()
  return `${server?.url ?? ''}/s/${s.slug}`
}

const ALPHABET = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
/** An address nobody guesses: 14 letters and digits (about 80 bits). */
export function randomSlug(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(14))
  return [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('')
}
export const validSlug = (s: string) => /^[A-Za-z0-9_][A-Za-z0-9_-]{2,63}$/.test(s)

/** The pages a share publishes: the page, and with `subtree` every page under it (not archived). */
export function pagesOf(root: string, subtree: boolean): string[] {
  const pages = getState().pages
  if (!pages[root]) return []
  const out = [root]
  if (!subtree) return out
  const kids = new Map<string, string[]>()
  for (const p of Object.values(pages)) {
    // A database's rows hang off it by `databaseId`.
    const up = p.parentId ?? p.databaseId
    if (p.trashedAt != null || p.archived || !up) continue
    kids.set(up, [...(kids.get(up) ?? []), p.id])
  }
  const order = (ids: string[]) => ids.map((id) => pages[id]).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.createdAt - b.createdAt))
  const walk = (id: string, depth: number) => {
    if (depth > 30) return
    for (const p of order(kids.get(id) ?? [])) {
      out.push(p.id)
      walk(p.id, depth + 1)
    }
  }
  walk(root, 0)
  return out
}

function navOf(ids: string[]) {
  const pages = getState().pages
  const set = new Set(ids)
  return ids.map((id) => {
    const p = pages[id]
    const up = p.parentId ?? p.databaseId
    const icon = p.icon && !/^(data:|https?:)/.test(p.icon) && p.icon.length <= 16 ? p.icon : ''
    return { id, title: p.title || 'Untitled', icon, parent: up && set.has(up) ? up : null }
  })
}

function base64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

async function upload(slug: string, files: Map<string, Blob>, have: Set<string>, progress?: (m: string) => void) {
  let n = 0
  const todo = [...files].filter(([name]) => !have.has(name))
  for (const [name, blob] of todo) {
    progress?.(`Uploading pictures… ${++n} of ${todo.length}`)
    await call('pagesSend', { method: 'PUT', path: `/api/sites/${slug}/assets/${name}`, bodyBase64: base64(await blob.arrayBuffer()) })
    have.add(name)
  }
}

export interface ShareOptions {
  slug: string
  subtree: boolean
  auto: boolean
  /** A new password; '' removes it; undefined keeps it. */
  password?: string
  /** null: never. */
  expires: number | null
  title?: string
}

/** Publish a page (and its sub-pages) as a site; again, to bring it up to date. */
export async function publish(root: string, o: ShareOptions, progress?: (m: string) => void): Promise<Share> {
  const page = getState().pages[root]
  if (!page) throw new Error('That page is gone.')
  if (!validSlug(o.slug)) throw new Error('A link name is 3 to 64 letters, digits, - or _.')
  const ids = pagesOf(root, o.subtree)
  const title = o.title || page.title || 'Untitled'
  const site = { title, home: root, nav: navOf(ids), expires: o.expires, ...(o.password === undefined ? {} : { password: o.password }) }
  progress?.('Getting the site ready…')
  const made = await send<{ locked: boolean }>('PUT', `/api/sites/${o.slug}`, site)
  const have = new Set(await send<string[]>('GET', `/api/sites/${o.slug}/assets`).catch(() => [] as string[]))
  const ctx: RenderCtx = { slug: o.slug, inSite: new Set(ids), files: new Map() }
  let n = 0
  for (const id of ids) {
    progress?.(`Publishing ${++n} of ${ids.length}: ${getState().pages[id]?.title || 'Untitled'}`)
    const r = await renderPage(ctx, id)
    await upload(o.slug, ctx.files, have)
    await send('PUT', `/api/sites/${o.slug}/pages/${id}`, r)
  }
  // Pictures no page uses any more go.
  await send('PUT', `/api/sites/${o.slug}`, { ...site, password: undefined, assets: [...ctx.files.keys()] })
  const share: Share = { slug: o.slug, root, title, subtree: o.subtree, auto: o.auto, locked: made?.locked ?? false, expires: o.expires, at: Date.now(), pages: ids, assets: [...ctx.files.keys()] }
  await remember(o.slug, share)
  return share
}

/** One page of a share published again (after an edit). */
async function republishPage(s: Share, id: string): Promise<void> {
  const ctx: RenderCtx = { slug: s.slug, inSite: new Set(s.pages), files: new Map() }
  const r = await renderPage(ctx, id)
  const have = new Set(s.assets)
  await upload(s.slug, ctx.files, have)
  await send('PUT', `/api/sites/${s.slug}/pages/${id}`, r)
  // A new title or icon: the menu too.
  await send('PUT', `/api/sites/${s.slug}`, { title: s.title, home: s.root, nav: navOf(s.pages), expires: s.expires })
  await remember(s.slug, { ...s, at: Date.now(), assets: [...have] })
}

/** Stop sharing: the link stops working. */
export async function unshare(slug: string): Promise<void> {
  await send('DELETE', `/api/sites/${slug}`).catch((e) => {
    if (!/404/.test(String(e))) throw e
  })
  await remember(slug, null)
}

/** Change a share's password or expiry without publishing its pages again. */
export async function updateAccess(s: Share, password: string | undefined, expires: number | null): Promise<Share> {
  const made = await send<{ locked: boolean }>('PUT', `/api/sites/${s.slug}`, {
    title: s.title,
    home: s.root,
    nav: navOf(s.pages.filter((id) => getState().pages[id])),
    expires,
    ...(password === undefined ? {} : { password }),
  })
  const next = { ...s, locked: made?.locked ?? s.locked, expires }
  await remember(s.slug, next)
  return next
}

// ---------------------------------------------------------------- keeping shares up to date

let started = false
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const DELAY = 4000

/**
 * Watch the pages: a page in a share that keeps itself up to date is published again a few
 * seconds after it changes; a sub-page added, moved or removed republishes the whole site.
 */
export function startAutoShare() {
  if (started) return
  started = true
  let last = getState().pages
  subscribeApp(() => {
    const now = getState().pages
    if (now === last) return
    const before = last
    last = now
    void shares().then((all) => {
      for (const s of Object.values(all)) {
        if (!s.auto) continue
        const ids = pagesOf(s.root, s.subtree)
        const structure = ids.length !== s.pages.length || ids.some((id, i) => id !== s.pages[i])
        if (!now[s.root]) continue
        if (structure) schedule(`site:${s.slug}`, () => publish(s.root, { slug: s.slug, subtree: s.subtree, auto: true, expires: s.expires, title: s.title }).then(() => {}))
        else
          for (const id of ids) {
            const a = before[id]
            const b = now[id]
            if (a && b && (a.updatedAt !== b.updatedAt || a.title !== b.title || a.icon !== b.icon)) schedule(`page:${s.slug}:${id}`, () => republishPage(s, id))
          }
      }
    })
  })
}

function schedule(key: string, run: () => Promise<void>) {
  clearTimeout(timers.get(key))
  timers.set(
    key,
    setTimeout(() => {
      timers.delete(key)
      // The share as it is now (it may have been stopped meanwhile).
      run().catch((e) => console.warn('Sharing: could not update', key, e))
    }, DELAY),
  )
}

/** A whole share brought up to date now. */
export function republish(s: Share, progress?: (m: string) => void) {
  return publish(s.root, { slug: s.slug, subtree: s.subtree, auto: s.auto, expires: s.expires, title: s.title }, progress)
}
