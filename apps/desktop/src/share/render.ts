import { generateHTML, type JSONContent } from '@tiptap/core'
import { schemaExtensions } from '@brainwaves/editor'
import { db } from '../lib/storage'
import { withPage } from '../state/actions'
import { getState } from '../state/store'
import { readHeader, type HeaderSettings } from '../header/model'
import { readProps, isEmpty, type PageProp } from '../properties/model'
import { readElements } from '../edgeless/model'
import { queryDatabase } from '../database/api'
import { visibleProps } from '../database/cells'
import type { DatabaseResult, Property, Row } from '../database/types'
import { charactersDb, getRoles, showsCanvas } from '../dnd/api'
import { battleMapPicture, canvasPicture } from './picture'

/**
 * A page as a web page for the pages server (`crates/bw-pages`): read-only HTML with no
 * scripts, its pictures collected to be uploaded next to it.
 *
 * Everything a page shows becomes plain HTML: its header (cover, icon, title), its properties,
 * its text (links to pages that are published too stay links; others become their titles), the
 * databases in it (as tables), a character's sheet, and a canvas or a battle map (as a picture;
 * a battle map without its GM layer and hidden creatures). Things that only work inside
 * BrainWaves (buttons, formulas, live widgets) are left out.
 */

export interface RenderCtx {
  /** The site's address on the pages server: `/s/<slug>`. */
  slug: string
  /** Pages published in the same site: links to them stay links. */
  inSite: Set<string>
  /** Pictures to upload, by name (`<sha-256>.<ext>`). */
  files: Map<string, Blob>
}

export const esc = (s: unknown) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const pageUrl = (ctx: RenderCtx, id: string) => `/s/${ctx.slug}/${id}`

/** A link to a page when it's in the site, else its name. */
function pageRef(ctx: RenderCtx, id: string, label?: string): string {
  const p = getState().pages[id]
  const text = label ?? (p ? `${iconText(p.icon)}${p.title || 'Untitled'}` : 'a page')
  return ctx.inSite.has(id) ? `<a class="bw-ref-page" href="${pageUrl(ctx, id)}">${esc(text)}</a>` : `<span class="bw-ref-page">${esc(text)}</span>`
}
const iconText = (icon: string | undefined) => (icon && !/^(data:|https?:)/.test(icon) && icon.length <= 16 ? `${icon} ` : '')

// ---------------------------------------------------------------- pictures

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif', 'image/svg+xml': 'svg' }

async function sha256(bytes: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function dataUrlBlob(src: string): Blob | null {
  const m = /^data:([^;,]+)((?:;[^;,]*)*),(.*)$/s.exec(src)
  if (!m) return null
  const type = m[1].toLowerCase()
  if (m[2].includes(';base64')) {
    const bin = atob(m[3].replace(/\s+/g, ''))
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new Blob([bytes], { type })
  }
  return new Blob([decodeURIComponent(m[3])], { type })
}

/** Put a picture in the site: its address there. A picture on the web that can't be fetched stays where it is. */
export async function addPicture(ctx: RenderCtx, src: string | Blob): Promise<string> {
  let blob: Blob | null = null
  if (src instanceof Blob) blob = src
  else if (src.startsWith('data:')) blob = dataUrlBlob(src)
  else if (/^https?:\/\//.test(src)) {
    try {
      const r = await fetch(src)
      const b = r.ok ? await r.blob() : null
      blob = b && EXT[b.type] ? b : null
    } catch {
      blob = null
    }
    if (!blob) return src
  }
  const ext = blob && EXT[blob.type.split(';')[0]]
  if (!blob || !ext) return ''
  const name = `${(await sha256(await blob.arrayBuffer())).slice(0, 32)}.${ext}`
  ctx.files.set(name, blob)
  return `/s/${ctx.slug}/a/${name}`
}

// ---------------------------------------------------------------- the page's head

async function headHtml(ctx: RenderCtx, title: string, icon: string, h: HeaderSettings | null): Promise<string> {
  const out: string[] = []
  if (h) {
    const height = Math.round(Math.min(320, h.height))
    if (h.background === 'image' && h.image) {
      const url = await addPicture(ctx, h.image)
      if (url) out.push(`<img class="bw-cover" src="${esc(url)}" alt="" style="height:${height}px;object-position:50% ${h.focus}%">`)
    } else {
      const bg = h.background === 'color' ? h.color : `linear-gradient(${h.angle}deg, ${h.colors.join(', ')})`
      out.push(`<div class="bw-cover" style="height:${height}px;background:${esc(bg)}"></div>`)
    }
  }
  if (icon && (!h || h.showIcon)) {
    if (/^(data:|https?:)/.test(icon)) {
      const url = await addPicture(ctx, icon)
      if (url) out.push(`<div class="bw-icon"><img src="${esc(url)}" alt=""></div>`)
    } else out.push(`<div class="bw-icon">${esc(icon)}</div>`)
  }
  out.push(`<h1 class="bw-title">${esc(title || 'Untitled')}</h1>`)
  if (h?.subtitle) out.push(`<p class="bw-sheet-line">${esc(h.subtitle)}</p>`)
  return out.join('')
}

function propValue(p: PageProp): string {
  const v = p.value
  switch (p.type) {
    case 'checkbox':
      return v === true ? '<span class="bw-check">✓</span>' : '—'
    case 'multiSelect':
      return (Array.isArray(v) ? v : []).map((x) => `<span class="bw-tag">${esc(x)}</span>`).join('')
    case 'select':
      return `<span class="bw-tag">${esc(v)}</span>`
    case 'url':
      return /^https?:\/\//.test(String(v)) ? `<a href="${esc(v)}" rel="noopener noreferrer">${esc(v)}</a>` : esc(v)
    case 'date':
      return esc(niceDate(String(v)))
    default:
      return esc(v)
  }
}
const niceDate = (v: string) => {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00`) : new Date(v)
  return isNaN(d.getTime()) ? v : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
}

// ---------------------------------------------------------------- databases

function cellHtml(ctx: RenderCtx, prop: Property, row: Row, result: DatabaseResult): string {
  const v = row.values[prop.id]
  const ids = (x: unknown) => (Array.isArray(x) ? x.map(String) : x == null || x === '' ? [] : [String(x)])
  switch (prop.type) {
    case 'title':
      return pageRef(ctx, row.id, `${iconText(row.icon)}${row.title || 'Untitled'}`)
    case 'checkbox':
      return v === true ? '<span class="bw-check">✓</span>' : ''
    case 'select':
    case 'multiSelect':
      return ids(v)
        .map((id) => prop.options?.find((o) => o.id === id || o.name === id)?.name)
        .filter(Boolean)
        .map((n) => `<span class="bw-tag">${esc(n)}</span>`)
        .join('')
    case 'relation':
      return ids(v)
        .map((id) => pageRef(ctx, id, `${iconText(result.related[id]?.icon)}${result.related[id]?.title || 'Untitled'}`))
        .join(', ')
    case 'rollup':
      if (v == null) return ''
      if (prop.rollup?.function === 'percentChecked' && typeof v === 'number') return `${Math.round(v * 100)}%`
      return Array.isArray(v) ? v.map((x) => (typeof x === 'boolean' ? (x ? '✓' : '—') : esc(x))).join(', ') : esc(typeof v === 'number' ? num(v) : v)
    case 'url':
      return typeof v === 'string' && /^https?:\/\//.test(v) ? `<a href="${esc(v)}" rel="noopener noreferrer">${esc(v)}</a>` : esc(v)
    case 'date':
      return v ? esc(niceDate(String(v))) : ''
    case 'number':
      return v == null || v === '' ? '' : esc(num(Number(v)))
    // A file's place on this computer means nothing to readers.
    case 'file':
      return v ? esc(String(v).split(/[\\/]/).filter(Boolean).pop()) : ''
    default:
      return esc(v)
  }
}
const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''))

const MAX_ROWS = 500

/** A database (or one of its views) as a table. */
export async function databaseHtml(ctx: RenderCtx, databaseId: string, viewId?: string, heading = false): Promise<string> {
  let result: DatabaseResult
  try {
    result = await queryDatabase(databaseId, viewId || undefined)
  } catch {
    return ''
  }
  const props = visibleProps(result)
  const rows = result.rows.slice(0, MAX_ROWS)
  const head = props.map((p) => `<th>${esc(p.id === 'title' ? p.name || 'Name' : p.name)}</th>`).join('')
  const body = rows.map((r) => `<tr>${props.map((p) => `<td${p.type === 'text' ? ' class="wrap"' : ''}>${cellHtml(ctx, p, r, result)}</td>`).join('')}</tr>`).join('')
  const more = result.rows.length > rows.length ? `<p class="bw-db-more">And ${result.rows.length - rows.length} more.</p>` : ''
  const title = heading ? `<h3>${esc(iconText(result.icon))}${esc(result.title || 'Untitled')}${result.view.name && result.views.length > 1 ? ` · ${esc(result.view.name)}` : ''}</h3>` : ''
  return `<div class="bw-db">${title}<table><thead><tr>${head}</tr></thead><tbody>${body || `<tr><td colspan="${props.length}">Nothing here yet.</td></tr>`}</tbody></table>${more}</div>`
}

/** A database row's own values, above its text. */
async function rowHtml(ctx: RenderCtx, rowId: string, databaseId: string): Promise<string> {
  try {
    const result = await queryDatabase(databaseId)
    const row = result.rows.find((r) => r.id === rowId)
    if (!row) return ''
    const items = result.properties
      .filter((p) => p.id !== 'title' && p.type !== 'file')
      .map((p) => [p, cellHtml(ctx, p, row, result)] as const)
      .filter(([, html]) => html !== '')
      .map(([p, html]) => `<dt>${esc(p.name)}</dt><dd>${html}</dd>`)
    return items.length ? `<dl class="bw-props">${items.join('')}</dl>` : ''
  } catch {
    return ''
  }
}

// ---------------------------------------------------------------- a character's sheet

const ABIL = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const
const sign = (n: number) => (n >= 0 ? `+${n}` : String(n))
const mod = (v: number) => Math.floor((v - 10) / 2)

async function sheetHtml(ctx: RenderCtx, pageId: string): Promise<string> {
  const { getSheet } = await import('../dnd/api')
  const { normalize, SKILLS, skillBonus, saveBonus, passivePerception, initiative, profBonus } = await import('../dnd/rules')
  let s
  try {
    s = normalize(await getSheet(pageId))
  } catch {
    return ''
  }
  const { sheetDetails } = await import('../dnd/sheetDetails')
  const d = await sheetDetails(s).catch(() => null)
  const out: string[] = ['<section class="bw-sheet">']
  if (s.portrait) {
    const url = await addPicture(ctx, s.portrait)
    if (url) out.push(`<img src="${esc(url)}" alt="" style="width:96px;height:96px;object-fit:cover;border-radius:12px;float:right;margin:0 0 8px 12px">`)
  }
  out.push(`<p class="bw-sheet-line">${esc([s.race, s.classLabel || s.class, s.subclass, s.background, s.alignment].filter(Boolean).join(' · '))}</p>`)
  out.push(
    `<div class="bw-stats">${ABIL.map((a) => `<div class="bw-stat"><small>${a}</small><b>${sign(mod(s.abilities[a]))}</b><span>${s.abilities[a]}</span></div>`).join('')}</div>`,
  )
  const vitals: [string, string][] = [
    ['Hit points', `${s.hp.current} / ${s.hp.max}${s.hp.temp ? ` (+${s.hp.temp})` : ''}`],
    ['Armor class', String(s.ac)],
    ['Initiative', sign(initiative(s))],
    ['Speed', `${s.speed} ft.`],
    ['Proficiency', sign(profBonus(s.level))],
    ['Passive Perception', String(passivePerception(s))],
  ]
  if (d?.spellcasting) vitals.push(['Spell save DC', String(d.spellcasting.dc)])
  out.push(`<div class="bw-vitals">${vitals.map(([k, v]) => `<div><small>${esc(k)}</small><b>${esc(v)}</b></div>`).join('')}</div>`)
  if (s.conditions.length) out.push(`<p>Conditions: ${s.conditions.map((c) => `<span class="bw-tag">${esc(c)}</span>`).join('')}</p>`)
  out.push(`<h3>Saving throws</h3><ul class="bw-cols">${ABIL.map((a) => `<li>${a.toUpperCase()} ${sign(saveBonus(s, a))}${s.saves.includes(a) ? ' ●' : ''}</li>`).join('')}</ul>`)
  out.push(
    `<h3>Skills</h3><ul class="bw-cols">${SKILLS.map(([id, label, a]) => `<li>${esc(label)} ${sign(skillBonus(s, id, a))}${s.skills[id] === 2 ? ' ●●' : s.skills[id] ? ' ●' : ''}</li>`).join('')}</ul>`,
  )
  if (d?.attacks.length)
    out.push(
      `<h3>Attacks</h3><table><thead><tr><th>Attack</th><th>Range</th><th>Hit / DC</th><th>Damage</th></tr></thead><tbody>${d.attacks
        .map((a) => `<tr><td><b>${esc(a.name)}</b>${a.notes ? `<br><small>${esc(a.notes)}</small>` : ''}</td><td>${esc(a.range)}</td><td>${esc(a.hit)}</td><td>${esc(a.damage)}</td></tr>`)
        .join('')}</tbody></table>`,
    )
  if (d?.actions.length) out.push(`<h3>Actions</h3>${d.actions.map((a) => `<p><b>${esc(a.name)}</b> <small>(${esc(a.when === 'other' ? 'special' : a.when)})</small>. ${esc(a.text)}</p>`).join('')}`)
  if (s.spells.length)
    out.push(
      `<h3>Spells</h3><ul class="bw-cols">${(d?.spells.length ? d.spells.map((x) => `${x.name}${x.level ? ` (${x.level})` : ' (cantrip)'}`) : s.spells.map((x) => x.name)).map((n) => `<li>${esc(n)}</li>`).join('')}</ul>`,
    )
  if (s.inventory.length) {
    const coins = (['pp', 'gp', 'ep', 'sp', 'cp'] as const).filter((c) => s.currency[c]).map((c) => `${s.currency[c]} ${c}`)
    out.push(
      `<h3>Inventory</h3><ul class="bw-cols">${s.inventory.map((i) => `<li>${i.qty > 1 ? `${i.qty} × ` : ''}${esc(i.name)}${i.equipped ? ' <small>(equipped)</small>' : ''}${i.note ? ` <small>${esc(i.note)}</small>` : ''}</li>`).join('')}</ul>${coins.length ? `<p>${esc(coins.join(', '))}</p>` : ''}`,
    )
  }
  if (d?.features.length) out.push(`<h3>Features &amp; traits</h3>${d.features.map((f) => `<details><summary>${esc(f.name)}</summary><p>${esc(f.text)}</p></details>`).join('')}`)
  if (d) {
    const prof = [
      ['Armor', d.proficiencies.armor],
      ['Weapons', d.proficiencies.weapons],
      ['Tools', d.proficiencies.tools],
      ['Languages', d.proficiencies.languages],
    ].filter(([, l]) => (l as string[]).length)
    if (prof.length) out.push(`<h3>Proficiencies</h3><dl class="bw-props">${prof.map(([k, l]) => `<dt>${k}</dt><dd>${esc((l as string[]).join(', '))}</dd>`).join('')}</dl>`)
  }
  const p = s.personality ?? {}
  const story = [
    ['Personality traits', p.traits],
    ['Ideals', p.ideals],
    ['Bonds', p.bonds],
    ['Flaws', p.flaws],
  ].filter(([, v]) => v)
  if (story.length || s.backstory) {
    out.push(`<h3>Background</h3>${story.map(([k, v]) => `<p><b>${k}.</b> ${esc(v)}</p>`).join('')}`)
    if (s.backstory) out.push(s.backstory.split(/\n{2,}/).map((t) => `<p>${esc(t)}</p>`).join(''))
  }
  out.push('</section>')
  return out.join('')
}

// ---------------------------------------------------------------- the text

async function bodyHtml(ctx: RenderCtx, pageId: string, notes: JSONContent[]): Promise<string> {
  const blocks = notes.flatMap((n) => n.content ?? [])
  if (!blocks.length) return ''
  const html = generateHTML({ type: 'doc', content: blocks }, schemaExtensions())
  const dom = new DOMParser().parseFromString(`<div id="root">${html}</div>`, 'text/html')
  const root = dom.getElementById('root')!
  const pages = getState().pages
  const swap = (el: Element, html: string) => {
    const t = dom.createElement('template')
    t.innerHTML = html
    el.replaceWith(t.content)
  }

  // Links to pages and blocks.
  const blockIds = [...root.querySelectorAll('[data-type="ref"][data-kind="block"]')].map((e) => e.getAttribute('data-target') ?? '')
  const blockText = new Map((blockIds.length ? await db().blockInfos(blockIds).catch(() => []) : []).map((b) => [b.id, b]))
  for (const el of [...root.querySelectorAll('[data-type="ref"]')]) {
    const target = el.getAttribute('data-target') ?? ''
    if (el.getAttribute('data-kind') === 'page') swap(el, pageRef(ctx, target, el.textContent?.trim() || undefined))
    else {
      const b = blockText.get(target)
      const label = esc(b?.text || el.textContent || '…')
      swap(el, b && ctx.inSite.has(b.pageId) ? `<a class="bw-ref" href="${pageUrl(ctx, b.pageId)}">${label}</a>` : `<span class="bw-ref">${label}</span>`)
    }
  }
  for (const el of [...root.querySelectorAll('[data-type="page-link"]')]) {
    const id = el.getAttribute('data-page-id') ?? ''
    const p = pages[id]
    if (!p) el.remove()
    else swap(el, ctx.inSite.has(id) ? `<a class="bw-link-card" href="${pageUrl(ctx, id)}">${esc(iconText(p.icon))}${esc(p.title || 'Untitled')}</a>` : `<p class="bw-link-card">${esc(iconText(p.icon))}${esc(p.title || 'Untitled')}</p>`)
  }
  // Databases in the page: their rows, as a table.
  for (const el of [...root.querySelectorAll('[data-type="database"]')]) {
    const id = el.getAttribute('data-database-id') ?? ''
    swap(el, id ? await databaseHtml(ctx, id, el.getAttribute('data-view-id') ?? '', true) : '')
  }
  for (const el of [...root.querySelectorAll('[data-type="widget"]')]) {
    // A 5e card stays as its name; other widgets only work inside BrainWaves.
    let card: { cat?: string; name?: string } = {}
    try {
      card = JSON.parse(el.getAttribute('data-settings') || '{}')
    } catch {
      /* not a card */
    }
    if (card.name && card.cat) swap(el, `<p><b>${esc(card.name)}</b></p>`)
    else el.remove()
  }
  // A map of content: the pages under this one that are published.
  for (const el of [...root.querySelectorAll('[data-type="moc"]')]) swap(el, childrenHtml(ctx, pageId))
  for (const el of [...root.querySelectorAll('[data-type="button"], [data-type="formula"]')]) el.remove()
  // A toggle folds like a <details>.
  for (const el of [...root.querySelectorAll('[data-type="toggle"]')].reverse()) {
    const first = el.firstElementChild
    const det = dom.createElement('details')
    const sum = dom.createElement('summary')
    sum.innerHTML = first?.innerHTML ?? ''
    first?.remove()
    det.append(sum, ...el.childNodes)
    el.replaceWith(det)
  }
  for (const el of [...root.querySelectorAll('[data-type="callout"]')]) {
    const icon = dom.createElement('span')
    icon.textContent = el.getAttribute('data-icon') ?? ''
    const body = dom.createElement('div')
    body.append(...el.childNodes)
    el.className = 'bw-callout'
    el.append(icon, body)
  }
  for (const el of [...root.querySelectorAll('[data-type="columns"]')]) {
    const widths = (el.getAttribute('data-widths') ?? '').split(',').map(Number).filter((n) => n > 0)
    const n = el.children.length
    el.setAttribute('style', `display:grid;gap:24px;grid-template-columns:${widths.length === n ? widths.map((w) => `minmax(0,${w}fr)`).join(' ') : `repeat(${n}, minmax(0, 1fr))`}`)
  }
  // Pictures go along with the page.
  for (const img of [...root.querySelectorAll('img')]) {
    const src = img.getAttribute('src') ?? ''
    const url = src ? await addPicture(ctx, src) : ''
    if (url) img.setAttribute('src', url)
    else (img.closest('figure') ?? img).remove()
  }
  for (const a of [...root.querySelectorAll('a[href]')]) {
    const href = a.getAttribute('href') ?? ''
    if (!/^(https?:|mailto:|\/s\/)/.test(href)) a.removeAttribute('href')
    else if (!href.startsWith('/s/')) a.setAttribute('rel', 'noopener noreferrer')
  }
  for (const el of [...root.querySelectorAll('[data-id], [data-settings], [data-bindings]')]) {
    el.removeAttribute('data-id')
    el.removeAttribute('data-settings')
    el.removeAttribute('data-bindings')
  }
  // Nothing that could run (the server forbids it anyway).
  for (const el of [...root.querySelectorAll('script, iframe, object, embed, style')]) el.remove()
  for (const el of [...root.querySelectorAll('*')]) for (const a of [...el.attributes]) if (/^on/i.test(a.name)) el.removeAttribute(a.name)
  return `<div class="bw-body">${root.innerHTML}</div>`
}

/** The page's sub-pages that are in the site (its database rows show in its table instead). */
function childrenHtml(ctx: RenderCtx, pageId: string): string {
  const kids = Object.values(getState().pages)
    .filter((p) => p.parentId === pageId && p.databaseId !== pageId && ctx.inSite.has(p.id))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.createdAt - b.createdAt))
  if (!kids.length) return ''
  return `<ul class="bw-children">${kids.map((k) => `<li><a href="${pageUrl(ctx, k.id)}">${esc(iconText(k.icon))}${esc(k.title || 'Untitled')}</a></li>`).join('')}</ul>`
}

// ---------------------------------------------------------------- a whole page

/** A page as HTML for the pages server (its pictures are added to `ctx.files`). */
export async function renderPage(ctx: RenderCtx, pageId: string): Promise<{ title: string; icon: string; html: string }> {
  const page = getState().pages[pageId]
  if (!page) throw new Error('That page is gone.')
  const roles = getRoles()
  const canvas = showsCanvas(pageId, getState().edgeless, roles) && page.kind !== 'database'
  const scene = roles[pageId] === 'scene'
  const read = await withPage(pageId, (s) => ({
    header: readHeader(s.doc),
    props: readProps(s.doc),
    notes: s.notesJSON(true),
    elements: canvas ? readElements(s.doc) : [],
    doc: s.doc,
  }))
  const parts: string[] = [await headHtml(ctx, page.title, page.icon, read.header)]
  const props = read.props.props.filter((p) => !isEmpty(p))
  if (read.props.show && props.length) parts.push(`<dl class="bw-props">${props.map((p) => `<dt>${esc(p.name)}</dt><dd>${propValue(p)}</dd>`).join('')}</dl>`)
  if (page.databaseId) parts.push(page.databaseId === charactersDb(roles) ? await sheetHtml(ctx, pageId) : await rowHtml(ctx, pageId, page.databaseId))
  if (canvas && read.elements.length) {
    const pic = scene ? await battleMapPicture(pageId, read.elements, read.doc) : await canvasPicture(read.elements)
    if (pic) {
      const url = await addPicture(ctx, pic.blob)
      if (url) parts.push(`<figure class="bw-canvas"><img src="${esc(url)}" alt="${esc(page.title)}" width="${pic.width}" height="${pic.height}">${pic.caption ? `<figcaption>${esc(pic.caption)}</figcaption>` : ''}</figure>`)
    }
  }
  if (page.kind === 'database') parts.push(await databaseHtml(ctx, page.id))
  parts.push(await bodyHtml(ctx, pageId, read.notes))
  parts.push(childrenHtml(ctx, pageId))
  return { title: page.title || 'Untitled', icon: /^(data:|https?:)/.test(page.icon) ? '' : page.icon, html: parts.join('') }
}
