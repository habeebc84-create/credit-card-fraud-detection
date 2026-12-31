import { useEffect, useRef } from 'react'

// Original animated background: slow aurora glow + dot grid + mouse light.
// Inspired by modern component galleries; written from scratch, no copied code.
export default function Background() {
  const ref = useRef(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas.getContext('2d')
    let raf, w, h, mouse = { x: -999, y: -999 }
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    const resize = () => {
      w = canvas.width = innerWidth
      h = canvas.height = innerHeight
    }
    resize()
    addEventListener('resize', resize)
    const move = e => { mouse = { x: e.clientX, y: e.clientY } }
    addEventListener('pointermove', move)
    const blobs = [
      { x: .18, y: .12, r: 420, c: '20,184,166', s: .00016, p: 0 },
      { x: .85, y: .25, r: 380, c: '13,148,136', s: .00011, p: 2.1 },
      { x: .65, y: .9, r: 460, c: '8,80,90', s: .00013, p: 4.2 },
    ]
    const draw = t => {
      ctx.clearRect(0, 0, w, h)
      ctx.fillStyle = '#0b0f14'
      ctx.fillRect(0, 0, w, h)
      for (const b of blobs) {
        const x = (b.x + Math.sin(t * b.s + b.p) * .06) * w
        const y = (b.y + Math.cos(t * b.s * 1.3 + b.p) * .06) * h
        const g = ctx.createRadialGradient(x, y, 0, x, y, b.r)
        g.addColorStop(0, `rgba(${b.c},0.16)`)
        g.addColorStop(1, `rgba(${b.c},0)`)
        ctx.fillStyle = g
        ctx.fillRect(x - b.r, y - b.r, b.r * 2, b.r * 2)
      }
      // dot grid
      ctx.fillStyle = 'rgba(148,184,196,0.13)'
      const gap = 34
      for (let x = gap / 2; x < w; x += gap)
        for (let y = gap / 2; y < h; y += gap) {
          const d = Math.hypot(x - mouse.x, y - mouse.y)
          const boost = Math.max(0, 1 - d / 220)
          ctx.beginPath()
          ctx.arc(x, y, 1 + boost * 1.8, 0, Math.PI * 2)
          ctx.fillStyle = `rgba(94,234,212,${0.10 + boost * 0.45})`
          ctx.fill()
        }
      if (!reduced) raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(raf)
      removeEventListener('resize', resize)
      removeEventListener('pointermove', move) }
  }, [])
  return <canvas ref={ref} className="bg-canvas" aria-hidden="true" />
}
