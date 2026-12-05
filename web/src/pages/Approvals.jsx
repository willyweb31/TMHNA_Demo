import { useCallback, useEffect, useState } from 'react'
import { ops } from '../lib/supabase'

const money = (n) =>
  n == null ? 'n/a' : Number(n).toLocaleString('en-US', { style: 'currency', currency: 'USD' })

// Approvals queue: proposals the gate sent to a human in the current demo session.
// TODO: Approve / Reject / Override = insert into ops.approvals, show the DB error verbatim
// (SoD, limits, override checks), then POST the proposal's resume_url. Add Realtime.
export default function Approvals() {
  const [rows, setRows] = useState([])
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    const { data: session, error: sErr } = await ops()
      .from('demo_session')
      .select('id')
      .order('id', { ascending: false })
      .limit(1)
      .single()
    if (sErr) {
      setError(sErr.message)
      setLoading(false)
      return
    }
    const { data, error } = await ops()
      .from('proposed_transactions')
      .select('id, run_id, origin, action, payload, evidence, est_value, gate_tier, gate_reasons, status, proposed_by, created_at')
      .eq('demo_session_id', session.id)
      .eq('status', 'awaiting_approval')
      .order('created_at', { ascending: false })
    setError(error?.message ?? null)
    setRows(data ?? [])
    setLoading(false)
  }, [])

  useEffect(() => {
    load()
  }, [load])

  return (
    <section className="page">
      <div className="page-head">
        <h1>Approvals</h1>
        <button type="button" className="btn-ghost-dark" onClick={load} disabled={loading}>
          Refresh
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {!loading && !error && rows.length === 0 && <p className="muted">Nothing is waiting for a decision.</p>}
      {rows.map((p) => (
        <article key={p.id} className="panel proposal">
          <div className="proposal-head">
            <span className={`tier tier-${p.gate_tier}`}>{p.gate_tier}</span>
            <strong>{p.action}</strong>
            <span>{money(p.est_value)}</span>
            <span className="muted">by {p.proposed_by}</span>
          </div>
          <ul className="reasons">
            {(p.gate_reasons ?? []).map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          <p className="muted">{(p.evidence ?? []).length} evidence item(s) · run {p.run_id.slice(0, 8)}</p>
        </article>
      ))}
    </section>
  )
}
