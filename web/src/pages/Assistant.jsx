import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import {
  formatMoney,
  formatStatusLabel,
  isDevMode,
  plantFriendlyName,
  sourceLabel,
} from '../lib/format'
import { resetMockChat, restoreMockChatThread, sendMockChatMessage, useMockDemo } from '../lib/mockStore'
import { N8N_URL, ops, supabase } from '../lib/supabase'
import { FLEET_PROPOSAL_ID, FLEET_SESSION_ID, MOCK_MODE } from '../mocks'

const SUGGESTED_PROMPTS = [
  'I need 20 electric reach trucks for a warehouse customer in Ohio by March 1.',
]

function makeRunId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  return `run-${Date.now()}`
}

function summarizeSplit(lines = []) {
  const stockQty = lines.filter((l) => l.source === 'stock').reduce((acc, l) => acc + l.quantity, 0)
  const prodQty = lines.filter((l) => l.source === 'production').reduce((acc, l) => acc + l.quantity, 0)
  const plants = [...new Set(lines.map((l) => plantFriendlyName(l.plant)))]
  return { stockQty, prodQty, plants }
}

function needByLabel(meetsNeedBy) {
  if (meetsNeedBy == null) return 'No need-by date'
  return meetsNeedBy ? 'Meets need-by' : 'Misses need-by'
}

function matchesProposalLines(option, lines) {
  return lines?.length > 0 && option.lines.length === lines.length &&
    option.lines.every((line, index) => {
      const other = lines[index]
      return line.model === other.model && line.plant === other.plant &&
        line.quantity === other.quantity && line.source === other.source &&
        (line.production_week ?? null) === (other.production_week ?? null) &&
        line.confirmed_delivery_date === other.confirmed_delivery_date
    })
}

function LiveOrderInFocus({ options, proposal, proposalLoading, proposalError, confirmedOptionNo }) {
  const payload = proposal?.final_payload ?? proposal?.payload
  return (
    <div className="card order-focus">
      <div className="detail-section-head"><h2>Order in focus</h2></div>
      {!options.length && !payload && (
        <p className="muted-sm">Order details appear once the assistant returns delivery options</p>
      )}
      {proposalLoading && <p className="muted-sm" role="status">Loading proposal…</p>}
      {proposalError && <p className="muted-sm" role="status">Could not load the proposal. {proposalError}</p>}
      {proposal && (
        <dl className="kv-grid">
          <div className="kv-item">
            <dt className="kv-label">Account</dt>
            <dd className="kv-val mono nowrap">{payload?.sold_to}</dd>
          </div>
          <div className="kv-item">
            <dt className="kv-label">Region</dt>
            <dd className="kv-val">{payload?.ship_to_region}</dd>
          </div>
          <div className="kv-item">
            <dt className="kv-label">Requested delivery</dt>
            <dd className="kv-val mono nowrap">{payload?.requested_delivery_date}</dd>
          </div>
          <div className="kv-item">
            <dt className="kv-label">Verified value</dt>
            <dd className="kv-val num nowrap">{formatMoney(proposal.est_value, 2)}</dd>
          </div>
          <div className="kv-item">
            <dt className="kv-label">Approval tier</dt>
            <dd className="kv-val">
              {proposal.gate_tier ? <span className={`tier tier-${proposal.gate_tier}`}>{proposal.gate_tier}</span> : 'Pending'}
            </dd>
          </div>
          <div className="kv-item">
            <dt className="kv-label">Status</dt>
            <dd className="kv-val"><span className={`status-pill status-${proposal.status}`}>{formatStatusLabel(proposal.status)}</span></dd>
          </div>
        </dl>
      )}
      {options.map((option) => {
        const highlight = confirmedOptionNo === option.option_no
          ? 'Confirmed'
          : option.option_no === 1 ? 'Recommended' : null
        const models = [...new Set(option.lines.map((line) => line.model))]
        const plants = [...new Set(option.lines.map((line) => line.plant))]
        return (
          <section key={option.option_no} className={`option-card${highlight ? ' recommended' : ''}`}>
            <div className="option-head">
              <h3>Option {option.option_no}</h3>
              {highlight && <span className="recommended-tag">{highlight}</span>}
            </div>
            <div className="order-option-values">
              <span className="nowrap num">{option.total_qty} trucks</span>
              {models.map((model) => <span key={model} className="mono nowrap">{model}</span>)}
            </div>
            <div>{plants.map(plantFriendlyName).join(' + ')}</div>
            <div className="order-option-values">
              <span className="mono nowrap">{option.confirmed_date}</span>
              <span className={`meets-badge ${option.meets_need_by ? 'meets-yes' : 'meets-no'}`}>
                {needByLabel(option.meets_need_by)}
              </span>
            </div>
          </section>
        )
      })}
    </div>
  )
}

function OptionCard({ option, confirmedOptionNo, onConfirm, disabled, locked }) {
  const { stockQty, prodQty, plants } = summarizeSplit(option.lines)
  // promise_options numbers the options in delivery order, earliest first.
  const isRecommended = option.option_no === 1
  const isConfirmed = confirmedOptionNo === option.option_no

  return (
    <div className={`option-card ${isRecommended || isConfirmed ? 'recommended' : ''}`}>
      <div>
        <div className="option-head">
          <div className="order-option-values">
            <strong style={{ fontSize: '1rem' }}>Option {option.option_no}</strong>
            <span className="origin-pill">
              {option.option_type === 'split' ? 'Split plants' : 'Single plant'}
            </span>
          </div>
          {isRecommended || isConfirmed ? (
            <span className="recommended-tag">{isConfirmed ? 'Confirmed' : 'Recommended'}</span>
          ) : null}
        </div>

        <div className="option-date-row" style={{ marginTop: '0.75rem' }}>
          <div>
            <div className="kv-label">Confirmed date</div>
            <div className="mono nowrap" style={{ fontWeight: 600, fontSize: '1rem' }}>
              {option.confirmed_date}
            </div>
          </div>
          <span className={`meets-badge ${option.meets_need_by ? 'meets-yes' : 'meets-no'}`}>
            {needByLabel(option.meets_need_by)}
          </span>
        </div>

        <div className="kv-grid" style={{ marginTop: '0.7rem' }}>
          <div className="kv-item">
            <span className="kv-label">Plants</span>
            <span className="kv-val">{plants.join(' + ')}</span>
          </div>
          <div className="kv-item">
            <span className="kv-label">Supply mix</span>
            <span className="kv-val num nowrap">
              {stockQty} stock / {prodQty} build
            </span>
          </div>
          <div className="kv-item">
            <span className="kv-label">Quantity</span>
            <span className="kv-val num nowrap">{option.total_qty} trucks</span>
          </div>
        </div>

        <ul className="option-lines" style={{ marginTop: '0.7rem' }}>
          {(option.lines ?? []).map((ln, idx) => (
            <li key={`${ln.plant}-${ln.source}-${ln.production_week ?? 's'}-${idx}`}>
              <span>
                <strong>{ln.quantity}×</strong> {plantFriendlyName(ln.plant)}{' '}
                <span className="muted-xs nowrap">
                  ({ln.source === 'stock' ? 'stock' : `wk ${ln.production_week}`})
                </span>
              </span>
              <span className="mono muted-xs nowrap">{ln.confirmed_delivery_date}</span>
            </li>
          ))}
        </ul>
      </div>

      <button
        type="button"
        className="btn btn-block btn-secondary"
        disabled={disabled || locked}
        onClick={() => onConfirm(option.option_no)}
      >
        {isConfirmed
          ? `Submitted (Option ${option.option_no})`
          : locked ? 'Not selected' : `Confirm Option ${option.option_no}`}
      </button>
    </div>
  )
}

export default function Assistant() {
  const { session, profile } = useAuth()
  const location = useLocation()
  const devChrome = isDevMode(location.search)
  const mockSnap = useMockDemo()

  const [realMessages, setRealMessages] = useState([])
  const [sessionId, setSessionId] = useState(() => (MOCK_MODE ? FLEET_SESSION_ID : `chat-${Date.now()}`))
  // Blocks a second send in the same tick (double click), before `working` re-renders.
  const sendingRef = useRef(false)
  const [input, setInput] = useState('')
  const [working, setWorking] = useState(false)
  const [errorMsg, setErrorMsg] = useState(null)
  const [lastFailedText, setLastFailedText] = useState(null)
  const [previewState, setPreviewState] = useState('normal')
  const [proposalResult, setProposalResult] = useState(null)

  const messages = MOCK_MODE ? mockSnap.chatMessages : realMessages
  // A reply that created a proposal may also carry options (the agent re-checked delivery
  // before ordering). Those are not new choices, so they are hidden and ignored here.
  const showsOptions = (message) => message.response?.options?.length > 0 && !message.response?.proposal_id
  const latestOptionsIndex = messages.findLastIndex(showsOptions)
  const latestOptions = messages[latestOptionsIndex]?.response.options ?? []
  const latestProposalIndex = realMessages.findLastIndex((message) => message.response?.proposal_id)
  const proposalId = realMessages[latestProposalIndex]?.response.proposal_id
  const liveProposal = proposalResult?.id === proposalId ? proposalResult?.data : null
  const confirmedOptionNo = MOCK_MODE ? mockSnap.confirmedOptionNo :
    latestProposalIndex >= latestOptionsIndex
      ? latestOptions.find((option) => matchesProposalLines(option, liveProposal?.payload?.lines))?.option_no
      : null
  const optionsLocked = MOCK_MODE
    ? mockSnap.confirmedOptionNo != null
    : latestProposalIndex > latestOptionsIndex

  useEffect(() => {
    if (MOCK_MODE || !proposalId) return
    let request
    async function loadProposal() {
      request?.abort()
      const controller = new AbortController()
      request = controller
      const { data, error } = await ops()
        .from('proposed_transactions')
        .select('payload, final_payload, est_value, gate_tier, status')
        .eq('id', proposalId)
        .abortSignal(controller.signal)
        .single()
      if (!controller.signal.aborted) setProposalResult({ id: proposalId, data, error })
    }
    loadProposal()
    const channel = supabase.channel(`assistant-proposal:${proposalId}`)
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'ops', table: 'proposed_transactions', filter: `id=eq.${proposalId}`,
      }, loadProposal)
      .subscribe()
    return () => {
      request?.abort()
      supabase.removeChannel(channel)
    }
  }, [proposalId])

  useEffect(() => {
    if (!devChrome) setPreviewState('normal')
  }, [devChrome])

  const fleetProposal = useMemo(() => {
    if (!MOCK_MODE) return null
    return mockSnap.proposals.find((p) => p.id === FLEET_PROPOSAL_ID) ?? null
  }, [mockSnap.proposals])

  const fleetApprovals = MOCK_MODE ? mockSnap.approvalsByProposal[FLEET_PROPOSAL_ID] ?? [] : []

  async function sendMessage(textToSend, { retry = false } = {}) {
    const text = textToSend.trim()
    if (!text || working || sendingRef.current) return
    sendingRef.current = true

    setErrorMsg(null)
    setLastFailedText(null)
    setPreviewState('normal')
    setInput('')

    if (MOCK_MODE) {
      setWorking(true)
      setTimeout(() => {
        sendMockChatMessage(text, profile)
        setWorking(false)
        sendingRef.current = false
      }, 250)
      return
    }

    // Retry resends the failed message; its bubble is already in the thread.
    if (!retry) setRealMessages((prev) => [...prev, { role: 'user', text }])
    setWorking(true)

    try {
      const res = await fetch(`${N8N_URL}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: JSON.stringify({
          run_id: makeRunId(),
          session_id: sessionId,
          message: text,
        }),
      })
      if (res.status === 401) {
        throw new Error('Your demo session expired. Click Switch role and choose a role again.')
      }
      if (!res.ok) {
        throw new Error(`The assistant service returned an error (HTTP ${res.status}). Try again in a moment.`)
      }
      const data = await res.json()
      setRealMessages((prev) => [...prev, { role: 'assistant', response: data }])
    } catch (err) {
      // A browser "Failed to fetch" means the request never reached n8n: usually the page was opened
      // from a Vercel deployment address n8n doesn't allow, or a blocker/firewall stopped it.
      const unreachable = err instanceof TypeError
      const local = /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname)
      setErrorMsg(!unreachable
        ? err.message || 'Unable to reach the assistant service.'
        : local
          ? "Couldn't reach the assistant service (n8n). Check the server is up and VITE_N8N_URL in web/.env.local, then click Retry."
          : `Couldn't reach the assistant service. Open the demo at https://tmhna-demo-web.vercel.app (not a deployment link), turn off ad blockers or VPN, then click Retry.`)
      setLastFailedText(text)
    } finally {
      setWorking(false)
      sendingRef.current = false
    }
  }

  function startNewChat() {
    if (MOCK_MODE) {
      resetMockChat()
    } else {
      // New session_id = fresh chat memory in n8n, so old turns don't leak into this order.
      setRealMessages([])
      setProposalResult(null)
      setSessionId(`chat-${Date.now()}`)
    }
    setInput('')
    setPreviewState('normal')
    setErrorMsg(null)
    setLastFailedText(null)
  }

  function handleSubmit(e) {
    e.preventDefault()
    sendMessage(input)
  }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <h1>Assistant</h1>
          <p className="page-subtitle">
            Dealer fleet ordering, with delivery dates from live plant capacity and finished stock.
          </p>
        </div>

        <div className="page-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={startNewChat}
            disabled={working || messages.length === 0}
          >
            New chat
          </button>
          {MOCK_MODE && devChrome && (
              <button
                type="button"
                className="btn btn-ghost-dark"
                onClick={() => {
                  restoreMockChatThread()
                  setPreviewState('normal')
                  setErrorMsg(null)
                }}
              >
              Load Beat 1 Thread
            </button>
          )}
        </div>
      </div>

      {MOCK_MODE && devChrome && (
        <div className="demo-state-bar">
          <span className="demo-state-label">Chat States</span>
          {[
            ['normal', 'Active Thread'],
            ['working', 'Agent Working'],
            ['error', 'Error + Retry'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`pill-btn ${previewState === key ? 'active' : ''}`}
              onClick={() => {
                setPreviewState(key)
                setErrorMsg(null)
                setLastFailedText(null)
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <div className="grid-2">
        {/* Left: Chat Workspace */}
        <div className="chat-panel">
          <div className="chat-header">
            <div>
              <strong>Sales assistant</strong>
              <div className="muted-xs mono">Session {sessionId}</div>
            </div>
          </div>

          {messages.length === 0 && (
            <div className="suggested-bar">
              <span className="demo-state-label">Try asking</span>
              {SUGGESTED_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="suggested-chip"
                  onClick={() => sendMessage(prompt)}
                  disabled={working}
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}

          <div className="chat-thread">
            {messages.length === 0 && (
              <div className="empty-state" style={{ margin: 'auto 0', border: 0 }}>
                <h3>Start a fleet order</h3>
                <p className="muted-sm">
                  Click a suggested prompt above to ask for 20 electric reach trucks for Ohio by March 1.
                </p>
              </div>
            )}

            {messages.map((m, idx) => {
              if (m.role === 'user') {
                return (
                  <div key={idx} className="msg msg-user">
                    <span className="msg-role">{profile?.display_name ?? 'Dealer'}</span>
                    <div className="msg-bubble">{m.text}</div>
                  </div>
                )
              }

              const resp = m.response ?? {}
              return (
                <div key={idx} className="msg msg-assistant">
                  <span className="msg-role">
                    Sales assistant
                    {resp.run_id ? (
                      <span className="muted-xs mono" style={{ marginLeft: '0.45rem', fontWeight: 400 }}>
                        run {resp.run_id.slice(0, 8)}
                      </span>
                    ) : null}
                  </span>
                  <div className="msg-bubble">{resp.reply}</div>

                  {(resp.citations ?? []).length > 0 && (
                    <div className="citations-row">
                      {resp.citations.map((c, cIdx) => (
                        <div key={`${c.ref}-${cIdx}`} className="citation-card">
                          <span className={`source-chip source-${c.source}`}>{sourceLabel(c.source)}</span>
                          {c.excerpt && <span>{c.excerpt}</span>}
                          <span className="muted-xs mono">{c.ref}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {showsOptions(m) && (
                    <div className="options-grid">
                      {resp.options.map((opt) => (
                        <OptionCard
                          key={opt.option_no}
                          option={opt}
                          confirmedOptionNo={idx === latestOptionsIndex ? confirmedOptionNo : null}
                          disabled={working}
                          // One order per set of options: once a proposal exists (or newer
                          // options replaced these), the cards can't submit another one.
                          locked={idx !== latestOptionsIndex || optionsLocked}
                          onConfirm={(n) => sendMessage(`confirm option ${n}`)}
                        />
                      ))}
                    </div>
                  )}

                  {resp.proposal_id && (
                    <div className="banner banner-success">
                      <div>
                        <strong>Order proposal submitted</strong>
                        <span className="muted-sm" style={{ color: '#14532d', marginLeft: '0.5rem' }}>
                          Waiting in the Approvals queue
                        </span>
                      </div>
                      <Link
                        to={`/approvals${location.search}`}
                        className="btn btn-sm btn-secondary"
                        style={{ textDecoration: 'none' }}
                      >
                        Open Approvals →
                      </Link>
                    </div>
                  )}
                </div>
              )
            })}

            {(working || (devChrome && previewState === 'working')) && (
              <div className="working-indicator">
                <span className="pulse-dot" aria-hidden="true" />
                <span>Checking equipment catalog and plant capacity…</span>
              </div>
            )}

            {(errorMsg || (devChrome && previewState === 'error')) && (
              <div className="banner banner-refusal">
                <div>
                  <strong>Request failed:</strong>{' '}
                  {errorMsg ?? 'Failed to reach chat orchestrator (504 Gateway Timeout).'}
                </div>
                {(lastFailedText || (devChrome && previewState === 'error')) && (
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={working}
                    onClick={() => sendMessage(lastFailedText ?? 'confirm option 1', { retry: !!lastFailedText })}
                  >
                    Retry
                  </button>
                )}
              </div>
            )}
          </div>

          <form className="chat-composer" onSubmit={handleSubmit}>
            <input
              type="text"
              className="input"
              placeholder="Ask about truck availability and delivery dates…"
              aria-label="Message to the sales assistant"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={working}
            />
            <button type="submit" className="btn btn-primary" disabled={working || !input.trim()}>
              Send
            </button>
          </form>
        </div>

        {/* Right: Order in Focus Side Panel */}
        <aside className="sim-stack">
          {!MOCK_MODE ? (
            <LiveOrderInFocus
              options={latestOptions}
              proposal={liveProposal}
              proposalLoading={!!proposalId && proposalResult?.id !== proposalId}
              proposalError={proposalResult?.id === proposalId ? proposalResult?.error?.message : null}
              confirmedOptionNo={confirmedOptionNo}
            />
          ) : <div className="card order-focus">
            <div className="detail-section-head">
              <h2>Order in focus</h2>
              <span className="origin-pill">Fleet order</span>
            </div>

            <div className="kv-grid">
              <div className="kv-item">
                <span className="kv-label">Account</span>
                <span className="kv-val">
                  Crossroads Lift{' '}
                  <span className="muted-xs mono nowrap">{profile?.business_partner || 'D2001'}</span>
                </span>
              </div>
              <div className="kv-item">
                <span className="kv-label">Model</span>
                <span className="kv-val mono nowrap">7500-R45TT</span>
              </div>
              <div className="kv-item">
                <span className="kv-label">Equipment</span>
                <span className="kv-val">Raymond 7500 Reach-Fork (4,500 lb)</span>
              </div>
              <div className="kv-item">
                <span className="kv-label">List price</span>
                <span className="kv-val num nowrap">{formatMoney(32000)} / unit</span>
              </div>
              <div className="kv-item">
                <span className="kv-label">Quantity &amp; region</span>
                <span className="kv-val">20 trucks → Ohio (OH)</span>
              </div>
              <div className="kv-item">
                <span className="kv-label">Need-by date</span>
                <span className="kv-val mono nowrap">2027-03-01</span>
              </div>
            </div>

            <div className="gate-reasons-plain">
              <div className="kv-label">Verified delivery dates</div>
              <p className="muted-sm" style={{ marginTop: '0.25rem' }}>
                Dates and quantities come strictly from plant stock and production capacity in{' '}
                {plantFriendlyName('GRN1')} and {plantFriendlyName('MUS1')}.
              </p>
              <p className="muted-xs mono" style={{ marginTop: '0.25rem' }}>
                s4.promise_options()
              </p>
            </div>
          </div>}

          {fleetProposal && (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div className="detail-section-head">
                <h2>Current proposal</h2>
                <span className={`tier tier-${fleetProposal.gate_tier}`}>{fleetProposal.gate_tier}</span>
              </div>

              <div className="kv-grid">
                <div className="kv-item">
                  <span className="kv-label">Order value</span>
                  <span className="kv-val num nowrap">{formatMoney(fleetProposal.est_value)}</span>
                </div>
                <div className="kv-item">
                  <span className="kv-label">Status</span>
                  <span className="kv-val">
                    <span className={`status-pill status-${fleetProposal.status}`}>
                      {formatStatusLabel(fleetProposal.status)}
                    </span>
                  </span>
                </div>
                <div className="kv-item">
                  <span className="kv-label">Approvals</span>
                  <span className="kv-val num nowrap">{fleetApprovals.length} of 2</span>
                </div>
                <div className="kv-item">
                  <span className="kv-label">ERP document</span>
                  <span className="kv-val mono nowrap">
                    {fleetProposal.s4_document?.sales_order
                      ? `SO #${fleetProposal.s4_document.sales_order}`
                      : 'Pending approval'}
                  </span>
                </div>
              </div>

              <Link
                to={`/approvals${location.search}`}
                className="btn btn-secondary btn-block"
                style={{ textDecoration: 'none' }}
              >
                Go to Approvals →
              </Link>
            </div>
          )}
        </aside>
      </div>
    </section>
  )
}
