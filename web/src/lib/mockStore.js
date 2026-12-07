import { useEffect, useState } from 'react'
import {
  ACTIVITY,
  CHAT_THREAD,
  FAULT_AUTO,
  FAULT_SINGLE,
  FLEET_PROPOSAL,
  FLEET_PROPOSAL_ID,
  FLEET_RUN_ID,
  PROMISE_OPTIONS,
  PROMISE_OPTIONS_AFTER_POST,
  REFUSALS,
} from '../mocks'

const listeners = new Set()

function cloneInitialState() {
  return {
    proposals: [
      structuredClone(FLEET_PROPOSAL),
      structuredClone(FAULT_SINGLE),
      structuredClone(FAULT_AUTO),
    ],
    approvalsByProposal: {
      [FLEET_PROPOSAL_ID]: [],
      [FAULT_SINGLE.id]: [],
    },
    chatMessages: structuredClone(CHAT_THREAD),
    activity: structuredClone(ACTIVITY),
    confirmedOptionNo: 1,
    simCounter: 1,
  }
}

let state = cloneInitialState()

function emit() {
  for (const fn of listeners) fn(state)
}

export function useMockDemo() {
  const [snap, setSnap] = useState(state)
  useEffect(() => {
    listeners.add(setSnap)
    return () => listeners.delete(setSnap)
  }, [])
  return snap
}

export function resetMockDemo() {
  state = cloneInitialState()
  emit()
}

export function resetMockChat() {
  state = {
    ...state,
    chatMessages: [],
    confirmedOptionNo: null,
  }
  emit()
}

export function restoreMockChatThread() {
  state = {
    ...state,
    chatMessages: structuredClone(CHAT_THREAD),
    confirmedOptionNo: 1,
  }
  emit()
}

export function submitMockDecision({ proposalId, decision, comment, overridePayload, profile }) {
  const proposal = state.proposals.find((p) => p.id === proposalId)
  if (!proposal) {
    return { error: { message: `Proposal ${proposalId} not found` } }
  }
  if (proposal.status !== 'awaiting_approval') {
    return {
      error: {
        message: `Proposal ${proposal.id} is not awaiting approval (status ${proposal.status})`,
      },
    }
  }
  if (!profile?.can_approve) {
    return { error: { message: REFUSALS.notApprover } }
  }
  if (proposal.requested_by && proposal.requested_by === profile.user_id) {
    return { error: { message: REFUSALS.sod } }
  }

  const existing = state.approvalsByProposal[proposalId] ?? []
  if (existing.some((a) => a.approver === profile.user_id)) {
    return { error: { message: REFUSALS.twoPersonRule } }
  }

  if (decision === 'approve' || decision === 'override') {
    const val = Number(proposal.est_value ?? 0)
    const lim = Number(profile.approval_limit ?? 0)
    if (val > lim) {
      return {
        error: {
          message: `Value ${val.toFixed(2)} exceeds approval limit ${lim.toFixed(2)}`,
        },
      }
    }
  }

  if (decision === 'override' && overridePayload) {
    const raw = JSON.stringify(overridePayload)
    if (raw.includes('RY-DM-7500')) {
      return { error: { message: REFUSALS.overrideFails } }
    }
  }

  const nowIso = new Date().toISOString()
  const newApproval = {
    id: existing.length + 1,
    proposal_id: proposalId,
    approver: profile.user_id,
    decision,
    comment: comment?.trim() || null,
    override_payload: decision === 'override' ? overridePayload ?? null : null,
    decided_at: nowIso,
  }

  const nextApprovals = [...existing, newApproval]
  const required = proposal.gate_tier === 'dual' ? 2 : 1

  const nextProposals = state.proposals.map((p) => {
    if (p.id !== proposalId) return p
    if (decision === 'reject') {
      return {
        ...p,
        status: 'rejected',
      }
    }
    const updated = {
      ...p,
      final_payload: decision === 'override' && overridePayload ? overridePayload : p.final_payload,
    }
    if (nextApprovals.length >= required) {
      const s4Doc =
        p.action === 'create_sales_order'
          ? {
              sales_order: '2000001',
              items: (p.payload?.lines ?? []).length,
              confirmed_delivery_date:
                p.payload?.lines?.[p.payload.lines.length - 1]?.confirmed_delivery_date ?? '2027-02-18',
            }
          : {
              maintenance_order: '4000002',
              reservations: ['1000002'],
            }
      return {
        ...updated,
        status: 'executed',
        s4_document: s4Doc,
        executed_at: nowIso,
      }
    }
    return updated
  })

  const newAuditEntries = [
    {
      kind: 'audit',
      ts: nowIso,
      run_id: proposal.run_id,
      actor_type: 'human',
      actor_id: profile.user_id,
      action: `approval_${decision}`,
      object_type: 'proposed_transaction',
      object_id: proposal.id,
      detail: {
        ...(comment?.trim() ? { comment: comment.trim() } : {}),
        ...(decision !== 'reject' ? { of: `${nextApprovals.length} of ${required}` } : {}),
      },
    },
  ]

  if (decision !== 'reject' && nextApprovals.length >= required) {
    newAuditEntries.push({
      kind: 'audit',
      ts: nowIso,
      run_id: proposal.run_id,
      actor_type: 'system',
      actor_id: `s4_gateway/${proposal.proposed_by}`,
      action: 'create',
      object_type: proposal.action === 'create_sales_order' ? 'sales_order' : 'maintenance_order',
      object_id: proposal.action === 'create_sales_order' ? '2000001' : '4000002',
      detail:
        proposal.action === 'create_sales_order'
          ? {
              items: (proposal.payload?.lines ?? []).length,
              confirmed_delivery_date:
                proposal.payload?.lines?.[proposal.payload.lines.length - 1]?.confirmed_delivery_date ?? '2027-02-18',
            }
          : { reservations: ['1000002'] },
    })
  }

  state = {
    ...state,
    proposals: nextProposals,
    approvalsByProposal: {
      ...state.approvalsByProposal,
      [proposalId]: nextApprovals,
    },
    activity: [...state.activity, ...newAuditEntries],
  }
  emit()

  if (decision === 'reject') {
    return { error: null, message: 'Proposal rejected and logged to audit trail.' }
  }
  if (nextApprovals.length < required) {
    return { error: null, message: `Approved (${nextApprovals.length} of ${required})` }
  }
  return {
    error: null,
    message:
      proposal.action === 'create_sales_order'
        ? `Approved (${nextApprovals.length} of ${required}): sales order 2000001 posted`
        : 'Approved (1 of 1): maintenance order 4000002 posted',
  }
}

export function sendMockChatMessage(rawText, profile) {
  const text = rawText.trim()
  if (!text) return null

  const fleetProposal = state.proposals.find((p) => p.id === FLEET_PROPOSAL_ID)
  const isFleetExecuted = fleetProposal?.status === 'executed'
  const lower = text.toLowerCase()
  const confirmMatch = lower.match(/confirm\s+option\s+(\d+)/)

  const userMsg = { role: 'user', text }
  let assistantMsg

  if (confirmMatch) {
    const optNum = Number(confirmMatch[1])
    const pool = isFleetExecuted ? PROMISE_OPTIONS_AFTER_POST : PROMISE_OPTIONS
    const chosen = pool.find((o) => o.option_no === optNum) ?? pool[0]
    const updatedProposal = {
      ...structuredClone(FLEET_PROPOSAL),
      payload: {
        sold_to: profile?.business_partner || 'D2001',
        ship_to_region: 'OH',
        requested_delivery_date: '2027-03-01',
        lines: chosen.lines,
      },
      requested_by: profile?.user_id || FLEET_PROPOSAL.requested_by,
      evidence: [
        {
          source: 'capacity',
          ref: `s4.promise_options option ${chosen.option_no} of ${pool.length}`,
          excerpt: `confirmed ${chosen.confirmed_date}, ${chosen.meets_need_by ? 'meets' : 'misses'} need-by 2027-03-01`,
        },
        ...(chosen.lines.some((l) => l.source === 'stock')
          ? [{ source: 's4_stock', ref: 's4.fg_stock GRN1', excerpt: '12 finished 7500-R45TT available' }]
          : []),
      ],
      status: 'awaiting_approval',
      s4_document: null,
    }

    const exists = state.proposals.some((p) => p.id === FLEET_PROPOSAL_ID)
    const nextProposals = exists
      ? state.proposals.map((p) => (p.id === FLEET_PROPOSAL_ID ? updatedProposal : p))
      : [updatedProposal, ...state.proposals]

    state = {
      ...state,
      proposals: nextProposals,
      approvalsByProposal: { ...state.approvalsByProposal, [FLEET_PROPOSAL_ID]: [] },
      confirmedOptionNo: chosen.option_no,
    }

    assistantMsg = {
      role: 'assistant',
      response: {
        run_id: FLEET_RUN_ID,
        reply: `Done: I proposed the order for option ${chosen.option_no} (20 trucks, $640,000 at list, confirmed ${chosen.confirmed_date}). At this value it needs two approvers, so it is waiting in the approvals queue.`,
        citations: [
          {
            source: 'capacity',
            ref: `s4.promise_options option ${chosen.option_no}`,
            excerpt: 'lines copied unchanged into the proposal',
          },
        ],
        proposal_id: FLEET_PROPOSAL_ID,
      },
    }
  } else if (lower.includes('e-221') || lower.includes('rym-7741') || lower.includes('fault')) {
    assistantMsg = {
      role: 'assistant',
      response: {
        run_id: FAULT_AUTO.run_id,
        reply:
          'Fault E-221 on Raymond 7500 (RYM-7741) indicates a mast height encoder failure. SOP-SVC-014 specifies replacing encoder RY-ENC-221 (2.0 labor hours); 6 units are available in stock at MUS1.',
        citations: [
          { source: 'sop', ref: 'SOP-SVC-014', excerpt: 'Mast height encoder replacement (Raymond 7500), 2.0 h' },
          { source: 'kg', ref: 'fault:E-221 INDICATES comp:ry_mast_encoder', excerpt: 'likelihood high' },
          { source: 's4_stock', ref: 's4.stock RY-ENC-221 @ MUS1', excerpt: '6 available' },
        ],
      },
    }
  } else if (lower.includes('7500') || lower.includes('yes')) {
    const options = isFleetExecuted ? PROMISE_OPTIONS_AFTER_POST : PROMISE_OPTIONS
    assistantMsg = {
      role: 'assistant',
      response: {
        run_id: FLEET_RUN_ID,
        reply: isFleetExecuted
          ? 'Because the earlier 20-truck order already booked Greene stock and early Muscatine build weeks, the earliest available delivery for 20 Raymond 7500 trucks is now March 10, 2027 (Option 1, split across MUS1 and GRN1). Neither option meets March 1.'
          : 'Three ways to supply 20 trucks. Option 1 is the only one that makes March 1: 12 ship now from finished stock at Greene and 8 are built at Muscatine in the weeks of Feb 1 and Feb 8, so the last truck arrives Feb 18. Using one plant only means waiting for its next free build slots (Mar 4 or Mar 10). I recommend option 1.',
        citations: isFleetExecuted
          ? [
              { source: 'capacity', ref: 's4.promise_options option 1', excerpt: 'confirmed 2027-03-10, misses need-by 2027-03-01' },
              { source: 's4_stock', ref: 's4.fg_stock GRN1', excerpt: '0 finished 7500-R45TT available (allocated)' },
            ]
          : [
              { source: 'capacity', ref: 's4.promise_options option 1', excerpt: 'confirmed 2027-02-18, meets need-by 2027-03-01' },
              { source: 'capacity', ref: 's4.production_capacity MUS1', excerpt: '4 free in weeks of 2027-02-01 and 2027-02-08' },
              { source: 's4_stock', ref: 's4.fg_stock GRN1', excerpt: '12 finished 7500-R45TT available' },
            ],
        options,
      },
    }
  } else if (lower.includes('reach') || lower.includes('20') || lower.includes('ohio') || lower.includes('march')) {
    if (isFleetExecuted) {
      assistantMsg = {
        role: 'assistant',
        response: {
          run_id: FLEET_RUN_ID,
          reply:
            'Checking current capacity for 20 Raymond 7500 trucks (7500-R45TT) to Ohio: now that Sales Order 2000001 booked Greene stock and early Muscatine slots, the earliest date is 2027-03-10 (misses March 1).',
          citations: [
            { source: 'capacity', ref: 's4.promise_options option 1', excerpt: 'confirmed 2027-03-10, misses need-by 2027-03-01' },
          ],
          options: PROMISE_OPTIONS_AFTER_POST,
        },
      }
    } else {
      assistantMsg = {
        role: 'assistant',
        response: {
          run_id: FLEET_RUN_ID,
          reply:
            'Our electric reach truck is the Raymond 7500 (4,500 lb). Should I quote 20 of those, delivered to Ohio by March 1, 2027?',
          citations: [
            { source: 'kg', ref: 'model:7500-R45TT', excerpt: 'Raymond 7500 Reach-Fork truck, BUILT_AT Greene NY and Muscatine IA' },
          ],
        },
      }
    }
  } else {
    assistantMsg = {
      role: 'assistant',
      response: {
        run_id: FLEET_RUN_ID,
        reply:
          'I can check fleet availability via s4.promise_options or look up fault SOPs and parts stock. Try asking for 20 electric reach trucks for Ohio by March 1, or ask about fault E-221 on RYM-7741.',
        citations: [],
      },
    }
  }

  state = {
    ...state,
    chatMessages: [...state.chatMessages, userMsg, assistantMsg],
  }
  emit()
  return assistantMsg
}

export function triggerMockTelemetry({ sourceSystem, truck, faultCode }) {
  const n = state.simCounter
  const runId = `7f3c2a10-0000-4000-8000-00000000s${String(n).padStart(3, '0')}`
  const baseTs = Date.now()
  const t = (offsetMs) => new Date(baseTs + offsetMs).toISOString()
  const isRaymond = sourceSystem === 'iWAREHOUSE'
  const code = faultCode || truck.default_fault

  const newEntries = [
    {
      kind: 'audit',
      ts: t(0),
      run_id: runId,
      actor_type: 'system',
      actor_id: 'fog_node',
      action: 'event_normalized',
      object_type: 'event',
      object_id: runId,
      detail: {
        source: sourceSystem,
        equipment: truck.equipment,
        fault_code: code,
        severity: isRaymond ? 'warning' : 'critical',
      },
    },
    {
      kind: 'audit',
      ts: t(300),
      run_id: runId,
      actor_type: 'system',
      actor_id: 'event_router',
      action: 'routed',
      object_type: 'event',
      object_id: runId,
      detail: { to: 'fault_orchestrator', llm: false },
    },
    {
      kind: 'agent_run',
      ts: t(1200),
      run_id: runId,
      agent: 'fault_orchestrator',
      model: 'claude-sonnet-5-5',
      latency_ms: 1420,
      input_tokens: 2140,
      output_tokens: 165,
      summary: `Diagnosed ${code} on ${truck.equipment} (${truck.brand}) via SOP & KG lookup`,
    },
    {
      kind: 'audit',
      ts: t(1500),
      run_id: runId,
      actor_type: 'system',
      actor_id: 'jidoka_gate',
      action: 'gate_evaluated',
      object_type: 'proposed_transaction',
      object_id: runId,
      detail: {
        tier: isRaymond ? 'auto' : 'single',
        equipment: truck.equipment,
        fault_code: code,
      },
    },
  ]

  state = {
    ...state,
    activity: [...state.activity, ...newEntries],
    simCounter: n + 1,
  }
  emit()
  return { run_id: runId, status: 'accepted' }
}
