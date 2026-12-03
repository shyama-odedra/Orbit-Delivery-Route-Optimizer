import { geoEquirectangular, geoPath } from 'd3-geo'
import { motion } from 'framer-motion'
import { useEffect, useRef } from 'react'
import { feature } from 'topojson-client'
import landTopology from 'world-atlas/land-110m.json'
import { LogoMark } from '../layout/logo'

// ---------------------------------------------------------------------------
// Opening animation: a dotted globe turns, four hub cities appear, a route
// travels between them, the wordmark settles in.
//
// Drawn on a 2D canvas with our own orthographic projection (about 20 lines of
// trigonometry), so there is no 3D engine to load. Land comes from the
// world-atlas dataset: it is rasterised once into a small bitmap, and every
// bitmap pixel that is land becomes one dot on the sphere.
// ---------------------------------------------------------------------------

const DURATION = 2.2 // seconds until the app takes over (the person can skip at any time)
const RAD = Math.PI / 180
const TILT = 20 * RAD // how far the north pole leans toward the viewer

const INK = '41,38,61'
const COBALT = '109,84,201'
const POWDER = '165,216,243'
const LAVENDER = '#C4B5FD'
const ROSE = '#F5B8D2'
const PEACH = '#FFD0AE'

interface Dot {
  sinLat: number
  cosLat: number
  lon: number
}

function buildLandDots(): Dot[] {
  const W = 360
  const H = 180
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const projection = geoEquirectangular()
    .scale(W / (2 * Math.PI))
    .translate([W / 2, H / 2])
  const topology = landTopology as any
  const land = feature(topology, topology.objects.land)
  ctx.beginPath()
  geoPath(projection, ctx)(land as any)
  ctx.fillStyle = '#000'
  ctx.fill()
  const pixels = ctx.getImageData(0, 0, W, H).data

  const dots: Dot[] = []
  const STEP = 2.3 // degrees between dots
  for (let lat = -80; lat <= 84; lat += STEP) {
    const lonStep = STEP / Math.max(0.25, Math.cos(lat * RAD)) // keep dot spacing even toward the poles
    for (let lon = -180; lon < 180; lon += lonStep) {
      const x = Math.min(W - 1, Math.floor(((lon + 180) / 360) * W))
      const y = Math.min(H - 1, Math.floor(((90 - lat) / 180) * H))
      if (pixels[(y * W + x) * 4 + 3] > 128) {
        dots.push({ sinLat: Math.sin(lat * RAD), cosLat: Math.cos(lat * RAD), lon: lon * RAD })
      }
    }
  }
  return dots
}

type Vec = [number, number, number]

const toVec = (lat: number, lon: number): Vec => [
  Math.cos(lat * RAD) * Math.cos(lon * RAD),
  Math.cos(lat * RAD) * Math.sin(lon * RAD),
  Math.sin(lat * RAD),
]

/** Point at fraction u along the great circle from a to b. */
function slerp(a: Vec, b: Vec, u: number): Vec {
  const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))
  const omega = Math.acos(dot)
  if (omega < 1e-6) return a
  const s = Math.sin(omega)
  const k1 = Math.sin((1 - u) * omega) / s
  const k2 = Math.sin(u * omega) / s
  return [a[0] * k1 + b[0] * k2, a[1] * k1 + b[1] * k2, a[2] * k1 + b[2] * k2]
}

const angleBetween = (a: Vec, b: Vec) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])))

const HUBS = [
  { name: 'Rotterdam', lat: 51.9, lon: 4.5, at: 0.4 },
  { name: 'Dubai', lat: 25.2, lon: 55.3, at: 0.6 },
  { name: 'Vadodara', lat: 22.3, lon: 73.2, at: 0.8 },
  { name: 'Singapore', lat: 1.35, lon: 103.8, at: 1.0 },
]
const HUB_VECS = HUBS.map((h) => toVec(h.lat, h.lon))
const LEG_ANGLES = HUB_VECS.slice(1).map((v, i) => angleBetween(HUB_VECS[i], v))
const TOTAL_ANGLE = LEG_ANGLES.reduce((s, a) => s + a, 0)

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3)
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2)
const clamp01 = (t: number) => Math.max(0, Math.min(1, t))

export function GlobeIntro({ onDone }: { onDone: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const doneRef = useRef(false)

  const finish = () => {
    if (doneRef.current) return
    doneRef.current = true
    onDone()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') finish()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current!
    const ctx = canvas.getContext('2d')!
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const size = Math.min(380, Math.floor(Math.min(window.innerWidth * 0.78, window.innerHeight * 0.52)))
    canvas.width = size * dpr
    canvas.height = size * dpr
    canvas.style.width = `${size}px`
    canvas.style.height = `${size}px`
    ctx.scale(dpr, dpr)

    const dots = buildLandDots()
    const cx = size / 2
    const cy = size / 2
    const R = size * 0.36
    const sinT = Math.sin(TILT)
    const cosT = Math.cos(TILT)

    let lon0 = 0
    /** Orthographic projection of a unit vector: returns screen x, y and depth z (z > 0 faces us). */
    const project = (v: Vec, lift = 1) => {
      const lat = Math.asin(v[2])
      const lon = Math.atan2(v[1], v[0])
      const l = lon - lon0
      const cl = Math.cos(lat)
      const x = cl * Math.sin(l)
      const y = cosT * Math.sin(lat) - sinT * cl * Math.cos(l)
      const z = sinT * Math.sin(lat) + cosT * cl * Math.cos(l)
      return { x: cx + R * lift * x, y: cy - R * lift * y, z }
    }

    let raf = 0
    const start = performance.now()

    const frame = (now: number) => {
      const t = (now - start) / 1000
      if (t >= DURATION) {
        finish()
        return
      }
      ctx.clearRect(0, 0, size, size)

      const appear = easeOutCubic(clamp01(t / 0.45))
      lon0 = (14 + 66 * easeOutCubic(clamp01(t / DURATION))) * RAD
      ctx.globalAlpha = appear

      // Orbit ring: back half first (hidden by the globe), front half after.
      const ringTilt = -24 * RAD
      const ringRx = R * 1.34
      const ringRy = R * 0.3
      const drawRing = (from: number, to: number, alpha: number, tilt = ringTilt, rx = ringRx, ry = ringRy, rgb = COBALT) => {
        ctx.save()
        ctx.translate(cx, cy)
        ctx.rotate(tilt)
        ctx.beginPath()
        ctx.ellipse(0, 0, rx, ry, 0, from, to)
        ctx.strokeStyle = `rgba(${rgb},${alpha})`
        ctx.lineWidth = 1.2
        ctx.stroke()
        ctx.restore()
      }
      // A second, fainter orbital path in powder blue.
      const ring2 = [18 * RAD, R * 1.2, R * 0.46] as const
      drawRing(Math.PI, Math.PI * 2, 0.5, ring2[0], ring2[1], ring2[2], POWDER)
      drawRing(Math.PI, Math.PI * 2, 0.28)

      // Globe disc
      ctx.beginPath()
      ctx.arc(cx, cy, R, 0, Math.PI * 2)
      ctx.fillStyle = '#FFFFFF'
      ctx.fill()
      ctx.strokeStyle = `rgba(${INK},0.16)`
      ctx.lineWidth = 1
      ctx.stroke()

      // Land dots
      ctx.fillStyle = `rgb(${INK})`
      for (const d of dots) {
        const l = d.lon - lon0
        const x = d.cosLat * Math.sin(l)
        const z = sinT * d.sinLat + cosT * d.cosLat * Math.cos(l)
        if (z <= 0.02) continue
        const y = cosT * d.sinLat - sinT * d.cosLat * Math.cos(l)
        ctx.globalAlpha = appear * (0.16 + 0.5 * z)
        ctx.fillRect(cx + R * x - 0.9, cy - R * y - 0.9, 1.8, 1.8)
      }
      ctx.globalAlpha = appear

      // Route: progress runs from 0 to 1 across the three legs.
      const progress = easeInOut(clamp01((t - 0.35) / 1.2))
      let travelled = progress * TOTAL_ANGLE
      let head: { x: number; y: number; z: number } | null = null
      ctx.lineWidth = 2
      ctx.lineCap = 'round'
      for (let leg = 0; leg < LEG_ANGLES.length && travelled > 0; leg++) {
        const portion = Math.min(1, travelled / LEG_ANGLES[leg])
        travelled -= LEG_ANGLES[leg]
        const a = HUB_VECS[leg]
        const b = HUB_VECS[leg + 1]
        const steps = Math.max(2, Math.ceil(portion * 48))
        let drawing = false
        ctx.beginPath()
        for (let i = 0; i <= steps; i++) {
          const u = (i / steps) * portion
          const lift = 1 + 0.12 * Math.sin(Math.PI * (i / steps) * portion) * Math.min(1, LEG_ANGLES[leg] / 0.9)
          const pt = project(slerp(a, b, u), lift)
          const base = project(slerp(a, b, u))
          if (base.z > 0.02) {
            if (!drawing) ctx.moveTo(pt.x, pt.y)
            else ctx.lineTo(pt.x, pt.y)
            drawing = true
            head = pt
          } else drawing = false
        }
        ctx.strokeStyle = `rgba(${COBALT},0.95)`
        ctx.stroke()
      }
      if (head && progress < 1) {
        ctx.beginPath()
        ctx.arc(head.x, head.y, 3.8, 0, Math.PI * 2)
        ctx.fillStyle = ROSE
        ctx.fill()
        ctx.lineWidth = 1.2
        ctx.strokeStyle = `rgb(${INK})`
        ctx.stroke()
      }

      // Hub markers
      HUBS.forEach((h, i) => {
        const p = project(HUB_VECS[i])
        if (p.z <= 0.04 || t < h.at) return
        const k = easeOutCubic(clamp01((t - h.at) / 0.45))
        ctx.beginPath()
        ctx.arc(p.x, p.y, 3.2 + 7 * (1 - k), 0, Math.PI * 2)
        ctx.strokeStyle = `rgba(${COBALT},${0.55 * (1 - k)})`
        ctx.lineWidth = 1.4
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(p.x, p.y, 3.6 * k, 0, Math.PI * 2)
        ctx.fillStyle = i === 2 ? ROSE : LAVENDER
        ctx.fill()
        ctx.lineWidth = 1.4
        ctx.strokeStyle = `rgb(${INK})`
        ctx.stroke()
      })

      // Front half of the ring, plus the orbiting dot
      drawRing(0, Math.PI, 0.7, ring2[0], ring2[1], ring2[2], POWDER)
      drawRing(0, Math.PI, 0.55)
      const theta = t * 3 + 3.2
      const ox = ringRx * Math.cos(theta)
      const oy = ringRy * Math.sin(theta)
      const rx = cx + ox * Math.cos(ringTilt) - oy * Math.sin(ringTilt)
      const ry = cy + ox * Math.sin(ringTilt) + oy * Math.cos(ringTilt)
      const behind = Math.sin(theta) < 0 && Math.hypot(rx - cx, ry - cy) < R
      if (!behind) {
        ctx.beginPath()
        ctx.arc(rx, ry, 3.8, 0, Math.PI * 2)
        ctx.fillStyle = PEACH
        ctx.fill()
        ctx.lineWidth = 1.2
        ctx.strokeStyle = `rgb(${INK})`
        ctx.stroke()
      }

      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <motion.div
      className="fixed inset-0 z-50 flex cursor-pointer flex-col items-center justify-center bg-paper"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.4, ease: 'easeInOut' }}
      onClick={finish}
      role="presentation"
    >
      <span className="sr-only">Orbit is starting. Press Escape to skip the intro.</span>
      <canvas ref={canvasRef} aria-hidden />
      <motion.div
        className="-mt-4 flex flex-col items-center"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.95, duration: 0.5, ease: [0.2, 0.7, 0.2, 1] }}
      >
        <div className="flex items-center gap-3">
          <LogoMark size={30} />
          <span className="text-[30px] font-extrabold tracking-[0.24em] text-ink">ORBIT</span>
        </div>
        <span className="mt-2 text-[13px] text-ink-soft">Delivery route planning and fleet dispatch</span>
      </motion.div>
      <button
        onClick={(e) => {
          e.stopPropagation()
          finish()
        }}
        className="absolute bottom-6 right-6 rounded px-3 py-1.5 text-[12.5px] font-semibold text-ink-mute transition-colors hover:bg-steel-100 hover:text-ink"
      >
        Skip intro (Esc)
      </button>
    </motion.div>
  )
}
