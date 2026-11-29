// The table's screen, for a TV (its browser, or a tab cast to it) or a second monitor: it shows
// what the DM shares from BrainWaves, live. Nothing to click: it follows the DM.
;(() => {
  'use strict'
  const code = (location.pathname.match(/^\/screen\/([A-Za-z0-9]+)/) || [])[1] || ''
  const view = window.BWScreen.create(document.getElementById('screen'), {
    resolve: (img) => (img && img.hash ? `/api/rooms/${code}/image/${img.hash}` : (img && img.src) || ''),
  })
  view.show({ mode: 'blank', title: '' })

  let tries = 0
  function connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    const ws = new WebSocket(`${proto}://${location.host}/ws/${code}?screen=1`)
    ws.onopen = () => (tries = 0)
    ws.onmessage = (e) => {
      let m
      try {
        m = JSON.parse(e.data)
      } catch {
        return
      }
      if (m.t === 'welcome') view.show(m.screen && m.screen.mode ? m.screen : { mode: 'blank', title: (m.room && m.room.name) || '' })
      else if (m.t === 'screen') view.show(m.screen || { mode: 'blank' })
    }
    // A TV stays on all evening: come back whenever the connection does.
    ws.onclose = () => setTimeout(connect, Math.min(15000, 1000 * 2 ** tries++))
  }
  connect()

  // Full screen on a click or the remote's OK; keep the screen awake; hide the cursor.
  const hint = document.getElementById('hint')
  const full = () => {
    const el = document.documentElement
    if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen().catch(() => {})
    hint.classList.add('gone')
  }
  document.addEventListener('click', full)
  document.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && full())
  setTimeout(() => hint.classList.add('gone'), 8000)
  let lock = null
  const awake = () => navigator.wakeLock?.request('screen').then((l) => (lock = l), () => {})
  awake()
  // A wake lock ends when the page is hidden: take it again when it's back.
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && (!lock || lock.released) && awake())
  let idle = 0
  document.addEventListener('mousemove', () => {
    document.body.classList.remove('idle')
    clearTimeout(idle)
    idle = setTimeout(() => document.body.classList.add('idle'), 2500)
  })
})()
