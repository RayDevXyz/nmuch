// BrainWaves table: loot the DM put on the map (a chest, a body). Tapping its glint shows what's
// inside; a player takes all of it, or one thing, for one of their characters. The DM's
// BrainWaves moves it into that character's inventory (everyone at the table hears of it).
// Plain JavaScript, no build step, served by bw-table.
;(() => {
  'use strict'
  const $ = (id) => document.getElementById(id)
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  const COINS = ['pp', 'gp', 'ep', 'sp', 'cp']
  let current = null

  function open(l) {
    current = l.id
    const mine = window.bwChars?.mine?.() || []
    const coins = COINS.filter((c) => (l.coins?.[c] || 0) > 0)
    const who = mine.length
      ? `<label class="loot-who">For <select id="loot-char">${mine.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></label>`
      : `<p class="muted small">You need a character to take things.</p>`
    $('modal-body').innerHTML = `
      <div class="loot-win">
        <h2>✦ ${esc(l.name)}</h2>
        <p class="muted small">You found something. What you take goes into your character's inventory.</p>
        ${who}
        <ul class="loot-list">
          ${l.items.map((it, i) => `<li><span><b>${esc(it.name)}</b>${it.qty > 1 ? ` ×${it.qty}` : ''}${it.note ? ` <small>(${esc(it.note)})</small>` : ''}</span>${mine.length ? `<button class="small" data-take="${i}">Take</button>` : ''}</li>`).join('')}
          ${coins.length ? `<li><span><b>${coins.map((c) => `${l.coins[c]} ${c}`).join(', ')}</b></span>${mine.length ? `<button class="small" data-coins>Take</button>` : ''}</li>` : ''}
        </ul>
        ${mine.length ? `<button class="gold wide" data-all>Take everything</button>` : ''}
      </div>`
    $('modal').querySelector('.modal-card').classList.remove('wide')
    $('modal').hidden = false
    const send = (items, coins) => window.bwTable.send({ t: 'takeLoot', loot: l.id, character: $('loot-char').value, items, coins })
    for (const b of $('modal-body').querySelectorAll('[data-take]')) b.onclick = () => ((b.disabled = true), send([Number(b.dataset.take)], false))
    $('modal-body').querySelector('[data-coins]')?.addEventListener('click', (e) => ((e.target.disabled = true), send([], true)))
    $('modal-body').querySelector('[data-all]')?.addEventListener('click', (e) => ((e.target.disabled = true), send(null, true)))
  }

  function close() {
    if (current && !$('modal').hidden && $('modal-body').querySelector('.loot-win')) $('modal').hidden = true
    current = null
  }

  window.bwLoot = { open, close }
})()
