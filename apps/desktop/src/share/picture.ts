import type * as Y from 'yjs'
import { COLORS, type Element, type XYWH } from '../edgeless/model'
import { layerOf } from '../battlemap/model'
import { readAssets } from '../battlemap/assets'

/**
 * A canvas or a battle map as one picture, for a shared page: drawn as SVG, then made a WebP
 * (or PNG) the size of a big screen. A picture from the web that the browser won't let us draw
 * keeps it an SVG.
 */

export interface Picture {
  blob: Blob
  width: number
  height: number
  caption?: string
}

const MAX_SIDE = 2400
const esc = (s: unknown) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
const isHex = (c: string | undefined): c is string => !!c && /^#[0-9a-f]{3,8}$/i.test(c)
const color = (name: string | undefined, fallback: string) => (name && COLORS[name]) || (isHex(name) ? name : fallback)

/** A named fill is a light tint of its color (as on the canvas in light mode). */
function tint(name: string | undefined, fallback = '#f4f4f2'): string {
  if (name === 'none') return 'none'
  const c = name ? COLORS[name] : undefined
  if (!c && isHex(name)) return name
  if (!c) return fallback
  const n = parseInt(c.slice(1), 16)
  const mix = (v: number) => Math.round(v * 0.24 + 255 * 0.76)
  return `rgb(${mix((n >> 16) & 255)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`
}

/** Text wrapped into lines that fit `width` (a rough measure: 0.55em a letter). */
function wrap(text: string, width: number, size: number): string[] {
  const per = Math.max(4, Math.floor(width / (size * 0.55)))
  const out: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const word of para.split(/\s+/)) {
      if ((line + ' ' + word).trim().length > per && line) {
        out.push(line)
        line = word
      } else line = (line + ' ' + word).trim()
    }
    out.push(line)
  }
  return out
}

function textBlock(text: string, box: XYWH, size: number, fill: string, align: 'left' | 'center' | 'right' = 'center', family = 'system-ui, sans-serif', middle = true): string {
  const [x, y, w, h] = box
  const lines = wrap(text, w - 12, size)
  const lh = size * 1.3
  const top = middle ? y + h / 2 - (lines.length * lh) / 2 + size * 0.95 : y + size * 1.1
  const ax = align === 'left' ? x + 6 : align === 'right' ? x + w - 6 : x + w / 2
  const anchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle'
  return `<text x="${ax}" y="${top}" font-size="${size}" font-family="${esc(family)}" fill="${fill}" text-anchor="${anchor}">${lines.map((l, i) => `<tspan x="${ax}" dy="${i ? lh : 0}">${esc(l)}</tspan>`).join('')}</text>`
}

const rot = (e: { rotate?: number }, box: XYWH) => (e.rotate ? ` transform="rotate(${e.rotate} ${box[0] + box[2] / 2} ${box[1] + box[3] / 2})"` : '')
const alpha = (e: { opacity?: number }) => (e.opacity != null && e.opacity < 1 ? ` opacity="${e.opacity}"` : '')

/** Where a connector ends: an element's edge (towards the other end), or a point. */
function endPoint(end: { id: string } | { point: [number, number] }, other: [number, number], boxes: Map<string, XYWH>): [number, number] | null {
  if ('point' in end) return end.point
  const b = boxes.get(end.id)
  if (!b) return null
  const [x, y, w, h] = b
  const cx = x + w / 2
  const cy = y + h / 2
  const dx = other[0] - cx
  const dy = other[1] - cy
  if (!dx && !dy) return [cx, cy]
  const s = Math.min(w / 2 / Math.abs(dx || 1e-9), h / 2 / Math.abs(dy || 1e-9))
  return [cx + dx * s, cy + dy * s]
}
const centre = (end: { id: string } | { point: [number, number] }, boxes: Map<string, XYWH>): [number, number] | null => {
  if ('point' in end) return end.point
  const b = boxes.get(end.id)
  return b ? [b[0] + b[2] / 2, b[1] + b[3] / 2] : null
}

/** An ordinary canvas (a mind map, a world map with its pins) as SVG. */
export function canvasSvg(elements: Element[]): { svg: string; box: XYWH } | null {
  const shown = elements.filter((e) => e.visible !== false && e.type !== 'reveal' && e.type !== 'light')
  const boxes = new Map<string, XYWH>()
  for (const e of shown) if ('xywh' in e) boxes.set(e.id, e.xywh)
  if (!boxes.size) return null
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y, w, h] of boxes.values()) {
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x + w)
    y1 = Math.max(y1, y + h)
  }
  const pad = 40
  const box: XYWH = [x0 - pad, y0 - pad, x1 - x0 + pad * 2, y1 - y0 + pad * 2]
  const ink = '#26272b'
  const parts: string[] = []
  // Frames first, connectors under what they join.
  const order = [...shown].sort((a, b) => (a.type === 'frame' ? -1 : 0) - (b.type === 'frame' ? -1 : 0) || (a.type === 'connector' ? -1 : 0) - (b.type === 'connector' ? -1 : 0))
  for (const e of order) {
    switch (e.type) {
      case 'frame': {
        const [x, y, w, h] = e.xywh
        parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${tint(e.fill, '#f7f7f5')}" stroke="#d9d9d4"/>`)
        if (e.text) parts.push(`<text x="${x + 4}" y="${y - 8}" font-size="15" font-weight="600" font-family="system-ui, sans-serif" fill="#5b5d66">${esc(e.text)}</text>`)
        break
      }
      case 'shape': {
        const [x, y, w, h] = e.xywh
        const fill = tint(e.fill)
        const stroke = color(e.stroke, '#8d8f98')
        const sw = e.strokeWidth ?? 2
        const common = `fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${rot(e, e.xywh)}${alpha(e)}`
        if (e.shape === 'ellipse') parts.push(`<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" ${common}/>`)
        else if (e.shape === 'diamond') parts.push(`<polygon points="${x + w / 2},${y} ${x + w},${y + h / 2} ${x + w / 2},${y + h} ${x},${y + h / 2}" ${common}/>`)
        else parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" ${common}/>`)
        if (e.text) parts.push(textBlock(e.text, e.xywh, e.fontSize ?? 16, color(e.color, ink), e.align ?? 'center'))
        break
      }
      case 'text':
        if (e.text) parts.push(`<g${rot(e, e.xywh)}${alpha(e)}>${textBlock(e.text, e.xywh, e.fontSize ?? 18, color(e.color, ink), e.align ?? 'left', 'system-ui, sans-serif', false)}</g>`)
        break
      case 'image':
      case 'prop': {
        const [x, y, w, h] = e.xywh
        const src = e.type === 'image' ? e.src : ''
        if (src && !src.startsWith('data:video')) parts.push(`<image href="${esc(src)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="none"${rot(e, e.xywh)}${alpha(e)}/>`)
        break
      }
      case 'pin': {
        const [x, y, w, h] = e.xywh
        const c = color(e.color, '#e05a55')
        const cx = x + w / 2
        parts.push(`<circle cx="${cx}" cy="${y + h / 2}" r="${Math.max(6, Math.min(w, h) / 2)}" fill="${c}" stroke="#fff" stroke-width="2"/>`)
        if (e.text) parts.push(`<text x="${cx}" y="${y + h + 16}" font-size="14" font-weight="600" font-family="system-ui, sans-serif" fill="${ink}" stroke="#fff" stroke-width="3" paint-order="stroke" text-anchor="middle">${esc(e.text)}</text>`)
        break
      }
      case 'bookmark': {
        const [x, y, w, h] = e.xywh
        parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="#fff" stroke="#d9d9d4"/>`)
        parts.push(textBlock(`${e.text || e.url}${e.site ? `\n${e.site}` : ''}`, e.xywh, 14, ink, 'left', 'system-ui, sans-serif', false))
        break
      }
      case 'token': {
        if (e.hidden) break
        const [x, y, w, h] = e.xywh
        parts.push(`<circle cx="${x + w / 2}" cy="${y + h / 2}" r="${Math.min(w, h) / 2 - 2}" fill="${color(e.color, e.player ? '#4f8fd8' : '#a34a3a')}" stroke="#fff" stroke-width="3"/>`)
        break
      }
      case 'connector': {
        const a = centre(e.source, boxes)
        const b = centre(e.target, boxes)
        if (!a || !b) break
        const p = endPoint(e.source, b, boxes)
        const q = endPoint(e.target, a, boxes)
        if (!p || !q) break
        parts.push(`<line x1="${p[0]}" y1="${p[1]}" x2="${q[0]}" y2="${q[1]}" stroke="${color(e.stroke, '#8d8f98')}" stroke-width="2" marker-end="url(#arrow)"/>`)
        if (e.text) parts.push(`<text x="${(p[0] + q[0]) / 2}" y="${(p[1] + q[1]) / 2 - 6}" font-size="13" font-family="system-ui, sans-serif" fill="#5b5d66" text-anchor="middle" stroke="#fff" stroke-width="3" paint-order="stroke">${esc(e.text)}</text>`)
        break
      }
    }
  }
  const defs = `<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#8d8f98"/></marker></defs>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(' ')}" width="${box[2]}" height="${box[3]}"><rect x="${box[0]}" y="${box[1]}" width="${box[2]}" height="${box[3]}" fill="#fbfbfa"/>${defs}${parts.join('')}</svg>`
  return { svg, box }
}

/** An SVG drawn into a picture (WebP, else PNG); when that isn't allowed, the SVG itself. */
async function rasterize(svg: string, w: number, h: number): Promise<Picture> {
  const scale = Math.min(1.5, MAX_SIDE / Math.max(w, h))
  const width = Math.max(1, Math.round(w * scale))
  const height = Math.max(1, Math.round(h * scale))
  const svgBlob = new Blob([svg], { type: 'image/svg+xml' })
  try {
    const url = URL.createObjectURL(svgBlob)
    try {
      const img = new Image()
      img.decoding = 'async'
      await new Promise<void>((res, rej) => {
        img.onload = () => res()
        img.onerror = () => rej(new Error('could not draw it'))
        img.src = url
      })
      const c = document.createElement('canvas')
      c.width = width
      c.height = height
      const g = c.getContext('2d')
      if (!g) throw new Error('no canvas')
      g.drawImage(img, 0, 0, width, height)
      const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/webp', 0.88))
      if (blob && blob.size > 0) return { blob, width, height }
    } finally {
      URL.revokeObjectURL(url)
    }
  } catch {
    /* a picture from elsewhere: keep the SVG */
  }
  return { blob: svgBlob, width, height }
}

export async function canvasPicture(elements: Element[]): Promise<Picture | null> {
  const r = canvasSvg(elements)
  return r ? rasterize(r.svg, r.box[2], r.box[3]) : null
}

/**
 * A battle map as players would see it with everything revealed: the drawn layers and props,
 * the grid and the creatures, never the GM layer or hidden creatures.
 */
export async function battleMapPicture(pageId: string, elements: Element[], doc: Y.Doc): Promise<Picture | null> {
  const { getScene, mapForPlayers } = await import('../dnd/live')
  const { DEFAULT_SCENE } = await import('../edgeless/scene')
  const { computeMap } = await import('../battlemap/compute')
  const raw = await getScene(pageId).catch(() => null)
  const settings = { ...DEFAULT_SCENE, ...(raw ?? {}), grid: { ...DEFAULT_SCENE.grid, ...(raw?.grid ?? {}) } }
  const state = computeMap(elements, settings, false)
  const { layers, files } = await mapForPlayers(elements, settings, state, doc)
  const b = state.bounds
  if (!b.w || !b.h) return null
  const parts: string[] = []
  for (const l of layers) {
    if (l.kind === 'rect') {
      parts.push(`<rect x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}" fill="${esc(l.color ?? '#333')}"/>`)
      continue
    }
    const src = l.hash ? files.get(l.hash) : undefined
    if (!src || l.anim === 'video' || src.startsWith('data:video')) continue
    const cx = l.x + l.w / 2
    const cy = l.y + l.h / 2
    const t = [l.rotate ? `rotate(${l.rotate} ${cx} ${cy})` : '', l.flip ? `translate(${cx * 2} 0) scale(-1 1)` : ''].filter(Boolean).join(' ')
    parts.push(`<image href="${esc(src)}" x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}" preserveAspectRatio="none"${t ? ` transform="${t}"` : ''}${l.opacity != null && l.opacity < 1 ? ` opacity="${l.opacity}"` : ''}/>`)
  }
  // The grid.
  const g = settings.grid
  if (g.show && (g.type ?? 'square') === 'square' && g.size > 4) {
    const lines: string[] = []
    const startX = b.x + ((((g.offsetX - b.x) % g.size) + g.size) % g.size)
    const startY = b.y + ((((g.offsetY - b.y) % g.size) + g.size) % g.size)
    for (let x = startX; x <= b.x + b.w; x += g.size) lines.push(`M${x},${b.y}V${b.y + b.h}`)
    for (let y = startY; y <= b.y + b.h; y += g.size) lines.push(`M${b.x},${y}H${b.x + b.w}`)
    parts.push(`<path d="${lines.join('')}" stroke="${esc(g.color)}" stroke-opacity="${g.opacity}" stroke-width="1" fill="none"/>`)
  }
  // The creatures players may know about.
  const assets = readAssets(doc)
  for (const t of elements) {
    if (t.type !== 'token' || t.hidden || t.visible === false || layerOf(t) === 'gm') continue
    const [x, y, w, h] = t.xywh
    const r = Math.min(w, h) / 2 - 2
    const c = color(t.color, t.player ? '#4f8fd8' : '#a34a3a')
    const pic = t.asset?.startsWith('u:') ? assets[t.asset.slice(2)]?.src : undefined
    const id = `t${parts.length}`
    if (pic && !pic.startsWith('data:video'))
      parts.push(
        `<clipPath id="${id}"><circle cx="${x + w / 2}" cy="${y + h / 2}" r="${r}"/></clipPath><image href="${esc(pic)}" x="${x}" y="${y}" width="${w}" height="${h}" clip-path="url(#${id})" preserveAspectRatio="xMidYMid slice"/><circle cx="${x + w / 2}" cy="${y + h / 2}" r="${r}" fill="none" stroke="${c}" stroke-width="3"/>`,
      )
    else {
      parts.push(`<circle cx="${x + w / 2}" cy="${y + h / 2}" r="${r}" fill="${c}" stroke="#fff" stroke-width="3"/>`)
      parts.push(`<text x="${x + w / 2}" y="${y + h / 2 + r * 0.35}" font-size="${Math.round(r)}" font-weight="700" font-family="system-ui, sans-serif" fill="#fff" text-anchor="middle">${esc((t.text || '?').slice(0, 1).toUpperCase())}</text>`)
    }
    if (t.text) parts.push(`<text x="${x + w / 2}" y="${y + h + 14}" font-size="13" font-family="system-ui, sans-serif" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke" text-anchor="middle">${esc(t.text)}</text>`)
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.x} ${b.y} ${b.w} ${b.h}" width="${b.w}" height="${b.h}"><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="#1b1b1d"/>${parts.join('')}</svg>`
  const pic = await rasterize(svg, b.w, b.h)
  return { ...pic, caption: g.feet ? `1 square = ${g.feet} ft.` : undefined }
}
