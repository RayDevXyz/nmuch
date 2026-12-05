import { createRoot, type Root } from 'react-dom/client'
import { Wizard, type WizardSource } from './CharacterWizard'
import { fromSent, keyOf, toSent, type Method, type Selection, type SentSelection } from './creation'
import { loadedFromPack, type CreationPack, type Loaded } from './creationData'
import './palette.css'
import './builder.css'

/**
 * The character builder on the table site (built into apps/table/builder.js and builder.css by
 * `pnpm build:table`). The same wizard as BrainWaves', from the creation pack the DM's BrainWaves
 * sends; Send gives the choices to the DM, whose BrainWaves makes the character when they approve.
 * characters.js opens it with `window.bwBuilder.open(...)`.
 */

interface Rules {
  level?: number
  method?: 'any' | 'standard' | 'pointbuy' | 'manual'
  note?: string
}
interface Submission {
  id: string
  character: { selection?: SentSelection }
}
interface OpenOptions {
  room: string
  /** When the pack was sent (a new one is a new URL). */
  at: number
  rules: Rules | null
  /** A character sent back by the DM, to change and send again. */
  sub: Submission | null
  send: (m: unknown) => void
  toast: (m: string) => void
}

const METHODS: Record<string, Method[]> = { standard: ['standard'], pointbuy: ['pointbuy'], manual: ['roll', 'custom'] }
let pack: { at: number; room: string; data: Promise<CreationPack> } | null = null
let root: Root | null = null
let host: HTMLElement | null = null

function packFor(room: string, at: number): Promise<CreationPack> {
  if (!pack || pack.at !== at || pack.room !== room)
    pack = {
      at,
      room,
      data: fetch(`/api/rooms/${encodeURIComponent(room)}/creation?v=${at}`).then((r) => {
        if (!r.ok) throw new Error(`the table answered ${r.status}`)
        return r.json() as Promise<CreationPack>
      }),
    }
  const p = pack.data
  p.catch(() => (pack = null))
  return p
}

function close() {
  root?.unmount()
  host?.remove()
  root = null
  host = null
}

/** The character as the table (and an older BrainWaves) reads it, with the choices for the DM. */
function submission(sel: Selection) {
  const ref = (e: { name: string; source: string } | null) => (e ? { name: e.name, source: e.source } : null)
  const ck = sel.cls ? `class:${keyOf(sel.cls)}:skills` : ''
  return {
    name: sel.name.trim(),
    race: ref(sel.race),
    class: ref(sel.cls),
    background: ref(sel.background),
    method: sel.method === 'roll' || sel.method === 'custom' ? 'manual' : sel.method,
    base: sel.base,
    skills: sel.answers[ck] ?? [],
    alignment: sel.alignment,
    backstory: ((sel.answers.backstory ?? [])[0] ?? '').trim(),
    selection: toSent(sel),
  }
}

async function open(o: OpenOptions) {
  if (root) return
  let data: CreationPack
  try {
    data = await packFor(o.room, o.at)
  } catch (e) {
    o.toast(`Could not load the character options: ${String(e).replace(/^Error:\s*/, '')}`)
    throw e
  }
  const loaded: Loaded = loadedFromPack(data)
  const rules = o.rules ?? {}
  const methods = rules.method && rules.method !== 'any' ? METHODS[rules.method] : undefined
  const prev = o.sub?.character?.selection
  const initial = prev ? fromSent(prev, loaded, null) : undefined
  if (initial?.cls) initial.level1 = data.level1[keyOf(initial.cls)] ?? null
  if (initial && methods && !methods.includes(initial.method)) initial.method = methods[0]
  const level = Number(rules.level) || 1
  const note = [rules.note?.trim(), 'Your DM checks the character before it joins the campaign.', level > 1 ? `It starts at level ${level}: you choose the rest when you level up.` : ''].filter(Boolean).join(' ')
  const source: WizardSource = {
    load: async () => loaded,
    levelOne: async (cls) => data.level1[keyOf(cls)] ?? null,
    finish: async (sel) => {
      const ch = submission(sel)
      if (!ch.name) {
        o.toast('Give your character a name (step 1).')
        throw new Error('no name')
      }
      o.send({ t: 'submit', id: o.sub?.id, character: ch })
      o.toast(`${ch.name} is on the way to your DM.`)
    },
    methods,
    note,
    initial,
    finishLabel: o.sub ? 'Resend' : 'Send',
    askPlayer: false,
  }
  host = document.createElement('div')
  host.className = 'bw-builder'
  document.body.appendChild(host)
  source.portal = host
  root = createRoot(host)
  root.render(<Wizard source={source} close={close} />)
}

declare global {
  interface Window {
    bwBuilder?: { open: (o: OpenOptions) => Promise<void>; close: () => void }
  }
}
window.bwBuilder = { open, close }
