import { useEffect, useRef, useState } from 'react'

export function useCountUp(value, ms = 450) {
  const [shown, setShown] = useState(0)
  const prev = useRef(null)
  useEffect(() => {
    const to = Number(value) || 0
    const from = prev.current ?? to * 0.85
    if (from === to) { setShown(to); return }
    let raf, t0
    const step = t => {
      if (!t0) t0 = t
      const p = Math.min(1, (t - t0) / ms)
      const eased = 1 - Math.pow(1 - p, 3)
      setShown(from + (to - from) * eased)
      if (p < 1) raf = requestAnimationFrame(step)
      else prev.current = to
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [value, ms])
  return shown
}

export function Count({ value, format = v => Math.round(v).toLocaleString('en-IN') }) {
  return <>{format(useCountUp(value))}</>
}

const COLORS = { low: '#12b76a', medium: '#f79009', high: '#f04438',
  approve: '#12b76a', review: '#f79009', block: '#f04438' }

export function Donut({ data, title }) {
  const [hover, setHover] = useState(null)
  const entries = Object.entries(data || {}).filter(([, v]) => v > 0)
  const total = Math.max(1, entries.reduce((s, [, v]) => s + v, 0))
  const pcts = entries.map(([, v]) => v / total * 100)
  const floors = pcts.map(Math.floor)
  let rem = 100 - floors.reduce((s, v) => s + v, 0)
  const order = pcts.map((v, i) => [v - floors[i], i]).sort((a, b) => b[0] - a[0])
  for (const [, i] of order) { if (rem-- <= 0) break; floors[i]++ }
  const R = 52, C = 2 * Math.PI * R
  let offset = 0
  return <div className="donut-wrap">
    <svg viewBox="0 0 140 140" className="donut" role="img" aria-label={title}>
      <circle cx="70" cy="70" r={R} fill="none" stroke="#22303f" strokeWidth="18" />
      {entries.map(([k, v]) => {
        const frac = v / total
        const el = <circle key={k} cx="70" cy="70" r={R} fill="none"
          stroke={COLORS[k] || '#14b8a6'} strokeWidth={hover === k ? 24 : 18}
          opacity={hover && hover !== k ? 0.35 : 1}
          onMouseEnter={() => setHover(k)} onMouseLeave={() => setHover(null)}
          strokeDasharray={`${frac * C} ${C}`} strokeDashoffset={-offset * C}
          transform="rotate(-90 70 70)" className="donut-seg">
          <title>{k}: {v}</title></circle>
        offset += frac
        return el
      })}
      <text x="70" y="67" textAnchor="middle" className="donut-total">
        {hover ? entries.find(e => e[0] === hover)?.[1] : total}</text>
      <text x="70" y="85" textAnchor="middle" className="donut-label">{hover || 'total'}</text>
    </svg>
    <ul className="legend">{entries.map(([k, v]) =>
      <li key={k} className={hover === k ? 'legend-on' : ''}
        onMouseEnter={() => setHover(k)} onMouseLeave={() => setHover(null)}>
        <span className="swatch" style={{ background: COLORS[k] || '#14b8a6' }} />
        {k} <b>{v}</b> <span className="muted">({floors[entries.findIndex(e => e[0] === k)]}%)</span></li>)}</ul>
  </div>
}

export function ScoreTrend({ txs }) {
  const [hover, setHover] = useState(null)
  const pts = [...(txs || [])].slice(0, 40).reverse()
  if (pts.length < 2) return <p className="muted">Not enough transactions yet.</p>
  const W = 640, H = 170, pad = 26
  const x = i => pad + i * (W - pad * 2) / (pts.length - 1)
  const y = s => H - pad - Math.min(s, 1) / 1.08 * (H - pad * 2)
  const line = pts.map((t, i) => `${x(i)},${y(t.risk_score)}`).join(' ')
  const area = `${pad},${H - pad} ${line} ${x(pts.length - 1)},${H - pad}`
  return <div className="chart-wrap">
    {hover && <div className="chart-tip" style={{ left: `${hover.x / W * 100}%` }}>
      #{hover.t.id} {hover.t.merchant} · score {Number(hover.t.risk_score).toFixed(4)} · {hover.t.risk_level}</div>}
  <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img"
    aria-label="Risk score of recent transactions">
    {[0.25, 0.5, 0.75].map(g => <g key={g}>
      <line x1={pad} x2={W - pad} y1={y(g)} y2={y(g)} className="grid" />
      <text x={2} y={y(g) + 4} className="axis">{g}</text></g>)}
    <polygon points={area} className="area" />
    <polyline points={line} className="line" />
    {pts.map((t, i) => <circle key={t.id} cx={x(i)} cy={y(t.risk_score)}
      r={hover?.t.id === t.id ? 6 : 3.2}
      onMouseEnter={() => setHover({ t, x: x(i) })} onMouseLeave={() => setHover(null)}
      fill={COLORS[t.risk_level]} className="dot">
      <title>#{t.id} {t.merchant} score {t.risk_score}</title></circle>)}
    <text x={pad} y={H - 6} className="axis">older</text>
    <text x={W - pad} y={H - 6} textAnchor="end" className="axis">newest</text>
  </svg></div>
}

export function HourChart({ byHour }) {
  const [hover, setHover] = useState(null)
  const vals = Array.from({ length: 24 }, (_, h) => byHour?.[String(h)] || 0)
  const max = Math.max(1, ...vals)
  return <><p className="muted chart-note">{hover != null
    ? `${hover}:00–${hover}:59 · ${vals[hover]} transactions`
    : `Peak ${max} transactions in one hour. Hover a bar.`}</p><div className="hours" role="img" aria-label="Transactions by hour of day">
    {vals.map((v, h) => <div key={h} className="hour" title={`${h}:00 — ${v} tx`}
      onMouseEnter={() => setHover(h)} onMouseLeave={() => setHover(null)}>
      <div className={`hour-bar ${hover === h ? 'hour-on' : ''}`}
        style={{ height: `${Math.max(3, v / max * 100)}%`,
        transitionDelay: `${h * 22}ms` }} />
      {h % 6 === 0 && <span>{h}</span>}</div>)}
  </div></>
}

export function MetricBars({ models, best }) {
  const names = Object.keys(models || {})
  return <div className="bars">{names.map(name => <div key={name} className="bar-row">
    <span>{name.replaceAll('_', ' ')}{name === best ? ' ★' : ''}</span>
    <div className="bar-track"><div className="bar metric"
      style={{ width: `${Math.max(4, ((models[name].pr_auc || 0) - 0.85) / 0.15 * 100)}%` }} /></div>
    <b>{Number(models[name].pr_auc).toFixed(4)}</b></div>)}
    <p className="muted">PR-AUC by model, bars zoomed from 0.85 so differences are visible (higher is better).</p></div>
}
