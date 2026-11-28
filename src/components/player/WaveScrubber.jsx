import React, { useMemo, useRef, useState } from 'react'

// Waveform-style seek bar. Bar heights are a stylised shape seeded by the
// track id (stable per song), not decoded audio.

const BARS = 84

function hashStr(s) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function makeShape(seed) {
  const rand = mulberry32(hashStr(seed || 'ryfi'))
  let v = Array.from({ length: BARS }, () => rand())
  for (let pass = 0; pass < 2; pass++) {
    v = v.map((x, i) => (x * 2 + (v[i - 1] ?? x) + (v[i + 1] ?? x)) / 4)
  }
  const sections = 2 + rand() * 2
  return v.map((x, i) => {
    const p = i / (BARS - 1)
    const arc = Math.pow(Math.sin(Math.PI * p), 0.5)
    const swell = 0.75 + 0.25 * Math.sin(p * Math.PI * 2 * sections + rand() * 0.6)
    return Math.round((0.14 + 0.86 * Math.min(1, (0.55 * x + 0.45 * arc) * swell * 1.15)) * 100)
  })
}

function fmt(secs) {
  if (!secs || isNaN(secs) || secs < 0) return '0:00'
  const m = Math.floor(secs / 60)
  const s = Math.floor(secs % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

export function WaveScrubber({ progress, duration, onSeek, seed }) {
  const ref = useRef(null)
  const [hover, setHover] = useState(null)
  const [drag, setDrag] = useState(null)
  const shape = useMemo(() => makeShape(seed), [seed])

  const ratioAt = (clientX) => {
    const r = ref.current.getBoundingClientRect()
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width))
  }

  const shown = drag ?? progress
  const bars = (cls) => (
    <div className={`fsp-bars ${cls}`} style={{ '--n': BARS }}>
      {shape.map((hgt, i) => <i key={i} style={{ height: `${hgt}%` }} />)}
    </div>
  )

  return (
    <div className="fsp-scrub-wrap">
      <div
        ref={ref}
        className="fsp-scrub"
        role="slider"
        aria-label="Seek"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration || 0)}
        aria-valuenow={Math.round(shown * (duration || 0))}
        aria-valuetext={`${fmt(shown * duration)} of ${fmt(duration)}`}
        tabIndex={0}
        style={{ '--p': `${shown * 100}%`, '--hp': `${(hover ?? 0) * 100}%` }}
        onKeyDown={(e) => {
          if (!duration) return
          const step = 5 / duration
          if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); onSeek(Math.min(1, progress + step)) }
          if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); onSeek(Math.max(0, progress - step)) }
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          setDrag(ratioAt(e.clientX))
        }}
        onPointerMove={(e) => {
          const r = ratioAt(e.clientX)
          if (e.pointerType !== 'touch') setHover(r)
          if (drag !== null) setDrag(r)
        }}
        onPointerUp={(e) => {
          if (drag !== null) onSeek(ratioAt(e.clientX))
          setDrag(null)
        }}
        onPointerCancel={() => setDrag(null)}
        onPointerLeave={() => setHover(null)}
      >
        {bars('base')}
        {hover !== null && drag === null && hover > shown && bars('ghost')}
        {bars('played')}
        <span className="fsp-playhead" />
        {(hover !== null || drag !== null) && (
          <span className="fsp-scrub-tip" style={{ left: `${(drag ?? hover) * 100}%` }}>
            {fmt((drag ?? hover) * duration)}
          </span>
        )}
      </div>
      <div className="fsp-times">
        <span>{fmt(shown * duration)}</span>
        <span>-{fmt(duration - shown * duration)}</span>
      </div>
    </div>
  )
}
