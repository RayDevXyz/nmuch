// BrainWaves table: the Sessions tab. The DM proposes dates in BrainWaves; each player answers
// yes, maybe or no, and sees who else can come. Once the DM picks one, it's the next session:
// with a countdown and a calendar file to add it to your own calendar.
// Plain JavaScript, no build step, served by bw-table.
;(() => {
  'use strict'
  const $ = (id) => document.getElementById(id)
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  let planner = { proposals: [], chosen: null }
  let room = 'BrainWaves'

  const day = (ms) => new Date(ms).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
  const time = (ms) => new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  function countdown(ms) {
    const left = ms - Date.now()
    if (left < 0) return 'started'
    const d = Math.floor(left / 86400000)
    const h = Math.floor((left % 86400000) / 3600000)
    return d > 1 ? `in ${d} days` : d === 1 ? `in 1 day, ${h} h` : h > 0 ? `in ${h} h` : 'very soon'
  }
  const LABEL = { yes: 'Yes', maybe: 'Maybe', no: 'No' }

  /** A calendar file (.ics) for the chosen session: three hours, from the DM's start. */
  function ics(at, note) {
    const f = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
    const text = (s) => String(s).replace(/[\\,;]/g, (c) => `\\${c}`).replace(/\n/g, '\\n')
    const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//BrainWaves//Table//EN', 'BEGIN:VEVENT', `UID:${at}-${location.host}@brainwaves`, `DTSTAMP:${f(Date.now())}`, `DTSTART:${f(at)}`, `DTEND:${f(at + 3 * 3600000)}`, `SUMMARY:${text(`${room}: D&D session`)}`, `DESCRIPTION:${text([note, location.href].filter(Boolean).join('\n'))}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')
    return `data:text/calendar;charset=utf-8,${encodeURIComponent(body)}`
  }

  function render() {
    const box = $('sessions')
    if (!box) return
    const now = Date.now()
    const open = planner.proposals.filter((p) => p.at > now - 3600000).sort((a, b) => a.at - b.at)
    const c = planner.chosen && planner.chosen.at > now - 6 * 3600000 ? planner.chosen : null
    let html = ''
    if (c)
      html += `<section class="ses-next">
        <span class="ses-kind">The next session</span>
        <h2>${esc(day(c.at))}</h2>
        <p class="ses-when">${esc(time(c.at))} · <b>${esc(countdown(c.at))}</b></p>
        ${c.note ? `<p class="ses-note">${esc(c.note)}</p>` : ''}
        <a class="small ghost-btn" href="${ics(c.at, c.note)}" download="session.ics">📅 Add to my calendar</a>
      </section>`
    const ask = open.filter((p) => !c || p.at !== c.at)
    if (ask.length) {
      html += `<h3>${c ? 'Other dates' : 'When can you play?'}</h3><p class="muted small">Your DM proposed ${ask.length === 1 ? 'a date' : 'these dates'}. Answer each, and see who else can come.</p><ul class="ses-list">`
      for (const p of ask) {
        const n = (a) => p.answers.filter((x) => x.answer === a).length
        html += `<li class="ses-item ${p.mine ? `ans-${p.mine}` : 'unanswered'}">
          <div class="ses-date"><b>${esc(day(p.at))}</b><span>${esc(time(p.at))}${p.note ? ` · ${esc(p.note)}` : ''}</span></div>
          <div class="ses-answer" role="group" aria-label="Can you come?">${['yes', 'maybe', 'no'].map((a) => `<button class="${p.mine === a ? `on ${a}` : ''}" data-id="${esc(p.id)}" data-answer="${p.mine === a ? '' : a}">${LABEL[a]}</button>`).join('')}</div>
          <div class="ses-who">${n('yes')} yes · ${n('maybe')} maybe · ${n('no')} no${p.answers.length ? `: ${p.answers.map((x) => `<span class="who-${x.answer}">${esc(x.name)}</span>`).join(', ')}` : ''}</div>
        </li>`
      }
      html += '</ul>'
    }
    if (!html) html = `<div class="jp-empty">📅<p>No session planned yet. When your DM proposes dates, you answer them here.</p></div>`
    box.innerHTML = html
    for (const b of box.querySelectorAll('[data-answer]')) b.onclick = () => window.bwTable.send({ t: 'vote', id: b.dataset.id, answer: b.dataset.answer })
    // A dot on the tab while dates wait for an answer.
    const dot = $('tab-sessions-dot')
    if (dot) dot.hidden = !ask.some((p) => !p.mine)
  }

  function onMessage(m) {
    if (m.t === 'welcome') {
      room = m.room?.name || room
      planner = m.planner || planner
    } else if (m.t === 'planner') {
      const before = new Set(planner.proposals.map((p) => p.id))
      const chosenBefore = planner.chosen?.at
      planner = m.planner || planner
      if (planner.proposals.some((p) => !before.has(p.id))) window.bwTable?.toast('Your DM proposed dates for the next session: answer them under Sessions.')
      else if (planner.chosen && planner.chosen.at !== chosenBefore) window.bwTable?.toast(`Next session: ${day(planner.chosen.at)}, ${time(planner.chosen.at)}`)
    } else return
    render()
  }
  setInterval(render, 60000)

  window.bwPlanner = { onMessage }
})()
