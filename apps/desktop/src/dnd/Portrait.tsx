import { ImagePlus, Loader2, RotateCcw, Sparkles, Trash2, Upload, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { coreClient } from '../lib/storage'
import { toast } from '../state/store'
import { MenuList, Popover } from '../components/Popover'
import type { Sheet } from './rules'

/**
 * A character's picture: uploaded (or dropped) or drawn by Gemini. It's kept in the sheet as a
 * small square picture, so it goes wherever the sheet goes: the players' table, their token.
 */

const SIZE = 384

/** Any picture as the sheet keeps it: a centred square (a little above centre, where faces are), 384 px. */
export async function toPortrait(src: string): Promise<string> {
  const img = new Image()
  await new Promise<void>((res, rej) => {
    img.onload = () => res()
    img.onerror = () => rej(new Error('That picture could not be read'))
    img.src = src
  })
  const w = img.naturalWidth
  const h = img.naturalHeight
  const side = Math.min(w, h)
  const sx = (w - side) / 2
  const sy = h > w ? (h - side) * 0.2 : (h - side) / 2
  const c = document.createElement('canvas')
  c.width = c.height = Math.min(SIZE, side)
  c.getContext('2d')!.drawImage(img, sx, sy, side, side, 0, 0, c.width, c.height)
  const webp = c.toDataURL('image/webp', 0.86)
  return webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/jpeg', 0.86)
}

const readFile = (f: File) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(String(r.result))
    r.onerror = () => rej(new Error('The file could not be read'))
    r.readAsDataURL(f)
  })

/** What Gemini is asked to draw, from the sheet. */
export function portraitPrompt(s: Sheet, name: string, extra: string): string {
  const who = [s.race, s.class && `${s.class}${s.subclass ? ` (${s.subclass})` : ''}`].filter(Boolean).join(' ')
  const bits = [
    `A fantasy character portrait of ${name || 'an adventurer'}${who ? `, a ${who}` : ''} from a Dungeons & Dragons campaign.`,
    s.background ? `Background: ${s.background}.` : '',
    s.alignment ? `Alignment: ${s.alignment}.` : '',
    s.backstory ? `About them: ${s.backstory.slice(0, 600)}` : '',
    extra.trim() ? `Look: ${extra.trim()}` : '',
    'Head and shoulders, facing the viewer, painterly digital art, dramatic but soft lighting, plain dark background. No text, no lettering, no border.',
  ]
  return bits.filter(Boolean).join(' ')
}

export function Portrait({ sheet: s, name, editable, onChange }: { sheet: Sheet; name: string; editable: boolean; onChange: (portrait: string | undefined) => void }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [drawing, setDrawing] = useState(false)
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const use = async (src: string) => {
    try {
      onChange(await toPortrait(src))
    } catch (e) {
      toast(String(e).replace(/^Error:\s*/, ''))
    }
  }
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join('') || '?'
  return (
    <>
      <button
        className={`cs-portrait ${s.portrait ? '' : 'empty'} ${over ? 'over' : ''}`}
        aria-label={editable ? 'Character picture: change it' : 'Character picture'}
        title={editable ? 'Click to change the picture, or drop one here' : undefined}
        disabled={!editable && !s.portrait}
        onClick={(e) => {
          if (!editable) return
          const r = e.currentTarget.getBoundingClientRect()
          setMenu({ x: r.left, y: r.bottom + 4 })
        }}
        onDragOver={(e) => {
          if (!editable || !e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          setOver(false)
          const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/'))
          if (!editable || !f) return
          e.preventDefault()
          void readFile(f).then(use)
        }}
      >
        {s.portrait ? (
          <img src={s.portrait} alt={name} draggable={false} />
        ) : (
          <span>
            {initials}
            {editable && <ImagePlus size={14} />}
          </span>
        )}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void readFile(f).then(use)
        }}
      />
      {menu && (
        <Popover x={menu.x} y={menu.y} onClose={() => setMenu(null)}>
          <MenuList
            onDone={() => setMenu(null)}
            items={[
              { label: s.portrait ? 'Upload another picture…' : 'Upload a picture…', icon: <Upload size={14} />, onSelect: () => input.current?.click() },
              { label: 'Draw it with Gemini…', icon: <Sparkles size={14} />, onSelect: () => setDrawing(true) },
              ...(s.portrait ? (['sep', { label: 'Remove the picture', icon: <Trash2 size={14} />, onSelect: () => onChange(undefined) }] as const) : []),
            ]}
          />
        </Popover>
      )}
      {drawing && <DrawDialog sheet={s} name={name} onUse={(src) => (setDrawing(false), void use(src))} onClose={() => setDrawing(false)} />}
    </>
  )
}

function DrawDialog({ sheet: s, name, onUse, onClose }: { sheet: Sheet; name: string; onUse: (src: string) => void; onClose: () => void }) {
  const [extra, setExtra] = useState('')
  const [busy, setBusy] = useState(false)
  const [pic, setPic] = useState<string | null>(null)
  const draw = async () => {
    setBusy(true)
    try {
      setPic(await coreClient().call<string>('geminiImage', { prompt: portraitPrompt(s, name, extra) }))
    } catch (e) {
      const m = String(e).replace(/^Error:\s*/, '')
      if (/Gemini API key/.test(m)) void import('../gemini/GeminiDialog').then((g) => g.openGemini({ mode: 'settings' }))
      toast(m)
    } finally {
      setBusy(false)
    }
  }
  return createPortal(
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="fv-compendium cw lu-draw dnd-theme" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Draw the character">
        <header className="fv-comp-head">
          <Sparkles size={18} />
          <span className="fv-comp-title">A picture of {name || 'your character'}</span>
          <button className="fv-icon" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </header>
        <div className="cw-body">
          <p className="cw-detail">
            Gemini draws {[s.race, s.class].filter(Boolean).join(' ') || 'the character'} from the sheet{s.backstory ? ' and backstory' : ''}. Add how they look:
          </p>
          <textarea className="cw-filter lu-look" rows={3} autoFocus placeholder="Silver braids, a scar over one eye, a green travelling cloak, a raven on the shoulder…" value={extra} onChange={(e) => setExtra(e.target.value)} />
          {busy && (
            <p className="cw-detail">
              <Loader2 size={13} className="spin" /> Gemini is drawing (this can take half a minute)…
            </p>
          )}
          {pic && !busy && <img className="lu-pic" src={pic} alt="" />}
        </div>
        <footer className="cw-foot">
          <span className="cw-summary">The picture is kept with the sheet and shown at the table and on the character's token.</span>
          {pic ? (
            <>
              <button className="fv-btn" disabled={busy} onClick={() => void draw()}>
                <RotateCcw size={13} /> Again
              </button>
              <button className="fv-btn gold" disabled={busy} onClick={() => onUse(pic)}>
                Use this picture
              </button>
            </>
          ) : (
            <button className="fv-btn gold" disabled={busy} onClick={() => void draw()}>
              <Sparkles size={13} /> Draw
            </button>
          )}
        </footer>
      </div>
    </div>,
    document.querySelector('.workspace') ?? document.body,
  )
}
