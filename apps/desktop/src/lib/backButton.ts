import { useEffect, useRef } from 'react'
import { openPage } from '../state/actions'
import { isNarrow } from '../mobile/narrow'
import { getState, setState, toast, useApp } from '../state/store'

/**
 * The browser's and Android's back button go back through the pages you opened, instead of
 * leaving BrainWaves. Each page opened is a step in the browser's history (the address stays
 * the same). Back closes the phone's menu or quick find first; on the first page it asks
 * once more ("Press back again"), then leaves.
 *
 * Only in the browser (the desktop program has no back button).
 */

type Step = { bw: 'page'; id: string } | { bw: 'base' }
const step = (): Step | null => (history.state && typeof history.state === 'object' && 'bw' in history.state ? (history.state as Step) : null)

let fromBack = false
let warnedAt = 0

export function useBackButton() {
  const activeId = useApp((s) => s.activeId)
  const ready = useRef(false)

  // The first step: the page open now, on top of a "base" that leaving would go to.
  useEffect(() => {
    if ('__TAURI_INTERNALS__' in window) return
    ready.current = true
    const id = getState().activeId
    const now = step()
    if (!now) {
      history.replaceState({ bw: 'base' } satisfies Step, '')
      if (id) history.pushState({ bw: 'page', id } satisfies Step, '')
    }
    const onPop = () => {
      const s = getState()
      const at = step()
      // Something open over the page closes first, and the page stays.
      if (s.quickFind || (s.sidebarOpen && isNarrow())) {
        setState({ quickFind: false, ...(isNarrow() ? { sidebarOpen: false } : {}) })
        if (s.activeId) history.pushState({ bw: 'page', id: s.activeId } satisfies Step, '')
        return
      }
      if (at?.bw === 'page') {
        if (!s.pages[at.id] || s.pages[at.id].trashedAt != null) return void history.back()
        if (at.id !== s.activeId) {
          fromBack = true
          openPage(at.id, 'replace')
        }
        return
      }
      // Back from the first page: once more to leave.
      if (Date.now() - warnedAt < 2500) return void history.back()
      warnedAt = Date.now()
      if (s.activeId) history.pushState({ bw: 'page', id: s.activeId } satisfies Step, '')
      toast('Press back again to close BrainWaves')
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  // Each page opened (not by going back) is a new step.
  useEffect(() => {
    if (!ready.current || !activeId) return
    if (fromBack) return void (fromBack = false)
    const at = step()
    if (at?.bw === 'page' && at.id === activeId) return
    history.pushState({ bw: 'page', id: activeId } satisfies Step, '')
  }, [activeId])
}
