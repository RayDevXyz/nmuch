// BrainWaves' shared screen: what the DM shows on a TV or a second monitor. A slide (a page: an
// NPC, a location, a handout), the screensaver (the campaign's pictures, slowly moving), or a
// blank screen, with weather over it (effects.js). Plain JavaScript: the table server's TV page
// and BrainWaves' popup window both use it. Sets window.BWScreen = { create(root, opts) }.
;(() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

  /** Page HTML without anything that runs or reaches out (it's shown as is). */
  function clean(html) {
    const doc = new DOMParser().parseFromString(`<div>${html || ''}</div>`, 'text/html')
    doc.querySelectorAll('script, style, iframe, object, embed, link, meta, form, input, button, textarea, select').forEach((n) => n.remove())
    for (const el of doc.querySelectorAll('*'))
      for (const a of [...el.attributes]) {
        const n = a.name.toLowerCase()
        if (n.startsWith('on') || n === 'style' || ((n === 'href' || n === 'src') && /^\s*javascript:/i.test(a.value))) el.removeAttribute(a.name)
      }
    return doc.body.firstElementChild.innerHTML
  }

  function create(root, opts = {}) {
    const resolve = opts.resolve || ((img) => (img && img.src) || '')
    root.classList.add('scr')
    root.innerHTML = `<div class="scr-stage"></div><canvas class="scr-fx"></canvas>`
    const stage = root.querySelector('.scr-stage')
    const fx = window.BWEffects ? window.BWEffects.create(root.querySelector('.scr-fx')) : null
    let shown = '' // what the stage shows now (so a weather change doesn't redraw it)
    let saverTimer = 0
    let scrollRaf = 0

    /** Put new content on the stage, fading from the old. */
    function swap(html) {
      const old = [...stage.children]
      const layer = document.createElement('div')
      layer.className = 'scr-layer entering'
      layer.innerHTML = html
      stage.appendChild(layer)
      requestAnimationFrame(() => requestAnimationFrame(() => layer.classList.remove('entering')))
      for (const o of old) {
        o.classList.add('leaving')
        setTimeout(() => o.remove(), 1400)
      }
      return layer
    }

    /** A long page scrolls itself, slowly, as a TV has no hands. */
    function autoScroll(box) {
      cancelAnimationFrame(scrollRaf)
      if (!box) return
      let wait = 7
      let dir = 1
      let last = 0
      const step = (t) => {
        scrollRaf = requestAnimationFrame(step)
        const dt = last ? Math.min(0.05, (t - last) / 1000) : 0
        last = t
        const max = box.scrollHeight - box.clientHeight
        if (max <= 4) return
        if (wait > 0) return void (wait -= dt)
        box.scrollTop += dir * 22 * dt
        if (dir > 0 && box.scrollTop >= max - 1) (dir = -1), (wait = 6)
        else if (dir < 0 && box.scrollTop <= 0) (dir = 1), (wait = 8)
        if (dir < 0) box.scrollTop -= 160 * dt
      }
      scrollRaf = requestAnimationFrame(step)
    }

    function slide(s, campaign) {
      const img = s.image ? resolve(s.image) : ''
      const html = `
        <div class="scr-slide ${img ? 'with-image' : ''}">
          ${img ? `<div class="scr-backdrop" style="background-image:url('${esc(img)}')"></div>` : ''}
          ${img ? `<figure class="scr-hero"><img src="${esc(img)}" alt=""></figure>` : ''}
          <article class="scr-page">
            <header>
              ${s.kind ? `<span class="scr-kind">${esc(s.kind)}</span>` : ''}
              <h1>${s.icon ? `<span class="scr-icon">${esc(s.icon)}</span> ` : ''}${esc(s.title || 'Untitled')}</h1>
              ${s.facts && s.facts.length ? `<p class="scr-facts">${s.facts.map((f) => `<span>${esc(f)}</span>`).join('')}</p>` : ''}
            </header>
            <div class="scr-body">${clean(s.html)}</div>
          </article>
          ${campaign ? `<span class="scr-mark">${esc(campaign)}</span>` : ''}
        </div>`
      const layer = swap(html)
      autoScroll(layer.querySelector('.scr-body'))
    }

    function saver(sv, campaign) {
      const list = (sv.images || []).filter((x) => x && x.img)
      if (!list.length) return blank(campaign, 'No pictures in this campaign yet')
      let i = Math.floor(Math.random() * list.length)
      const next = () => {
        const it = list[i % list.length]
        i++
        const url = resolve(it.img)
        // Each picture drifts from a corner of its own.
        const from = ['0% 0%', '100% 0%', '0% 100%', '100% 100%', '50% 30%'][Math.floor(Math.random() * 5)]
        swap(`<div class="scr-saver"><div class="scr-kb" style="background-image:url('${esc(url)}');transform-origin:${from};animation-duration:${(sv.seconds || 12) + 3}s"></div>
          ${it.caption ? `<p class="scr-caption">${esc(it.caption)}</p>` : ''}${campaign ? `<span class="scr-mark">${esc(campaign)}</span>` : ''}</div>`)
      }
      next()
      saverTimer = setInterval(next, Math.max(4, sv.seconds || 12) * 1000)
    }

    function blank(campaign, note) {
      swap(`<div class="scr-blank"><div class="scr-emblem"><span>❦</span><h1>${esc(campaign || '')}</h1>${note ? `<p>${esc(note)}</p>` : ''}</div></div>`)
    }

    return {
      show(state) {
        state = state || {}
        const effect = state.effect || {}
        if (fx) fx.set(effect.type || 'none', typeof effect.intensity === 'number' ? effect.intensity : 0.6)
        // The content only changes when it changed (the weather can change alone).
        const key = JSON.stringify([state.mode, state.slide, state.saver, state.title])
        if (key === shown) return
        shown = key
        clearInterval(saverTimer)
        cancelAnimationFrame(scrollRaf)
        if (state.mode === 'slide' && state.slide) slide(state.slide, state.title)
        else if (state.mode === 'saver' && state.saver) saver(state.saver, state.title)
        else blank(state.title)
      },
      destroy() {
        clearInterval(saverTimer)
        cancelAnimationFrame(scrollRaf)
        fx && fx.destroy()
      },
    }
  }

  window.BWScreen = { create }
})()
