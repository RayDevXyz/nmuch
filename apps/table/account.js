// BrainWaves table: the home page. Players sign in (or make an account the first time they
// follow an invite link) and see every campaign they've joined: their characters, whether the
// DM is at the table now, the next session and the dates waiting for their answer. A campaign
// opens its hub (the map is live while the DM plays). Guests can still join with just a name.
// Plain JavaScript, no build step, served by bw-table.
;(() => {
  'use strict'
  const $ = (id) => document.getElementById(id)
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  const pathCode = (location.pathname.match(/^\/join\/([A-Za-z0-9]+)/) || [])[1] || ''
  const store = {
    get: (k) => {
      try { return localStorage.getItem(k) || '' } catch { return '' }
    },
    set: (k, v) => {
      try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k) } catch {}
    },
  }
  const token = () => store.get('bw-table-token')

  async function api(method, path, body) {
    const headers = { 'content-type': 'application/json' }
    if (token()) headers.authorization = `Bearer ${token()}`
    const r = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined })
    const data = await r.json().catch(() => ({}))
    if (!r.ok) throw Object.assign(new Error(data.error || `The table answered ${r.status}`), { status: r.status })
    return data
  }

  const when = (ms) =>
    new Date(ms).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const inDays = (ms) => {
    const d = Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000)
    return d < 0 ? '' : d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`
  }

  function sit(code, name) {
    if (location.pathname !== `/join/${code}`) history.pushState(null, '', `/join/${code}`)
    $('join-error').textContent = ''
    $('home-link').hidden = !token()
    window.bwTable.connect(code, name)
  }

  // ---------------------------------------------------------------- signed out

  function signedOut(mode = pathCode ? 'invite' : 'signin', error = '') {
    const invite = !!pathCode
    $('home').innerHTML = `
      <div class="join-card">
        <div class="sigil">⚔</div>
        <h1>${invite ? 'Join the table' : 'BrainWaves Table'}</h1>
        <p class="muted">${invite ? 'Your dungeon master invited you. Make an account to find this campaign, and your characters, on any device.' : 'Sign in to see your campaigns, your characters and the next session.'}</p>
        <div class="auth-tabs" role="tablist">
          <button data-mode="signup" class="${mode === 'signup' || mode === 'invite' ? 'on' : ''}">New account</button>
          <button data-mode="signin" class="${mode === 'signin' ? 'on' : ''}">Sign in</button>
          ${invite ? `<button data-mode="guest" class="${mode === 'guest' ? 'on' : ''}">Guest</button>` : ''}
        </div>
        <form id="auth" autocomplete="on">
          ${
            mode === 'guest'
              ? `<label>Your name<input name="name" autocomplete="nickname" maxlength="40" value="${esc(store.get('bw-table-name'))}" placeholder="e.g. Ray" /></label>
                 <p class="muted small">As a guest, this browser remembers your characters; another device won't.</p>`
              : `<label>Your name<input name="name" autocomplete="username" maxlength="40" value="${esc(store.get('bw-table-name'))}" placeholder="e.g. Ray" /></label>
                 <label>Password<input name="password" type="password" autocomplete="${mode === 'signin' ? 'current-password' : 'new-password'}" placeholder="${mode === 'signin' ? '' : 'at least 8 characters'}" /></label>`
          }
          ${!invite ? `<label>Table code <small>(optional: a campaign you haven’t joined yet)</small><input name="code" autocomplete="off" spellcheck="false" placeholder="e.g. Xk29Pq7Lm4" /></label>` : ''}
          <button class="gold" type="submit">${mode === 'guest' ? 'Take a seat' : mode === 'signin' ? 'Sign in' : invite ? 'Make my account and sit down' : 'Make my account'}</button>
          <p class="error">${esc(error)}</p>
        </form>
      </div>`
    for (const b of $('home').querySelectorAll('[data-mode]')) b.onclick = () => signedOut(b.dataset.mode)
    const form = $('auth')
    form.querySelector('input')?.focus()
    form.onsubmit = async (e) => {
      e.preventDefault()
      const name = form.name.value.trim()
      const code = pathCode || form.code?.value.trim()
      if (code && !/^[A-Za-z0-9]{6,32}$/.test(code)) return signedOut(mode, 'That table code looks wrong.')
      if (!name) return signedOut(mode, 'Tell the table your name.')
      store.set('bw-table-name', name)
      if (mode === 'guest') return sit(code, name)
      const btn = form.querySelector('button[type=submit]')
      btn.disabled = true
      try {
        const body = { name, password: form.password.value, pid: store.get('bw-table-pid') }
        const a = await api('POST', mode === 'signin' ? '/api/login' : '/api/accounts', body)
        // The account's id: its characters, on this device too.
        store.set('bw-table-token', a.token)
        store.set('bw-table-pid', a.pid)
        store.set('bw-table-name', a.name)
        if (code) sit(code, a.name)
        else void home()
      } catch (err) {
        signedOut(mode === 'invite' ? 'signup' : mode, err.message)
      }
    }
  }

  // ---------------------------------------------------------------- signed in

  async function home() {
    $('home').innerHTML = `<div class="home-card"><p class="muted">Opening your campaigns…</p></div>`
    let me
    try {
      me = await api('GET', '/api/me')
    } catch (e) {
      if (e.status === 401) {
        store.set('bw-table-token', '')
        return signedOut('signin', 'Your session ended: sign in again.')
      }
      $('home').innerHTML = `<div class="home-card"><p class="error">${esc(e.message)}</p><button class="gold" id="retry">Try again</button></div>`
      $('retry').onclick = () => void home()
      return
    }
    const card = (c) => {
      const chars = c.characters.length
        ? c.characters.map((x) => `<span class="hc-char">🛡 ${esc(x.name)}<small>${esc([x.race, x.classLabel].filter(Boolean).join(' · '))}</small>${x.levelUpReady ? '<em>level up!</em>' : ''}</span>`).join('')
        : `<span class="muted small">No character yet</span>`
      const next = c.next ? `<span class="hc-next">📅 Next session: <b>${esc(when(c.next.at))}</b> ${esc(inDays(c.next.at))}</span>` : ''
      return `
        <button class="hc" data-code="${esc(c.code)}">
          <span class="hc-head"><b>${esc(c.name || 'A campaign')}</b>${c.live ? '<i class="hc-live">● Live now</i>' : c.dmOnline ? '<i class="hc-live soft">DM at the table</i>' : ''}</span>
          <span class="hc-chars">${chars}</span>
          ${next}
          ${c.unanswered ? `<span class="hc-ask">✋ ${c.unanswered} date${c.unanswered > 1 ? 's' : ''} to answer</span>` : ''}
        </button>`
    }
    $('home').innerHTML = `
      <div class="home-card">
        <header class="home-head">
          <div><div class="sigil">⚔</div><h1>Your campaigns</h1><p class="muted">Signed in as <b>${esc(me.name)}</b></p></div>
        </header>
        <div class="hc-list">${me.campaigns.length ? me.campaigns.map(card).join('') : '<p class="muted">No campaigns yet. Open the invite link your DM sent, or type its table code below.</p>'}</div>
        <form id="join-code-form" class="home-join">
          <input name="code" autocomplete="off" spellcheck="false" placeholder="Table code or invite link" />
          <button class="small" type="submit">Join</button>
        </form>
        <p class="home-foot"><button class="link" id="sign-out">Sign out</button></p>
      </div>`
    for (const b of $('home').querySelectorAll('.hc')) b.onclick = () => sit(b.dataset.code, me.name)
    $('join-code-form').onsubmit = (e) => {
      e.preventDefault()
      const v = e.target.code.value.trim()
      const code = (v.match(/join\/([A-Za-z0-9]{6,32})/) || [])[1] || v
      if (!/^[A-Za-z0-9]{6,32}$/.test(code)) return void ($('join-error').textContent = 'That table code looks wrong.')
      sit(code, me.name)
    }
    $('sign-out').onclick = async () => {
      await api('POST', '/api/logout').catch(() => {})
      store.set('bw-table-token', '')
      // The account's id stays with the account; this browser starts afresh.
      store.set('bw-table-pid', '')
      signedOut('signin')
    }
  }

  // ---------------------------------------------------------------- start

  if (token()) {
    $('home-link').hidden = false
    if (pathCode) sit(pathCode, store.get('bw-table-name'))
    else void home()
  } else signedOut()

  // Back from a campaign to the list.
  window.addEventListener('popstate', () => {
    if (!/^\/join\//.test(location.pathname) && token()) location.reload()
  })
})()
