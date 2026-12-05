// BrainWaves table: players' characters. Players build a character from the options their DM
// allows (the room's rules, sent by BrainWaves), submit it, and see their approved characters'
// sheets (the party, sent by BrainWaves). The DM approves or sends back each submission in
// BrainWaves. Talks to the table through window.bwTable (see table.js).
;(() => {
  'use strict'
  const $ = (id) => document.getElementById(id)
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

  const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha']
  const ABILITY_NAME = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' }
  const SKILLS = [
    ['acrobatics', 'Acrobatics', 'dex'], ['animal handling', 'Animal Handling', 'wis'], ['arcana', 'Arcana', 'int'],
    ['athletics', 'Athletics', 'str'], ['deception', 'Deception', 'cha'], ['history', 'History', 'int'],
    ['insight', 'Insight', 'wis'], ['intimidation', 'Intimidation', 'cha'], ['investigation', 'Investigation', 'int'],
    ['medicine', 'Medicine', 'wis'], ['nature', 'Nature', 'int'], ['perception', 'Perception', 'wis'],
    ['performance', 'Performance', 'cha'], ['persuasion', 'Persuasion', 'cha'], ['religion', 'Religion', 'int'],
    ['sleight of hand', 'Sleight of Hand', 'dex'], ['stealth', 'Stealth', 'dex'], ['survival', 'Survival', 'wis'],
  ]
  const SKILL_LABEL = Object.fromEntries(SKILLS.map(([k, l]) => [k, l]))
  const STANDARD = [15, 14, 13, 12, 10, 8]
  const COST = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 }
  const ALIGNMENTS = ['Lawful good', 'Neutral good', 'Chaotic good', 'Lawful neutral', 'True neutral', 'Chaotic neutral', 'Lawful evil', 'Neutral evil', 'Chaotic evil', 'Unaligned']
  const METHOD_NAME = { standard: 'Standard array', pointbuy: 'Point buy (27 points)', manual: 'Rolled or set by your DM (enter your scores)' }

  const mod = (n) => Math.floor((n - 10) / 2)
  const signed = (n) => (n >= 0 ? `+${n}` : `${n}`)
  const key = (o) => (o ? `${o.name}|${o.source}` : '')

  let rules = null
  let party = []
  let subs = []
  let levelups = []
  /** When the DM's BrainWaves last sent the character builder's data (0: never: the simple form). */
  let creationAt = 0
  let roomCode = ''

  const table = () => window.bwTable

  // ---------- messages from the table

  function onMessage(m) {
    if (m.t === 'welcome') {
      rules = m.rules || null
      party = m.party || []
      subs = m.submissions || []
      levelups = m.levelups || []
      creationAt = Number(m.creation) || 0
      roomCode = m.room?.code || ''
    } else if (m.t === 'creation') {
      creationAt = Number(m.at) || 0
      return
    } else if (m.t === 'levelups') {
      for (const l of levelups) {
        const now = (m.levelups || []).find((x) => x.id === l.id)
        if (!now && l.status === 'pending') table().toast(`Your DM approved ${l.name}'s level ${l.level}!`)
        else if (now && now.status === 'returned' && l.status !== 'returned') table().toast(`Your DM sent ${l.name}'s level up back with a note.`)
      }
      levelups = m.levelups || []
    } else if (m.t === 'rules') rules = m.rules || null
    else if (m.t === 'party') party = m.party || []
    else if (m.t === 'submissions') {
      // Tell the player when the DM decided.
      for (const s of m.submissions || []) {
        const old = subs.find((x) => x.id === s.id)
        if (old && old.status !== s.status) {
          if (s.status === 'approved') table().toast(`Your DM approved ${s.character.name}!`)
          if (s.status === 'returned') table().toast(`Your DM sent ${s.character.name} back with a note.`)
        }
      }
      subs = m.submissions || []
    } else return
    render()
    // Already on the Character tab (a phone, say) when your sheet arrives: show it.
    if ((m.t === 'welcome' || m.t === 'party') && $('table')?.classList.contains('view-characters') && !document.body.classList.contains('reading')) window.bwChars?.showMine()
  }

  /** Whether the DM lets players build characters now. */
  const canCreateNow = () => !!rules && rules.open !== false && (rules.classes || []).length > 0

  /** Ids of the characters (pages) that are this player's. */
  const mineIds = () => party.filter((c) => c.mine).map((c) => c.id)

  // ---------- the panel

  function render() {
    const box = $('chars')
    if (!box) return
    const mineChars = party.filter((c) => c.mine)
    const open = subs.filter((s) => s.status !== 'approved')
    const others = party.filter((c) => !c.mine)
    const canCreate = canCreateNow()
    let html = ''
    for (const c of mineChars) {
      const s = c.sheet || {}
      html += `<button class="char mine" data-sheet="${esc(c.id)}"><b>${esc(c.name)}</b><span>${esc([s.race, s.classLabel || s.class].filter(Boolean).join(' · '))}</span><span class="hp">${s.hp ? `${s.hp.current} / ${s.hp.max} HP` : ''}</span></button>`
    }
    for (const s of open) {
      const ch = s.character || {}
      if (s.status === 'returned')
        html += `<div class="char returned"><b>${esc(ch.name)}</b><span class="state">Sent back by your DM</span>${s.note ? `<q>${esc(s.note)}</q>` : ''}<span class="row"><button class="gold small" data-edit="${esc(s.id)}">Edit &amp; resend</button><button class="small" data-withdraw="${esc(s.id)}">Delete</button></span></div>`
      else
        html += `<div class="char pending"><b>${esc(ch.name)}</b><span class="state">Waiting for your DM to approve</span><span class="row"><button class="small" data-edit="${esc(s.id)}">Edit</button><button class="small" data-withdraw="${esc(s.id)}">Withdraw</button></span></div>`
    }
    if (!mineChars.length && !open.length) html += `<p class="muted">You have no character in this campaign yet.</p>`
    if (canCreate) html += `<button class="gold wide" id="char-new">✦ Create a character</button>`
    else
      html += `<p class="muted small">${
        !rules ? 'Character creation opens once your DM shares the rules.'
        : rules.open === false ? 'Your DM has closed character creation for now.'
        : 'Character creation isn’t ready: your DM’s BrainWaves has no classes to offer (their 5etools isn’t reachable, or the rules allow no books with classes).'
      }</p>`
    box.innerHTML = html
    // The sheet next to the list: the one open, else the first of yours.
    if (!mineChars.some((c) => c.id === shownSheet) && mineChars.length) shownSheet = mineChars[0].id
    if (shownSheet) renderSheet(shownSheet)
    renderParty()
    for (const b of box.querySelectorAll('[data-sheet]')) b.classList.toggle('on', b.dataset.sheet === shownSheet)
    box.querySelector('#char-new')?.addEventListener('click', () => openWizard(null))
    for (const b of box.querySelectorAll('[data-sheet]')) b.onclick = () => openSheet(b.dataset.sheet)
    void others
    for (const b of box.querySelectorAll('[data-edit]')) b.onclick = () => openWizard(subs.find((s) => s.id === b.dataset.edit))
    for (const b of box.querySelectorAll('[data-withdraw]'))
      b.onclick = () => {
        const s = subs.find((x) => x.id === b.dataset.withdraw)
        if (s && confirm(`Remove ${s.character.name}?`)) table().send({ t: 'withdraw', id: s.id })
      }
  }

  // ---------- a modal

  function modal(html, wide) {
    $('modal-body').innerHTML = html
    $('modal').querySelector('.modal-card').classList.toggle('wide', !!wide)
    $('modal').hidden = false
    $('modal-body').scrollTop = 0
    return $('modal-body')
  }
  const closeModal = () => ($('modal').hidden = true)
  $('modal').addEventListener('click', (e) => e.target === $('modal') && closeModal())
  $('modal-close').onclick = closeModal
  document.addEventListener('keydown', (e) => e.key === 'Escape' && !$('modal').hidden && closeModal())

  // ---------- the sheet (read-only: your DM keeps it in BrainWaves)

  let shownSheet = null
  function openSheet(id) {
    shownSheet = id
    window.bwHub?.show('characters')
    render()
    document.body.classList.add('reading')
  }
  const refLink = (cat, name) => `<a href="#" data-ref-cat="${cat}" data-ref-name="${esc(name)}">${esc(name)}</a>`
  $('sheet-back')?.addEventListener('click', () => document.body.classList.remove('reading'))
  // Opening the Character tab on a phone: straight to your own sheet, when you have one.
  window.bwChars = {
    /** This player's own characters (to take loot for one of them). */
    mine: () => party.filter((c) => c.mine),
    showMine() {
      const mine = party.filter((c) => c.mine)
      if (!mine.length) return
      if (!mine.some((c) => c.id === shownSheet)) shownSheet = mine[0].id
      render()
      document.body.classList.add('reading')
    },
  }

  // The sheet's tab (kept while you move between characters).
  let sheetTab = 'actions'
  const SHEET_TABS = [['actions', 'Actions'], ['spells', 'Spells'], ['inventory', 'Inventory'], ['features', 'Features & Traits'], ['background', 'Background'], ['notes', 'Notes']]
  const ord = (n) => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10]}`
  const para = (t) => (t ? String(t).split('\n\n').map((x) => `<p>${esc(x)}</p>`).join('') : '')
  const plainPortrait = (p) => (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(p || '') ? p : '')

  function renderSheet(id) {
    const c = party.find((x) => x.id === id && x.mine)
    const target = $('char-sheet')
    if (!c || !target) return
    const s = c.sheet || {}
    const d = c.details || null
    const lvl = s.level || 1
    const prof = Math.ceil(Math.max(1, lvl) / 4) + 1
    const ab = s.abilities || {}
    const save = (a) => mod(ab[a] ?? 10) + ((s.saves || []).includes(a) ? prof : 0)
    const skill = ([k, , a]) => mod(ab[a] ?? 10) + (s.skills?.[k] || 0) * prof
    const hp = s.hp || {}
    const portrait = plainPortrait(s.portrait)
    const senses = d?.senses || [{ name: 'Passive Perception', value: 10 + skill(SKILLS.find((x) => x[0] === 'perception')) }]
    const pr = d?.proficiencies
    target.innerHTML = `
      ${canCreateNow() ? `<div class="ddb-actions"><button class="gold small" data-new-char>✦ New character</button></div>` : ''}
      <div class="ddb">
        <header class="ddb-head">
          ${portrait ? `<img class="ddb-portrait" src="${portrait}" alt="">` : `<div class="ddb-portrait none">🛡</div>`}
          <div class="ddb-who">
            <h2>${esc(c.name)}</h2>
            <p>Lvl ${lvl}${s.race ? ` <i>|</i> ${esc(s.race)}` : ''}</p>
            <p>${esc([s.class, s.subclass].filter(Boolean).join(' · '))}</p>
            ${c.player || s.player ? `<p class="muted small">Player: ${esc(c.player || s.player)}</p>` : ''}
          </div>
          <div class="ddb-hp"><b>${hp.current ?? '—'}</b><span>/${hp.max ?? '—'}${hp.temp ? ` <em>(+${hp.temp})</em>` : ''}</span><small>Hit points</small></div>
        </header>
        ${levelUpBox(c)}
        ${(s.conditions || []).length ? `<p class="ddb-conditions">${s.conditions.map((x) => `<span>${esc(x)}</span>`).join('')}</p>` : ''}
        <div class="ddb-stats">
          <div><b>${signed(prof)}</b><small>Prof. bonus</small></div>
          <div><b>${s.speed ?? 30}<span> ft.</span></b><small>Walking speed</small></div>
          <div class="boxed"><b>${signed(mod(ab.dex ?? 10) + (s.initiativeBonus || 0))}</b><small>Initiative</small></div>
          <div><b>${s.ac ?? '—'}</b><small>Armor class</small></div>
          ${s.inspiration ? `<div class="insp"><b>✦</b><small>Inspiration</small></div>` : ''}
        </div>
        <div class="ddb-body">
          <div class="ddb-left">
            <h3 class="ddb-sec">Abilities, Saves, Senses</h3>
            <div class="ddb-abilities">${ABILITIES.map((a) => `<div class="ddb-shield"><small>${ABILITY_NAME[a]}</small><b>${signed(mod(ab[a] ?? 10))}</b><span>${ab[a] ?? 10}</span></div>`).join('')}</div>
            <h4 class="ddb-h">Saving Throws</h4>
            <div class="ddb-saves">${ABILITIES.map((a) => `<div class="ddb-pill ${(s.saves || []).includes(a) ? 'prof' : ''}"><i></i><span>${ABILITY_NAME[a]}</span><b>${signed(save(a))}</b></div>`).join('')}</div>
            <h4 class="ddb-h">Senses</h4>
            <div class="ddb-senses">${senses.map((x) => `<div><b>${esc(x.value)}</b><small>${esc(x.name)}</small></div>`).join('')}</div>
            ${d?.defenses?.length ? `<h4 class="ddb-h">Defenses</h4><p class="ddb-tags">${d.defenses.map((x) => `<span>${esc(x)}</span>`).join('')}</p>` : ''}
            ${pr ? `<h4 class="ddb-h">Proficiencies &amp; Languages</h4><dl class="ddb-profs">${[['Armor', pr.armor], ['Weapons', pr.weapons], ['Tools', pr.tools], ['Languages', pr.languages]].map(([k, l]) => `<dt>${k}</dt><dd>${l.length ? l.map(esc).join(', ') : '—'}</dd>`).join('')}</dl>` : ''}
            <h4 class="ddb-h">Skills</h4>
            <ul class="ddb-skills">${SKILLS.map((sk) => `<li class="${s.skills?.[sk[0]] === 2 ? 'exp' : s.skills?.[sk[0]] ? 'prof' : ''}"><i></i><span>${sk[1]} <small>${sk[2].toUpperCase()}</small></span><b>${signed(skill(sk))}</b></li>`).join('')}</ul>
          </div>
          <div class="ddb-right">
            <nav class="ddb-tabs" role="tablist">${SHEET_TABS.map(([t, l]) => `<button data-sheet-tab="${t}" class="${sheetTab === t ? 'on' : ''}">${l}</button>`).join('')}</nav>
            <div class="ddb-tab">${sheetTabHtml(c, d)}</div>
          </div>
        </div>
        <p class="muted small ddb-foot">Your DM keeps this sheet in BrainWaves; changes show up here. You write your Background and Notes yourself.</p>
      </div>`
    target.querySelector('[data-levelup]')?.addEventListener('click', () => openLevelUp(c))
    target.querySelector('[data-new-char]')?.addEventListener('click', () => openWizard(null))
    for (const b of target.querySelectorAll('[data-sheet-tab]')) b.onclick = () => ((sheetTab = b.dataset.sheetTab), renderSheet(id))
    wireStory(target, c)
  }

  /** One of the sheet's tabs. */
  function sheetTabHtml(c, d) {
    const s = c.sheet || {}
    if (!d && sheetTab !== 'background' && sheetTab !== 'notes')
      return `<p class="muted">Your DM's BrainWaves sends the details (attacks, spells, items, features) when they're at the table.</p>${(s.spells || []).length ? `<p>${s.spells.map((x) => refLink('spell', x.name)).join(', ')}</p>` : ''}${(s.inventory || []).length ? `<p>${s.inventory.map((x) => refLink('item', x.name)).join(', ')}</p>` : ''}`
    switch (sheetTab) {
      case 'actions': {
        const W = { action: 'Actions', bonus: 'Bonus actions', reaction: 'Reactions', other: 'Other' }
        return `
          <table class="ddb-attacks"><thead><tr><th>Attack</th><th>Range</th><th>Hit / DC</th><th>Damage</th></tr></thead><tbody>
          ${d.attacks.map((a) => `<tr class="atk-${a.kind}"><td><b>${esc(a.name)}</b>${a.notes ? `<small>${esc(a.notes)}</small>` : ''}</td><td>${esc(a.range)}</td><td class="hit">${esc(a.hit)}</td><td>${esc(a.damage)}</td></tr>`).join('')}
          </tbody></table>
          ${d.spellcasting ? `<p class="muted small">Spellcasting (${esc(d.spellcasting.ability)}): save DC <b>${d.spellcasting.dc}</b>, attack <b>${esc(d.spellcasting.attack)}</b></p>` : ''}
          ${['action', 'bonus', 'reaction', 'other'].map((w) => {
            const l = d.actions.filter((a) => a.when === w)
            return l.length ? `<h4 class="ddb-h">${W[w]}</h4>${l.map((a) => `<div class="ddb-action"><b>${esc(a.name)}</b> <small>${esc(a.from)}</small><p>${esc(a.text)}</p></div>`).join('')}` : ''
          }).join('')}`
      }
      case 'spells': {
        if (!d.spells.length) return `<p class="muted">No spells.</p>`
        const levels = [...new Set(d.spells.map((x) => x.level))]
        return `${d.spellcasting ? `<div class="ddb-casting"><div><b>${esc(d.spellcasting.ability)}</b><small>Ability</small></div><div><b>${d.spellcasting.dc}</b><small>Save DC</small></div><div><b>${esc(d.spellcasting.attack)}</b><small>Attack</small></div></div>` : ''}
          ${levels.map((l) => `<h4 class="ddb-h">${l === 0 ? 'Cantrips' : `${ord(l)} level`}</h4>${d.spells.filter((x) => x.level === l).map((x) => `
            <details class="ddb-detail"><summary><span>${x.prepared ? '<i class="prep" title="Prepared">●</i> ' : ''}<b>${esc(x.name)}</b></span><small>${esc([x.time, x.range, x.hit, x.damage, x.concentration ? 'Concentration' : '', x.ritual ? 'Ritual' : ''].filter(Boolean).join(' · '))}</small></summary>
              <p class="muted small">${esc([x.school, x.components, x.duration].filter(Boolean).join(' · '))}</p>${para(x.text)}</details>`).join('')}`).join('')}`
      }
      case 'inventory': {
        const cur = s.currency || {}
        return `
          <div class="ddb-carry"><span>Carrying <b>${d.carry.weight} lb</b> / ${d.carry.capacity} lb</span><span class="bar ${d.carry.weight > d.carry.capacity ? 'over' : ''}"><i style="width:${Math.min(100, (d.carry.weight / Math.max(1, d.carry.capacity)) * 100)}%"></i></span><span>Attuned <b>${d.attuned}</b>/3</span></div>
          ${d.items.length ? d.items.map((it) => `
            <details class="ddb-detail"><summary><span>${it.equipped ? '<i class="eq" title="Equipped">◆</i> ' : ''}<b>${esc(it.name)}</b>${it.qty > 1 ? ` ×${it.qty}` : ''}${it.attuned ? ' <i class="att" title="Attuned">◈</i>' : ''}</span><small>${esc([it.kind, it.weight ? `${Math.round(it.weight * (it.qty || 1) * 10) / 10} lb` : '', it.value, it.attune ? `attunement${typeof it.attune === 'string' ? ` (${it.attune})` : ''}` : ''].filter(Boolean).join(' · '))}</small></summary>
              ${it.note ? `<p class="muted"><i>${esc(it.note)}</i></p>` : ''}${para(it.text)}</details>`).join('') : '<p class="muted">An empty pack.</p>'}
          <div class="ddb-coins">${['pp', 'gp', 'ep', 'sp', 'cp'].map((k) => `<div class="${k}"><b>${cur[k] || 0}</b><small>${k.toUpperCase()}</small></div>`).join('')}</div>`
      }
      case 'features': {
        const groups = [['class', s.class ? `${s.class} features` : 'Class features'], ['subclass', s.subclass || 'Subclass'], ['race', s.race ? `${s.race} traits` : 'Racial traits'], ['background', s.background ? `Background: ${s.background}` : 'Background'], ['feat', 'Feats']]
        return groups.map(([k, title]) => {
          const l = d.features.filter((f) => f.from === k)
          return l.length ? `<h4 class="ddb-h">${esc(title)}</h4>${l.map((f) => `<details class="ddb-detail"><summary><span>${f.level ? `<i class="lv">${f.level}</i> ` : ''}<b>${esc(f.name)}</b></span></summary>${para(f.text)}</details>`).join('')}` : ''
        }).join('') + featuresHtml(c).replace(/<section><h3>Features<\/h3>[\s\S]*?<\/section>/, '') + historyHtml(s)
      }
      case 'background':
        return storyHtml(c, d, 'background')
      case 'notes':
        return storyHtml(c, d, 'notes')
    }
    return ''
  }

  /** Background and Notes: the player writes them (BrainWaves saves them into the sheet). */
  function storyHtml(c, d, which) {
    const s = c.sheet || {}
    const p = s.personality || {}
    const a = s.appearance || {}
    const n = s.notes || {}
    const area = (key, label, value, rows, sugg) => `
      <label class="ddb-field"><span>${label}${sugg && sugg.length ? `<select data-suggest="${key}"><option value="">Suggestions…</option>${sugg.map((x) => `<option>${esc(x.length > 120 ? x.slice(0, 120) + '…' : x)}</option>`).join('')}</select>` : ''}</span>
        <textarea data-field="${key}" rows="${rows}">${esc(value || '')}</textarea></label>`
    if (which === 'background')
      return `<p class="ddb-bgline"><b>${esc(s.background || 'No background')}</b>${s.alignment ? ` · ${esc(s.alignment)}` : ''}</p>
        <div class="ddb-story">
          ${area('personality.traits', 'Personality traits', p.traits, 3, d?.suggestions?.traits)}
          ${area('personality.ideals', 'Ideals', p.ideals, 2, d?.suggestions?.ideals)}
          ${area('personality.bonds', 'Bonds', p.bonds, 2, d?.suggestions?.bonds)}
          ${area('personality.flaws', 'Flaws', p.flaws, 2, d?.suggestions?.flaws)}
        </div>
        <h4 class="ddb-h">Appearance</h4>
        <div class="ddb-appearance">${['gender', 'age', 'height', 'weight', 'eyes', 'hair', 'skin'].map((k) => `<label><span>${k[0].toUpperCase() + k.slice(1)}</span><input data-field="appearance.${k}" value="${esc(a[k] || '')}"></label>`).join('')}<label><span>Faith</span><input data-field="faith" value="${esc(s.faith || '')}"></label></div>
        ${area('backstory', 'Backstory', s.backstory, 8)}
        <p class="ddb-save"><button class="gold small" data-save-story>Save</button> <span class="muted small" data-saved></span></p>`
    return `<div class="ddb-story">
        ${area('notes.organizations', 'Organizations', n.organizations, 3)}
        ${area('notes.allies', 'Allies', n.allies, 3)}
        ${area('notes.enemies', 'Enemies', n.enemies, 3)}
        ${area('notes.other', 'Other notes', n.other, 6)}
      </div>
      <p class="ddb-save"><button class="gold small" data-save-story>Save</button> <span class="muted small" data-saved></span></p>`
  }

  function wireStory(box, c) {
    for (const sel of box.querySelectorAll('[data-suggest]'))
      sel.onchange = () => {
        const ta = box.querySelector(`[data-field="${sel.dataset.suggest}"]`)
        if (ta && sel.value) ta.value = ta.value ? `${ta.value}\n${sel.value}` : sel.value
        sel.value = ''
      }
    const btn = box.querySelector('[data-save-story]')
    if (!btn) return
    btn.onclick = () => {
      const patch = {}
      for (const el of box.querySelectorAll('[data-field]')) {
        const [k, sub] = el.dataset.field.split('.')
        if (sub) patch[k] = { ...(c.sheet?.[k] || {}), ...(patch[k] || {}), [sub]: el.value }
        else patch[k] = el.value
      }
      table().send({ t: 'sheetEdit', id: c.id, patch })
      box.querySelector('[data-saved]').textContent = 'Saved: your DM gets it in BrainWaves.'
    }
  }

  // ---------- the party: everyone's character, as the party sees it

  function renderParty() {
    const box = $('party-cards')
    if (!box) return
    if (!party.length) return void (box.innerHTML = '<h2>The party</h2><p class="muted small">No characters yet.</p>')
    box.innerHTML = `<h2>The party</h2>${party
      .map((c) => {
        const s = c.mine ? c.sheet || {} : c.summary || {}
        const hp = s.hp || {}
        const pic = plainPortrait(s.portrait)
        const senses = (c.mine ? c.details?.senses : s.senses) || []
        const sense = (n) => senses.find((x) => x.name === `Passive ${n}`)?.value ?? '—'
        return `<div class="pc ${c.mine ? 'mine' : ''}" ${c.mine ? `data-open="${esc(c.id)}"` : ''}>
          ${pic ? `<img src="${pic}" alt="">` : '<div class="pc-pic">🛡</div>'}
          <div class="pc-who"><b>${esc(c.name)}</b><span>Lvl ${s.level || 1}${s.race ? ` | ${esc(s.race)}` : ''}</span><span>${esc([s.class, s.subclass].filter(Boolean).join(' · '))}</span>${c.player ? `<small>Player: ${esc(c.player)}</small>` : ''}</div>
          <div class="pc-hp"><b>${hp.current ?? '—'}</b>/${hp.max ?? '—'}${hp.temp ? ` (${hp.temp})` : ''}<small>Hit points</small></div>
          <div class="pc-stats"><div><b>${sense('Perception')}</b><small>Passive perception</small></div><div><b>${sense('Investigation')}</b><small>Passive investigation</small></div><div><b>${sense('Insight')}</b><small>Passive insight</small></div><div><b>${s.ac ?? '—'}</b><small>Armor class</small></div></div>
          ${(s.conditions || []).length ? `<p class="pc-cond">${s.conditions.map(esc).join(', ')}</p>` : ''}
        </div>`
      })
      .join('')}`
    for (const el of box.querySelectorAll('[data-open]')) el.onclick = () => openSheet(el.dataset.open)
  }

  // ---------- what the sheet shows of levels

  /** Level up: the button (when the DM allows it), or where the request stands. */
  function levelUpBox(c) {
    const s = c.sheet || {}
    const req = levelups.find((l) => l.id === c.id)
    if (req && req.status === 'pending') return `<div class="lv-box pending"><b>Level ${req.level}</b> is waiting for your DM to approve.<button class="small" data-levelup>Change</button></div>`
    if (!c.mine || !s.levelUpReady || !c.next) return ''
    if (req && req.status === 'returned') return `<div class="lv-box returned"><b>Your DM sent level ${req.level} back.</b>${req.note ? `<q>${esc(req.note)}</q>` : ''}<button class="gold small" data-levelup>Change &amp; resend</button></div>`
    return `<div class="lv-box"><span>Your DM lets ${esc(c.name)} grow stronger.</span><button class="gold" data-levelup>✦ Level up to ${c.next.level}</button></div>`
  }

  /** Class features by level, feats, and the options picked along the way. */
  function featuresHtml(c) {
    const s = c.sheet || {}
    const feats = s.feats || []
    const byLevel = new Map()
    for (const f of c.features || []) byLevel.set(f.level, [...(byLevel.get(f.level) || []), f])
    const picks = (s.levels || []).flatMap((l) => l.picks || [])
    const groups = new Map()
    for (const p of picks) groups.set(p.feature, [...(groups.get(p.feature) || []), p.name])
    let html = ''
    if (byLevel.size)
      html += `<section><h3>Features</h3><ul class="lv-feats">${[...byLevel.entries()].map(([l, fs]) => `<li><span class="lv-n">${l}</span><span>${fs.map((f) => `${esc(f.name)}${f.sub ? ` <em>${esc(s.subclass || '')}</em>` : ''}`).join(', ')}</span></li>`).join('')}</ul></section>`
    if (groups.size) html += `<section><h3>Class options</h3>${[...groups.entries()].map(([f, l]) => `<p><b>${esc(f)}:</b> ${l.map(esc).join(', ')}</p>`).join('')}</section>`
    if (feats.length) html += `<section><h3>Feats</h3><p>${feats.map((f) => refLink('feat', f.name)).join(', ')}</p></section>`
    const ex = SKILLS.filter(([k]) => s.skills?.[k] === 2).map(([, l]) => l)
    if (ex.length) html += `<section><h3>Expertise</h3><p>${ex.map(esc).join(', ')}</p></section>`
    return html
  }

  /** What each level up brought. */
  function historyHtml(s) {
    const levels = s.levels || []
    if (!levels.length) return ''
    const line = (l) =>
      [
        `+${l.hp} HP`,
        l.subclass ? esc(l.subclass) : '',
        Object.entries(l.asi || {}).filter(([, n]) => n).map(([a, n]) => `${ABILITY_NAME[a] || a} +${n}`).join(', '),
        l.feat ? `feat: ${esc(l.feat.name)}` : '',
        (l.picks || []).map((p) => esc(p.name)).join(', '),
        (l.expertise || []).length ? `expertise: ${l.expertise.map((k) => SKILL_LABEL[k] || k).join(', ')}` : '',
        (l.spells || []).length ? `spells: ${l.spells.map((x) => esc(x.name)).join(', ')}` : '',
      ].filter(Boolean).join(' · ')
    return `<section><h3>Level by level</h3><ul class="lv-feats">${levels.map((l) => `<li><span class="lv-n">${l.level}</span><span>${line(l)}</span></li>`).join('')}</ul></section>`
  }

  // ---------- leveling up (the DM approves what's chosen)

  function openLevelUp(c) {
    const o = c.next
    const s = c.sheet || {}
    if (!o) return table().toast('Your DM hasn’t opened a level up for this character.')
    const prev = levelups.find((l) => l.id === c.id)?.choice || {}
    const d = {
      how: prev.how || 'average',
      roll: prev.how === 'roll' ? prev.hp - o.con : null,
      subclass: prev.subclass || null,
      asiMode: prev.feat ? 'feat' : prev.asi && Object.keys(prev.asi).length === 2 ? 'split' : 'two',
      asi: prev.asi || {},
      feat: prev.feat ? key(prev.feat) : '',
      picks: prev.picks || [],
      expertise: prev.expertise || [],
      spells: (prev.spells || []).map(key),
      q: '',
    }
    const hpOf = () => (d.how === 'average' ? Math.max(1, o.avgHp + o.con) : d.roll ? Math.max(1, d.roll + o.con) : null)
    const subOpt = () => (o.subclass?.options || []).find((x) => x.name === d.subclass)
    const choices = () => [...(o.choices || []), ...(subOpt()?.choices || [])]
    const need = (ch) => Math.min(ch.count, ch.options.length)
    const sp = o.spells
    const spNeed = sp ? { c: Math.min(sp.cantrips, sp.options.filter((x) => !x.level).length), s: Math.min(sp.spells, sp.options.filter((x) => x.level > 0).length) } : { c: 0, s: 0 }
    const spOf = (k) => sp?.options.find((x) => key(x) === k)

    const body = modal(
      `<form class="wiz lv" autocomplete="off">
        <h2>${esc(c.name)}: level ${o.level}</h2>
        <p class="muted small">${esc(o.className)} ${o.level}. Choose, then send it to your DM: nothing changes until they approve.</p>
        <section class="lv-sec"><h3>Hit points <small>d${o.hitDie} ${signed(o.con)} Con</small></h3><div id="lv-hp"></div></section>
        ${o.subclass ? `<section class="lv-sec"><h3>${esc(o.subclass.title)} <small>your path</small></h3><div id="lv-sub"></div></section>` : ''}
        ${o.asi ? `<section class="lv-sec"><h3>Ability Score Improvement <small>or a feat</small></h3><div id="lv-asi"></div></section>` : ''}
        <div id="lv-choices"></div>
        ${o.expertise ? `<section class="lv-sec"><h3>Expertise <small>${o.expertise.count} skills</small></h3><div id="lv-ex"></div></section>` : ''}
        ${sp && spNeed.c + spNeed.s ? `<section class="lv-sec"><h3>Spells <small>${[spNeed.c ? `${spNeed.c} cantrip${spNeed.c > 1 ? 's' : ''}` : '', spNeed.s ? `${spNeed.s} spell${spNeed.s > 1 ? 's' : ''} up to level ${sp.maxLevel}` : ''].filter(Boolean).join(' and ')}</small></h3>${sp.options.length > 14 ? '<input id="lv-q" placeholder="Find a spell…" />' : ''}<div id="lv-sp"></div></section>` : ''}
        ${o.features.length ? `<section class="lv-sec"><h3>New at level ${o.level}</h3>${o.features.map((f) => `<details class="lv-read"><summary>${esc(f.name)}</summary><p>${esc(f.text)}</p></details>`).join('')}</section>` : ''}
        <p class="error" id="lv-error"></p>
        <div class="wiz-actions"><button type="button" class="ghost" id="lv-cancel">Cancel</button><button type="submit" class="gold">Send to the DM</button></div>
      </form>`,
      true,
    )
    const form = body.querySelector('form')
    const check = (name, value, on, label, sub, disabled) =>
      `<label class="lv-opt ${on ? 'on' : ''}"><input type="checkbox" name="${name}" value="${esc(value)}" ${on ? 'checked' : ''} ${disabled && !on ? 'disabled' : ''}/><span><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</span></label>`

    function hp() {
      const h = hpOf()
      $('lv-hp').innerHTML = `<div class="wiz-methods">
        <label class="radio"><input type="radio" name="how" value="average" ${d.how === 'average' ? 'checked' : ''}/> Take the average: ${o.avgHp}</label>
        <label class="radio"><input type="radio" name="how" value="roll" ${d.how === 'roll' ? 'checked' : ''}/> Roll a d${o.hitDie} ${d.how === 'roll' ? `<input type="number" name="roll" min="1" max="${o.hitDie}" value="${d.roll ?? ''}" style="display:inline-block;width:70px" /> <button type="button" class="small" id="lv-roll">🎲 Roll</button>` : ''}</label>
      </div>${h ? `<p class="muted small">+${h} hit points → ${(s.hp?.max || 0) + h}</p>` : ''}`
      $('lv-roll')?.addEventListener('click', () => ((d.roll = 1 + Math.floor(Math.random() * o.hitDie)), hp()))
    }
    function sub() {
      if (!$('lv-sub')) return
      $('lv-sub').innerHTML = o.subclass.options.map((x) => `<label class="lv-opt ${d.subclass === x.name ? 'on' : ''}"><input type="radio" name="subclass" value="${esc(x.name)}" ${d.subclass === x.name ? 'checked' : ''}/><span><b>${esc(x.name)}</b>${x.text ? `<small>${esc(x.text)}</small>` : ''}</span></label>`).join('') || '<p class="muted small">Ask your DM: their 5etools lists no options.</p>'
    }
    function asi() {
      if (!$('lv-asi')) return
      const scores = ABILITIES.map((a) => `<option value="${a}">${ABILITY_NAME[a]} (${s.abilities?.[a] ?? 10})</option>`).join('')
      const keys = Object.keys(d.asi)
      let html = `<div class="wiz-methods">${[['two', '+2 to one score'], ['split', '+1 to two scores'], ['feat', 'A feat']].map(([m, l]) => `<label class="radio"><input type="radio" name="asiMode" value="${m}" ${d.asiMode === m ? 'checked' : ''}/> ${l}</label>`).join('')}</div>`
      if (d.asiMode === 'two') html += `<select name="asi1"><option value="">Choose a score…</option>${scores}</select>`
      else if (d.asiMode === 'split') html += `<div class="wiz-grid"><select name="asi1"><option value="">First score…</option>${scores}</select><select name="asi2"><option value="">Second score…</option>${scores}</select></div>`
      else html += `<select name="feat"><option value="">Choose a feat…</option>${o.feats.map((f) => `<option value="${esc(key(f))}" ${d.feat === key(f) ? 'selected' : ''}>${esc(f.name)}${f.source ? ` (${esc(f.source)})` : ''}</option>`).join('')}</select>${d.feat ? `<p class="muted small">${esc(o.feats.find((f) => key(f) === d.feat)?.text || '')}</p>` : ''}`
      $('lv-asi').innerHTML = html
      if (form.asi1) form.asi1.value = keys[0] || ''
      if (form.asi2) form.asi2.value = keys[1] || ''
    }
    function choicesHtml() {
      $('lv-choices').innerHTML = choices()
        .map((ch, i) => {
          const picked = d.picks.filter((p) => p.feature === ch.feature)
          const full = picked.length >= need(ch)
          return `<section class="lv-sec"><h3>${esc(ch.feature)} <small>choose ${ch.count}</small></h3><div class="lv-opts">${ch.options.map((x) => check(`pick${i}`, key(x), picked.some((p) => key(p) === key(x)), esc(x.name), [x.prereq ? `Needs ${esc(x.prereq)}` : '', esc(x.text || '')].filter(Boolean).join(' — '), full)).join('') || '<p class="muted small">No options in your DM’s 5etools.</p>'}</div></section>`
        })
        .join('')
    }
    function ex() {
      if (!$('lv-ex')) return
      const full = d.expertise.length >= o.expertise.count
      $('lv-ex').innerHTML = `<div class="lv-opts cols">${o.expertise.from.map((k) => check('ex', k, d.expertise.includes(k), esc(SKILL_LABEL[k] || k), '', full)).join('') || '<p class="muted small">No proficient skills.</p>'}</div>`
    }
    function spells() {
      if (!$('lv-sp')) return
      const q = d.q.toLowerCase()
      const nc = d.spells.filter((k) => !spOf(k)?.level).length
      const ns = d.spells.length - nc
      const list = sp.options.filter((x) => (x.level ? spNeed.s : spNeed.c) && (!q || x.name.toLowerCase().includes(q) || d.spells.includes(key(x)))).slice(0, 120)
      $('lv-sp').innerHTML = `<div class="lv-opts cols">${list.map((x) => check('sp', key(x), d.spells.includes(key(x)), esc(x.name), x.level ? `level ${x.level}` : 'cantrip', x.level ? ns >= spNeed.s : nc >= spNeed.c)).join('')}</div>`
    }
    const all = () => (hp(), sub(), asi(), choicesHtml(), ex(), spells())

    form.addEventListener('change', (e) => {
      const t = e.target
      $('lv-error').textContent = ''
      if (t.name === 'how') (d.how = t.value), hp()
      else if (t.name === 'roll') (d.roll = Math.max(1, Math.min(o.hitDie, Number(t.value) || 1))), hp()
      else if (t.name === 'subclass') (d.subclass = t.value), (d.picks = d.picks.filter((p) => choices().some((ch) => ch.feature === p.feature))), sub(), choicesHtml()
      else if (t.name === 'asiMode') (d.asiMode = t.value), (d.asi = {}), (d.feat = ''), asi()
      else if (t.name === 'asi1' || t.name === 'asi2') {
        const a1 = form.asi1?.value
        const a2 = form.asi2?.value
        d.asi = d.asiMode === 'two' ? (a1 ? { [a1]: 2 } : {}) : a1 && a2 && a1 !== a2 ? { [a1]: 1, [a2]: 1 } : a1 ? { [a1]: 1 } : {}
      } else if (t.name === 'feat') (d.feat = t.value), asi()
      else if (t.name.startsWith('pick')) {
        const ch = choices()[Number(t.name.slice(4))]
        const x = ch.options.find((y) => key(y) === t.value)
        d.picks = t.checked ? [...d.picks, { feature: ch.feature, name: x.name, source: x.source }] : d.picks.filter((p) => !(p.feature === ch.feature && key(p) === t.value))
        choicesHtml()
      } else if (t.name === 'ex') (d.expertise = t.checked ? [...d.expertise, t.value] : d.expertise.filter((k) => k !== t.value)), ex()
      else if (t.name === 'sp') (d.spells = t.checked ? [...d.spells, t.value] : d.spells.filter((k) => k !== t.value)), spells()
    })
    form.addEventListener('input', (e) => e.target.id === 'lv-q' && ((d.q = e.target.value), spells()))
    $('lv-cancel').onclick = closeModal
    form.onsubmit = (e) => {
      e.preventDefault()
      const hpGain = hpOf()
      const problem =
        hpGain == null ? 'Roll for hit points (or type your own roll).'
        : o.subclass && !d.subclass ? `Choose your ${o.subclass.title.toLowerCase()}.`
        : o.asi && (d.asiMode === 'feat' ? !d.feat : Object.values(d.asi).reduce((n, v) => n + v, 0) !== 2) ? (d.asiMode === 'feat' ? 'Choose a feat.' : d.asiMode === 'two' ? 'Choose a score for +2.' : 'Choose two different scores.')
        : choices().find((ch) => d.picks.filter((p) => p.feature === ch.feature).length !== need(ch)) ? `Choose your ${choices().find((ch) => d.picks.filter((p) => p.feature === ch.feature).length !== need(ch)).feature}.`
        : o.expertise && d.expertise.length !== Math.min(o.expertise.count, o.expertise.from.length) ? `Choose ${o.expertise.count} skills for expertise.`
        : sp && (d.spells.filter((k) => !spOf(k)?.level).length !== spNeed.c || d.spells.filter((k) => spOf(k)?.level).length !== spNeed.s) ? 'Choose your new spells.'
        : null
      if (problem) return ($('lv-error').textContent = problem)
      const ref = (k) => ({ name: k.split('|')[0], source: k.split('|').slice(1).join('|') })
      const choice = {
        hp: hpGain,
        how: d.how,
        ...(o.asi && d.asiMode !== 'feat' ? { asi: d.asi } : {}),
        ...(o.asi && d.asiMode === 'feat' ? { feat: ref(d.feat) } : {}),
        ...(d.subclass ? { subclass: d.subclass } : {}),
        picks: d.picks,
        expertise: d.expertise,
        spells: d.spells.map(ref),
      }
      table().send({ t: 'levelup', id: c.id, choice })
      closeModal()
      table().toast(`Level ${o.level} is on the way to your DM.`)
    }
    all()
  }

  // ---------- building a character

  // The builder (the same six steps as BrainWaves' "New character"), loaded the first time it's
  // needed. Without the DM's builder data (an older BrainWaves), the simple form below.
  let builder = null
  function loadBuilder() {
    if (!builder)
      builder = new Promise((resolve, reject) => {
        const css = document.createElement('link')
        css.rel = 'stylesheet'
        css.href = '/assets/builder.css'
        document.head.appendChild(css)
        const js = document.createElement('script')
        js.src = '/assets/builder.js'
        js.onload = () => (window.bwBuilder ? resolve(window.bwBuilder) : reject(new Error('no builder')))
        js.onerror = () => reject(new Error('could not load the builder'))
        document.head.appendChild(js)
      }).catch((e) => ((builder = null), Promise.reject(e)))
    return builder
  }

  function openWizard(sub) {
    if (!rules) return
    // A character first built with the simple form is changed with it too.
    if (creationAt && roomCode && (!sub || sub.character?.selection))
      return void loadBuilder()
        .then((b) => b.open({ room: roomCode, at: creationAt, rules, sub: sub || null, send: (m) => table().send(m), toast: (m) => table().toast(m) }))
        .catch(() => openForm(sub))
    openForm(sub)
  }

  function openForm(sub) {
    const prev = sub?.character || {}
    const methods = rules.method && rules.method !== 'any' ? [rules.method] : ['standard', 'pointbuy', 'manual']
    const d = {
      name: prev.name || '',
      race: prev.race || null,
      class: prev.class || null,
      background: prev.background || null,
      method: methods.includes(prev.method) ? prev.method : methods[0],
      base: prev.base || null,
      skills: prev.skills || [],
      alignment: prev.alignment || '',
      backstory: prev.backstory || '',
    }
    if (!d.base) d.base = startScores(d.method)
    const races = rules.races || []
    const classes = rules.classes || []
    const bgs = rules.backgrounds || []
    const opt = (list, cur) => list.map((o) => `<option value="${esc(key(o))}" ${key(o) === key(cur) ? 'selected' : ''}>${esc(o.name)}${o.source ? ` (${esc(o.source)})` : ''}</option>`).join('')
    const body = modal(
      `<form class="wiz" autocomplete="off">
        <h2>${sub ? 'Edit your character' : 'Create a character'}</h2>
        ${rules.note ? `<p class="wiz-note">${esc(rules.note)}</p>` : ''}
        <p class="muted small">Your DM checks the character before it joins the campaign${rules.level > 1 ? `; it starts at level ${rules.level}` : ''}.</p>
        ${creationAt ? '' : '<p class="muted small">This is the short form: the step-by-step builder opens once your DM’s BrainWaves (updated) is live at the table.</p>'}
        <label>Name<input name="name" maxlength="60" value="${esc(d.name)}" placeholder="Thorin Oakenshield" /></label>
        <div class="wiz-grid">
          ${races.length ? `<label>Race<select name="race"><option value="">Choose…</option>${opt(races, d.race)}</select><span class="wiz-info" id="race-info"></span></label>` : ''}
          <label>Class<select name="class"><option value="">Choose…</option>${opt(classes, d.class)}</select><span class="wiz-info" id="class-info"></span></label>
          ${bgs.length ? `<label>Background<select name="background"><option value="">Choose…</option>${opt(bgs, d.background)}</select><span class="wiz-info" id="bg-info"></span></label>` : ''}
          <div class="wiz-read" id="wiz-read" hidden></div>
          <label>Alignment<select name="alignment"><option value="">—</option>${ALIGNMENTS.map((a) => `<option ${a === d.alignment ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
        </div>
        <h3>Ability scores</h3>
        ${methods.length > 1 ? `<div class="wiz-methods">${methods.map((m) => `<label class="radio"><input type="radio" name="method" value="${m}" ${m === d.method ? 'checked' : ''}/> ${METHOD_NAME[m]}</label>`).join('')}</div>` : `<p class="muted small">${METHOD_NAME[d.method]}</p>`}
        <div id="wiz-abilities"></div>
        <h3>Skills</h3>
        <div id="wiz-skills"></div>
        <label>Backstory <span class="muted small">(optional)</span><textarea name="backstory" rows="4" maxlength="4000" placeholder="Where they come from, what they want…">${esc(d.backstory)}</textarea></label>
        <p class="error" id="wiz-error"></p>
        <div class="wiz-actions"><button type="button" class="ghost" id="wiz-cancel">Cancel</button><button type="submit" class="gold">${sub ? 'Resend to the DM' : 'Send to the DM'}</button></div>
      </form>`,
      true,
    )
    const form = body.querySelector('form')
    const find = (list, v) => list.find((o) => key(o) === v) || null
    const raceOf = () => find(races, form.race?.value)
    const classOf = () => find(classes, form.class.value)
    const bgOf = () => find(bgs, form.background?.value)
    const bonus = () => raceOf()?.bonus || {}

    // "Read more": the race, class or background as the compendium has it (when the DM published
    // it), else the few sentences the rules carry.
    let reading = null // 'race' | 'class' | 'background'
    const more = (kind, o) => (o ? ` <a href="#" class="wiz-more" data-more="${kind}">${reading === kind ? 'Less' : `Read more about ${esc(o.name)}`}</a>` : '')
    async function readMore() {
      const box = $('wiz-read')
      if (!box) return
      const o = reading === 'race' ? raceOf() : reading === 'class' ? classOf() : reading === 'background' ? bgOf() : null
      if (!o) return void ((box.hidden = true), (box.innerHTML = ''))
      box.hidden = false
      box.innerHTML = `<p class="muted small">Reading…</p>`
      const html = await window.bwHub?.entryHtml?.({ cat: reading, name: o.name, source: o.source })
      if (reading === null) return
      box.innerHTML = html
        ? html
        : `<h4>${esc(o.name)}</h4><p>${esc(o.about || 'Nothing more to read about this one.')}</p>${o.about ? '<p class="muted small">Your DM can publish the compendium (in BrainWaves) to read everything here.</p>' : ''}`
      box.scrollTop = 0
      // Links inside go on reading here, instead of leaving the form.
      for (const a of box.querySelectorAll('a.fv-link'))
        a.onclick = async (e) => {
          e.preventDefault()
          const h = await window.bwHub?.entryHtml?.({ cat: a.dataset.cat, name: a.dataset.name, source: a.dataset.source })
          if (h) (box.innerHTML = `<button type="button" class="small" data-back>← ${esc(o.name)}</button>${h}`), (box.querySelector('[data-back]').onclick = () => readMore())
        }
    }
    function info() {
      const r = raceOf(), c = classOf(), b = bgOf()
      if ($('race-info')) $('race-info').innerHTML = r ? esc([bonusText(r.bonus), r.size, r.speed ? `${r.speed} ft` : ''].filter(Boolean).join(' · ')) + more('race', r) : ''
      $('class-info').innerHTML = c ? esc([`d${c.hd} hit die`, c.saves?.length ? `saves: ${c.saves.map((a) => a.toUpperCase()).join(', ')}` : '', c.caster ? 'spellcaster' : ''].filter(Boolean).join(' · ')) + more('class', c) : ''
      if ($('bg-info')) $('bg-info').innerHTML = b ? esc(b.skills?.length ? `skills: ${b.skills.map((k) => SKILL_LABEL[k] || k).join(', ')}` : '') + more('background', b) : ''
      for (const a of form.querySelectorAll('.wiz-more'))
        a.onclick = (e) => {
          e.preventDefault()
          reading = reading === a.dataset.more ? null : a.dataset.more
          info()
          void readMore()
        }
    }

    function abilities() {
      const box = $('wiz-abilities')
      const b = bonus()
      const cell = (a) => {
        const v = d.base[a]
        let input
        if (d.method === 'standard')
          input = `<select data-ab="${a}">${STANDARD.map((n) => `<option ${n === v ? 'selected' : ''}>${n}</option>`).join('')}</select>`
        else if (d.method === 'pointbuy')
          input = `<span class="pb"><button type="button" data-dec="${a}" ${v <= 8 ? 'disabled' : ''}>−</button><b>${v}</b><button type="button" data-inc="${a}" ${v >= 15 ? 'disabled' : ''}>+</button></span>`
        else input = `<input type="number" min="3" max="20" data-ab="${a}" value="${v}" />`
        const total = v + (b[a] || 0)
        return `<div class="ab"><small>${ABILITY_NAME[a]}</small>${input}<span class="ab-total">${b[a] ? `${signed(b[a])} → ` : ''}<b>${total}</b> (${signed(mod(total))})</span></div>`
      }
      let foot = ''
      if (d.method === 'pointbuy') {
        const spent = ABILITIES.reduce((n, a) => n + (COST[d.base[a]] ?? 99), 0)
        foot = `<p class="${spent > 27 ? 'error' : 'muted'} small">${27 - spent} of 27 points left</p>`
      }
      if (d.method === 'standard') {
        const used = ABILITIES.map((a) => d.base[a]).sort((x, y) => y - x).join()
        if (used !== STANDARD.join()) foot = `<p class="error small">Use each of 15, 14, 13, 12, 10 and 8 once.</p>`
      }
      box.innerHTML = `<div class="ab-grid">${ABILITIES.map(cell).join('')}</div>${foot}`
      for (const el of box.querySelectorAll('[data-ab]'))
        el.onchange = () => {
          d.base[el.dataset.ab] = Math.max(3, Math.min(20, Number(el.value) || 10))
          abilities()
        }
      for (const el of box.querySelectorAll('[data-inc]')) el.onclick = () => ((d.base[el.dataset.inc] = Math.min(15, d.base[el.dataset.inc] + 1)), abilities())
      for (const el of box.querySelectorAll('[data-dec]')) el.onclick = () => ((d.base[el.dataset.dec] = Math.max(8, d.base[el.dataset.dec] - 1)), abilities())
    }

    function skills() {
      const box = $('wiz-skills')
      const c = classOf()
      const fromBg = bgOf()?.skills || []
      const choice = c?.skills || { from: [], count: 0 }
      d.skills = d.skills.filter((k) => choice.from.includes(k) && !fromBg.includes(k)).slice(0, choice.count)
      if (!c) return (box.innerHTML = '<p class="muted small">Choose a class first.</p>')
      box.innerHTML =
        `<p class="muted small">${fromBg.length ? `From your background: ${fromBg.map((k) => SKILL_LABEL[k] || k).join(', ')}. ` : ''}Choose ${choice.count} from your class (${d.skills.length}/${choice.count}).</p>` +
        `<div class="sk-grid">${choice.from
          .map((k) => {
            const bg = fromBg.includes(k)
            const on = bg || d.skills.includes(k)
            const full = !on && d.skills.length >= choice.count
            return `<label class="sk ${on ? 'on' : ''}"><input type="checkbox" data-sk="${esc(k)}" ${on ? 'checked' : ''} ${bg || full ? 'disabled' : ''}/> ${esc(SKILL_LABEL[k] || k)}</label>`
          })
          .join('')}</div>`
      for (const el of box.querySelectorAll('[data-sk]'))
        el.onchange = () => {
          const k = el.dataset.sk
          d.skills = el.checked ? [...d.skills, k] : d.skills.filter((x) => x !== k)
          skills()
        }
    }

    form.addEventListener('change', (e) => {
      $('wiz-error').textContent = ''
      const n = e.target.name
      if (n === 'race') abilities()
      if (n === 'class' || n === 'background') skills()
      if (n === 'method') {
        d.method = e.target.value
        d.base = startScores(d.method)
        abilities()
      }
      info()
      // Reading about the race (say) and choosing another: read about that one.
      if (n === reading) void readMore()
    })
    $('wiz-cancel').onclick = closeModal
    form.onsubmit = (e) => {
      e.preventDefault()
      const ch = {
        name: form.name.value.trim(),
        race: raceOf(),
        class: classOf(),
        background: bgOf(),
        method: d.method,
        base: d.base,
        skills: d.skills,
        alignment: form.alignment.value,
        backstory: form.backstory.value.trim(),
      }
      const problem = check(ch, races, bgs)
      if (problem) return ($('wiz-error').textContent = problem)
      // Only what identifies each option goes back; the DM's BrainWaves looks up the rest.
      const ref = (o) => (o ? { name: o.name, source: o.source } : null)
      table().send({ t: 'submit', id: sub?.id, character: { ...ch, race: ref(ch.race), class: ref(ch.class), background: ref(ch.background) } })
      closeModal()
      table().toast(`${ch.name} is on the way to your DM.`)
    }
    info()
    abilities()
    skills()
    form.name.focus()
  }

  function startScores(method) {
    const s = method === 'pointbuy' ? 8 : 10
    if (method === 'standard') return { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 }
    return Object.fromEntries(ABILITIES.map((a) => [a, s]))
  }

  function bonusText(b) {
    const parts = Object.entries(b || {}).map(([a, n]) => `${signed(n)} ${a.toUpperCase()}`)
    return parts.join(', ')
  }

  function check(ch, races, bgs) {
    if (!ch.name) return 'Give your character a name.'
    if (races.length && !ch.race) return 'Choose a race.'
    if (!ch.class) return 'Choose a class.'
    if (bgs.length && !ch.background) return 'Choose a background.'
    if (ch.method === 'standard' && ABILITIES.map((a) => ch.base[a]).sort((x, y) => y - x).join() !== STANDARD.join()) return 'Use each number of the standard array once.'
    if (ch.method === 'pointbuy' && ABILITIES.reduce((n, a) => n + (COST[ch.base[a]] ?? 99), 0) > 27) return 'That costs more than 27 points.'
    const need = Math.min(ch.class.skills?.count || 0, (ch.class.skills?.from || []).filter((k) => !(ch.background?.skills || []).includes(k)).length)
    if (ch.skills.length < need) return `Choose ${need} skills from your class.`
    return null
  }

  window.bwCharacters = { onMessage, mineIds }
})()
