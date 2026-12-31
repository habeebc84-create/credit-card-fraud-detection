import { useCallback, useEffect, useState } from 'react'
import { Count, Donut, HourChart, MetricBars, ScoreTrend } from './charts.jsx'

const API = import.meta.env.VITE_API_URL || 'http://localhost:8000'
const inr = n => '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 })
const fmtScore = s => Number(s ?? 0).toFixed(4)
const human = s => String(s).replaceAll('_', ' ')

async function api(path, opts) {
  const r = await fetch(API + path, { headers: { 'Content-Type': 'application/json' }, ...opts })
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `Request failed (${r.status})`)
  return r.json()
}

function Bars({ data }) {
  const max = Math.max(1, ...Object.values(data || {}))
  return <div className="bars">{['low', 'medium', 'high'].map(k =>
    <div key={k} className="bar-row"><span>{k}</span>
      <div className="bar-track"><div className={`bar ${k}`} style={{ width: `${((data?.[k] || 0) / max) * 100}%` }} /></div>
      <b>{data?.[k] || 0}</b></div>)}</div>
}

export default function App() {
  const [tab, setTabState] = useState(() =>
    ['overview','transactions','alerts','model','datasets'].includes(location.hash.slice(1))
      ? location.hash.slice(1) : 'overview')
  const setTab = t => { setTabState(t); history.replaceState(null, '', '#' + t) }
  const [stats, setStats] = useState(null)
  const [txs, setTxs] = useState([])
  const [alerts, setAlerts] = useState([])
  const [metrics, setMetrics] = useState(null)
  const [datasets, setDatasets] = useState([])
  const [analytics, setAnalytics] = useState(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [toast, setToast] = useState('')
  const [activity, setActivity] = useState([])
  const [status, setStatus] = useState({ state: 'checking', ms: null, at: null })
  const [form, setForm] = useState({ amount: 85000, hour: 2, merchant: 'crypto', country: 'US',
    country_mismatch: true, new_device: true, velocity_1h: 9, distance_km: 7200,
    card_age_days: 12, failed_attempts: 4, is_international: true, card_last4: '4242' })

  const load = useCallback(async () => {
    const t0 = performance.now()
    try {
      const [s, t, a, m, d, an, act2] = await Promise.all([
        api('/api/stats'), api('/api/transactions?limit=200'),
        api('/api/alerts?limit=200'), api('/api/model/metrics'),
        api('/api/datasets'), api('/api/analytics'), api('/api/activity?limit=8')])
      setStats(s); setTxs(t); setAlerts(a); setMetrics(m); setDatasets(d); setAnalytics(an)
      setActivity(act2); setError('')
      setStatus({ state: 'online', ms: Math.round(performance.now() - t0), at: new Date() })
    } catch (e) {
      setStatus({ state: 'offline', ms: null, at: new Date() })
      setError(`Backend not reachable at ${API} — it may be waking up (free tier, ~50s). Wait, then refresh. (${e.message})`)
    }
  }, [])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    const ping = async () => {
      const t0 = performance.now()
      try { await api('/health')
        setStatus(s => ({ state: 'online', ms: Math.round(performance.now() - t0), at: new Date() }))
      } catch { setStatus({ state: 'offline', ms: null, at: new Date() }) }
    }
    const id = setInterval(ping, 30000)
    return () => clearInterval(id)
  }, [])

  const act = async (fn, label = 'Working…', done = '') => {
    setBusy(label)
    try { await fn(); await load(); if (done) { setToast(done)
      setTimeout(() => setToast(''), 4500) } }
    catch (e) { setError(e.message) } finally { setBusy('') } }

  const filtered = txs.filter(t => !query ||
    JSON.stringify(t).toLowerCase().includes(query.toLowerCase()))
  const scoreTx = e => { e.preventDefault(); act(async () => {
    const r = await api('/api/transactions', { method: 'POST', body: JSON.stringify(form) })
    setSelected(r); setTab('transactions')
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'smooth' }))
  }, 'Scoring…', 'Transaction scored — explanation below.') }

  return <div className="shell">
    <aside>
      <h1>FraudShield</h1><p>Real-Time Fraud Detection<br/>& Risk Intelligence</p>
      {['overview', 'transactions', 'alerts', 'model', 'datasets'].map(t =>
        <button key={t} className={tab === t ? 'nav on' : 'nav'} onClick={() => setTab(t)}>
          {t[0].toUpperCase() + t.slice(1)}{t === 'alerts' && stats ? ` (${stats.open_alerts} to decide)` : ''}</button>)}
      <button className="cta" disabled={!!busy} onClick={() => act(() =>
        api('/api/simulate', { method: 'POST', body: JSON.stringify({ count: 25 }) }),
        'Simulating…', 'Added 25 simulated transactions. Charts and alerts updated.')}>
        {busy === 'Simulating…' ? 'Simulating…' : 'Simulate 25 transactions'}</button>
      <small><span className={`live-dot ${status.state}`}/>
        API {status.state}{status.ms != null ? ` · ${status.ms} ms` : ''}<br/>
        Demo data is synthetic. Model: {stats?.model || '…'}</small>
    </aside>

    <main>
      <div className="status-strip" role="status">
        <span><span className={`live-dot ${status.state}`}/>Backend <b>{status.state}</b>
          {status.ms != null && <> · {status.ms} ms</>}</span>
        <span>Model <b>{stats?.model || '…'}</b></span>
        <span>Alerts needing decision <b>{stats?.open_alerts ?? '…'}</b></span>
        <span className="muted">{status.at
          ? `Checked ${status.at.toLocaleTimeString('en-IN')}` : 'Checking…'}</span>
        <button onClick={load} disabled={!!busy}>Refresh</button>
      </div>
      {toast && <div className="toast" role="status">{toast}</div>}
      {error && <div className="alert-box" role="alert">{error}</div>}
      {!stats && !error && <div className="skeleton" aria-label="Loading"><div/><div/><div/></div>}

      {tab === 'overview' && stats && <>
        <h2>Overview</h2><p className="sub">Transactions scored by the model, alerts waiting for review.</p>
        <div className="cards">
          {[['Transactions scored', <Count value={stats.total_transactions} />],
            ['Alerts needing decision', <Count value={stats.open_alerts} />],
            ['Blocked amount', <Count value={stats.blocked_amount} format={inr} />],
            ['Avg risk score', <Count value={stats.avg_risk_score}
              format={v => v.toFixed(4)} />]]
            .map(([k, v], i) => <div className="card rise" key={k}
              style={{ animationDelay: `${i * 70}ms` }}><span>{k}</span><strong>{v}</strong></div>)}
        </div>
        <div className="grid2">
          <section className="panel rise"><h3>Risk distribution</h3>
            <Donut data={stats.by_risk_level} title="Risk distribution" /></section>
          <section className="panel rise"><h3>Decisions</h3>
            <Donut data={analytics?.decisions} title="Decisions" /></section>
        </div>
        <section className="panel rise"><h3>Risk score trend — recent transactions</h3>
          <ScoreTrend txs={txs} /></section>
        <div className="grid2">
          <section className="panel rise"><h3>Transactions by hour</h3>
            <HourChart byHour={analytics?.by_hour} />
            <p className="muted">Hour of day (0–23), all scored transactions.</p></section>
          <section className="panel rise"><h3>Recent activity</h3>
            {activity.length === 0 && <p className="muted">No activity yet.</p>}
            <ul className="activity">{activity.map(a =>
              <li key={a.id}>{a.text}</li>)}</ul></section>
        </div>
        {analytics && <section className="panel"><h3>Transactions by merchant (all)</h3>
          {analytics.merchants.map(m => <div className="bar-row" key={m.merchant}>
            <span>{m.merchant}</span>
            <div className="bar-track"><div className="bar merchant" style={{
              width: `${m.count / Math.max(1, analytics.merchants[0].count) * 100}%` }} /></div>
            <b>{m.count} tx</b></div>)}
          <p className="muted">Top merchant: {analytics.merchants[0]?.merchant} ·
            avg risk {analytics.merchants[0]?.avg_risk} · {inr(analytics.merchants[0]?.amount || 0)}</p>
          <p className="muted">Decisions: {Object.entries(analytics.decisions).map(([k, v]) => `${k} ${v}`).join(' · ')}
          {' '}· Sources: {Object.entries(analytics.sources).map(([k, v]) => `${k} ${v}`).join(' · ')}</p></section>}
        <section className="panel"><h3>Score a transaction (explainable)</h3>
          <form onSubmit={scoreTx} className="form">
            <label>Amount ₹<input type="number" min="1" value={form.amount}
              onChange={e => setForm({ ...form, amount: +e.target.value })} /></label>
            <label>Hour<input type="number" min="0" max="23" value={form.hour}
              onChange={e => setForm({ ...form, hour: +e.target.value })} /></label>
            <label>Merchant<select value={form.merchant} onChange={e => setForm({ ...form, merchant: e.target.value })}>
              {['grocery','fuel','electronics','travel','crypto','luxury','food','pharmacy'].map(m =>
                <option key={m}>{m}</option>)}</select></label>
            <label>Velocity /1h<input type="number" min="0" value={form.velocity_1h}
              onChange={e => setForm({ ...form, velocity_1h: +e.target.value })} /></label>
            <label>Distance km<input type="number" min="0" value={form.distance_km}
              onChange={e => setForm({ ...form, distance_km: +e.target.value })} /></label>
            <label>Card age days<input type="number" min="0" value={form.card_age_days}
              onChange={e => setForm({ ...form, card_age_days: +e.target.value })} /></label>
            <label>Failed attempts<input type="number" min="0" value={form.failed_attempts}
              onChange={e => setForm({ ...form, failed_attempts: +e.target.value })} /></label>
            {[['country_mismatch','Country mismatch'],['new_device','New device'],['is_international','International']]
              .map(([k, label]) => <label key={k} className="check"><input type="checkbox" checked={form[k]}
                onChange={e => setForm({ ...form, [k]: e.target.checked })} />{label}</label>)}
            <button className="cta" disabled={!!busy}>{busy === 'Scoring…' ? 'Scoring…' : 'Score transaction'}</button>
          </form></section>
      </>}

      {tab === 'transactions' && <>
        <h2>Transactions</h2><p className="sub">Newest first. Select a row to see why it scored that way.</p>
        {selected?.explanation && <section className="panel explain">
          <h3>Why tx #{selected.id} scored {fmtScore(selected.risk_score)} ({selected.risk_level} → {selected.decision})</h3>
          <p className="muted">Top reasons from the {human(selected.explanation.model)} model.
            Positive pushes risk up, negative pushes it down.</p>
          {selected.explanation.reasons.map(r => <div className="bar-row" key={r.feature}>
            <span>{human(r.feature)}</span><b className={r.contribution > 0 ? 'bad' : 'good'}>
            {r.contribution > 0 ? '+' : ''}{r.contribution}</b><span className="muted">value {r.value}</span></div>)}
        </section>}
        <div className="toolbar"><input aria-label="Search transactions" placeholder="Search merchant, card, risk…"
          value={query} onChange={e => setQuery(e.target.value)} />
          {query && <button onClick={() => setQuery('')}>Clear</button>}
          <button onClick={() => { const rows = [['id','amount','merchant','card_last4','risk_score','risk_level','decision','source'],
            ...filtered.map(t => [t.id,t.amount,t.merchant,t.card_last4,fmtScore(t.risk_score),t.risk_level,t.decision,t.source])]
            const a = document.createElement('a')
            a.href = URL.createObjectURL(new Blob([rows.map(r => r.join(',')).join('\n')], { type: 'text/csv' }))
            a.download = 'fraudshield-transactions.csv'; a.click()
            setToast(`Exported ${filtered.length} transaction(s) to fraudshield-transactions.csv`)
            setTimeout(() => setToast(''), 4500) }}>Export CSV</button></div>
        <p className="muted">Showing {filtered.length} of {stats?.total_transactions ?? txs.length} transactions
          {query ? ` matching “${query}”` : ''} (newest {txs.length} loaded).</p>
        {filtered.length === 0 && <p className="empty">No transactions match “{query}”. Clear the search to see all.</p>}
        <div className="table-wrap"><table><thead><tr><th>ID</th><th>Amount</th><th>Merchant</th>
          <th>Card</th><th>Score</th><th>Risk</th><th>Decision</th><th>Source</th></tr></thead>
          <tbody>{filtered.map(t => <tr key={t.id} onClick={() => act(async () =>
            setSelected(await api(`/api/transactions/${t.id}`)))} title="Click for explanation">
            <td>{t.id}</td><td>{inr(t.amount)}</td><td>{t.merchant}</td><td>••{t.card_last4}</td>
            <td>{fmtScore(t.risk_score)}</td><td><span className={`pill ${t.risk_level}`}>{t.risk_level}</span></td>
            <td>{t.decision}</td><td>{t.source}</td></tr>)}</tbody></table></div>
        {!selected && <p className="muted">Select a row for its explanation.</p>}
      </>}

      {tab === 'alerts' && <>
        <h2>Alerts</h2><p className="sub">Medium and high risk transactions that need a decision.</p>
        {alerts.length === 0 && <p className="muted">No alerts yet. Simulate transactions to generate some.</p>}
        {alerts.map(a => <section className="panel alert-row" key={a.id}>
          <div><b>Alert #{a.id}</b> · tx #{a.transaction_id} · {inr(a.transaction?.amount)} ·
            score {fmtScore(a.transaction?.risk_score)} · <span className={`pill ${a.transaction?.risk_level}`}>
            {a.transaction?.risk_level}</span> · status <b>{a.status}</b>
            {a.note && <div className="muted">{a.note}</div>}</div>
          <div className="row">{['investigating', 'resolved', 'dismissed'].map(s =>
            <button key={s} disabled={!!busy || a.status === s} onClick={() => act(() =>
              api(`/api/alerts/${a.id}`, { method: 'PATCH',
                body: JSON.stringify({ status: s, note: `Marked ${s} from dashboard` }) }),
              'Updating…', `Alert #${a.id} marked ${s}.`)}>{s}</button>)}</div>
        </section>)}
      </>}

      {tab === 'model' && metrics && <>
        <h2>Model</h2>
        <p className="muted">{metrics.data}. Train {metrics.train_rows} / test {metrics.test_rows} rows,
          fraud rate {metrics.fraud_rate}. Best model: <b>{human(metrics.best_model)}</b> (by PR-AUC). Note the trade-off: the best PR-AUC model can still miss more fraud (lower recall) than another model — check both columns.</p>
        <div className="table-wrap"><table><thead><tr><th>Model</th><th>Precision</th><th>Recall</th>
          <th>F1</th><th>PR-AUC</th></tr></thead><tbody>
          {Object.entries(metrics.models).map(([name, m]) => <tr key={name}>
            <td>{human(name)}{name === metrics.best_model ? ' ★' : ''}</td><td>{Number(m.precision).toFixed(4)}</td>
            <td>{Number(m.recall).toFixed(4)}</td><td>{Number(m.f1).toFixed(4)}</td><td>{Number(m.pr_auc).toFixed(4)}</td></tr>)}</tbody></table></div>
        <section className="panel rise"><h3>Model comparison</h3>
          <MetricBars models={metrics.models} best={metrics.best_model} /></section>
        <section className="panel"><h3>Features</h3><p>{metrics.features.map(human).join(' · ')}</p></section>
      </>}

      {tab === 'datasets' && <>
        <h2>Datasets</h2><p className="sub">Best Kaggle fraud datasets for this project. Downloads need a free Kaggle account.</p>
        {datasets.map(d => <section className="panel" key={d.key}>
          <h3><a href={d.url} target="_blank" rel="noreferrer">{d.name}</a></h3>
          <p className="muted">{d.rows.toLocaleString('en-IN')} rows · fraud {(d.fraud_rate * 100).toFixed(2)}% · {d.type} · target <code>{d.target}</code></p>
          <p>{d.best_for}</p><p className="muted">File: {d.file} · {d.licence}</p>
        </section>)}
      </>}
    </main>
  </div>
}
