// Truck-fault beats (SPEC.md beats 2 and 3). Numbers from the seed v0.3 header.

// Beat 2: routine Raymond fault via iWAREHOUSE, auto-executed with no human
export const FAULT_AUTO = {
  id: 'dddddddd-0000-0000-0000-000000000002',
  run_id: '7f3c2a10-0000-4000-8000-00000000e221',
  origin: 'event',
  action: 'service_order_bundle',
  payload: {
    equipment: 'RYM-7741',
    description: 'Replace mast height encoder (E-221)',
    priority: 2,
    fault_code: 'E-221',
    labor_hours: 2.0,
    parts: [{ product: 'RY-ENC-221', plant: 'MUS1', quantity: 1 }],
  },
  worker_statuses: { service: 'ok', parts: 'ok' },
  evidence: [
    { source: 'sop', ref: 'SOP-SVC-014', excerpt: 'Mast height encoder replacement (Raymond 7500), 2.0 h' },
    { source: 's4_stock', ref: 's4.stock RY-ENC-221 @ MUS1', excerpt: '6 available' },
    { source: 'kg', ref: 'fault:E-221 INDICATES comp:ry_mast_encoder', excerpt: 'likelihood high' },
  ],
  proposed_by: 'fault_orchestrator',
  requested_by: null,
  est_value: 735,
  checks: [
    { check: 'workers_ok', pass: true, detail: 'all workers ok' },
    { check: 'sop_evidence', pass: true, detail: 'at least one SOP citation' },
    { check: 'stock_evidence', pass: true, detail: 'at least one stock lookup' },
    { check: 'fault_code_known', pass: true, detail: 'E-221' },
    { check: 'has_parts', pass: true, detail: '1 part line(s)' },
    { check: 'parts_fit_model', pass: true, detail: 'all fit 7500-R45TT' },
    { check: 'stock_available', pass: true, detail: 'available' },
  ],
  gate_tier: 'auto',
  gate_reasons: [],
  status: 'executed',
  s4_document: { maintenance_order: '4000001', reservations: ['1000001'] },
  demo_session_id: 1,
  created_at: '2026-12-17T15:10:03Z',
}

// Beat 3: expensive Toyota fault via MyInsights, waits for one approver
export const FAULT_SINGLE = {
  id: 'dddddddd-0000-0000-0000-000000000003',
  run_id: '7f3c2a10-0000-4000-8000-00000000a03f',
  origin: 'event',
  action: 'service_order_bundle',
  payload: {
    equipment: 'TMH-1042',
    description: 'Replace traction motor (P0A3F)',
    priority: 1,
    fault_code: 'P0A3F',
    labor_hours: 6.0,
    parts: [{ product: 'TY-TM-5500', plant: 'COL1', quantity: 1 }],
  },
  worker_statuses: { service: 'ok', parts: 'ok' },
  evidence: [
    { source: 'sop', ref: 'SOP-SVC-022', excerpt: 'Traction motor diagnosis and replacement (Toyota 8FBE20U), 6.0 h' },
    { source: 's4_stock', ref: 's4.stock TY-TM-5500 @ COL1', excerpt: '2 available' },
    { source: 'kg', ref: 'comp:ty_traction_motor REPLACED_BY mat:TY-TM-5500R', excerpt: 'reman alternative, $2,900' },
  ],
  proposed_by: 'fault_orchestrator',
  requested_by: null,
  est_value: 5550,
  checks: [
    { check: 'workers_ok', pass: true, detail: 'all workers ok' },
    { check: 'sop_evidence', pass: true, detail: 'at least one SOP citation' },
    { check: 'stock_evidence', pass: true, detail: 'at least one stock lookup' },
    { check: 'fault_code_known', pass: true, detail: 'P0A3F' },
    { check: 'has_parts', pass: true, detail: '1 part line(s)' },
    { check: 'parts_fit_model', pass: true, detail: 'all fit 8FBE20U' },
    { check: 'stock_available', pass: true, detail: 'available' },
  ],
  gate_tier: 'single',
  gate_reasons: ['value 5550.00 above auto limit 2500.00'],
  status: 'awaiting_approval',
  resume_url: 'https://agentic.kelley.iu.edu/webhook-waiting/mock-2',
  s4_document: null,
  demo_session_id: 1,
  created_at: '2026-12-17T15:12:41Z',
}

// Device simulator: the truck picker lists these (s4.equipment)
export const SIMULATOR_TRUCKS = [
  { equipment: 'RYM-7741', label: 'Riverbend reach #4', brand: 'Raymond', source: 'iWAREHOUSE', default_fault: 'E-221' },
  { equipment: 'RYM-7802', label: 'Riverbend reach #9', brand: 'Raymond', source: 'iWAREHOUSE', default_fault: 'E-305' },
  { equipment: 'RYM-5530', label: 'Finger Lakes walkie #2', brand: 'Raymond', source: 'iWAREHOUSE', default_fault: 'E-118' },
  { equipment: 'TMH-1042', label: 'Hoosier #12 counterbalance', brand: 'Toyota', source: 'MyInsights', default_fault: 'P0A3F' },
  { equipment: 'TMH-1077', label: 'Hoosier #19 IC cushion', brand: 'Toyota', source: 'MyInsights', default_fault: 'P0C12' },
  { equipment: 'TMH-2210', label: 'Finger Lakes #3', brand: 'Toyota', source: 'MyInsights', default_fault: 'U0100' },
]
