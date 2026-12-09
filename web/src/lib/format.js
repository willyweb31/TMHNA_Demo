import { PLANT_NAMES, MOCK_PROFILES } from '../mocks'

export function isDevMode(search) {
  return new URLSearchParams(search ?? '').get('dev') === '1'
}

export function formatMoney(n, decimals = 0) {
  if (n == null || Number.isNaN(Number(n))) return 'n/a'
  return Number(n).toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
}

export function formatTime(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  return (
    d.toLocaleTimeString('en-US', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZone: 'UTC',
    }) + ' UTC'
  )
}

export function formatDateTime(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  return (
    d.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'UTC',
    }) + ' UTC'
  )
}

export function formatActionLabel(action) {
  switch (action) {
    case 'create_sales_order':
      return 'Sales order'
    case 'service_order_bundle':
      return 'Service order'
    case 'create_reservation':
      return 'Parts reservation'
    case 'create_purchase_req':
      return 'Purchase requisition'
    default:
      return action || 'Proposal'
  }
}

export function formatStatusLabel(status) {
  switch (status) {
    case 'awaiting_approval':
      return 'Awaiting approval'
    case 'executed':
      return 'Executed'
    case 'approved':
      return 'Approved'
    case 'rejected':
      return 'Rejected'
    case 'failed':
      return 'Execution failed'
    case 'blocked':
      return 'Blocked'
    default:
      return status || 'Unknown'
  }
}

const FRIENDLY_PLANTS = {
  GRN1: 'Greene NY',
  MUS1: 'Muscatine IA',
  COL1: 'Columbus IN',
  SYR1: 'Syracuse NY',
}

export function plantFriendlyName(code) {
  return FRIENDLY_PLANTS[code] ?? PLANT_NAMES[code] ?? code
}

export function plantLabel(code) {
  return PLANT_NAMES[code] ? `${plantFriendlyName(code)} (${code})` : code
}

export function sourceLabel(source) {
  switch (source) {
    case 'capacity':
      return 'Delivery capacity'
    case 's4_stock':
      return 'Plant stock'
    case 'sop':
      return 'Service manual'
    case 'kg':
      return 'Equipment catalog'
    default:
      return source || 'Evidence'
  }
}

export function formatActorFriendly(actorId) {
  if (!actorId) return 'System'
  if (actorId === 'chat_orchestrator' || actorId === 'agent_runtime/chat_orchestrator') return 'Sales assistant'
  if (actorId === 'supply_planning_worker') return 'Supply planner'
  if (actorId === 'order_placement') return 'Order placement'
  if (actorId === 'reset') return 'Demo reset'
  if (actorId === 'fault_orchestrator' || actorId === 'agent_runtime/fault_orchestrator') return 'Diagnostics assistant'
  if (actorId === 'service_worker') return 'Service guide'
  if (actorId === 'parts_worker') return 'Parts lookup'
  if (actorId === 'fog_node') return 'Event hub consumer'
  if (actorId === 'event_router') return 'Event router'
  if (actorId === 'jidoka_gate') return 'Jidoka gate'
  if (actorId === 'agent_runtime') return 'Agent runtime'
  if (String(actorId).startsWith('s4_gateway')) return 'ERP gateway'
  return actorId
}

export function formatGateReasonSummary(proposal) {
  const reasons = proposal?.gate_reasons ?? []

  if (proposal?.checks?.some((check) => check.check === 'date_supported' && !check.pass) ||
    reasons.some((r) => r.includes('date_supported'))) {
    return 'Delivery date could not be verified against plant capacity'
  }
  if (reasons.some((r) => r.includes('check failed'))) {
    return 'One or more automated checks failed and require human review'
  }
  if (proposal?.gate_tier === 'dual') {
    return 'Order value requires two different approvers'
  }
  if (proposal?.gate_tier === 'single') {
    return 'One approval is required before posting'
  }
  if (proposal?.gate_tier === 'auto') {
    return 'All checks passed within the automatic approval limit'
  }
  if (proposal?.gate_tier === 'block') return 'The Jidoka gate blocked this proposal'
  return 'Awaiting Jidoka gate review'
}

const CHECK_LABELS = {
  workers_ok: 'Agent tasks completed',
  has_lines: 'Order has valid lines',
  model_known: 'Models are on file',
  plant_builds_model: 'Plants can build the model',
  capacity_available: 'Stock or capacity is available',
  date_supported: 'Plant capacity supports delivery dates',
  sold_to_is_dealer: 'Account is a dealer',
  fault_code_known: 'Fault code is on file',
  has_parts: 'Parts are listed',
  parts_fit_model: 'Parts fit the truck',
  stock_available: 'Parts are in stock',
  sop_evidence: 'Service manual is cited',
  stock_evidence: 'Stock evidence is cited',
}

export function formatCheckLabel(check) {
  return CHECK_LABELS[check] ?? 'Gate check'
}

export function resolveProfileName(userId, profilesMap = {}) {
  if (!userId) return 'Unknown'
  if (profilesMap[userId]) return profilesMap[userId]
  const mock = MOCK_PROFILES.find((p) => p.user_id === userId)
  return mock ? mock.display_name : userId
}
