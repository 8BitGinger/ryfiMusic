import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useDragControls } from 'framer-motion'
import {
  Play, Pause, SkipBack, SkipForward,
  Shuffle, Repeat, Repeat1,
  Volume1, Volume2, VolumeX, ChevronDown, Mic2,
} from 'lucide-react'
import { usePlayerStore } from '../store/playerStore.js'
import { AlbumArt } from './AlbumArt.jsx'
import { AuraCanvas } from './player/AuraCanvas.jsx'
import { WaveScrubber } from './player/WaveScrubber.jsx'
import { useArtPalette, hexToRgb } from '../hooks/useArtPalette.js'
import './player/fullscreen.css'

const EASE = [0.22, 1, 0.36, 1]

// Parse lyrics (LRC or plain) into lines
function parseLyrics(raw) {
  if (!raw) return []
  const lines = raw.trim().split('\n')
  const timed = []
  const plain = []
  const re = /^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)/
  for (const line of lines) {
    const m = line.trim().match(re)
    if (m) timed.push({ time: parseInt(m[1]) * 60 + parseFloat(m[2]), text: m[3] })
    else if (line.trim()) plain.push({ time: null, text: line.trim() })
  }
  if (timed.length > 0) return timed.sort((a, b) => a.time - b.time)
  return plain
}

function activeLineIndex(lines, seek, progress) {
  if (!lines.length) return -1
  if (lines[0].time === null) {
    // Plain lyrics: spread the sung lines (not [Section] labels) across the track
    const sung = lines.map((l, i) => (/^\[.*\]$/.test(l.text) ? -1 : i)).filter((i) => i >= 0)
    if (!sung.length) return -1
    return sung[Math.min(sung.length - 1, Math.floor(progress * sung.length))]
  }
  let idx = 0
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].time <= seek) idx = i
    else break
  }
  return idx
}

function VolumeControl({ volume, isMuted, setVolume, toggleMute }) {
  const ref = useRef(null)
  const [dragging, setDragging] = useState(false)
  const v = isMuted ? 0 : volume
  const Icon = v === 0 ? VolumeX : v < 0.5 ? Volume1 : Volume2
  const at = (x) => {
    const r = ref.current.getBoundingClientRect()
    return Math.max(0, Math.min(1, (x - r.left) / r.width))
  }
  return (
    <div className="fsp-vol">
      <button className="fsp-btn sm" onClick={toggleMute} title={isMuted ? 'Unmute' : 'Mute'}>
        <Icon size={18} />
      </button>
      <div
        ref={ref}
        className={`fsp-vol-track${dragging ? ' dragging' : ''}`}
        style={{ '--v': `${v * 100}%` }}
        role="slider"
        aria-label="Volume"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(v * 100)}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDragging(true); setVolume(at(e.clientX)) }}
        onPointerMove={(e) => { if (dragging) setVolume(at(e.clientX)) }}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
      >
        <div className="fsp-vol-rail">
          <div className="fsp-vol-fill" />
          <div className="fsp-vol-knob" />
        </div>
      </div>
    </div>
  )
}

export function FullScreenPlayer() {
  const {
    currentTrack, currentPlaylist, queue, queueIndex,
    isPlaying, progress, duration,
    volume, isMuted, shuffle, repeat, isLoading,
    togglePlay, skipNext, skipPrev, seekTo,
    setVolume, toggleMute, toggleShuffle, cycleRepeat,
    setPlayerExpanded,
  } = usePlayerStore()

  const dragControls = useDragControls()
  const rootRef = useRef(null)
  const artRef = useRef(null)
  const lyricsRef = useRef(null)
  const [showLyrics, setShowLyrics] = useState(false)

  const palette = useArtPalette(currentTrack)
  const reduceMotion = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches, [])

  const total = duration || currentTrack?.duration || 0
  const lines = useMemo(() => parseLyrics(currentTrack?.lyrics), [currentTrack?.lyrics])
  const activeIdx = activeLineIndex(lines, progress * total, progress)

  const nextTrack = !shuffle && queue.length > 1
    ? (queue[queueIndex + 1] || (repeat === 'all' ? queue[0] : null))
    : null

  const RepeatIcon = repeat === 'one' ? Repeat1 : Repeat

  // Esc closes the player
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') setPlayerExpanded(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setPlayerExpanded])

  // Keep the active lyric centred
  useEffect(() => {
    const box = lyricsRef.current
    if (!box) return
    const el = box.querySelector('[data-active="true"]')
    if (!el) return
    box.scrollTo({ top: el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2, behavior: 'smooth' })
  }, [activeIdx, showLyrics])

  // 3D tilt + glare follow the pointer
  const onTiltMove = (e) => {
    if (reduceMotion || e.pointerType === 'touch') return
    const el = e.currentTarget
    const r = el.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width
    const y = (e.clientY - r.top) / r.height
    el.style.setProperty('--ry', `${(x - 0.5) * 14}deg`)
    el.style.setProperty('--rx', `${(0.5 - y) * 14}deg`)
    el.style.setProperty('--gx', `${x * 100}%`)
    el.style.setProperty('--gy', `${y * 100}%`)
  }
  const onTiltLeave = (e) => {
    const el = e.currentTarget
    el.style.setProperty('--ry', '0deg')
    el.style.setProperty('--rx', '0deg')
    el.style.setProperty('--gx', '30%')
    el.style.setProperty('--gy', '18%')
  }

  const cssVars = {
    '--c0': palette[0],
    '--c1': palette[1],
    '--c2': palette[2],
    '--c0-rgb': hexToRgb(palette[0]).join(', '),
    '--c1-rgb': hexToRgb(palette[1]).join(', '),
  }

  const trackKey = currentTrack?.id ?? 'none'

  return (
    <motion.div
      ref={rootRef}
      className="fsp-root"
      data-lyrics={showLyrics && lines.length > 0 ? 'true' : 'false'}
      style={cssVars}
      initial={{ y: '100%' }}
      animate={{ y: 0 }}
      exit={{ y: '100%' }}
      transition={{ type: 'spring', damping: 32, stiffness: 300 }}
      drag="y"
      dragControls={dragControls}
      dragListener={false}
      dragConstraints={{ top: 0 }}
      dragElastic={0.25}
      onDragEnd={(_, info) => {
        if (info.offset.y > 80 || info.velocity.y > 500) setPlayerExpanded(false)
      }}
    >
      {/* ── Backdrop ─────────────────────────────────────────────────────── */}
      <div className="fsp-bg" aria-hidden="true">
        <AnimatePresence initial={false}>
          <motion.div
            key={currentTrack?.art || `album-${currentTrack?.album}`}
            className="fsp-bg-art"
            style={{
              backgroundImage: currentTrack?.art
                ? `url("${currentTrack.art}")`
                : `linear-gradient(135deg, ${palette[0]}, ${palette[2]})`,
            }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.4, ease: 'easeInOut' }}
          />
        </AnimatePresence>
        <div className="fsp-aurora">
          <span className="a1" /><span className="a2" /><span className="a3" />
        </div>
      </div>
      <AuraCanvas
        artRef={artRef}
        rootRef={rootRef}
        isPlaying={isPlaying && !isLoading}
        bpm={currentTrack?.bpm}
        palette={palette}
      />
      <div className="fsp-vignette" aria-hidden="true" />
      <div className="fsp-grain" aria-hidden="true" />

      {/* ── Content ──────────────────────────────────────────────────────── */}
      <div className="fsp-content">
        <div className="fsp-handle" onPointerDown={(e) => dragControls.start(e)}>
          <span />
        </div>

        <header className="fsp-top">
          <button className="fsp-btn" onClick={() => setPlayerExpanded(false)} title="Close (Esc)">
            <ChevronDown size={24} />
          </button>
          <div className="fsp-eyebrow">
            <small>{currentPlaylist ? 'Playing from' : 'Now Playing'}</small>
            {currentPlaylist && <strong>{currentPlaylist.name}</strong>}
          </div>
          <button
            className="fsp-btn"
            data-active={showLyrics ? 'true' : 'false'}
            onClick={() => setShowLyrics((v) => !v)}
            title="Lyrics"
          >
            <Mic2 size={19} />
          </button>
        </header>

        <main className="fsp-main">
          {/* Cover */}
          <div
            ref={artRef}
            className="fsp-art-stage"
            onPointerMove={onTiltMove}
            onPointerLeave={onTiltLeave}
          >
            <div className="fsp-art-reflect" />
            <AnimatePresence initial={false}>
              <motion.div
                key={trackKey}
                className="fsp-art"
                initial={{ opacity: 0, scale: 0.86, filter: 'blur(18px)' }}
                animate={{ opacity: 1, scale: isPlaying ? 1 : 0.93, filter: 'blur(0px)' }}
                exit={{ opacity: 0, scale: 1.06, filter: 'blur(14px)' }}
                transition={{ duration: 0.7, ease: EASE }}
              >
                <div className="fsp-art-beat">
                  <div className="fsp-art-tilt">
                    <AlbumArt
                      eager
                      track={currentTrack}
                      size={460}
                      style={{ width: '100%', height: '100%', display: 'block' }}
                    />
                    <div className="fsp-art-glare" />
                  </div>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Info + controls */}
          <section className="fsp-panel">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={trackKey}
                className="fsp-meta"
                initial={{ opacity: 0, y: 14, filter: 'blur(8px)' }}
                animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                exit={{ opacity: 0, y: -10, filter: 'blur(6px)' }}
                transition={{ duration: 0.45, ease: EASE }}
              >
                <h2 className="fsp-title">{currentTrack?.title}</h2>
                <p className="fsp-artist">
                  {currentTrack?.artist && <span>{currentTrack.artist}</span>}
                  {currentTrack?.artist && currentTrack?.album && <span className="dot">•</span>}
                  {currentTrack?.album && <span className="album">{currentTrack.album}</span>}
                </p>
                {(currentTrack?.genre || currentTrack?.bpm) && (
                  <div className="fsp-chips">
                    {currentTrack?.genre?.split(',').map((g) => <span key={g}>{g.trim()}</span>)}
                    {currentTrack?.bpm && <span>{currentTrack.bpm} BPM</span>}
                  </div>
                )}
              </motion.div>
            </AnimatePresence>

            <AnimatePresence initial={false}>
              {showLyrics && (
                <motion.div
                  key="lyrics"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.35, ease: EASE }}
                  style={{ overflow: 'hidden' }}
                >
                  <div ref={lyricsRef} className="fsp-lyrics">
                    {lines.length === 0 ? (
                      <p className="fsp-lyrics-empty">No lyrics for this one. Just vibe.</p>
                    ) : (
                      lines.map((line, i) => {
                        const isLabel = /^\[.*\]$/.test(line.text)
                        return (
                          <p
                            key={i}
                            data-active={i === activeIdx ? 'true' : 'false'}
                            className={`fsp-lyric${isLabel ? ' label' : ''}${i === activeIdx ? ' active' : ''}`}
                          >
                            {isLabel ? line.text.slice(1, -1) : line.text}
                          </p>
                        )
                      })
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <WaveScrubber
              progress={progress}
              duration={total}
              onSeek={seekTo}
              seed={currentTrack?.id}
            />

            <div className="fsp-transport">
              <button
                className="fsp-btn"
                data-active={shuffle ? 'true' : 'false'}
                onClick={toggleShuffle}
                title="Shuffle"
              >
                <Shuffle size={19} />
              </button>
              <button className="fsp-btn lg" onClick={skipPrev} title="Previous">
                <SkipBack size={26} fill="currentColor" />
              </button>
              <button
                className="fsp-play"
                data-playing={isPlaying ? 'true' : 'false'}
                onClick={togglePlay}
                disabled={isLoading}
                title={isPlaying ? 'Pause' : 'Play'}
              >
                {isLoading ? (
                  <span className="fsp-spinner" />
                ) : isPlaying ? (
                  <Pause size={30} fill="currentColor" strokeWidth={0} />
                ) : (
                  <Play size={30} fill="currentColor" strokeWidth={0} style={{ marginLeft: 4 }} />
                )}
              </button>
              <button className="fsp-btn lg" onClick={skipNext} title="Next">
                <SkipForward size={26} fill="currentColor" />
              </button>
              <button
                className="fsp-btn"
                data-active={repeat !== 'none' ? 'true' : 'false'}
                onClick={cycleRepeat}
                title={repeat === 'one' ? 'Repeat one' : repeat === 'all' ? 'Repeat all' : 'Repeat off'}
              >
                <RepeatIcon size={19} />
              </button>
            </div>

            <VolumeControl volume={volume} isMuted={isMuted} setVolume={setVolume} toggleMute={toggleMute} />

            <AnimatePresence initial={false}>
              {nextTrack && !showLyrics && (
                <motion.button
                  key={nextTrack.id}
                  className="fsp-next"
                  onClick={skipNext}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.4, ease: EASE }}
                >
                  <span className="fsp-next-art">
                    <AlbumArt eager track={nextTrack} size={44} style={{ width: '100%', height: '100%' }} />
                  </span>
                  <span className="fsp-next-text">
                    <small>Up next</small>
                    <strong>{nextTrack.title}</strong>
                    {nextTrack.artist && <em>{nextTrack.artist}</em>}
                  </span>
                  <SkipForward size={16} className="fsp-next-icon" />
                </motion.button>
              )}
            </AnimatePresence>
          </section>
        </main>
      </div>
    </motion.div>
  )
}
