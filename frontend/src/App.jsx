import { useCallback, useEffect, useState } from 'react'
import { Count, Donut, HourChart, MetricBars, ScoreTrend } from './charts.jsx'
import { extractFromScreenshot } from './extract.js'
import Background from './Background.jsx'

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
    ['overview','transactions','alerts','customers','model','datasets','watchlist','settings','system'].includes(location.hash.slice(1))
      ? location.hash.slice(1) : 'overview')
  const setTab = t => { setTabState(t); history.replaceState(null, '', '#' + t) }
  const [stats, setStats] = useState(() => { try { return JSON.parse(localStorage.getItem('fs-stats')) } catch { return null } })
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
  const [watchlist, setWatchlist] = useState([])
  const [settings, setSettings] = useState(null)
  const [system, setSystem] = useState(null)
  const [audit, setAudit] = useState([])
  const [dark, setDark] = useState(() => localStorage.getItem('fs-dark') !== '0')
  const [auto, setAuto] = useState(false)
  const [riskFilter, setRiskFilter] = useState('all')
  const [page, setPage] = useState(0)
  const [wlForm, setWlForm] = useState({ kind: 'card', value: '', reason: '' })
  const [showAdd, setShowAdd] = useState(false)
  const [shot, setShot] = useState(null)      // {url, name}
  const [extracted, setExtracted] = useState(null)
  const [ocrPct, setOcrPct] = useState(null)
  const [pay, setPay] = useState({ to: '', upi: '', amount: 500, note: '', category: 'grocery' })
  const [payResult, setPayResult] = useState(null)
  const [customers, setCustomers] = useState([])
  const [custForm, setCustForm] = useState({ name: '', email: '', phone: '', city: '', card_last4: '' })
  const [selCustomer, setSelCustomer] = useState(null)
  const [status, setStatus] = useState({ state: 'checking', ms: null, at: null })
  const [waking, setWaking] = useState(false)
  const [form, setForm] = useState({ amount: 85000, hour: 2, merchant: 'crypto', country: 'US',
    country_mismatch: true, new_device: true, velocity_1h: 9, distance_km: 7200,
    card_age_days: 12, failed_attempts: 4, is_international: true, card_last4: '4242' })

  const load = useCallback(async (attempt = 0) => {
    const t0 = performance.now()
    const slow = setTimeout(() => setWaking(true), 3000)
    try {
      // Core first (5 calls) so the dashboard opens fast; tab data loads lazily.
      const [s, t, a, an, act2, custs] = await Promise.all([
        api('/api/stats'), api('/api/transactions?limit=200'),
        api('/api/alerts?limit=200'), api('/api/analytics'), api('/api/activity?limit=8'), api('/api/customers').catch(() => [])])
      clearTimeout(slow); setWaking(false)
      setStats(s); setTxs(t); setAlerts(a); setAnalytics(an); setActivity(act2); setCustomers(custs); setError('')
      try { localStorage.setItem('fs-stats', JSON.stringify(s)) } catch {}
      setStatus({ state: 'online', ms: Math.round(performance.now() - t0), at: new Date() })
    } catch (e) {
      clearTimeout(slow)
      if (attempt < 6) {  // free backend waking (~50s): keep retrying, UI stays open
        setWaking(true); setStatus({ state: 'checking', ms: null, at: new Date() })
        setTimeout(() => load(attempt + 1), 10000)
      } else {
        setWaking(false); setStatus({ state: 'offline', ms: null, at: new Date() })
        setError(`Backend not reachable — free server may still be waking. Tap Refresh. (${e.message})`)
      }
    }
  }, [])
  const loadTab = useCallback(async (which) => {
    try {
      if (which === 'model' && !metrics) setMetrics(await api('/api/model/metrics'))
      if (which === 'datasets' && !datasets.length) setDatasets(await api('/api/datasets'))
      if (which === 'watchlist') setWatchlist(await api('/api/watchlist'))
      if (which === 'customers') setCustomers(await api('/api/customers'))
      if (which === 'settings' && !settings) setSettings(await api('/api/settings'))
      if (which === 'system') { setSystem(await api('/api/system')); setAudit(await api('/api/audit?limit=30')) }
    } catch {}
  }, [metrics, datasets, settings])
  useEffect(() => { load() }, [load])
  useEffect(() => { loadTab(tab) }, [tab, loadTab])
  useEffect(() => { document.body.classList.toggle('dark', dark)
    localStorage.setItem('fs-dark', dark ? '1' : '0') }, [dark])
  useEffect(() => { if (!auto) return
    const id = setInterval(load, 15000); return () => clearInterval(id) }, [auto, load])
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
    try { await fn(); await load(); await loadTab(tab); if (done) { setToast(done)
      setTimeout(() => setToast(''), 4500) } }
    catch (e) { setError(e.message) } finally { setBusy('') } }

  const filtered = txs.filter(t => (riskFilter === 'all' ||
    (riskFilter === 'important' ? t.is_important : t.risk_level === riskFilter)) &&
    (!query || JSON.stringify(t).toLowerCase().includes(query.toLowerCase())))
  const pageRows = filtered.slice(page * 25, page * 25 + 25)
  const scoreTx = e => { e.preventDefault(); act(async () => {
    const r = await api('/api/transactions', { method: 'POST', body: JSON.stringify(form) })
    setSelected(r); setTab('transactions')
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'smooth' }))
  }, 'Scoring…', 'Transaction scored — explanation below.') }

  return <><Background /><div className="shell">
    <aside>
      <div className="dock-brand"><h1>FraudShield</h1>
        <p>Real-Time Fraud Detection<br/>& Risk Intelligence</p></div>
      <nav className="dock-nav" aria-label="Main">
        {[['Main', ['overview', 'transactions', 'alerts', 'customers']],
          ['Intelligence', ['model', 'datasets']],
          ['Admin', ['watchlist', 'settings', 'system']]].map(([group, items]) =>
          <div className="dock-group" key={group}><span className="dock-label">{group}</span>
            {items.map(t => <button key={t} className={tab === t ? 'nav on' : 'nav'}
              onClick={() => setTab(t)}>
              <span className="dock-ico" aria-hidden="true">{{
                overview: '◧', transactions: '⇄', alerts: '⚑', model: '◎',
                datasets: '▦', watchlist: '◉', settings: '⚙', system: '▣', customers: '♟'}[t]}</span>
              {t[0].toUpperCase() + t.slice(1)}
              {t === 'alerts' && stats && <span className="dock-badge">{stats.open_alerts}</span>}
            </button>)}
          </div>)}
      </nav>
      <div className="dock-foot">
        <button className="add-btn" onClick={() => setShowAdd(true)}>+ Add transaction</button>
        <button className="cta" disabled={!!busy} onClick={() => act(() =>
          api('/api/simulate', { method: 'POST', body: JSON.stringify({ count: 25 }) }),
          'Simulating…', 'Added 25 simulated transactions. Charts and alerts updated.')}>
          {busy === 'Simulating…' ? 'Simulating…' : 'Simulate 25 transactions'}</button>
        <div className="dock-toggles">
          <button onClick={() => setDark(!dark)}>{dark ? 'Light' : 'Dark'}</button>
          <button onClick={() => setAuto(!auto)}>{auto ? 'Auto on' : 'Auto off'}</button>
        </div>
        <small><span className={`live-dot ${status.state}`}/>
          API {status.state}{status.ms != null ? ` · ${status.ms} ms` : ''}<br/>
          Demo data is synthetic. Model: {stats?.model || '…'}</small>
      </div>
    </aside>

    <main>
      <div className="status-strip" role="status">
        <span><span className={`live-dot ${status.state}`}/>Backend <b>{waking ? 'waking' : status.state}</b>
          {status.ms != null && <> · {status.ms} ms</>}</span>
        <span>Model <b>{stats?.model || '…'}</b></span>
        <span>Alerts needing decision <b>{stats?.open_alerts ?? '…'}</b></span>
        <span>★ Important <b>{stats?.important_transactions ?? '…'}</b></span>
        <span className="muted">{status.at
          ? `Checked ${status.at.toLocaleTimeString('en-IN')}` : 'Checking…'}</span>
        <button onClick={load} disabled={!!busy}>Refresh</button>
      </div>
      {toast && <div className="toast" role="status">{toast}</div>}
      {waking && <div className="alert-box wake" role="status">Waking the free server… first open can take ~50 seconds. This page will fill in automatically — no need to refresh.</div>}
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
        <div className="bento">
          <section className="panel rise bento-wide"><h3>Risk score trend — recent transactions</h3>
            <ScoreTrend txs={txs} /></section>
          <section className="panel rise"><h3>Risk distribution</h3>
            <Donut data={stats.by_risk_level} title="Risk distribution" /></section>
          <section className="panel rise"><h3>Decisions</h3>
            <Donut data={analytics?.decisions} title="Decisions" /></section>
          <section className="panel rise"><h3>Transactions by hour</h3>
            <HourChart byHour={analytics?.by_hour} />
            <p className="muted">Hour of day (0–23), all scored transactions.</p></section>
          <section className="panel rise"><h3>Recent activity</h3>
            {activity.length === 0 && <p className="muted">No activity yet.</p>}
            <ul className="activity">{activity.map(a =>
              <li key={a.id}>{a.text}</li>)}</ul></section>
        </div>
        <div className="grid2">{analytics && <section className="panel"><h3>Transactions by merchant (all)</h3>
          {analytics.merchants.map(m => <div className="bar-row clickable" key={m.merchant}
            title={`See ${m.merchant} transactions`}
            onClick={() => { setQuery(m.merchant); setPage(0); setTab('transactions') }}>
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
          </form></section></div>
      </>}

      {tab === 'transactions' && <>
        <h2>Transactions</h2><p className="sub">Newest first. Select a row to see why it scored that way.</p>
        {selected?.explanation && <section className="panel explain">
          <h3>Why tx #{selected.id} scored {fmtScore(selected.risk_score)} ({selected.risk_level} → {selected.decision})</h3>
          <p className="muted">Top reasons from the {human(selected.explanation.model)} model.
            Positive pushes risk up, negative pushes it down.</p>
          {selected.is_important && <p className="important-box">★ Important — bank-detail anomalies:
            {selected.anomaly_reasons}</p>}
          {selected.explanation.reasons.map(r => <div className="bar-row" key={r.feature}>
            <span>{human(r.feature)}</span><b className={r.contribution > 0 ? 'bad' : 'good'}>
            {r.contribution > 0 ? '+' : ''}{r.contribution}</b><span className="muted">value {r.value}</span></div>)}
        </section>}
        <div className="toolbar"><input aria-label="Search transactions" placeholder="Search merchant, card, risk…"
          value={query} onChange={e => { setQuery(e.target.value); setPage(0) }} />
          <select aria-label="Risk filter" value={riskFilter}
            onChange={e => { setRiskFilter(e.target.value); setPage(0) }}>
            <option value="all">All risk</option><option value="important">★ Important</option>
            <option value="low">Low</option>
            <option value="medium">Medium</option><option value="high">High</option></select>
          {query && <button onClick={() => setQuery('')}>Clear</button>}
          <button className="cta-inline" onClick={() => setShowAdd(true)}>+ Add transaction</button>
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
          <th>Customer</th><th>Card</th><th>Score</th><th>Risk</th><th>Decision</th><th>Source</th></tr></thead>
          <tbody>{pageRows.map(t => <tr key={t.id} onClick={() => act(async () =>
            setSelected(await api(`/api/transactions/${t.id}`)))} title="Click for explanation">
            <td>{t.id}</td><td>{inr(t.amount)}</td><td>{t.merchant}</td><td>{t.customer_name || '—'}</td><td>••{t.card_last4}</td>
            <td>{fmtScore(t.risk_score)}</td><td><span className={`pill ${t.risk_level}`}>{t.risk_level}</span>
            {t.is_important && <span className="pill important" title={t.anomaly_reasons}>★ important</span>}</td>
            <td>{t.decision}</td><td>{t.source}</td></tr>)}</tbody></table></div>
        {!selected && <p className="muted">Select a row for its explanation.</p>}
        <div className="row pager">
          <button disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
          <span className="muted">Page {page + 1} of {Math.max(1, Math.ceil(filtered.length / 25))}</span>
          <button disabled={(page + 1) * 25 >= filtered.length}
            onClick={() => setPage(page + 1)}>Next</button></div>
      </>}

      {tab === 'alerts' && <>
        <h2>Alerts</h2><p className="sub">Medium and high risk transactions that need a decision.</p>
        {alerts.length === 0 && <p className="muted">No alerts yet. Simulate transactions to generate some.</p>}
        <div className="grid2">{[...alerts].sort((x, y) => (y.transaction?.is_important || 0) - (x.transaction?.is_important || 0)).map(a => <section className={`panel alert-row ${a.transaction?.is_important ? 'alert-important' : ''}`} key={a.id}>
          <div><b>Alert #{a.id}</b> · tx #{a.transaction_id} · {inr(a.transaction?.amount)} ·
            score {fmtScore(a.transaction?.risk_score)} · <span className={`pill ${a.transaction?.risk_level}`}>
            {a.transaction?.risk_level}</span>
            {a.transaction?.is_important && <span className="pill important">★ important</span>}
            · status <b>{a.status}</b>
            {a.transaction?.anomaly_reasons && <div className="muted">{a.transaction.anomaly_reasons}</div>}
            {a.note && <div className="muted">{a.note}</div>}</div>
          <div className="row">{['investigating', 'resolved', 'dismissed'].map(s =>
            <button key={s} disabled={!!busy || a.status === s} onClick={() => act(() =>
              api(`/api/alerts/${a.id}`, { method: 'PATCH',
                body: JSON.stringify({ status: s, note: `Marked ${s} from dashboard` }) }),
              'Updating…', `Alert #${a.id} marked ${s}.`)}>{s}</button>)}</div>
        </section>)}</div>
      </>}

      {tab === 'customers' && <>
        <h2>Customers</h2><p className="sub">Customers and their transactions on the main website.</p>
        <section className="panel"><h3>Add customer</h3>
          <form className="form" onSubmit={e => { e.preventDefault(); act(async () => {
            await api('/api/customers', { method: 'POST', body: JSON.stringify(custForm) })
            setCustForm({ name: '', email: '', phone: '', city: '', card_last4: '' })
            setCustomers(await api('/api/customers'))
          }, 'Adding…', 'Customer added.') }}>
            <label>Name<input required value={custForm.name}
              onChange={e => setCustForm({ ...custForm, name: e.target.value })} /></label>
            <label>Email<input type="email" value={custForm.email}
              onChange={e => setCustForm({ ...custForm, email: e.target.value })} /></label>
            <label>Phone<input value={custForm.phone}
              onChange={e => setCustForm({ ...custForm, phone: e.target.value })} /></label>
            <label>City<input value={custForm.city}
              onChange={e => setCustForm({ ...custForm, city: e.target.value })} /></label>
            <label>Card last 4<input pattern="[0-9]{4}" maxLength="4" value={custForm.card_last4}
              onChange={e => setCustForm({ ...custForm, card_last4: e.target.value })} /></label>
            <button className="cta" disabled={!!busy}>Add customer</button>
          </form></section>
        <div className="grid2">{customers.map(c =>
          <section className="panel customer-card" key={c.id}>
            <h3>{c.name}</h3>
            <p className="muted">{c.city} · {c.email} · {c.phone} · card ••{c.card_last4}</p>
            <div className="row cust-stats">
              <span><b>{c.transactions}</b> tx</span><span>{inr(c.total_amount)}</span>
              <span>★ {c.important} important</span><span>{c.blocked} blocked</span></div>
            <button onClick={() => { setQuery(c.name); setPage(0); setTab('transactions') }}>
              View transactions</button>
          </section>)}</div>
        {customers.length === 0 && <p className="empty">No customers yet. Add one above.</p>}
      </>}

      {tab === 'model' && metrics && <>
        <h2>Model</h2>
        <p className="muted">{metrics.data}. Train {metrics.train_rows} / test {metrics.test_rows} rows,
          fraud rate {metrics.fraud_rate}. Best model: <b>{human(metrics.best_model)}</b> (by PR-AUC). Note the trade-off: the best PR-AUC model can still miss more fraud (lower recall) than another model — check both columns.</p>
        <div className="grid2"><div className="table-wrap"><table><thead><tr><th>Model</th><th>Precision</th><th>Recall</th>
          <th>F1</th><th>PR-AUC</th></tr></thead><tbody>
          {Object.entries(metrics.models).map(([name, m]) => <tr key={name}>
            <td>{human(name)}{name === metrics.best_model ? ' ★' : ''}</td><td>{Number(m.precision).toFixed(4)}</td>
            <td>{Number(m.recall).toFixed(4)}</td><td>{Number(m.f1).toFixed(4)}</td><td>{Number(m.pr_auc).toFixed(4)}</td></tr>)}</tbody></table></div>
        <section className="panel rise"><h3>Model comparison</h3>
          <MetricBars models={metrics.models} best={metrics.best_model} /></section>
        </div><section className="panel"><h3>Features</h3><p>{metrics.features.map(human).join(' · ')}</p></section>
      </>}

      {tab === 'datasets' && <>
        <h2>Datasets</h2><p className="sub">Best Kaggle fraud datasets for this project. Downloads need a free Kaggle account.</p>
        <div className="grid2">{datasets.map(d => <section className="panel" key={d.key}>
          <h3><a href={d.url} target="_blank" rel="noreferrer">{d.name}</a></h3>
          <p className="muted">{d.rows.toLocaleString('en-IN')} rows · fraud {(d.fraud_rate * 100).toFixed(2)}% · {d.type} · target <code>{d.target}</code></p>
          <p>{d.best_for}</p><p className="muted">File: {d.file} · {d.licence}</p>
        </section>)}</div>
      </>}
      {tab === 'watchlist' && <>
        <h2>Watchlist</h2><p className="sub">Cards and merchants here get +0.35 risk score automatically.</p>
        <section className="panel"><h3>Add to watchlist</h3>
          <form className="form" onSubmit={e => { e.preventDefault(); act(async () => {
            await api('/api/watchlist', { method: 'POST', body: JSON.stringify(wlForm) })
            setWlForm({ kind: 'card', value: '', reason: '' })
          }, 'Adding…', 'Added to watchlist.') }}>
            <label>Type<select value={wlForm.kind}
              onChange={e => setWlForm({ ...wlForm, kind: e.target.value })}>
              <option value="card">Card (last 4)</option><option value="merchant">Merchant</option></select></label>
            <label>Value<input required value={wlForm.value}
              placeholder={wlForm.kind === 'card' ? '4242' : 'crypto'}
              onChange={e => setWlForm({ ...wlForm, value: e.target.value })} /></label>
            <label>Reason<input value={wlForm.reason}
              onChange={e => setWlForm({ ...wlForm, reason: e.target.value })} /></label>
            <button className="cta" disabled={!!busy}>Add</button>
          </form></section>
        {watchlist.length === 0 && <p className="empty">Watchlist is empty.</p>}
        {watchlist.map(w => <section className="panel alert-row" key={w.id}>
          <div><b>{w.kind}</b> · {w.value} {w.reason && <span className="muted">— {w.reason}</span>}</div>
          <button disabled={!!busy} onClick={() => act(() =>
            api(`/api/watchlist/${w.id}`, { method: 'DELETE' }),
            'Removing…', 'Removed from watchlist.')}>Remove</button>
        </section>)}
      </>}

      {tab === 'settings' && settings && <>
        <h2>Settings</h2><p className="sub">{settings.note} Saved in the database.</p>
        <section className="panel"><h3>Risk thresholds</h3>
          <form className="form" onSubmit={e => { e.preventDefault(); act(() =>
            api('/api/settings', { method: 'PUT', body: JSON.stringify(settings.thresholds) }),
            'Saving…', 'Thresholds saved. New transactions use them.') }}>
            <label>Block at score ≥ {settings.thresholds.high}
              <input type="range" min="0.1" max="0.99" step="0.01" value={settings.thresholds.high}
                onChange={e => setSettings({ ...settings, thresholds:
                  { ...settings.thresholds, high: +e.target.value } })} /></label>
            <label>Review at score ≥ {settings.thresholds.medium}
              <input type="range" min="0.05" max="0.9" step="0.01" value={settings.thresholds.medium}
                onChange={e => setSettings({ ...settings, thresholds:
                  { ...settings.thresholds, medium: +e.target.value } })} /></label>
            <button className="cta" disabled={!!busy}>Save thresholds</button>
          </form>
          <p className="muted">Lower thresholds catch more fraud but block more good customers. That trade-off is the core of fraud systems.</p>
        </section>
        <section className="panel"><h3>Appearance & refresh</h3>
          <div className="row">
            <button onClick={() => setDark(!dark)}>{dark ? 'Switch to light' : 'Switch to dark'}</button>
            <button onClick={() => setAuto(!auto)}>{auto ? 'Stop auto-refresh' : 'Auto-refresh every 15s'}</button>
          </div></section>
      </>}

      {tab === 'system' && system && <>
        <h2>System</h2><p className="sub">Database, model and audit trail.</p>
        <div className="cards">
          {[['Database', system.database], ['Model', human(system.model)],
            ['Uptime', `${Math.floor(system.uptime_seconds / 60)} min`],
            ['API version', system.version]].map(([k, v]) =>
            <div className="card" key={k}><span>{k}</span><strong className="small-strong">{v}</strong></div>)}
        </div>
        <section className="panel"><h3>Database tables</h3>
          {Object.entries(system.counts).map(([k, v]) =>
            <div className="bar-row" key={k}><span>{human(k)}</span><span className="muted">rows</span><b>{v}</b></div>)}
          <p className="muted">{system.data_note} Tables: transactions, alerts, watchlist, settings, audit_log.
            Local/Docker uses SQLite or PostgreSQL via DATABASE_URL.</p>
          <p><a href={`${API}/docs`} target="_blank" rel="noreferrer">Open API documentation</a></p>
        </section>
        <section className="panel"><h3>Audit log</h3>
          {audit.length === 0 && <p className="muted">No actions logged yet.</p>}
          <ul className="activity">{audit.map(a =>
            <li key={a.id}><b>{human(a.action)}</b> — {a.detail}
              <span className="muted"> · {a.created_at ? new Date(a.created_at).toLocaleString('en-IN') : ''}</span></li>)}</ul>
        </section>
      </>}
      {showAdd && <div className="modal-back" onClick={() => setShowAdd(false)}>
        <section className="panel modal" role="dialog" aria-label="Add transaction"
          onClick={e => e.stopPropagation()}>
          <div className="row modal-head"><h3>Add transaction</h3><p className="muted modal-sub">Send money, extract a payment screenshot, or enter details — every transaction is fraud-checked and anomaly-marked.</p>
            <button aria-label="Close" onClick={() => setShowAdd(false)}>✕</button></div>
          <p className="muted">Scored instantly by the model, saved to the database, alert created if risky.</p>
          <div className="row presets">
            <button onClick={() => setForm({ amount: 850, hour: 13, merchant: 'grocery',
              country: 'IN', country_mismatch: false, new_device: false, velocity_1h: 1,
              distance_km: 2, card_age_days: 900, failed_attempts: 0,
              is_international: false, card_last4: '4242' })}>Normal</button>
            <button onClick={() => setForm({ amount: 25000, hour: 23, merchant: 'electronics',
              country: 'IN', country_mismatch: false, new_device: true, velocity_1h: 5,
              distance_km: 300, card_age_days: 90, failed_attempts: 2,
              is_international: false, card_last4: '4242' })}>Suspicious</button>
            <button onClick={() => setForm({ amount: 85000, hour: 2, merchant: 'crypto',
              country: 'US', country_mismatch: true, new_device: true, velocity_1h: 9,
              distance_km: 7200, card_age_days: 12, failed_attempts: 4,
              is_international: true, card_last4: '4242' })}>Fraud-like</button>
          </div>
          <div className="pay-box">
            <h4>Send money & check instantly <span className="muted">(demo — no real money moves)</span></h4>
            <form className="form" onSubmit={e => { e.preventDefault(); act(async () => {
              const r = await api('/api/transactions', { method: 'POST', body: JSON.stringify({
                amount: +pay.amount, hour: new Date().getHours(), merchant: pay.category,
                country: 'IN', country_mismatch: false, new_device: false, velocity_1h: 1,
                distance_km: 0, card_age_days: 365, failed_attempts: 0,
                is_international: false, card_last4: form.card_last4 || '4242',
                customer_id: pay.customer_id || null, customer_name: pay.to }) })
              setPayResult({ ...r, to: pay.to || pay.upi || 'recipient' })
              setSelected(r)
            }, 'Sending…', 'Payment checked by FraudShield.') }}>
              <label>Customer<select value={pay.customer_id || ''}
                onChange={e => { const c = customers.find(x => x.id === +e.target.value)
                  setPay({ ...pay, customer_id: c?.id || null, to: c?.name || pay.to }) }}>
                <option value="">Walk-in / no customer</option>
                {customers.map(c => <option key={c.id} value={c.id}>{c.name} · {c.city}</option>)}
              </select></label>
              <label>To (name)<input required value={pay.to} placeholder="e.g. Swiggy"
                onChange={e => setPay({ ...pay, to: e.target.value })} /></label>
              <label>UPI ID<input value={pay.upi} placeholder="name@okbank"
                onChange={e => setPay({ ...pay, upi: e.target.value })} /></label>
              <label>Amount ₹<input type="number" min="1" required value={pay.amount}
                onChange={e => setPay({ ...pay, amount: +e.target.value })} /></label>
              <label>Category<select value={pay.category}
                onChange={e => setPay({ ...pay, category: e.target.value })}>
                {['grocery','fuel','electronics','travel','crypto','luxury','food','pharmacy']
                  .map(m => <option key={m}>{m}</option>)}</select></label>
              <label>Note<input value={pay.note} placeholder="optional"
                onChange={e => setPay({ ...pay, note: e.target.value })} /></label>
              <button className="cta" disabled={!!busy}>
                {busy === 'Sending…' ? 'Sending…' : `Send ₹${Number(pay.amount).toLocaleString('en-IN')} & check`}</button>
            </form>
            {payResult && <div className={`pay-result ${payResult.decision}`}>
              <b>{payResult.decision === 'block' ? '⛔ Blocked — fraud risk'
                : payResult.decision === 'review' ? '⚠ Sent for review'
                : '✓ Payment successful'}</b>
              <span> {inr(payResult.amount)} to {payResult.to} · tx #{payResult.id} ·
                score {fmtScore(payResult.risk_score)} ({payResult.risk_level})
                {payResult.is_important ? ` · ★ Important: ${payResult.anomaly_reasons}` : ''}</span>
              <button onClick={() => { setShowAdd(false); setTab('transactions') }}>View transaction</button>
            </div>}
          </div>
          <div className="shot-box">
            <label className="shot-label">Extract from payment screenshot
              <input type="file" accept="image/*" onChange={async e => {
                const file = e.target.files?.[0]; if (!file) return
                setShot({ url: URL.createObjectURL(file), name: file.name })
                setExtracted(null); setOcrPct(0)
                try {
                  const r = await extractFromScreenshot(file, setOcrPct)
                  setExtracted(r)
                  setForm(f => ({ ...f,
                    ...(r.amount ? { amount: r.amount } : {}),
                    ...(r.merchant ? { merchant: r.merchant } : {}),
                    ...(r.hour != null ? { hour: r.hour } : {}),
                    ...(r.card_last4 ? { card_last4: r.card_last4 } : {}) }))
                  setToast('Extracted from screenshot — check fields, then Add & score.')
                  setTimeout(() => setToast(''), 5000)
                } catch (err) { setError(`Screenshot extract failed: ${err.message}`) }
                finally { setOcrPct(null) }
              }} /></label>
            <p className="muted">UPI / bank / wallet screenshot. OCR runs in your browser — image is not uploaded.</p>
            {shot && <img className="shot-preview" src={shot.url} alt={shot.name} />}
            {ocrPct != null && <p className="muted">Reading screenshot… {ocrPct}%</p>}
            {extracted && <div className="extracted">
              {[['Amount', extracted.amount ? inr(extracted.amount) : null],
                ['Type', extracted.type], ['Mode', extracted.mode],
                ['Bank / App', extracted.bank_app], ['Merchant', extracted.merchant],
                ['Payee', extracted.payee], ['From', extracted.from],
                ['UPI ID', extracted.upi_id], ['Date', extracted.date],
                ['Time', extracted.time], ['Hour', extracted.hour],
                ['Card', extracted.card_last4], ['Account', extracted.account_last4],
                ['Balance', extracted.balance ? inr(extracted.balance) : null],
                ['Status', extracted.status], ['Reference', extracted.reference]]
                .filter(([, v]) => v != null && v !== '')
                .map(([k, v]) => <span className="chip" key={k}>{k}: <b>{v}</b></span>)}
              {!extracted.amount && <span className="muted">No amount found — fill manually below.</span>}
            </div>}
          </div>
          <form onSubmit={e => { scoreTx(e); setShowAdd(false) }} className="form">
            <label>Amount ₹<input type="number" min="1" required value={form.amount}
              onChange={e => setForm({ ...form, amount: +e.target.value })} /></label>
            <label>Hour<input type="number" min="0" max="23" value={form.hour}
              onChange={e => setForm({ ...form, hour: +e.target.value })} /></label>
            <label>Merchant<select value={form.merchant}
              onChange={e => setForm({ ...form, merchant: e.target.value })}>
              {['grocery','fuel','electronics','travel','crypto','luxury','food','pharmacy']
                .map(m => <option key={m}>{m}</option>)}</select></label>
            <label>Card last 4<input pattern="[0-9]{4}" maxLength="4" value={form.card_last4}
              onChange={e => setForm({ ...form, card_last4: e.target.value })} /></label>
            <label>Velocity /1h<input type="number" min="0" value={form.velocity_1h}
              onChange={e => setForm({ ...form, velocity_1h: +e.target.value })} /></label>
            <label>Distance km<input type="number" min="0" value={form.distance_km}
              onChange={e => setForm({ ...form, distance_km: +e.target.value })} /></label>
            <label>Card age days<input type="number" min="0" value={form.card_age_days}
              onChange={e => setForm({ ...form, card_age_days: +e.target.value })} /></label>
            <label>Failed attempts<input type="number" min="0" value={form.failed_attempts}
              onChange={e => setForm({ ...form, failed_attempts: +e.target.value })} /></label>
            {[['country_mismatch','Country mismatch'],['new_device','New device'],
              ['is_international','International']].map(([k, label]) =>
              <label key={k} className="check"><input type="checkbox" checked={form[k]}
                onChange={e => setForm({ ...form, [k]: e.target.checked })} />{label}</label>)}
            <button className="cta" disabled={!!busy}>
              {busy === 'Scoring…' ? 'Scoring…' : 'Add & score transaction'}</button>
          </form>
        </section></div>}
    </main>
  </div></>
}
