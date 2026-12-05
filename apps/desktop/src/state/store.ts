import { useSyncExternalStore } from 'react'
import type { Page } from '../lib/types'
import type { ThemeDef } from '../theme/themes'

export type View = 'home' | 'recent' | 'favorites' | 'tags' | 'templates' | 'para' | 'archive' | 'trash' | 'burrow'

export interface OutlineItem {
  id: string
  type: 'h1' | 'h2' | 'h3'
  text: string
}

export interface AppState {
  ready: boolean
  storageKind: 'sqlite' | 'dev'
  pages: Record<string, Page>
  view: View
  tag: string | null
  tabs: string[]
  activeId: string | null
  theme: 'dark' | 'light'
  /** The user's own themes (see `theme/themes.ts`). */
  themes: ThemeDef[]
  /** Callout looks the user saved ("Save as a style" in a callout's menu). */
  calloutStyles: { name: string; icon: string; color: string; variant: string }[]
  /** Which theme each mode uses (built-in or the user's); unset: the mode's own look. */
  themeFor: Partial<Record<'dark' | 'light', string>>
  themeEditor: boolean
  sidebarOpen: boolean
  rightOpen: boolean
  /** Widths of the sidebar and the right panel, in px (dragged by their edge). */
  sidebarWidth: number
  rightWidth: number
  /** What the right panel shows while a canvas is open: its assets, or the usual graph. */
  /** What the right panel shows while a canvas is open (Map and Table: battle maps). */
  rightView: 'assets' | 'graph' | 'map' | 'table'
  expanded: Record<string, boolean>
  width: 'normal' | 'wide'
  fontSize: 'small' | 'normal' | 'large'
  spellcheck: boolean
  /** Pages shown as an edgeless canvas instead of a document. */
  edgeless: Record<string, boolean>
  save: 'saved' | 'saving' | 'error'
  saveError: string | null
  stats: { words: number; blocks: number }
  outline: OutlineItem[]
  currentHeading: string | null
  indexVersion: number
  quickFind: boolean
  help: boolean
  /** The "Import from Nimbus" dialog is open. */
  importDialog: boolean
  /** The "Sync with a server" dialog (desktop app). */
  syncDialog: boolean
  /** The hosted account dialog (password, API tokens). */
  accountDialog: boolean
  /** The template form, and what to do with its result. */
  templateDialog: import('../templates/TemplateDialog').TemplateRequest | null
  widgetsDialog: boolean
  modulesDialog: boolean
  /** request for the editor to scroll to / focus a block once a page is open */
  reveal: { pageId: string; blockId: string } | null
  toast: string | null
}

const PREFS_KEY = 'brainwaves.prefs.v1'
/** Preferences saved before the rename to BrainWaves. */
const OLD_PREFS_KEY = 'nimbus.prefs.v1'
type Prefs = Pick<AppState, 'view' | 'tabs' | 'activeId' | 'theme' | 'themes' | 'calloutStyles' | 'themeFor' | 'sidebarOpen' | 'rightOpen' | 'sidebarWidth' | 'rightWidth' | 'rightView' | 'expanded' | 'width' | 'fontSize' | 'spellcheck' | 'edgeless'>

function loadPrefs(): Partial<Prefs> {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY) || localStorage.getItem(OLD_PREFS_KEY) || '{}')
  } catch {
    return {}
  }
}

let state: AppState = {
  ready: false,
  storageKind: 'sqlite',
  pages: {},
  view: 'home',
  tag: null,
  tabs: [],
  activeId: null,
  theme: 'dark',
  themes: [],
  calloutStyles: [],
  themeFor: {},
  themeEditor: false,
  sidebarOpen: true,
  rightOpen: true,
  sidebarWidth: 252,
  rightWidth: 290,
  rightView: 'assets',
  expanded: {},
  width: 'normal',
  fontSize: 'normal',
  spellcheck: true,
  edgeless: {},
  save: 'saved',
  saveError: null,
  stats: { words: 0, blocks: 0 },
  outline: [],
  currentHeading: null,
  indexVersion: 0,
  quickFind: false,
  help: false,
  importDialog: false,
  syncDialog: false,
  accountDialog: false,
  templateDialog: null,
  widgetsDialog: false,
  modulesDialog: false,
  reveal: null,
  toast: null,
  ...loadPrefs(),
}

const listeners = new Set<() => void>()

export function getState(): AppState {
  return state
}

let prefsTimer: ReturnType<typeof setTimeout> | undefined

export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) {
  const p = typeof patch === 'function' ? patch(state) : patch
  state = { ...state, ...p }
  listeners.forEach((l) => l())
  clearTimeout(prefsTimer)
  prefsTimer = setTimeout(() => {
    const { view, tabs, activeId, theme, themes, calloutStyles, themeFor, sidebarOpen, rightOpen, sidebarWidth, rightWidth, rightView, expanded, width, fontSize, spellcheck, edgeless } = state
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ view, tabs, activeId, theme, themes, calloutStyles, themeFor, sidebarOpen, rightOpen, sidebarWidth, rightWidth, rightView, expanded, width, fontSize, spellcheck, edgeless }))
    } catch {
      /* storage unavailable */
    }
  }, 250)
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Called after every change to the app's state (outside React). */
export const subscribeApp = subscribe

/** Selector must return a stable reference (a state field or a primitive). */
export function useApp<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state))
}

let toastTimer: ReturnType<typeof setTimeout> | undefined
export function toast(msg: string) {
  setState({ toast: msg })
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => setState({ toast: null }), 2200)
}
