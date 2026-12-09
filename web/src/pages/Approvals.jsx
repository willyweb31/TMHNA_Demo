import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import {
  formatActionLabel,
  formatActorFriendly,
  formatCheckLabel,
  formatDateTime,
  formatGateReasonSummary,
  formatMoney,
  formatStatusLabel,
  isDevMode,
  plantFriendlyName,
  resolveProfileName,
  sourceLabel,
} from '../lib/format'
import { resetMockDemo, submitMockDecision, useMockDemo } from '../lib/mockStore'
import { ops, supabase } from '../lib/supabase'
import {
  FLEET_APPROVALS_ONE_OF_TWO,
  FLEET_PROPOSAL,
  FLEET_PROPOSAL_BAD_DATE,
  MOCK_MODE,
  S4_OVERBOOK_ERROR,
} from '../mocks'

function getConfirmedDate(proposal) {
  if (proposal.s4_document?.confirmed_delivery_date) {
    return proposal.s4_document.confirmed_delivery_date
  }
  const lines = proposal.final_payload?.lines ?? proposal.payload?.lines ?? []
  if (lines.length === 0) return null
  return lines.reduce((latest, l) => {
    if (!l.confirmed_delivery_date) return latest
    return !latest || l.confirmed_delivery_date > latest ? l.confirmed_delivery_date : latest
  }, null)
}

function S4DocumentBanner({ doc }) {
  if (!doc) return null
  return (
    <div className="banner banner-success">
      <div>
        <strong>Posted to ERP</strong>
        <span className="muted-sm" style={{ color: '#14532d', marginLeft: '0.6rem' }}>
          {doc.sales_order && (
            <>
              Sales order <span className="mono nowrap">#{doc.sales_order}</span>
              {doc.items != null ? ` · ${doc.items} lines` : ''}
              {doc.confirmed_delivery_date ? (
                <>
                  {' '}
                  · Confirmed <span className="mono nowrap">{doc.confirmed_delivery_date}</span>
                </>
              ) : null}
            </>
          )}
          {doc.maintenance_order && (
            <>
              Maintenance order <span className="mono nowrap">#{doc.maintenance_order}</span>
              {doc.reservations?.length ? ` · Reservation ${doc.reservations.join(', ')}` : ''}
            </>
          )}
        </span>
      </div>
    </div>
  )
}

function getCompactDocText(doc) {
  if (!doc) return null
  if (doc.sales_order) return `SO #${doc.sales_order}`
  if (doc.maintenance_order) return `MO #${doc.maintenance_order}`
  return null
}

function ProposalCard({
  proposal, approvals, profilesMap, onDecide, feedback, busy, primary, showPresets, previewOnly,
}) {
  const detailsId = useId()
  const [expanded, setExpanded] = useState(false)
  const [comment, setComment] = useState('')
  const [overrideOpen, setOverrideOpen] = useState(false)
  const [overrideText, setOverrideText] = useState(() => JSON.stringify(proposal.payload, null, 2))
  const [parseError, setParseError] = useState(null)

  const payload = proposal.final_payload ?? proposal.payload ?? {}
  const isSalesOrder = proposal.action === 'create_sales_order'
  const isServiceOrder = proposal.action === 'service_order_bundle'
  const isAwaiting = proposal.status === 'awaiting_approval'
  const confirmedDate = isSalesOrder ? getConfirmedDate(proposal) : null
  const requestedDate = payload.requested_delivery_date
  const meetsRequested = confirmedDate && requestedDate ? confirmedDate <= requestedDate : null
  const checks = proposal.checks ?? []
  const passedChecks = checks.filter((c) => c.pass).length
  const approveCount = approvals.filter((a) => a.decision === 'approve' || a.decision === 'override').length
  const compactDoc = getCompactDocText(proposal.s4_document)

  function openOverride() {
    setOverrideText(JSON.stringify(payload, null, 2))
    setParseError(null)
    setOverrideOpen((v) => !v)
  }

  function applyOverridePreset(patchFn) {
    if (!MOCK_MODE || !showPresets) return
    try {
      const current = JSON.parse(overrideText)
      setOverrideText(JSON.stringify(patchFn(current), null, 2))
      setParseError(null)
    } catch {
      setOverrideText(JSON.stringify(patchFn(structuredClone(payload)), null, 2))
      setParseError(null)
    }
  }

  async function handleOverrideSubmit() {
    let parsed
    try {
      parsed = JSON.parse(overrideText)
    } catch (err) {
      setParseError(`Invalid JSON payload: ${err.message}`)
      return
    }
    setParseError(null)
    const ok = await onDecide({
      proposal,
      decision: 'override',
      comment,
      overridePayload: parsed,
    })
    if (ok) setOverrideOpen(false)
  }

  return (
    <article className="proposal-card">
      {/* Top Header */}
      <div className="proposal-head">
        <div>
          <div className="proposal-title-row">
            <span className={`tier tier-${proposal.gate_tier}`}>{proposal.gate_tier}</span>
            <h2 className="proposal-action-name">{formatActionLabel(proposal.action)}</h2>
            <span className={`status-pill status-${proposal.status}`}>{formatStatusLabel(proposal.status)}</span>
            {compactDoc && <span className="muted-sm mono nowrap">{compactDoc}</span>}
            {proposal.gate_tier === 'dual' && isAwaiting && (
              <span className="origin-pill">{Math.min(approveCount, 2)} of 2 approvals</span>
            )}
          </div>
        </div>

        <div className="proposal-value-block">
          <div className="proposal-value num nowrap">{formatMoney(proposal.est_value)}</div>
          <div className="muted-xs">Verified total</div>
        </div>
      </div>

      {/* One-line plain-English reason + check summary + expand toggle */}
      <div className="proposal-summary-line">
        <div className="proposal-reason-text">{formatGateReasonSummary(proposal)}</div>
        <div className="proposal-checks-summary">
          <span className="muted-sm nowrap">
            {passedChecks} of {checks.length} checks passed
          </span>
          <button
            type="button"
            className="btn-text"
            aria-expanded={expanded}
            aria-controls={detailsId}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? 'Hide details' : 'Show details'}
          </button>
        </div>
      </div>

      <div hidden={!expanded} id={detailsId}>
        {expanded && (
          <div className="expanded-section">
            <div className="proposal-meta">
              <span>Proposed by {formatActorFriendly(proposal.proposed_by)}</span>
              {proposal.requested_by && (
                <span>· For {resolveProfileName(proposal.requested_by, profilesMap)}</span>
              )}
              <span className="nowrap">· {formatDateTime(proposal.created_at)}</span>
            </div>

            <div className="proposal-identities muted-sm">
              {checks.length > 0 && <span>Checked by the Jidoka gate</span>}
              {proposal.s4_document && <span>Posted through the S/4 gateway</span>}
            </div>
            {proposal.gate_tier === 'dual' && (
              <div className="detail-section">
                <div className="detail-section-head">
                  <h3>Dual-approval progress ({Math.min(approveCount, 2)} of 2)</h3>
                  <span className="muted-xs">Two different authorized approvers required</span>
                </div>
                <div className="dual-inline-slots">
                  {[0, 1].map((idx) => {
                    const rec = approvals[idx]
                    return (
                      <div key={idx}>
                        <strong>Approver {idx + 1}:</strong>{' '}
                        {rec ? (
                          <>
                            {resolveProfileName(rec.approver, profilesMap)} · {rec.decision} ·{' '}
                            <span className="nowrap muted-xs">{formatDateTime(rec.decided_at)}</span>
                            {rec.comment ? ` · “${rec.comment}”` : ''}
                          </>
                        ) : (
                          <span className="muted-sm">
                            {idx === 1 && approvals[0] ? 'Must be a different approver' : 'Pending'}
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="detail-grid-2">
              {/* Left: Lines / Parts + Evidence */}
              <div className="detail-section">
                <div className="detail-section-head">
                  <h3>{isSalesOrder ? 'Order lines & delivery' : 'Service scope & parts'}</h3>
                  {proposal.final_payload && <span className="status-pill status-executed">Overridden</span>}
                </div>

                {isSalesOrder && (
                  <>
                    <div className="kv-grid">
                      <div className="kv-item">
                        <span className="kv-label">Account</span>
                        <span className="kv-val mono nowrap">{payload.sold_to ?? '—'}</span>
                      </div>
                      <div className="kv-item">
                        <span className="kv-label">Region</span>
                        <span className="kv-val">{payload.ship_to_region ?? '—'}</span>
                      </div>
                      <div className="kv-item">
                        <span className="kv-label">Requested</span>
                        <span className="kv-val mono nowrap">{requestedDate ?? '—'}</span>
                      </div>
                      <div className="kv-item">
                        <span className="kv-label">Confirmed</span>
                        <span className="kv-val delivery-value">
                          <span className="mono nowrap">{confirmedDate ?? '—'}</span>
                          {meetsRequested !== null && (
                            <span className={`meets-badge ${meetsRequested ? 'meets-yes' : 'meets-no'}`}>
                              {meetsRequested ? 'Meets need-by' : 'Misses need-by'}
                            </span>
                          )}
                        </span>
                      </div>
                    </div>

                    <div className="table-scroll" role="region" aria-label="Order lines" tabIndex={0}>
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Model</th>
                            <th>Plant</th>
                            <th>Source</th>
                            <th>Prod. week</th>
                            <th>Qty</th>
                            <th>Confirmed</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(payload.lines ?? []).map((ln, idx) => (
                            <tr key={`${ln.plant}-${ln.source}-${ln.production_week ?? 'stk'}-${idx}`}>
                              <td className="mono nowrap">{ln.model}</td>
                              <td className="nowrap">
                                {plantFriendlyName(ln.plant)}{' '}
                                <span className="muted-xs mono">{ln.plant}</span>
                              </td>
                              <td>
                                <span className={`source-chip ${ln.source === 'stock' ? 'source-s4_stock' : ''}`}>
                                  {ln.source}
                                </span>
                              </td>
                              <td className="mono nowrap">{ln.production_week ?? 'In stock'}</td>
                              <td className="mono num nowrap">{ln.quantity}</td>
                              <td className="mono nowrap">{ln.confirmed_delivery_date}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}

                {isServiceOrder && (
                  <>
                    <div className="kv-grid">
                      <div className="kv-item">
                        <span className="kv-label">Truck</span>
                        <span className="kv-val mono nowrap">{payload.equipment ?? '—'}</span>
                      </div>
                      <div className="kv-item">
                        <span className="kv-label">Fault code</span>
                        <span className="kv-val mono nowrap">{payload.fault_code ?? '—'}</span>
                      </div>
                      <div className="kv-item">
                        <span className="kv-label">Labor</span>
                        <span className="kv-val mono num nowrap">{payload.labor_hours ?? '—'} h</span>
                      </div>
                      <div className="kv-item">
                        <span className="kv-label">Priority</span>
                        <span className="kv-val">P{payload.priority ?? '—'}</span>
                      </div>
                    </div>
                    {payload.description && <p className="muted-sm">{payload.description}</p>}

                    <div className="table-scroll" role="region" aria-label="Service parts" tabIndex={0}>
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Part</th>
                            <th>Plant</th>
                            <th>Qty</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(payload.parts ?? []).map((pt, idx) => (
                            <tr key={`${pt.product}-${pt.plant}-${idx}`}>
                              <td className="mono nowrap">{pt.product}</td>
                              <td className="nowrap">
                                {plantFriendlyName(pt.plant)}{' '}
                                <span className="muted-xs mono">{pt.plant}</span>
                              </td>
                              <td className="mono num nowrap">{pt.quantity}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}

                <div>
                  <div className="kv-label" style={{ marginBottom: '0.35rem' }}>
                    Supporting evidence ({(proposal.evidence ?? []).length})
                  </div>
                  <ul className="evidence-list">
                    {(proposal.evidence ?? []).map((ev, idx) => (
                      <li key={`${ev.ref}-${idx}`} className="evidence-item">
                        <span className={`source-chip source-${ev.source}`}>{sourceLabel(ev.source)}</span>
                        <span>{ev.excerpt}</span>
                        <span className="muted-xs mono">{ev.ref}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Right: Deterministic Checks & Technical Metadata */}
              <div className="detail-section">
                <div className="detail-section-head">
                  <h3>Automated gate checks</h3>
                  <span className={`status-pill ${passedChecks === checks.length ? 'status-executed' : 'status-failed'}`}>
                    {passedChecks}/{checks.length} passed
                  </span>
                </div>

                <ul className="check-list">
                  {checks.map((c) => (
                    <li key={c.check} className="check-item">
                      <span className={`check-icon ${c.pass ? 'pass' : 'fail'}`} aria-hidden="true">
                        {c.pass ? '✓' : '✕'}
                      </span>
                      <div>
                        <strong>{formatCheckLabel(c.check)}</strong>{' '}
                        <code className="muted-xs nowrap">{c.check}</code>
                        <div className="muted-sm">{c.detail}</div>
                      </div>
                    </li>
                  ))}
                </ul>

                {(proposal.gate_reasons ?? []).length > 0 && (
                  <div className="gate-reasons-plain">
                    <div className="kv-label">Jidoka gate reasons</div>
                    <ul className="reasons">
                      {proposal.gate_reasons.map((r) => (
                        <li key={r}>{r}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="muted-xs mono">
                  {proposal.action} · run {proposal.run_id?.slice(0, 8)}
                  {proposal.agent_cost_estimate_usd != null
                    ? ` · agent estimate ${formatMoney(proposal.agent_cost_estimate_usd)}`
                    : ''}
                </div>
              </div>
            </div>
            <S4DocumentBanner doc={proposal.s4_document} />
          </div>
        )}
      </div>

      {/* S/4 Execution or Failure Banner */}
      {proposal.status === 'failed' && proposal.error && (
        <div className="banner banner-refusal">
          <div>
            <strong>Execution refused:</strong> <span className="mono">{proposal.error}</span>
          </div>
        </div>
      )}

      {/* Decision Actions: NEVER hidden or disabled by persona/limit */}
      {isAwaiting && previewOnly && (
        <p className="muted-sm">Preview only. Open Live Queue to submit a decision.</p>
      )}
      {isAwaiting && !previewOnly && (
        <div className="decision-area">
          <div className="decision-row">
            <input
              type="text"
              className="input decision-comment"
              aria-label="Decision comment (optional)"
              placeholder="Add comment (optional)"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              disabled={busy}
            />
            <button
              type="button"
              className={`btn ${primary ? 'btn-primary' : 'btn-dark'}`}
              disabled={busy}
              onClick={() => onDecide({ proposal, decision: 'approve', comment })}
            >
              {busy ? 'Submitting…' : 'Approve'}
            </button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={openOverride}>
              {overrideOpen ? 'Close override' : 'Override'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => onDecide({ proposal, decision: 'reject', comment })}
            >
              Reject
            </button>
          </div>

          {overrideOpen && (
            <div className="override-box">
              <div className="page-head" style={{ alignItems: 'center' }}>
                <div>
                  <strong>Override payload</strong>
                  <p className="muted-sm">
                    The database re-checks all rules and dollar limits on the modified payload before accepting.
                  </p>
                </div>
                {showPresets && isServiceOrder && (
                  <div className="page-actions">
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={() =>
                        applyOverridePreset((p) => ({
                          ...p,
                          parts: [{ product: 'TY-TM-5500R', plant: 'COL1', quantity: 1 }],
                        }))
                      }
                    >
                      Preset: Reman TY-TM-5500R
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={() =>
                        applyOverridePreset((p) => ({
                          ...p,
                          parts: [{ product: 'RY-DM-7500', plant: 'COL1', quantity: 1 }],
                        }))
                      }
                    >
                      Preset: Invalid part RY-DM-7500
                    </button>
                  </div>
                )}
              </div>
              <textarea
                rows={6}
                aria-label="Override payload"
                className="textarea mono"
                style={{ fontSize: '0.84rem' }}
                value={overrideText}
                onChange={(e) => setOverrideText(e.target.value)}
              />
              {parseError && <p className="error">{parseError}</p>}
              <div className="page-actions">
                <button type="button" className="btn btn-dark" disabled={busy} onClick={handleOverrideSubmit}>
                  Submit override
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => setOverrideOpen(false)}>
                  Cancel
                </button>
              </div>
            </div>
          )}

          {feedback && (
            <div className={`banner ${feedback.kind === 'error' ? 'banner-refusal' : 'banner-success'}`} role="status">
              <div>
                <strong>{feedback.kind === 'error' ? 'Database refused:' : 'Decision recorded:'}</strong>{' '}
                <span>{feedback.message}</span>
              </div>
            </div>
          )}
        </div>
      )}

      {!isAwaiting && feedback && (
        <div className={`banner ${feedback.kind === 'error' ? 'banner-refusal' : 'banner-success'}`} role="status">
          <div>
            <strong>{feedback.kind === 'error' ? 'Database refused:' : 'Decision recorded:'}</strong>{' '}
            <span>{feedback.message}</span>
          </div>
        </div>
      )}
    </article>
  )
}

export default function Approvals() {
  const { session, profile } = useAuth()
  const location = useLocation()
  const devChrome = isDevMode(location.search)
  const mockSnap = useMockDemo()

  const [rows, setRows] = useState([])
  const [approvalsMap, setApprovalsMap] = useState({})
  const [profilesMap, setProfilesMap] = useState({})
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(!MOCK_MODE)
  const [busyId, setBusyId] = useState(null)
  const [feedbackById, setFeedbackById] = useState({})
  const [filter, setFilter] = useState('all')
  const [demoPreview, setDemoPreview] = useState('live')
  const preview = MOCK_MODE && devChrome ? demoPreview : 'live'

  useEffect(() => {
    if (!devChrome) setDemoPreview('live')
  }, [devChrome])

  // Only the first load shows "Loading…". Realtime refreshes run in the background so open cards
  // stay open and a half-typed comment or override isn't lost when someone else acts.
  const loadedOnce = useRef(false)
  const load = useCallback(async () => {
    if (MOCK_MODE) {
      setError(null)
      setLoading(false)
      return
    }
    if (!loadedOnce.current) setLoading(true)
    const { data: demoSess, error: sErr } = await ops()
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

    const { data: proposalsData, error: pErr } = await ops()
      .from('proposed_transactions')
      .select(
        'id, run_id, origin, action, payload, final_payload, worker_statuses, evidence, agent_cost_estimate_usd, est_value, checks, gate_tier, gate_reasons, status, proposed_by, requested_by, resume_url, s4_document, error, created_at, executed_at',
      )
      .eq('demo_session_id', demoSess.id)
      .order('created_at', { ascending: false })

    if (pErr) {
      setError(pErr.message)
      setLoading(false)
      return
    }

    const ids = (proposalsData ?? []).map((r) => r.id)
    let nextApprovals = {}
    if (ids.length > 0) {
      const { data: appData } = await ops()
        .from('approvals')
        .select('id, proposal_id, approver, decision, comment, override_payload, decided_at')
        .in('proposal_id', ids)
        .order('decided_at', { ascending: true })
      for (const a of appData ?? []) {
        if (!nextApprovals[a.proposal_id]) nextApprovals[a.proposal_id] = []
        nextApprovals[a.proposal_id].push(a)
      }
    }

    const { data: profData } = await ops().from('profiles').select('user_id, display_name')
    const nextProfMap = {}
    for (const pr of profData ?? []) {
      nextProfMap[pr.user_id] = pr.display_name
    }

    setRows(proposalsData ?? [])
    setApprovalsMap(nextApprovals)
    setProfilesMap(nextProfMap)
    setError(null)
    setLoading(false)
    loadedOnce.current = true
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (MOCK_MODE || !supabase) return
    const channel = supabase
      .channel('approvals-live')
      .on('postgres_changes', { event: '*', schema: 'ops', table: 'proposed_transactions' }, () => load())
      .on('postgres_changes', { event: '*', schema: 'ops', table: 'approvals' }, () => load())
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [load])

  async function handleDecide({ proposal, decision, comment, overridePayload }) {
    setBusyId(proposal.id)

    if (MOCK_MODE) {
      const res = submitMockDecision({
        proposalId: proposal.id,
        decision,
        comment,
        overridePayload,
        profile,
      })
      setFeedbackById((prev) => ({
        ...prev,
        [proposal.id]: res.error
          ? { kind: 'error', message: res.error.message }
          : { kind: 'success', message: res.message },
      }))
      setBusyId(null)
      return !res.error
    }

    const insertRow = {
      proposal_id: proposal.id,
      decision,
      comment: comment?.trim() || null,
      ...(decision === 'override' && overridePayload ? { override_payload: overridePayload } : {}),
    }

    const { error: insErr } = await ops().from('approvals').insert(insertRow)
    if (insErr) {
      setFeedbackById((prev) => ({
        ...prev,
        [proposal.id]: { kind: 'error', message: insErr.message },
      }))
      setBusyId(null)
      return false
    }

    // Wake the gateway only once the DB says the decision is final. A Wait node resumes
    // once: calling it after the first of two approvals would end the run before the
    // second approver acts, and the order would never post.
    const { data: fresh } = await ops()
      .from('proposed_transactions')
      .select('status')
      .eq('id', proposal.id)
      .single()
    const decided = fresh && ['approved', 'rejected'].includes(fresh.status)

    let resumeMessage = decided
      ? `Decision "${decision}" recorded.`
      : 'Approval recorded (1 of 2). A second, different approver is needed before it posts.'
    if (decided && proposal.resume_url) {
      try {
        // A "simple" CORS request (text/plain, no Authorization header), so the browser sends
        // it without a preflight: n8n's Wait-node URLs may not answer preflights. No auth is
        // needed here because the database re-checks the approval before anything posts
        // (calling resume_url without a valid approval writes nothing). WF9's reply adds
        // Access-Control-Allow-Origin so this page can read the result.
        const res = await fetch(proposal.resume_url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          body: JSON.stringify({ proposal_id: proposal.id }),
        })
        if (res.ok) {
          const body = await res.json().catch(() => ({}))
          if (body.s4_document?.sales_order) {
            resumeMessage = `Approved and posted: Sales Order #${body.s4_document.sales_order}`
          } else if (body.s4_document?.maintenance_order) {
            const reservations = body.s4_document.reservations ?? []
            resumeMessage = `Approved and posted: Maintenance Order #${body.s4_document.maintenance_order}` +
              (reservations.length ? ` (parts reservation #${reservations.join(', #')})` : '')
          } else if (body.status === 'rejected') {
            resumeMessage = 'Rejected. Nothing was posted.'
          } else if (body.status) {
            resumeMessage = `Recorded (${body.status}).`
          }
        } else {
          resumeMessage = `Decision recorded, but the gateway did not respond (HTTP ${res.status}). Check n8n.`
        }
      } catch {
        resumeMessage = 'Decision recorded, but the gateway could not be reached. Check n8n.'
      }
    }

    setFeedbackById((prev) => ({
      ...prev,
      [proposal.id]: { kind: 'success', message: resumeMessage },
    }))
    await load()
    setBusyId(null)
    return true
  }

  const activeData = useMemo(() => {
    if (!MOCK_MODE) {
      return { proposals: rows, approvalsById: approvalsMap, isLoading: loading, activeError: error }
    }
    if (preview === 'loading') {
      return { proposals: [], approvalsById: {}, isLoading: true, activeError: null }
    }
    if (preview === 'error') {
      return {
        proposals: [],
        approvalsById: {},
        isLoading: false,
        activeError: 'Connection timeout reading ops.proposed_transactions from Supabase.',
      }
    }
    if (preview === 'empty') {
      return { proposals: [], approvalsById: {}, isLoading: false, activeError: null }
    }
    if (preview === 'one_of_two') {
      return {
        proposals: [FLEET_PROPOSAL],
        approvalsById: { [FLEET_PROPOSAL.id]: FLEET_APPROVALS_ONE_OF_TWO },
        isLoading: false,
        activeError: null,
      }
    }
    if (preview === 'bad_date') {
      return {
        proposals: [FLEET_PROPOSAL_BAD_DATE],
        approvalsById: {},
        isLoading: false,
        activeError: null,
      }
    }
    if (preview === 'overbook') {
      return {
        proposals: [{ ...FLEET_PROPOSAL, status: 'failed', error: S4_OVERBOOK_ERROR }],
        approvalsById: { [FLEET_PROPOSAL.id]: FLEET_APPROVALS_ONE_OF_TWO },
        isLoading: false,
        activeError: null,
      }
    }
    return {
      proposals: mockSnap.proposals,
      approvalsById: mockSnap.approvalsByProposal,
      isLoading: false,
      activeError: null,
    }
  }, [preview, error, loading, mockSnap, rows, approvalsMap])

  const awaitingList = activeData.proposals.filter((p) => p.status === 'awaiting_approval')
  const completedList = activeData.proposals.filter((p) => p.status !== 'awaiting_approval')
  const visibleList =
    filter === 'awaiting' ? awaitingList : filter === 'completed' ? completedList : [...awaitingList, ...completedList]

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <h1>Approvals</h1>
          <p className="page-subtitle">
            The AI proposes; database rules assign the tier, verify capacity, and enforce limits and separation of duties.
          </p>
        </div>

        <div className="page-actions">
          {MOCK_MODE && devChrome && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                resetMockDemo()
                setFeedbackById({})
                setDemoPreview('live')
              }}
            >
              Reset Beat 4
            </button>
          )}
          <button
            type="button"
            className="btn-ghost-dark"
            onClick={() => {
              if (MOCK_MODE) setDemoPreview('live')
              load()
            }}
            disabled={activeData.isLoading}
          >
            Refresh
          </button>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="toolbar">
        <div className="segmented" role="tablist" aria-label="Proposal status filter">
          <button
            type="button"
            className={filter === 'all' ? 'active' : ''}
            onClick={() => setFilter('all')}
          >
            All ({activeData.proposals.length})
          </button>
          <button
            type="button"
            className={filter === 'awaiting' ? 'active' : ''}
            onClick={() => setFilter('awaiting')}
          >
            Awaiting decision ({awaitingList.length})
          </button>
          <button
            type="button"
            className={filter === 'completed' ? 'active' : ''}
            onClick={() => setFilter('completed')}
          >
            Auto-executed &amp; closed ({completedList.length})
          </button>
        </div>

        {profile && (
          <div className="muted-sm">
            Acting as <strong>{profile.display_name}</strong> ·{' '}
            {profile.can_approve ? `Limit ${formatMoney(profile.approval_limit)}` : 'No approval authority'}
          </div>
        )}
      </div>

      {/* Mock State Previewer (only when ?dev=1) */}
      {MOCK_MODE && devChrome && (
        <div className="demo-state-bar">
          <span className="demo-state-label">Mock States</span>
          {[
            ['live', 'Live Queue'],
            ['one_of_two', 'Dual: 1 of 2'],
            ['bad_date', 'Failed Date Check'],
            ['overbook', 'S/4 Overbook Error'],
            ['empty', 'Empty Queue'],
            ['loading', 'Loading'],
            ['error', 'Error + Retry'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`pill-btn ${demoPreview === key ? 'active' : ''}`}
              onClick={() => setDemoPreview(key)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {activeData.isLoading && (
        <div className="card">
          <p className="muted">Loading proposals and gate evaluations from database…</p>
        </div>
      )}

      {activeData.activeError && (
        <div className="banner banner-refusal">
          <div>
            <strong>{visibleList.length > 0 ? "Couldn't refresh (showing the last loaded list):" : 'Error loading approvals:'}</strong> {activeData.activeError}
          </div>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => {
              if (MOCK_MODE) setDemoPreview('live')
              load()
            }}
          >
            Retry
          </button>
        </div>
      )}

      {!activeData.isLoading && !activeData.activeError && visibleList.length === 0 && (
        <div className="empty-state">
          <h3>Nothing is waiting for a decision</h3>
          <p className="muted-sm">
            New proposals appear here automatically when a dealer confirms a fleet order or a telemetry fault exceeds the auto-approval threshold.
          </p>
        </div>
      )}

      {/* After a background refresh fails, keep the last loaded cards on screen (open cards and
          half-typed comments survive); only hide them when nothing has loaded yet */}
      {!activeData.isLoading &&
        (!activeData.activeError || visibleList.length > 0) &&
        visibleList.map((p) => (
          <ProposalCard
            key={`${preview}-${p.id}`}
            proposal={p}
            approvals={activeData.approvalsById[p.id] ?? []}
            profilesMap={profilesMap}
            onDecide={handleDecide}
            feedback={feedbackById[p.id]}
            busy={busyId === p.id}
            primary={p.id === awaitingList[0]?.id}
            showPresets={MOCK_MODE && devChrome}
            previewOnly={preview !== 'live'}
          />
        ))}
    </section>
  )
}
