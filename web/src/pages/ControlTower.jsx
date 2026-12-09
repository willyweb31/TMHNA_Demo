import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { formatActorFriendly, formatMoney, formatTime, isDevMode, resolveProfileName } from '../lib/format'
import { resetMockDemo, triggerMockTelemetry, useMockDemo } from '../lib/mockStore'
import { N8N_URL, ops, supabase } from '../lib/supabase'
import { MOCK_MODE, SIMULATOR_TRUCKS } from '../mocks'

const NO_LLM_ACTORS = new Set(['fog_node', 'event_router', 'jidoka_gate'])

function isDeterministicSystemRow(row) {
  if (row.kind !== 'audit' || row.actor_type !== 'system') return false
  if (NO_LLM_ACTORS.has(row.actor_id)) return true
  return String(row.actor_id ?? '').startsWith('s4_gateway')
}

function summarizeRunGroup(rows) {
  const first = rows[0]
  const last = rows[rows.length - 1]
  // An ignored (info-level) fault logs event_ignored instead of event_normalized; same title
  const normalized = rows.find((r) => r.action === 'event_normalized' || r.action === 'event_ignored')
  const ignored = rows.some((r) => r.action === 'event_ignored')
  const notRouted = rows.some((r) => r.action === 'not_routed')
  const gate = rows.find((r) => r.action === 'gate_evaluated')
  // The document that names the run is the order, not its parts reservation
  const created = rows.find((r) => r.action === 'create' && r.object_type !== 'reservation')
    ?? rows.find((r) => r.action === 'create')

  // Session-level audit rows (for example demo_reset) have no run_id; they get their own group
  let title = first.run_id ? `Run ${String(first.run_id).slice(0, 8)}` : 'Demo session'
  let triggerBadge = first.run_id ? 'Agent run' : 'Session'
  if (normalized) {
    const d = normalized.detail ?? {}
    title = `${d.source ?? 'Telemetry'} fault · ${d.equipment ?? ''} (${d.fault_code ?? ''})`
    triggerBadge = d.source ?? 'Telemetry'
  } else if (rows.some((r) => r.agent === 'chat_orchestrator' || String(r.actor_id).includes('chat_orchestrator'))) {
    const ordered = rows.some((r) => r.agent === 'order_placement' || r.action === 'gate_evaluated' || r.action === 'create')
    const askedOptions = rows.some((r) => r.agent === 'supply_planning_worker')
    title = ordered ? 'Sales order' : askedOptions ? 'Delivery options' : 'Dealer question'
    triggerBadge = 'Dealer chat'
  }

  // Chat turns that only answered (no proposal) are done, not "in progress"
  const answeredOnly = !gate && !created && rows.every((r) => r.kind === 'agent_run')
  let outcome = answeredOnly
    ? { label: 'Answered', cls: 'status-approved' }
    : { label: 'In progress', cls: 'status-awaiting_approval' }
  if (!first.run_id) outcome = { label: 'Reset', cls: 'status-approved' }
  if (ignored) outcome = { label: 'Dropped at intake', cls: 'status-approved' }
  else if (notRouted) outcome = { label: 'Not routed', cls: 'status-approved' }
  if (created) {
    const docLabel =
      created.object_type === 'sales_order'
        ? `Executed · SO #${created.object_id}`
        : `Executed · MO #${created.object_id}`
    outcome = { label: docLabel, cls: 'status-executed' }
  } else if (gate?.detail?.tier) {
    const t = gate.detail.tier
    if (t === 'auto') outcome = { label: 'Auto tier', cls: 'status-executed' }
    else if (t === 'single') outcome = { label: 'Awaiting single approval', cls: 'status-awaiting_approval' }
    else if (t === 'dual') outcome = { label: 'Awaiting dual approval', cls: 'status-awaiting_approval' }
    else outcome = { label: `Gate: ${t}`, cls: 'status-rejected' }
  }
  // A refused post or a rejection overrides the tier pill (no document was posted)
  if (!created && rows.some((r) => r.action === 'execute_failed')) outcome = { label: 'Posting refused', cls: 'status-rejected' }
  else if (!created && rows.some((r) => r.action === 'approval_reject')) outcome = { label: 'Rejected', cls: 'status-rejected' }

  return { title, triggerBadge, outcome, latestTs: last.ts }
}

// Audit 'create' rows carry the whole S/4 row; show only what a person cares about
const BUSINESS_FIELDS = ['sold_to', 'ship_to_region', 'requested_delivery_date', 'equipment', 'fault_code',
                         'product', 'plant', 'quantity', 'planned_labor_hours']
function pickBusinessFields(detail) {
  if (!detail || typeof detail !== 'object') return detail
  return Object.fromEntries(Object.entries(detail).filter(([k]) => BUSINESS_FIELDS.includes(k)))
}

function formatDetail(detail) {
  if (!detail || typeof detail !== 'object') return null
  // Skip empty values (an auto tier has no gate reasons) and the internal fog_node id
  const entries = Object.entries(detail).filter(([k, v]) =>
    v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0) && k !== 'fog_node' && k !== 'llm')
  if (entries.length === 0) return null
  return entries
    .map(([k, v]) => {
      if (k === 'value') return `value ${formatMoney(v)}`
      if (k === 'checks' && Array.isArray(v)) return `checks: ${v.filter((c) => c?.pass).length}/${v.length} passed`
      if (Array.isArray(v) && v.some((x) => x && typeof x === 'object')) return `${k}: ${v.length} item(s)`
      if (k === 'to') return `to: ${formatActorFriendly(v)}`
      if (Array.isArray(v)) return `${k}: ${v.join(', ')}`
      if (typeof v === 'object') return `${k}: ${JSON.stringify(v)}`
      return `${k}: ${v}`
    })
    .join(' · ')
}

function formatAuditHeadline(row) {
  switch (row.action) {
    case 'event_normalized':
      return 'Normalized truck telemetry event'
    case 'routed':
      return 'Routed fault to diagnostics assistant'
    case 'proposal_created':
      return 'Created transaction proposal'
    case 'gate_evaluated':
      return 'Jidoka gate set the approval tier'
    case 'demo_reset':
      return 'Demo reset: S/4 back to the seed; audit history kept'
    case 'event_ignored':
      return 'Dropped info-level fault at intake'
    case 'not_routed':
      return 'No route for this event type'
    case 'execute_failed':
      return 'Posting refused by S/4: nothing was written'
    case 'approval_approve':
      return 'Recorded approval'
    case 'approval_reject':
      return 'Recorded rejection'
    case 'approval_override':
      return 'Recorded payload override'
    case 'create':
      if (row.object_type === 'sales_order') return `Posted sales order #${row.object_id}`
      if (row.object_type === 'reservation') return `Reserved parts #${row.object_id}`
      return `Posted maintenance order #${row.object_id}`
    default:
      return row.action
  }
}

function StepRow({ row, profilesMap, devChrome }) {
  if (row.kind === 'agent_run') {
    // Workers like the supply planner log model "none (deterministic)": show them as No LLM
    const usesLlm = Boolean(row.model) && !String(row.model).startsWith('none')
    return (
      <div className={`step-row ${usesLlm ? 'step-agent' : 'step-deterministic'}`}>
        <div className="mono muted-xs nowrap">{formatTime(row.ts)}</div>
        <div>
          <div>
            {usesLlm ? (
              <span className="actor-badge actor-agent">LLM agent</span>
            ) : (
              <>
                <span className="actor-badge actor-system">System</span>
                <span className="no-llm-tag">No LLM</span>
              </>
            )}
          </div>
          <div style={{ fontWeight: 600, marginTop: '0.25rem' }}>{formatActorFriendly(row.agent)}</div>
          {devChrome && (
            <div className="muted-xs mono">
              <span className="nowrap">agent_runtime</span> / <span className="nowrap">{row.agent}</span>
            </div>
          )}
        </div>
        <div>
          <div>{row.summary || 'Completed agent step'}</div>
          <div className="muted-xs mono" style={{ marginTop: '0.2rem' }}>
            <span className="nowrap">{row.model}</span>
            {row.latency_ms != null && <> · <span className="nowrap">{row.latency_ms.toLocaleString()} ms</span></>}
            {row.input_tokens != null ? ` · ${row.input_tokens}→${row.output_tokens ?? 0} tok` : ''}
          </div>
        </div>
      </div>
    )
  }

  const isHuman = row.actor_type === 'human'
  const isAgent = row.actor_type === 'agent'
  const isNoLlm = isDeterministicSystemRow(row)

  const rowClass = isHuman ? 'step-human' : isAgent ? 'step-agent' : 'step-deterministic'
  const actorBadgeClass = isHuman ? 'actor-human' : isAgent ? 'actor-agent' : 'actor-system'
  const actorLabel = isHuman ? 'Human' : isAgent ? 'LLM agent' : 'System'
  const friendlyWho = isHuman ? resolveProfileName(row.actor_id, profilesMap) : formatActorFriendly(row.actor_id)
  const detailText = row.detail ? formatDetail(row.action === 'create' ? pickBusinessFields(row.detail) : row.detail) : null

  return (
    <div className={`step-row ${rowClass}`}>
      <div className="mono muted-xs nowrap">{formatTime(row.ts)}</div>
      <div>
        <div>
          <span className={`actor-badge ${actorBadgeClass}`}>{actorLabel}</span>
          {isNoLlm && <span className="no-llm-tag">No LLM</span>}
        </div>
        <div style={{ fontWeight: 600, marginTop: '0.25rem' }}>{friendlyWho}</div>
        {devChrome && !isHuman && friendlyWho !== row.actor_id && (
          <div className="muted-xs mono">
            {row.actor_id.split('/').map((part, index) => (
              <span key={index} className="nowrap">{index > 0 && <><wbr />/</>}{part}</span>
            ))}
          </div>
        )}
      </div>
      <div>
        <div>
          <span>{formatAuditHeadline(row)}</span>
        </div>
        {detailText && (
          <div className="muted-xs mono" style={{ marginTop: '0.2rem' }}>
            {detailText}
          </div>
        )}
      </div>
    </div>
  )
}

export default function ControlTower() {
  const { session } = useAuth()
  const location = useLocation()
  const devChrome = isDevMode(location.search)
  const mockSnap = useMockDemo()

  const [realActivity, setRealActivity] = useState([])
  const [profilesMap, setProfilesMap] = useState({})
  const [awaitingRealCount, setAwaitingRealCount] = useState(0)
  const [loading, setLoading] = useState(!MOCK_MODE)
  const [error, setError] = useState(null)

  const [selectedEquipment, setSelectedEquipment] = useState(SIMULATOR_TRUCKS[0].equipment)
  const [faultCode, setFaultCode] = useState(SIMULATOR_TRUCKS[0].default_fault)
  const [simBusy, setSimBusy] = useState(false)
  const [simNotice, setSimNotice] = useState(null)

  const selectedTruck = useMemo(
    () => SIMULATOR_TRUCKS.find((t) => t.equipment === selectedEquipment) ?? SIMULATOR_TRUCKS[0],
    [selectedEquipment],
  )

  function onPickTruck(equip) {
    setSelectedEquipment(equip)
    const found = SIMULATOR_TRUCKS.find((t) => t.equipment === equip)
    if (found) setFaultCode(found.default_fault)
  }

  // Only the first load shows "Loading…". Realtime events refresh in the background, so the
  // feed doesn't flash or jump while a run is filling in.
  const loadedOnce = useRef(false)
  const load = useCallback(async () => {
    if (MOCK_MODE) {
      setLoading(false)
      setError(null)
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

    const [{ data: auditRows, error: aErr }, { data: runRows, error: rErr }, { data: profRows }, { count: awaitCount }] =
      await Promise.all([
        ops()
          .from('audit_log')
          .select('id, ts, run_id, actor_type, actor_id, action, object_type, object_id, detail')
          .eq('demo_session_id', demoSess.id)
          .order('ts', { ascending: true }),
        ops()
          .from('agent_runs')
          // The one-line summary lives inside output (SPEC.md section 8); alias it back to `summary`
          .select('id, created_at, run_id, agent, model, latency_ms, input_tokens, output_tokens, summary:output->>summary')
          .eq('demo_session_id', demoSess.id)
          .order('created_at', { ascending: true }),
        ops().from('profiles').select('user_id, display_name'),
        ops()
          .from('proposed_transactions')
          .select('id', { count: 'exact', head: true })
          .eq('demo_session_id', demoSess.id)
          .eq('status', 'awaiting_approval'),
      ])

    if (aErr || rErr) {
      setError(aErr?.message || rErr?.message)
      setLoading(false)
      return
    }

    const combined = [
      ...(auditRows ?? []).map((r) => ({ ...r, kind: 'audit' })),
      ...(runRows ?? []).map((r) => ({ ...r, ts: r.created_at, kind: 'agent_run' })),
    ]

    const pMap = {}
    for (const p of profRows ?? []) pMap[p.user_id] = p.display_name

    setRealActivity(combined)
    setProfilesMap(pMap)
    setAwaitingRealCount(awaitCount ?? 0)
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
      .channel('control-tower-live')
      .on('postgres_changes', { event: '*', schema: 'ops', table: 'audit_log' }, () => load())
      .on('postgres_changes', { event: '*', schema: 'ops', table: 'agent_runs' }, () => load())
      .on('postgres_changes', { event: '*', schema: 'ops', table: 'events' }, () => load())
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [load])

  const activityRows = MOCK_MODE ? mockSnap.activity : realActivity
  const awaitingCount = MOCK_MODE
    ? mockSnap.proposals.filter((p) => p.status === 'awaiting_approval').length
    : awaitingRealCount

  const groupedRuns = useMemo(() => {
    const map = new Map()
    for (const row of activityRows) {
      const key = row.run_id ?? 'session'   // rows without a run (demo reset) group together
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(row)
    }
    const groups = [...map.entries()].map(([runId, rows]) => {
      const sortedRows = [...rows].sort((a, b) => String(a.ts).localeCompare(String(b.ts)))
      const meta = summarizeRunGroup(sortedRows)
      return { runId, rows: sortedRows, ...meta }
    })
    groups.sort((a, b) => String(b.latestTs).localeCompare(String(a.latestTs)))
    return groups
  }, [activityRows])

  const rawPayloadPreview = useMemo(() => {
    if (selectedTruck.source === 'iWAREHOUSE') {
      return {
        truckSerial: selectedTruck.equipment,
        eventCode: faultCode || selectedTruck.default_fault,
        eventTime: '2026-12-17T15:10:01Z',
        hourMeter: 6120,
        siteId: 'MUS-DC',
        operatorId: 'OP-2231',
      }
    }
    return {
      serialNumber: selectedTruck.equipment,
      dtc: faultCode || selectedTruck.default_fault,
      timestamp: 1797260531,
      hours: 8450.5,
      location: { site: 'COL-DC', zone: 'B' },
      operator: { badge: 'TMH-OP-0418' },
    }
  }, [selectedTruck, faultCode])

  async function sendTelemetry(sourceSystem) {
    setSimBusy(true)
    setSimNotice(null)

    if (MOCK_MODE) {
      const res = triggerMockTelemetry({
        sourceSystem,
        truck: selectedTruck,
        faultCode: faultCode.trim() || selectedTruck.default_fault,
      })
      setSimNotice({
        kind: 'success',
        text: `Accepted ${sourceSystem} fault for ${selectedTruck.equipment} (${faultCode || selectedTruck.default_fault}) · run ${res.run_id.slice(0, 8)}`,
      })
      setSimBusy(false)
      return
    }

    const endpoint = sourceSystem === 'iWAREHOUSE' ? `${N8N_URL}/telemetry/iwarehouse` : `${N8N_URL}/telemetry/myinsights`
    const payload =
      sourceSystem === 'iWAREHOUSE'
        ? {
            truckSerial: selectedTruck.equipment,
            eventCode: faultCode || selectedTruck.default_fault,
            eventTime: new Date().toISOString(),
            hourMeter: 6120,
            siteId: 'MUS-DC',
            operatorId: 'OP-2231',
          }
        : {
            serialNumber: selectedTruck.equipment,
            dtc: faultCode || selectedTruck.default_fault,
            timestamp: Math.floor(Date.now() / 1000),
            hours: 8450.5,
            location: { site: 'COL-DC', zone: 'B' },
            operator: { badge: 'TMH-OP-0418' },
          }

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: JSON.stringify(payload),
      })
      if (!res.ok) throw new Error(`Webhook returned ${res.status}`)
      const data = await res.json().catch(() => ({}))
      setSimNotice({
        kind: 'success',
        text: `${sourceSystem} fault accepted${data.run_id ? ` · run ${data.run_id}` : ''}.`,
      })
      await load()
    } catch (err) {
      setSimNotice({ kind: 'error', text: err.message })
    } finally {
      setSimBusy(false)
    }
  }

  async function handleResetDemo() {
    // Judges may be exploring in free time: confirm so nobody resets mid-flow by accident
    const ok = window.confirm(
      'Reset the demo? Stock, plant capacity and finished trucks return to the starting data, and open proposals and chats are cleared. The audit history is kept.',
    )
    if (!ok) return
    setSimBusy(true)
    setSimNotice(null)

    if (MOCK_MODE) {
      resetMockDemo()
      setSimNotice({ kind: 'success', text: 'Demo session restored to seeded baseline.' })
      setSimBusy(false)
      return
    }

    try {
      const res = await fetch(`${N8N_URL}/reset`, {
        method: 'POST',
        headers: {
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
      })
      if (!res.ok) throw new Error(`Reset returned ${res.status}`)
      const data = await res.json().catch(() => ({}))
      setSimNotice({
        kind: 'success',
        text: `Demo reset complete${data.demo_session_id ? ` (session #${data.demo_session_id})` : ''}.`,
      })
      await load()
    } catch (err) {
      setSimNotice({ kind: 'error', text: err.message })
    } finally {
      setSimBusy(false)
    }
  }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <h1>Control Tower</h1>
          <p className="page-subtitle">
            Live activity grouped by run (newest first). Deterministic routing and Jidoka gate checks are marked{' '}
            <strong>No LLM</strong>.
          </p>
        </div>

        <div className="page-actions">
          <Link
            to={`/approvals${location.search}`}
            className="btn btn-primary"
            style={{ textDecoration: 'none' }}
          >
            Approvals queue ({awaitingCount} awaiting) →
          </Link>
          <button type="button" className="btn-ghost-dark" onClick={load} disabled={loading}>
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="banner banner-refusal">
          <div>
            <strong>Error loading activity feed:</strong> {error}
          </div>
          <button type="button" className="btn btn-sm btn-secondary" onClick={load}>
            Retry
          </button>
        </div>
      )}

      <div className="grid-2">
        {/* Left: Live Activity Feed grouped by run_id */}
        <div className="sim-stack">
          {loading && (
            <div className="card">
              <p className="muted">Loading activity feed…</p>
            </div>
          )}

          {!loading && !error && groupedRuns.length === 0 && (
            <div className="empty-state">
              <h3>No activity in this demo session yet</h3>
              <p className="muted-sm">Send a truck fault from the simulator or start a fleet order in Assistant.</p>
            </div>
          )}

          {!loading &&
            groupedRuns.map((group) => (
              <section key={group.runId} className="run-group">
                <div className="run-group-head">
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <span className="origin-pill">{group.triggerBadge}</span>
                      <strong style={{ fontSize: '1rem' }}>{group.title}</strong>
                    </div>
                    <div className="muted-xs mono" style={{ marginTop: '0.25rem' }}>
                      {group.runId === 'session' ? '' : `run ${group.runId.slice(0, 8)} · `}{group.rows.length} steps
                    </div>
                  </div>
                  <span className={`status-pill ${group.outcome.cls}`}>{group.outcome.label}</span>
                </div>

                <div className="step-list">
                  {group.rows.map((row, idx) => (
                    <StepRow key={`${row.kind}-${row.ts}-${idx}`} row={row} profilesMap={profilesMap} devChrome={devChrome} />
                  ))}
                </div>
              </section>
            ))}
        </div>

        {/* Right: Device Simulator & Reset */}
        <aside className="sim-stack">
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div className="detail-section-head">
              <h2>Device telemetry simulator</h2>
              <span className="no-llm-tag" style={{ marginLeft: 0 }}>
                No LLM
              </span>
            </div>
            <p className="muted-sm">
              Simulate truck fault telemetry from Raymond (iWAREHOUSE) or Toyota (MyInsights). Both schemas normalize before reaching the fault assistant.
            </p>

            <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.88rem', fontWeight: 600 }}>
              Truck
              <select
                className="select"
                value={selectedEquipment}
                onChange={(e) => onPickTruck(e.target.value)}
                disabled={simBusy}
              >
                {SIMULATOR_TRUCKS.map((t) => (
                  <option key={t.equipment} value={t.equipment}>
                    {t.equipment} · {t.label}
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.88rem', fontWeight: 600 }}>
              Fault code
              <input
                type="text"
                className="input mono nowrap"
                value={faultCode}
                onChange={(e) => setFaultCode(e.target.value)}
                disabled={simBusy}
              />
            </label>

            <div style={{ display: 'grid', gap: '0.55rem' }}>
              <button
                type="button"
                className="btn btn-secondary btn-block"
                disabled={simBusy}
                onClick={() => sendTelemetry('iWAREHOUSE')}
              >
                Raymond fault (iWAREHOUSE)
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-block"
                disabled={simBusy}
                onClick={() => sendTelemetry('MyInsights')}
              >
                Toyota fault (MyInsights)
              </button>
            </div>

            <div>
              <div className="kv-label" style={{ marginBottom: '0.35rem' }}>
                {selectedTruck.source} payload preview
              </div>
              <pre className="sim-payload-preview">{JSON.stringify(rawPayloadPreview, null, 2)}</pre>
            </div>

            {simNotice && (
              <div className={`banner ${simNotice.kind === 'error' ? 'banner-refusal' : 'banner-success'}`}>
                <span>{simNotice.text}</span>
              </div>
            )}
          </div>

          {/* Always visible: judges explore in free time and need a way back to the start */}
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <div className="detail-section-head">
              <h2>Demo session</h2>
            </div>
            <p className="muted-sm">
              Restore stock, plant capacity, and open proposals back to the seeded baseline. The audit
              history survives every reset.
            </p>
            <button
              type="button"
              className="btn btn-secondary btn-block"
              disabled={simBusy}
              onClick={handleResetDemo}
            >
              Reset demo
            </button>
          </div>
        </aside>
      </div>
    </section>
  )
}
