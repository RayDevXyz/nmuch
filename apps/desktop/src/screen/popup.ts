// The popup window (screen.html): the table's screen on this computer's second monitor or TV.
// It shows what the DM's screen controller sends over a BroadcastChannel; the drawing is the
// table site's own (apps/table/screen-view.js and effects.js), so it looks the same as the TV page.
import '@fontsource/cinzel/500.css'
import '@fontsource/cinzel/700.css'
import '@fontsource/eb-garamond/400.css'
import '@fontsource/eb-garamond/400-italic.css'
import '../../../table/screen.css'
import '../../../table/effects.js'
import '../../../table/screen-view.js'
import { CHANNEL } from './channel'

interface View {
  show(state: unknown): void
  destroy(): void
}
const root = document.getElementById('screen')!
const view = (window as unknown as { BWScreen: { create(root: HTMLElement): View } }).BWScreen.create(root)
view.show({ mode: 'blank' })

const channel = new BroadcastChannel(CHANNEL)
channel.onmessage = (e) => {
  if (e.data?.t === 'screen') view.show(e.data.screen)
  else if (e.data?.t === 'close' && !preview) window.close()
}
// The controller's small preview is this page too, in a frame: it only listens.
const preview = new URLSearchParams(location.search).has('preview')
channel.postMessage({ t: preview ? 'peek' : 'hello' })
if (!preview) window.addEventListener('pagehide', () => channel.postMessage({ t: 'bye' }))
if (preview) document.getElementById('hint')!.remove()

// Full screen on a double-click or F; the hint and the pointer fade away.
const hint = document.getElementById('hint')
const full = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})
root.addEventListener('dblclick', () => void full())
window.addEventListener('keydown', (e) => {
  if (e.key === 'f' || e.key === 'F' || e.key === 'Enter') void full()
})
setTimeout(() => hint?.classList.add('gone'), 8000)
let idle: ReturnType<typeof setTimeout> | undefined
window.addEventListener('mousemove', () => {
  root.classList.remove('idle')
  clearTimeout(idle)
  idle = setTimeout(() => root.classList.add('idle'), 2500)
})
