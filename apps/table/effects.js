// BrainWaves weather: particles over whatever is on the screen (a slide, the screensaver, the
// map). Plain JavaScript, no build step: the table server serves it to the TV screen, and
// BrainWaves' popup screen imports it. Sets window.BWEffects = { EFFECTS, create(canvas) }.
;(() => {
  const EFFECTS = [
    { id: 'none', label: 'Clear', icon: '☀' },
    { id: 'rain', label: 'Rain', icon: '🌧' },
    { id: 'storm', label: 'Thunderstorm', icon: '⛈' },
    { id: 'snow', label: 'Snow', icon: '❄' },
    { id: 'blizzard', label: 'Blizzard', icon: '🌨' },
    { id: 'leaves', label: 'Falling leaves', icon: '🍂' },
    { id: 'blossoms', label: 'Blossoms', icon: '🌸' },
    { id: 'embers', label: 'Embers', icon: '🔥' },
    { id: 'fireflies', label: 'Fireflies', icon: '✨' },
    { id: 'fog', label: 'Fog', icon: '🌫' },
    { id: 'sandstorm', label: 'Sandstorm', icon: '🏜' },
    { id: 'ash', label: 'Ashfall', icon: '🌋' },
    { id: 'sparkles', label: 'Magic', icon: '🪄' },
    { id: 'bubbles', label: 'Underwater', icon: '🫧' },
    { id: 'meteors', label: 'Meteor shower', icon: '☄' },
  ]

  const rnd = (a, b) => a + Math.random() * (b - a)
  const pick = (xs) => xs[Math.floor(Math.random() * xs.length)]
  const LEAF = ['#c0562a', '#d9822b', '#e3b23c', '#9c3d1e', '#b8742a', '#7f4a1d']
  const PETAL = ['#f7c6d9', '#f2a7c3', '#fbe1ea', '#e98fb3']

  // Each effect: how many particles at full strength, how one is made, moves and is drawn, and
  // what washes over the whole screen (a tint, lightning, haze).
  const KINDS = {
    rain: {
      n: 420,
      make: (w, h, fresh) => ({ x: rnd(-w * 0.2, w), y: fresh ? rnd(-h, h) : rnd(-80, -10), v: rnd(900, 1300), l: rnd(14, 26), a: rnd(0.25, 0.55) }),
      step: (p, dt, w, h) => ((p.x += p.v * 0.18 * dt), (p.y += p.v * dt), p.y > h + 30),
      draw: (c, p) => {
        c.strokeStyle = `rgba(190,210,235,${p.a})`
        c.lineWidth = 1.2
        c.beginPath()
        c.moveTo(p.x, p.y)
        c.lineTo(p.x - p.l * 0.18, p.y - p.l)
        c.stroke()
      },
      wash: (c, w, h) => ((c.fillStyle = 'rgba(20,30,45,.18)'), c.fillRect(0, 0, w, h)),
    },
    storm: {
      n: 700,
      make: (w, h, fresh) => ({ x: rnd(-w * 0.4, w), y: fresh ? rnd(-h, h) : rnd(-80, -10), v: rnd(1300, 1800), l: rnd(20, 34), a: rnd(0.3, 0.6) }),
      step: (p, dt, w, h) => ((p.x += p.v * 0.35 * dt), (p.y += p.v * dt), p.y > h + 30),
      draw: (c, p) => {
        c.strokeStyle = `rgba(200,215,240,${p.a})`
        c.lineWidth = 1.4
        c.beginPath()
        c.moveTo(p.x, p.y)
        c.lineTo(p.x - p.l * 0.35, p.y - p.l)
        c.stroke()
      },
      wash: (c, w, h, s) => {
        c.fillStyle = 'rgba(10,14,26,.32)'
        c.fillRect(0, 0, w, h)
        // Lightning: now and then a flash, with a jagged bolt.
        if (!s.flash && Math.random() < 0.006 * (0.4 + s.intensity)) s.flash = { t: 0, x: rnd(w * 0.15, w * 0.85), seed: Math.random() }
        if (s.flash) {
          const f = s.flash
          f.t += s.dt
          const k = f.t < 0.08 ? 1 : f.t < 0.16 ? 0.25 : f.t < 0.24 ? 0.85 : Math.max(0, 1 - (f.t - 0.24) * 3)
          c.fillStyle = `rgba(225,230,255,${0.55 * k})`
          c.fillRect(0, 0, w, h)
          if (f.t < 0.3) {
            c.strokeStyle = `rgba(255,255,255,${0.9 * k})`
            c.lineWidth = 2.5
            c.beginPath()
            let x = f.x
            let y = 0
            c.moveTo(x, y)
            let r = f.seed
            while (y < h * 0.7) {
              r = (r * 9301 + 49297) % 233280 / 233280
              x += (r - 0.5) * 70
              y += 30 + r * 40
              c.lineTo(x, y)
            }
            c.stroke()
          }
          if (f.t > 0.9) s.flash = null
        }
      },
    },
    snow: {
      n: 260,
      make: (w, h, fresh) => ({ x: rnd(0, w), y: fresh ? rnd(-h, h) : rnd(-30, -5), r: rnd(1.2, 3.6), v: rnd(30, 80), ph: rnd(0, 6.3), a: rnd(0.5, 0.95) }),
      step: (p, dt, w, h, t) => ((p.y += p.v * dt), (p.x += Math.sin(t * 0.8 + p.ph) * 18 * dt), p.y > h + 10),
      draw: (c, p) => ((c.fillStyle = `rgba(255,255,255,${p.a})`), c.beginPath(), c.arc(p.x, p.y, p.r, 0, 6.29), c.fill()),
    },
    blizzard: {
      n: 650,
      make: (w, h, fresh) => ({ x: fresh ? rnd(-w, w) : rnd(-w * 0.6, -10), y: rnd(-h * 0.2, h), r: rnd(1, 3.2), v: rnd(380, 720), a: rnd(0.45, 0.95) }),
      step: (p, dt, w, h, t) => ((p.x += p.v * dt), (p.y += p.v * 0.28 * dt + Math.sin(t * 3 + p.r) * 30 * dt), p.x > w + 20),
      draw: (c, p) => ((c.fillStyle = `rgba(250,252,255,${p.a})`), c.beginPath(), c.arc(p.x, p.y, p.r, 0, 6.29), c.fill()),
      wash: (c, w, h, s) => ((c.fillStyle = `rgba(225,235,245,${0.16 + 0.1 * Math.sin(s.t * 0.7)})`), c.fillRect(0, 0, w, h)),
    },
    leaves: {
      n: 46,
      make: (w, h, fresh) => ({ x: rnd(-w * 0.1, w), y: fresh ? rnd(-h, h) : rnd(-60, -20), s: rnd(9, 18), v: rnd(45, 95), ph: rnd(0, 6.3), rot: rnd(0, 6.3), spin: rnd(-2.2, 2.2), col: pick(LEAF) }),
      step: (p, dt, w, h, t) => ((p.y += p.v * dt), (p.x += (Math.sin(t * 1.1 + p.ph) * 60 + 25) * dt), (p.rot += p.spin * dt), p.y > h + 30),
      draw: (c, p) => {
        c.save()
        c.translate(p.x, p.y)
        c.rotate(p.rot)
        c.scale(1, 0.55 + 0.45 * Math.abs(Math.sin(p.rot * 1.7)))
        c.fillStyle = p.col
        c.beginPath()
        c.moveTo(0, -p.s)
        c.quadraticCurveTo(p.s * 0.8, -p.s * 0.2, 0, p.s)
        c.quadraticCurveTo(-p.s * 0.8, -p.s * 0.2, 0, -p.s)
        c.fill()
        c.strokeStyle = 'rgba(60,30,10,.45)'
        c.lineWidth = 1
        c.beginPath()
        c.moveTo(0, -p.s)
        c.lineTo(0, p.s * 1.15)
        c.stroke()
        c.restore()
      },
    },
    blossoms: {
      n: 80,
      make: (w, h, fresh) => ({ x: rnd(-w * 0.2, w), y: fresh ? rnd(-h, h) : rnd(-40, -10), s: rnd(4, 8), v: rnd(35, 70), ph: rnd(0, 6.3), rot: rnd(0, 6.3), spin: rnd(-3, 3), col: pick(PETAL) }),
      step: (p, dt, w, h, t) => ((p.y += p.v * dt), (p.x += (Math.sin(t * 1.4 + p.ph) * 45 + 30) * dt), (p.rot += p.spin * dt), p.y > h + 20),
      draw: (c, p) => {
        c.save()
        c.translate(p.x, p.y)
        c.rotate(p.rot)
        c.fillStyle = p.col
        c.beginPath()
        c.ellipse(0, 0, p.s, p.s * 0.6 * (0.4 + Math.abs(Math.sin(p.rot))), 0, 0, 6.29)
        c.fill()
        c.restore()
      },
    },
    embers: {
      n: 140,
      make: (w, h, fresh) => ({ x: rnd(0, w), y: fresh ? rnd(0, h * 1.2) : h + rnd(5, 40), r: rnd(1, 3.2), v: rnd(40, 120), ph: rnd(0, 6.3), life: rnd(0.6, 1) }),
      step: (p, dt, w, h, t) => ((p.y -= p.v * dt), (p.x += Math.sin(t * 2 + p.ph) * 30 * dt), (p.life -= dt * 0.12), p.y < -10 || p.life <= 0),
      draw: (c, p, t) => {
        const fl = 0.6 + 0.4 * Math.sin(t * 12 + p.ph * 5)
        c.fillStyle = `rgba(255,${Math.round(140 + 80 * fl)},60,${0.85 * p.life * fl})`
        c.shadowColor = 'rgba(255,120,40,.9)'
        c.shadowBlur = 8
        c.beginPath()
        c.arc(p.x, p.y, p.r, 0, 6.29)
        c.fill()
        c.shadowBlur = 0
      },
      wash: (c, w, h) => {
        const g = c.createLinearGradient(0, h, 0, h * 0.4)
        g.addColorStop(0, 'rgba(255,90,20,.22)')
        g.addColorStop(1, 'rgba(255,90,20,0)')
        c.fillStyle = g
        c.fillRect(0, 0, w, h)
      },
    },
    fireflies: {
      n: 60,
      make: (w, h) => ({ x: rnd(0, w), y: rnd(h * 0.2, h), vx: rnd(-20, 20), vy: rnd(-20, 20), ph: rnd(0, 6.3), sp: rnd(0.8, 2) }),
      step: (p, dt, w, h, t) => {
        p.vx += rnd(-30, 30) * dt
        p.vy += rnd(-30, 30) * dt
        p.vx *= 0.98
        p.vy *= 0.98
        p.x = (p.x + p.vx * dt + w) % w
        p.y = Math.max(h * 0.1, Math.min(h, p.y + p.vy * dt))
        return false
      },
      draw: (c, p, t) => {
        const glow = Math.max(0, Math.sin(t * p.sp + p.ph))
        if (glow < 0.05) return
        const g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, 14)
        g.addColorStop(0, `rgba(230,255,140,${0.95 * glow})`)
        g.addColorStop(1, 'rgba(230,255,140,0)')
        c.fillStyle = g
        c.fillRect(p.x - 14, p.y - 14, 28, 28)
      },
      wash: (c, w, h) => ((c.fillStyle = 'rgba(5,15,25,.25)'), c.fillRect(0, 0, w, h)),
    },
    fog: {
      n: 14,
      make: (w, h, fresh) => ({ x: fresh ? rnd(-w * 0.3, w) : -w * 0.5, y: rnd(h * 0.15, h), r: rnd(w * 0.25, w * 0.5), v: rnd(10, 30), a: rnd(0.12, 0.25) }),
      step: (p, dt, w) => ((p.x += p.v * dt), p.x - p.r > w),
      draw: (c, p) => {
        const g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r)
        g.addColorStop(0, `rgba(215,220,225,${p.a})`)
        g.addColorStop(1, 'rgba(215,220,225,0)')
        c.fillStyle = g
        c.fillRect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2)
      },
      wash: (c, w, h) => ((c.fillStyle = 'rgba(200,205,210,.12)'), c.fillRect(0, 0, w, h)),
    },
    sandstorm: {
      n: 520,
      make: (w, h, fresh) => ({ x: fresh ? rnd(-w, w) : rnd(-w * 0.5, -10), y: rnd(0, h), l: rnd(8, 30), v: rnd(500, 950), a: rnd(0.2, 0.55) }),
      step: (p, dt, w, h, t) => ((p.x += p.v * dt), (p.y += Math.sin(t * 2 + p.l) * 40 * dt), p.x > w + 40),
      draw: (c, p) => {
        c.strokeStyle = `rgba(214,180,120,${p.a})`
        c.lineWidth = 1.3
        c.beginPath()
        c.moveTo(p.x, p.y)
        c.lineTo(p.x - p.l, p.y - p.l * 0.06)
        c.stroke()
      },
      wash: (c, w, h, s) => ((c.fillStyle = `rgba(190,140,70,${0.22 + 0.08 * Math.sin(s.t * 0.9)})`), c.fillRect(0, 0, w, h)),
    },
    ash: {
      n: 200,
      make: (w, h, fresh) => ({ x: rnd(0, w), y: fresh ? rnd(-h, h) : rnd(-30, -5), r: rnd(1, 3), v: rnd(20, 50), ph: rnd(0, 6.3), g: Math.round(rnd(90, 170)) }),
      step: (p, dt, w, h, t) => ((p.y += p.v * dt), (p.x += Math.sin(t * 0.6 + p.ph) * 25 * dt), p.y > h + 10),
      draw: (c, p) => ((c.fillStyle = `rgba(${p.g},${p.g},${p.g},.8)`), c.fillRect(p.x, p.y, p.r * 1.6, p.r)),
      wash: (c, w, h) => ((c.fillStyle = 'rgba(70,50,40,.25)'), c.fillRect(0, 0, w, h)),
    },
    sparkles: {
      n: 120,
      make: (w, h, fresh) => ({ x: rnd(0, w), y: fresh ? rnd(0, h) : h + 10, v: rnd(15, 45), s: rnd(2, 6), ph: rnd(0, 6.3), hue: pick([45, 190, 280, 320]) }),
      step: (p, dt, w, h, t) => ((p.y -= p.v * dt), (p.x += Math.sin(t + p.ph) * 12 * dt), p.y < -10),
      draw: (c, p, t) => {
        const k = 0.5 + 0.5 * Math.sin(t * 4 + p.ph * 3)
        const s = p.s * (0.5 + k)
        c.fillStyle = `hsla(${p.hue},90%,80%,${0.35 + 0.65 * k})`
        c.beginPath()
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2
          const r = i % 2 ? s * 0.3 : s
          c.lineTo(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r)
        }
        c.fill()
      },
    },
    bubbles: {
      n: 70,
      make: (w, h, fresh) => ({ x: rnd(0, w), y: fresh ? rnd(0, h) : h + 20, r: rnd(3, 14), v: rnd(30, 90), ph: rnd(0, 6.3) }),
      step: (p, dt, w, h, t) => ((p.y -= p.v * dt), (p.x += Math.sin(t * 2 + p.ph) * 20 * dt), p.y < -20),
      draw: (c, p) => {
        c.strokeStyle = 'rgba(200,240,255,.6)'
        c.lineWidth = 1.2
        c.beginPath()
        c.arc(p.x, p.y, p.r, 0, 6.29)
        c.stroke()
        c.fillStyle = 'rgba(255,255,255,.5)'
        c.beginPath()
        c.arc(p.x - p.r * 0.35, p.y - p.r * 0.35, p.r * 0.22, 0, 6.29)
        c.fill()
      },
      wash: (c, w, h, s) => {
        c.fillStyle = 'rgba(10,70,110,.3)'
        c.fillRect(0, 0, w, h)
        // Caustic light, slowly moving.
        c.globalCompositeOperation = 'lighter'
        for (let i = 0; i < 5; i++) {
          const x = (w * (i + 0.5)) / 5 + Math.sin(s.t * 0.4 + i) * 60
          const g = c.createLinearGradient(x - 40, 0, x + 40, h)
          g.addColorStop(0, 'rgba(120,200,230,.08)')
          g.addColorStop(1, 'rgba(120,200,230,0)')
          c.fillStyle = g
          c.beginPath()
          c.moveTo(x - 30, 0)
          c.lineTo(x + 30, 0)
          c.lineTo(x + 160, h)
          c.lineTo(x - 60, h)
          c.fill()
        }
        c.globalCompositeOperation = 'source-over'
      },
    },
    meteors: {
      n: 8,
      make: (w, h) => ({ x: rnd(w * 0.2, w * 1.3), y: rnd(-h * 0.4, h * 0.3), v: rnd(500, 900), l: rnd(120, 260), wait: rnd(0, 4) }),
      step: (p, dt, w, h) => {
        if (p.wait > 0) return ((p.wait -= dt), false)
        p.x -= p.v * dt
        p.y += p.v * 0.45 * dt
        return p.x < -p.l || p.y > h + p.l
      },
      draw: (c, p) => {
        if (p.wait > 0) return
        const g = c.createLinearGradient(p.x, p.y, p.x + p.l, p.y - p.l * 0.45)
        g.addColorStop(0, 'rgba(255,240,200,.95)')
        g.addColorStop(1, 'rgba(255,160,80,0)')
        c.strokeStyle = g
        c.lineWidth = 2.5
        c.beginPath()
        c.moveTo(p.x, p.y)
        c.lineTo(p.x + p.l, p.y - p.l * 0.45)
        c.stroke()
        c.fillStyle = '#fff6dd'
        c.beginPath()
        c.arc(p.x, p.y, 2.6, 0, 6.29)
        c.fill()
      },
      wash: (c, w, h) => ((c.fillStyle = 'rgba(8,10,30,.3)'), c.fillRect(0, 0, w, h)),
    },
  }

  /** Weather on a canvas that covers what it's over. set(type, intensity 0–1); destroy(). */
  function create(canvas) {
    const ctx = canvas.getContext('2d')
    const s = { type: 'none', intensity: 0.6, t: 0, dt: 0, flash: null }
    let parts = []
    let raf = 0
    let last = 0
    let w = 0
    let h = 0
    const size = () => {
      const r = canvas.getBoundingClientRect()
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      w = r.width
      h = r.height
      canvas.width = Math.max(1, Math.round(w * dpr))
      canvas.height = Math.max(1, Math.round(h * dpr))
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    const target = () => {
      const k = KINDS[s.type]
      return k ? Math.round(k.n * (0.15 + 0.85 * s.intensity) * Math.min(1.6, Math.max(0.5, (w * h) / (1600 * 900)))) : 0
    }
    const frame = (now) => {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016)
      last = now
      s.t += dt
      s.dt = dt
      ctx.clearRect(0, 0, w, h)
      const k = KINDS[s.type]
      if (!k) return
      if (k.wash) k.wash(ctx, w, h, s)
      const want = target()
      while (parts.length < want) parts.push(k.make(w, h, false))
      if (parts.length > want) parts.length = want
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i]
        if (k.step(p, dt, w, h, s.t)) parts[i] = k.make(w, h, false)
        else k.draw(ctx, p, s.t)
      }
    }
    const onResize = () => size()
    window.addEventListener('resize', onResize)
    size()
    return {
      set(type, intensity) {
        const changed = type !== s.type
        s.type = KINDS[type] ? type : 'none'
        if (typeof intensity === 'number') s.intensity = Math.max(0, Math.min(1, intensity))
        if (changed) {
          size()
          const k = KINDS[s.type]
          // Start full: the weather is already there, not arriving.
          parts = k ? Array.from({ length: target() }, () => k.make(w, h, true)) : []
          s.flash = null
        }
        if (s.type !== 'none' && !raf) raf = requestAnimationFrame(frame)
        if (s.type === 'none') {
          cancelAnimationFrame(raf)
          raf = 0
          ctx.clearRect(0, 0, w, h)
        }
      },
      resize: size,
      destroy() {
        cancelAnimationFrame(raf)
        window.removeEventListener('resize', onResize)
      },
    }
  }

  window.BWEffects = { EFFECTS, create }
})()
