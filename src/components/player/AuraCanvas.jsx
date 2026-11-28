import React, { useEffect, useRef } from 'react'
import { getPlaybackTime } from '../../store/playerStore.js'
import { hexToRgb } from '../../hooks/useArtPalette.js'

// Full-screen canvas behind the player: a living light ring around the cover,
// beat shockwaves, orbiting sparks and drifting particles.
// Motion is locked to the playback clock + track BPM (the audio itself is
// cross-origin, so it can't be analysed directly).

const TAU = Math.PI * 2
const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.max(0, a).toFixed(3)})`
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

export function AuraCanvas({ artRef, rootRef, isPlaying, bpm, palette }) {
  const canvasRef = useRef(null)
  const live = useRef({})
  live.current = { isPlaying, bpm, palette }

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    let w = 0, h = 0
    let particles = []
    const spawn = (anywhere) => ({
      x: Math.random(),
      y: anywhere ? Math.random() : 1.04,
      r: 0.6 + Math.random() * 1.8,
      vy: 0.008 + Math.random() * 0.022,
      sway: Math.random() * TAU,
      swaySpeed: 0.2 + Math.random() * 0.6,
      mix: Math.random(),
      tw: Math.random() * TAU,
    })

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      w = canvas.clientWidth
      h = canvas.clientHeight
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const count = reduce ? 18 : Math.round(Math.min(90, (w * h) / 15000))
      particles = Array.from({ length: count }, () => spawn(true))
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)

    const c0 = hexToRgb(live.current.palette[0])
    const c1 = hexToRgb(live.current.palette[1])
    let energy = 0
    let lastBeat = -1
    let lastBeatVar = -1
    let idleClock = 0
    let waves = []
    let last = performance.now()
    let raf

    const frame = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const T = now / 1000
      const { isPlaying, bpm, palette } = live.current

      // Ease colors toward the current palette so track changes melt over
      const k = Math.min(1, dt * 2.5)
      const t0 = hexToRgb(palette[0]), t1 = hexToRgb(palette[1])
      for (let i = 0; i < 3; i++) { c0[i] += (t0[i] - c0[i]) * k; c1[i] += (t1[i] - c1[i]) * k }
      const cm = mix(c0, c1, 0.5)

      energy += ((isPlaying ? 1 : 0.12) - energy) * Math.min(1, dt * 2.2)

      // Beat clock
      const tempo = (bpm || 96) / 60
      const pos = getPlaybackTime()
      idleClock += dt
      const beatPos = isPlaying && pos != null ? pos * tempo : idleClock * tempo * 0.5
      const beatIdx = Math.floor(beatPos)
      const phase = beatPos - beatIdx
      const down = beatIdx % 4 === 0
      const env = isPlaying ? Math.pow(1 - phase, 2.6) * (down ? 1 : 0.6) * energy : 0

      if (isPlaying && beatIdx !== lastBeat) {
        // Only on consecutive beats, so seeking doesn't spray waves
        if (!reduce && beatIdx === lastBeat + 1 && beatIdx % 2 === 0) waves.push({ age: 0, str: down ? 1 : 0.55 })
        lastBeat = beatIdx
      }
      if (rootRef.current && Math.abs(env - lastBeatVar) > 0.004) {
        rootRef.current.style.setProperty('--beat', env.toFixed(3))
        lastBeatVar = env
      }

      ctx.clearRect(0, 0, w, h)

      // Locate the cover
      const cr = canvas.getBoundingClientRect()
      const ar = artRef.current?.getBoundingClientRect()
      let cx = w / 2, cy = h * 0.4, size = Math.min(w, h) * 0.4
      if (ar && ar.width) {
        cx = ar.left - cr.left + ar.width / 2
        cy = ar.top - cr.top + ar.height / 2
        size = ar.width
      }
      const R = size * 0.56

      ctx.globalCompositeOperation = 'lighter'

      // ── Particles ──────────────────────────────────────────────────────────
      for (const p of particles) {
        p.y -= p.vy * dt * (0.35 + energy * 0.9 + env * 1.5)
        p.sway += p.swaySpeed * dt
        if (p.y < -0.04) Object.assign(p, spawn(false))
        const x = p.x * w + Math.sin(p.sway) * 18
        const y = p.y * h
        const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1
        const push = env * 16 * Math.max(0, 1 - d / (size * 1.6))
        const px = x + (dx / d) * push, py = y + (dy / d) * push
        const c = mix(c0, c1, p.mix)
        const a = (0.16 + 0.5 * energy) * (0.55 + 0.45 * Math.sin(T * 2 + p.tw))
        const rr = p.r * (1 + env * 0.8)
        ctx.fillStyle = rgba(c, a * 0.16)
        ctx.beginPath(); ctx.arc(px, py, rr * 4, 0, TAU); ctx.fill()
        ctx.fillStyle = rgba(c, a)
        ctx.beginPath(); ctx.arc(px, py, rr, 0, TAU); ctx.fill()
      }

      // ── Light ring ─────────────────────────────────────────────────────────
      const amp = size * (0.04 + 0.12 * energy) * (reduce ? 0.5 : 1)
      const breath = (1 - energy) * 0.25 * (0.5 + 0.5 * Math.sin(T * 1.2))
      const N = 160
      const ringPath = (layer, ampMul) => {
        const o = layer * 1.7
        ctx.beginPath()
        for (let i = 0; i <= N; i++) {
          const th = (i / N) * TAU
          let f = 0.5
            + 0.22 * Math.sin(3 * th + T * 0.8 + o)
            + 0.16 * Math.sin(5 * th - T * 1.25 + o * 2)
            + 0.10 * Math.sin(9 * th + T * 2.2 - o)
            + 0.06 * Math.sin(14 * th - T * 3.1 + o * 3)
          f = Math.max(0, f)
          const r = R + amp * ampMul * f * (0.55 + env * 0.9 + breath)
          const x = cx + Math.cos(th) * r, y = cy + Math.sin(th) * r
          if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y)
        }
        ctx.closePath()
      }

      const glow = ctx.createRadialGradient(cx, cy, R * 0.9, cx, cy, R + amp * 1.8)
      glow.addColorStop(0, rgba(c0, 0.34 * (0.4 + energy * 0.6)))
      glow.addColorStop(1, rgba(c1, 0))
      ringPath(0, 1.15)
      ctx.fillStyle = glow
      ctx.fill()

      const layers = [[c0, 0, 1], [c1, 1, 0.85], [cm, 2, 0.7]]
      for (const [c, layer, m] of layers) {
        ringPath(layer, m)
        ctx.strokeStyle = rgba(c, 0.5 + 0.4 * energy)
        ctx.lineWidth = 1.6
        ctx.shadowColor = rgba(c, 0.9)
        ctx.shadowBlur = 14 + env * 22
        ctx.stroke()
      }
      ctx.shadowBlur = 0

      // ── Beat shockwaves ────────────────────────────────────────────────────
      waves = waves.filter((wv) => (wv.age += dt) < 1.8)
      for (const wv of waves) {
        const q = wv.age / 1.8
        const rr = R + (1 - Math.pow(1 - q, 3)) * size * 0.95
        ctx.beginPath()
        ctx.arc(cx, cy, rr, 0, TAU)
        ctx.strokeStyle = rgba(mix(c0, c1, q), wv.str * 0.45 * Math.pow(1 - q, 2))
        ctx.lineWidth = 1 + 2 * (1 - q)
        ctx.stroke()
      }

      // ── Orbiting sparks ────────────────────────────────────────────────────
      for (let j = 0; j < 2; j++) {
        const dir = j ? -1 : 1
        const ang = T * (0.3 + 0.25 * energy) * dir * Math.max(0.8, tempo * 0.6) + j * Math.PI
        const orR = R * 1.34 + Math.sin(T * 0.7 + j) * 6
        const c = j ? c1 : c0
        ctx.beginPath()
        ctx.arc(cx, cy, orR, dir > 0 ? ang - 0.7 : ang, dir > 0 ? ang : ang + 0.7)
        ctx.strokeStyle = rgba(c, 0.12 + 0.2 * energy)
        ctx.lineWidth = 1.4
        ctx.stroke()
        const ox = cx + Math.cos(ang) * orR, oy = cy + Math.sin(ang) * orR
        ctx.fillStyle = rgba(c, 0.18 + 0.25 * energy)
        ctx.beginPath(); ctx.arc(ox, oy, 9 + env * 6, 0, TAU); ctx.fill()
        ctx.fillStyle = rgba([255, 255, 255], 0.6 + 0.4 * energy)
        ctx.beginPath(); ctx.arc(ox, oy, 2, 0, TAU); ctx.fill()
      }

      ctx.globalCompositeOperation = 'source-over'
      raf = requestAnimationFrame(frame)
    }

    raf = requestAnimationFrame(frame)
    return () => { cancelAnimationFrame(raf); ro.disconnect() }
  }, [artRef, rootRef])

  return <canvas ref={canvasRef} className="fsp-canvas" aria-hidden="true" />
}
