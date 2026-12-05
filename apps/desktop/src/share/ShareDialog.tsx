import { Check, Copy, ExternalLink, Globe, Link2, Lock, RefreshCw, Settings2, Trash2, X } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { openExternal } from '../lib/storage'
import { toast, useApp } from '../state/store'
import { onShares, startAutoShare, pagesOf, pagesServer, publish, randomSlug, republish, setPagesServer, sharesOf, sharesWith, shareUrl, testPagesServer, unshare, updateAccess, validSlug, type Share } from './share'

/**
 * "Share…": a page, or a page with all its sub-pages, as read-only web pages on your own pages
 * server, at a link you hand out. Optional password and expiry; kept up to date by itself.
 */

let current: string | null = null
const subs = new Set<() => void>()
export function openShare(pageId: string | null) {
  current = pageId
  subs.forEach((f) => f())
}
const close = () => openShare(null)

export function ShareHost() {
  // Shares that keep themselves up to date are watched from the start.
  useEffect(() => startAutoShare(), [])
  const id = useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => current,
  )
  return id ? <ShareDialog key={id} pageId={id} /> : null
}

const EXPIRY: [string, number | null][] = [
  ['Never', null],
  ['In a day', 1],
  ['In a week', 7],
  ['In a month', 30],
  ['In a year', 365],
]
const when = (ms: number) => new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const err = (e: unknown) => toast(String(e).replace(/^Error:\s*/, ''))

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast('Link copied')
  } catch {
    window.prompt('Copy the link:', text)
  }
}

function ShareDialog({ pageId }: { pageId: string }) {
  const page = useApp((s) => s.pages[pageId])
  const pages = useApp((s) => s.pages)
  const [server, setServer] = useState<{ url: string } | null | undefined>(undefined)
  const [editServer, setEditServer] = useState(false)
  const [mine, setMine] = useState<Share[]>([])
  const [within, setWithin] = useState<Share[]>([])
  const [busy, setBusy] = useState('')

  const reload = () => {
    void sharesOf(pageId).then(setMine)
    void sharesWith(pageId).then((l) => setWithin(l.filter((s) => s.root !== pageId)))
  }
  useEffect(() => {
    void pagesServer().then(setServer, () => setServer(null))
    reload()
    const off = onShares(reload)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && close()
    window.addEventListener('keydown', onKey)
    return () => {
      off()
      window.removeEventListener('keydown', onKey)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId])

  const kids = pagesOf(pageId, true).length - 1
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && close()}>
      <div className="account tpl-dialog share-dialog" role="dialog" aria-label="Share">
        <header>
          <span>
            <Globe size={15} /> Share {page ? `“${page.title || 'Untitled'}”` : ''}
          </span>
          <button className="icon-button" aria-label="Close" onClick={close} disabled={!!busy}>
            <X size={16} />
          </button>
        </header>
        <section>
          {server === undefined ? (
            <p className="account-hint">One moment…</p>
          ) : !server || editServer ? (
            <ServerForm
              current={server}
              onDone={(s) => {
                setServer(s)
                setEditServer(false)
              }}
              onCancel={server ? () => setEditServer(false) : undefined}
            />
          ) : (
            <>
              {mine.map((s) => (
                <ShareRow key={s.slug} share={s} busy={busy} setBusy={setBusy} />
              ))}
              {within.map((s) => (
                <p key={s.slug} className="account-hint share-within">
                  <Link2 size={12} /> Also published as part of <b>{pages[s.root]?.title || s.title}</b>.{' '}
                  <button className="link-button" onClick={() => openShare(s.root)}>
                    Open that share
                  </button>
                </p>
              ))}
              <NewShare pageId={pageId} kids={kids} first={mine.length === 0} busy={busy} setBusy={setBusy} />
              <p className="share-server">
                Pages server: <code>{server.url}</code>{' '}
                <button className="link-button" onClick={() => setEditServer(true)} disabled={!!busy}>
                  Change
                </button>
              </p>
            </>
          )}
        </section>
      </div>
    </div>
  )
}

function ServerForm({ current, onDone, onCancel }: { current: { url: string } | null; onDone: (s: { url: string }) => void; onCancel?: () => void }) {
  const [url, setUrl] = useState(current?.url ?? '')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      await setPagesServer(url, key)
      const t = await testPagesServer()
      toast(`Connected to your pages server${t.sites ? ` (${t.sites} shared)` : ''}`)
      onDone({ url: url.trim().replace(/\/+$/, '') })
    } catch (e) {
      err(e)
      setBusy(false)
    }
  }
  return (
    <>
      <p className="account-hint">
        Shared pages live on your own <b>pages server</b>: the <code>nmuch-pages</code> container next to BrainWaves (in Cosmos, give it an address like{' '}
        <code>pages.example.com</code>). It prints its <b>publisher key</b> when it starts, or you set <code>BW_PAGES_KEY</code>.
      </p>
      <label className="sync-field">
        <span>Address</span>
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://pages.example.com" autoFocus spellCheck={false} />
      </label>
      <label className="sync-field">
        <span>Publisher key</span>
        <input value={key} onChange={(e) => setKey(e.target.value)} type="password" placeholder={current ? 'Leave empty to keep the key' : ''} autoComplete="off" />
      </label>
      <div className="sync-actions">
        <button className="setting-action primary" disabled={busy || !url.trim() || (!current && key.trim().length < 8)} onClick={() => void save()}>
          <Check size={13} /> {busy ? 'Checking…' : 'Connect'}
        </button>
        {onCancel && (
          <button className="setting-action" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
        )}
      </div>
    </>
  )
}

function Access({ password, setPassword, locked, expiry, setExpiry }: { password: string; setPassword: (v: string) => void; locked: boolean; expiry: number | null; setExpiry: (v: number | null) => void }) {
  return (
    <div className="share-access">
      <label className="sync-field">
        <span>
          <Lock size={11} /> Password <small>(optional)</small>
        </span>
        <input value={password} onChange={(e) => setPassword(e.target.value)} type="text" placeholder={locked ? 'Protected: type a new one to change it' : 'Anyone with the link can read it'} autoComplete="off" spellCheck={false} />
      </label>
      <label className="sync-field">
        <span>Link stops working</span>
        <select value={expiry === null ? '' : String(expiry)} onChange={(e) => setExpiry(e.target.value === '' ? null : Number(e.target.value))}>
          {EXPIRY.map(([label, days]) => (
            <option key={label} value={days === null ? '' : String(days)}>
              {label}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

function NewShare({ pageId, kids, first, busy, setBusy }: { pageId: string; kids: number; first: boolean; busy: string; setBusy: (s: string) => void }) {
  const [open, setOpen] = useState(first)
  const [subtree, setSubtree] = useState(kids > 0)
  const [auto, setAuto] = useState(true)
  const [password, setPassword] = useState('')
  const [expiry, setExpiry] = useState<number | null>(null)
  const [slug, setSlug] = useState(randomSlug)
  const [custom, setCustom] = useState(false)
  useEffect(() => setOpen(first), [first])
  if (!open)
    return (
      <div className="sync-actions">
        <button className="setting-action" onClick={() => setOpen(true)} disabled={!!busy}>
          <Link2 size={13} /> Another link…
        </button>
      </div>
    )
  const go = async () => {
    setBusy('Starting…')
    try {
      const s = await publish(pageId, { slug, subtree, auto, password: password || undefined, expires: expiry === null ? null : Date.now() + expiry * 86_400_000 }, setBusy)
      const url = await shareUrl(s)
      await copy(url)
      toast(`Shared: ${url} (link copied)`)
      setOpen(false)
      setPassword('')
      setSlug(randomSlug())
    } catch (e) {
      err(e)
    }
    setBusy('')
  }
  return (
    <div className="share-new">
      {!first && <h4>A new link</h4>}
      {kids > 0 && (
        <label className="share-check">
          <input type="checkbox" checked={subtree} onChange={(e) => setSubtree(e.target.checked)} />
          <span>
            <b>
              With its {kids} sub-page{kids > 1 ? 's' : ''}
            </b>
            <small>A small website: a menu links the pages.</small>
          </span>
        </label>
      )}
      <label className="share-check">
        <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
        <span>
          <b>Keep it up to date</b>
          <small>Your edits show on the link a few seconds later (while BrainWaves is open).</small>
        </span>
      </label>
      <Access password={password} setPassword={setPassword} locked={false} expiry={expiry} setExpiry={setExpiry} />
      {custom ? (
        <label className="sync-field">
          <span>Link name</span>
          <input value={slug} onChange={(e) => setSlug(e.target.value.trim())} spellCheck={false} />
          <small>{validSlug(slug) ? 'Readable names are easier to guess: add a password if it matters.' : '3 to 64 letters, digits, - or _'}</small>
        </label>
      ) : (
        <p className="account-hint">
          The link ends in a random name nobody can guess.{' '}
          <button className="link-button" onClick={() => setCustom(true)}>
            Choose a name
          </button>
        </p>
      )}
      <div className="sync-actions">
        <button className="setting-action primary" disabled={!!busy || !validSlug(slug)} onClick={() => void go()}>
          <Globe size={13} /> {busy || 'Share'}
        </button>
      </div>
    </div>
  )
}

function ShareRow({ share: s, busy, setBusy }: { share: Share; busy: string; setBusy: (s: string) => void }) {
  const [url, setUrl] = useState('')
  const [settings, setSettings] = useState(false)
  const [password, setPassword] = useState('')
  const [expiry, setExpiry] = useState<number | null>(null)
  useEffect(() => void shareUrl(s).then(setUrl), [s])
  const expired = s.expires !== null && s.expires < Date.now()
  const run = async (label: string, f: () => Promise<unknown>, done: string) => {
    setBusy(label)
    try {
      await f()
      toast(done)
    } catch (e) {
      err(e)
    }
    setBusy('')
  }
  return (
    <div className={`share-row ${expired ? 'expired' : ''}`}>
      <div className="share-link">
        <Link2 size={14} />
        <a
          href={url}
          onClick={(e) => {
            e.preventDefault()
            void openExternal(url)
          }}
        >
          {url.replace(/^https?:\/\//, '')}
        </a>
        <button className="icon-button" title="Copy the link" aria-label="Copy the link" onClick={() => void copy(url)}>
          <Copy size={14} />
        </button>
        <button className="icon-button" title="Open it" aria-label="Open it" onClick={() => void openExternal(url)}>
          <ExternalLink size={14} />
        </button>
      </div>
      <p className="share-facts">
        {s.subtree ? `${s.pages.length} page${s.pages.length > 1 ? 's' : ''}` : 'This page'}
        {s.locked && ' · 🔒 password'}
        {s.expires !== null && (expired ? ' · expired' : ` · until ${when(s.expires)}`)}
        {s.auto ? ' · kept up to date' : ''} · published {when(s.at)}
      </p>
      <div className="sync-actions">
        <button className="setting-action" disabled={!!busy} onClick={() => void run('Updating…', () => republish(s, setBusy), 'Shared page updated')}>
          <RefreshCw size={13} /> Update now
        </button>
        <button className="setting-action" disabled={!!busy} onClick={() => setSettings((v) => !v)}>
          <Settings2 size={13} /> Password &amp; expiry
        </button>
        <button
          className="setting-action danger"
          disabled={!!busy}
          onClick={() => {
            if (window.confirm('Stop sharing? The link stops working for everyone.')) void run('Stopping…', () => unshare(s.slug), 'No longer shared')
          }}
        >
          <Trash2 size={13} /> Stop sharing
        </button>
      </div>
      {settings && (
        <div className="share-settings">
          <Access password={password} setPassword={setPassword} locked={s.locked} expiry={expiry} setExpiry={setExpiry} />
          <div className="sync-actions">
            <button
              className="setting-action primary"
              disabled={!!busy}
              onClick={() =>
                void run('Saving…', () => updateAccess(s, password || undefined, expiry === null ? null : Date.now() + expiry * 86_400_000), 'Saved').then(() => {
                  setSettings(false)
                  setPassword('')
                })
              }
            >
              <Check size={13} /> Save
            </button>
            {s.locked && (
              <button className="setting-action" disabled={!!busy} onClick={() => void run('Saving…', () => updateAccess(s, '', s.expires), 'Password removed').then(() => setSettings(false))}>
                Remove the password
              </button>
            )}
            <label className="share-check inline">
              <input type="checkbox" checked={s.auto} disabled={!!busy} onChange={(e) => void run('Saving…', () => republish({ ...s, auto: e.target.checked }), e.target.checked ? 'Kept up to date' : 'Updated only when you say')} />
              <span>Keep it up to date</span>
            </label>
          </div>
        </div>
      )}
    </div>
  )
}
