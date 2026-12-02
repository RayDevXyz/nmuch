import { useSyncExternalStore } from 'react'

/**
 * Is there a newer BrainWaves? Two places can have one:
 * - **your server** (its /version.json): the app open here is older than what the server
 *   serves now. "Update now" reloads into it.
 * - **GitHub** (the repository's main branch): a newer version is out, and your server
 *   hasn't installed it yet. The server's container has to pull the new image; the app
 *   says so, with what changed.
 * Checked when the app opens, every half hour and when you come back to it. Only for the
 * web app (the desktop program and builds without a commit don't check).
 */

export const REPO = (import.meta.env.VITE_UPDATE_REPO as string | undefined) || 'RayDevXyz/nmuch'
export const BUILD = { sha: __BUILD_SHA__, at: __BUILD_TIME__ }
export const shortSha = (sha: string) => (/^[0-9a-f]{7,}$/.test(sha) ? sha.slice(0, 7) : sha)

export interface UpdateState {
  /** The server serves a newer build than this one. */
  server: { sha: string; builtAt: string } | null
  /** GitHub has commits the server doesn't. */
  github: { ahead: number; latest: string; message: string; date: string; url: string } | null
  checkedAt: number | null
  checking: boolean
  error: string | null
}

let state: UpdateState = { server: null, github: null, checkedAt: null, checking: false, error: null }
const subs = new Set<() => void>()
const set = (patch: Partial<UpdateState>) => {
  state = { ...state, ...patch }
  subs.forEach((l) => l())
}
export const useUpdates = () =>
  useSyncExternalStore(
    (l) => (subs.add(l), () => subs.delete(l)),
    () => state,
  )

const enabled = () => typeof window !== 'undefined' && !('__TAURI_INTERNALS__' in window) && BUILD.sha !== 'dev'

/** What the server serves now. */
async function serverVersion(): Promise<{ sha: string; builtAt: string } | null> {
  const r = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' })
  if (!r.ok) return null
  const v = (await r.json()) as { sha?: string; builtAt?: string }
  return v.sha ? { sha: v.sha, builtAt: v.builtAt ?? '' } : null
}

/** Commits on GitHub's main branch after `sha` (null: none, or GitHub can't say). */
async function githubAhead(sha: string): Promise<UpdateState['github']> {
  const r = await fetch(`https://api.github.com/repos/${REPO}/compare/${sha}...main`, { headers: { accept: 'application/vnd.github+json' }, cache: 'no-store' })
  if (!r.ok) return null // an unknown commit (a fork, a local build) or the hourly limit
  const c = (await r.json()) as { status: string; ahead_by: number; html_url: string; commits: { sha: string; commit: { message: string; committer: { date: string } } }[] }
  if (c.status !== 'ahead' || !c.ahead_by) return null
  const last = c.commits[c.commits.length - 1]
  const date = last?.commit.committer.date ?? ''
  // A commit from the last 20 minutes: its image is still being built.
  if (date && Date.now() - Date.parse(date) < 20 * 60_000 && c.ahead_by === 1) return null
  return { ahead: c.ahead_by, latest: last?.sha ?? '', message: (last?.commit.message ?? '').split('\n')[0], date, url: c.html_url }
}

export async function checkForUpdates() {
  if (!enabled() || state.checking) return
  set({ checking: true, error: null })
  try {
    const server = await serverVersion().catch(() => null)
    const serverNewer = server && server.sha !== BUILD.sha && server.sha !== 'dev' ? server : null
    const github = await githubAhead(server?.sha && server.sha !== 'dev' ? server.sha : BUILD.sha).catch(() => null)
    set({ server: serverNewer, github, checkedAt: Date.now(), checking: false })
  } catch (e) {
    set({ checking: false, checkedAt: Date.now(), error: String(e) })
  }
}

/** Load the version the server has now. */
export async function updateNow() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration()
    await reg?.update()
  } catch {
    /* no service worker: a reload is enough */
  }
  location.reload()
}

const LATER = 'bw-update-later'
/** "Later": not again for this version today. */
export function later(key: string) {
  try {
    localStorage.setItem(LATER, JSON.stringify({ key, until: Date.now() + 12 * 3600_000 }))
  } catch {
    /* private mode */
  }
  set({})
}
export function snoozed(key: string): boolean {
  try {
    const v = JSON.parse(localStorage.getItem(LATER) || 'null') as { key: string; until: number } | null
    return !!v && v.key === key && v.until > Date.now()
  } catch {
    return false
  }
}

let started = false
export function startUpdateChecks() {
  if (started || !enabled()) return
  started = true
  setTimeout(() => void checkForUpdates(), 8000)
  setInterval(() => void checkForUpdates(), 30 * 60_000)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - (state.checkedAt ?? 0) > 5 * 60_000) void checkForUpdates()
  })
}

/** Whether this BrainWaves checks for updates (the web app, built from a known commit). */
export const updatesAvailable = enabled

/** "Check for updates" in the menu: check now, and say what was found. */
export async function checkNow() {
  const { toast } = await import('../state/store')
  // A new check, even if "Later" was chosen.
  try {
    localStorage.removeItem(LATER)
  } catch {
    /* private mode */
  }
  await checkForUpdates()
  if (state.error) toast('Could not check for updates')
  else if (!state.server && !state.github) toast(`BrainWaves is up to date (${shortSha(BUILD.sha)})`)
}
