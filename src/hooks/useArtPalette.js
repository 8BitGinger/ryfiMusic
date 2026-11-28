import { useEffect, useState } from 'react'
import { albumPalettes } from '../data/library.js'

// Extracts a vivid [primary, secondary, deep] palette from a track's cover art.
// Falls back to the album's hand-picked palette when the art can't be read.

const DEFAULT = ['#0fccfc', '#7c3aed', '#080a0f']
const cache = new Map()

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  const l = (max + min) / 2
  let h = 0, s = 0
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0)
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h /= 6
  }
  return [h, s, l]
}

function hslToHex(h, s, l) {
  const f = (n) => {
    const k = (n + h * 12) % 12
    const a = s * Math.min(l, 1 - l)
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return Math.round(c * 255).toString(16).padStart(2, '0')
  }
  return `#${f(0)}${f(8)}${f(4)}`
}

export function hexToRgb(hex) {
  const h = hex.replace('#', '')
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

const hueDist = (a, b) => { const d = Math.abs(a - b) % 1; return Math.min(d, 1 - d) }

// Lift colors into a bright, saturated range so they glow on a dark backdrop
// and keep dark icons readable on top of them.
function vivid({ h, s }, l) {
  return hslToHex(h, clamp(s * 1.1, 0.55, 0.95), l)
}

function normalize(palette) {
  const [p, q] = palette.map((c) => {
    const [h, s] = rgbToHsl(...hexToRgb(c))
    return { h, s }
  })
  return [vivid(p, 0.64), vivid(q, 0.6), hslToHex(p.h, clamp(p.s * 0.6, 0.2, 0.6), 0.09)]
}

function extract(img) {
  const S = 40
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = S
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(img, 0, 0, S, S)
  const { data } = ctx.getImageData(0, 0, S, S)

  const BINS = 24
  const bins = Array.from({ length: BINS }, () => ({ w: 0, x: 0, y: 0, s: 0 }))
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue
    const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2])
    if (l < 0.1 || l > 0.94 || s < 0.2) continue
    const w = s * s * (1 - Math.abs(l - 0.5) * 1.4)
    if (w <= 0) continue
    const b = bins[Math.floor(h * BINS) % BINS]
    b.w += w
    b.x += Math.cos(h * Math.PI * 2) * w
    b.y += Math.sin(h * Math.PI * 2) * w
    b.s += s * w
  }

  const ranked = bins
    .filter((b) => b.w > 0)
    .map((b) => ({ w: b.w, h: (Math.atan2(b.y, b.x) / (Math.PI * 2) + 1) % 1, s: b.s / b.w }))
    .sort((a, b) => b.w - a.w)

  if (!ranked.length || ranked[0].w < 0.5) return null // essentially colorless art
  const p = ranked[0]
  const q = ranked.find((b) => hueDist(b.h, p.h) > 0.09 && b.w > p.w * 0.12)
    || { h: (p.h + 0.11) % 1, s: p.s }

  return [vivid(p, 0.64), vivid(q, 0.6), hslToHex(p.h, clamp(p.s * 0.6, 0.2, 0.6), 0.09)]
}

export function useArtPalette(track) {
  const fallback = normalize(albumPalettes[track?.album] || DEFAULT)
  const key = track?.art || `album:${track?.album}`
  const [palette, setPalette] = useState(() => cache.get(key) || fallback)

  useEffect(() => {
    const src = track?.art
    if (cache.has(key)) { setPalette(cache.get(key)); return }
    if (!src) { setPalette(fallback); return }

    let cancelled = false
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => {
      let p = null
      try { p = extract(img) } catch { /* cross-origin art can't be read */ }
      p = p || fallback
      cache.set(key, p)
      if (!cancelled) setPalette(p)
    }
    img.onerror = () => { if (!cancelled) setPalette(fallback) }
    img.src = src
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return palette
}
