import { useMemo, useSyncExternalStore } from 'react'
import { openPage } from '../state/actions'
import { getState, toast } from '../state/store'
import { createCharacter, refreshRoles } from './api'
import { Wizard, type WizardSource } from './CharacterWizard'
import { buildCharacter } from './creation'
import { levelOne, loadLibrary } from './creationLibrary'

/** "New character" in BrainWaves: the wizard, from the DM's 5etools, making the character page. */

let request: { campaign?: string | null } | null = null
const listeners = new Set<() => void>()
const set = (r: typeof request) => {
  request = r
  listeners.forEach((l) => l())
}
export const openCharacterWizard = (opts: { campaign?: string | null } = {}) => set(opts)

export function CharacterWizardHost() {
  const r = useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => request)
  return r ? <Host campaign={r.campaign ?? null} /> : null
}

function Host({ campaign }: { campaign: string | null }) {
  const source = useMemo<WizardSource>(
    () => ({
      load: async () => {
        const l = await loadLibrary()
        return l.error ? { ...l, error: `Your 5etools isn't reachable (${l.error}). You can still make the character and fill in the sheet by hand.` } : l
      },
      levelOne,
      finish: async (sel, lib) => {
        try {
          const sheet = buildCharacter(sel, lib)
          const name = sel.name.trim() || 'Unnamed hero'
          const id = await createCharacter(name, sheet, campaign)
          await refreshRoles()
          toast(`${name} is ready`)
          // The new page reaches the app's page list a moment later.
          const go = (tries = 30) => (openWhenReady(id) ? undefined : tries > 0 && setTimeout(() => go(tries - 1), 100))
          setTimeout(() => go(), 0)
        } catch (e) {
          toast(`Could not create the character: ${String(e).replace(/^Error:\s*/, '')}`)
          throw e
        }
      },
    }),
    [campaign],
  )
  return <Wizard source={source} close={() => set(null)} />
}

function openWhenReady(id: string): boolean {
  if (!getState().pages[id]) return false
  openPage(id, 'replace')
  return true
}
