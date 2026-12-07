// Fleet order (SPEC.md beats 1 and 4). Every number below is the real output of
// s4.promise_options and the gate on seed v0.3 (see tests/test_v0.3_expected_output.txt).
// Shapes follow SPEC.md section 7.

export const FLEET_RUN_ID = '7f3c2a10-0000-4000-8000-00000000f001'
export const FLEET_SESSION_ID = 'chat-session-demo-1'
export const FLEET_PROPOSAL_ID = 'bbbbbbbb-0000-0000-0000-000000000001'

const line = (quantity, plant, source, production_week, confirmed_delivery_date) => ({
  model: '7500-R45TT',
  quantity,
  plant,
  source,
  production_week,
  confirmed_delivery_date,
})

// Output of s4.promise_options('7500-R45TT', 20, 'OH', '2027-03-01'), as of 2026-12-17
export const PROMISE_OPTIONS = [
  {
    option_no: 1,
    option_type: 'split',
    total_qty: 20,
    confirmed_date: '2027-02-18',
    meets_need_by: true,
    lines: [
      line(12, 'GRN1', 'stock', null, '2026-12-19'),
      line(4, 'MUS1', 'production', '2027-02-01', '2027-02-11'),
      line(4, 'MUS1', 'production', '2027-02-08', '2027-02-18'),
    ],
  },
  {
    option_no: 2,
    option_type: 'single_plant',
    total_qty: 20,
    confirmed_date: '2027-03-04',
    meets_need_by: false,
    lines: [
      line(4, 'MUS1', 'production', '2027-02-01', '2027-02-11'),
      line(4, 'MUS1', 'production', '2027-02-08', '2027-02-18'),
      line(6, 'MUS1', 'production', '2027-02-15', '2027-02-25'),
      line(6, 'MUS1', 'production', '2027-02-22', '2027-03-04'),
    ],
  },
  {
    option_no: 3,
    option_type: 'single_plant',
    total_qty: 20,
    confirmed_date: '2027-03-10',
    meets_need_by: false,
    lines: [
      line(12, 'GRN1', 'stock', null, '2026-12-19'),
      line(3, 'GRN1', 'production', '2027-02-22', '2027-03-03'),
      line(5, 'GRN1', 'production', '2027-03-01', '2027-03-10'),
    ],
  },
]

// Same request after the order posts: capacity is booked, so the best date moves out
export const PROMISE_OPTIONS_AFTER_POST = [
  {
    option_no: 1,
    option_type: 'split',
    total_qty: 20,
    confirmed_date: '2027-03-10',
    meets_need_by: false,
    lines: [
      line(6, 'MUS1', 'production', '2027-02-15', '2027-02-25'),
      line(3, 'GRN1', 'production', '2027-02-22', '2027-03-03'),
      line(6, 'MUS1', 'production', '2027-02-22', '2027-03-04'),
      line(5, 'GRN1', 'production', '2027-03-01', '2027-03-10'),
    ],
  },
  {
    option_no: 2,
    option_type: 'single_plant',
    total_qty: 20,
    confirmed_date: '2027-03-11',
    meets_need_by: false,
    lines: [
      line(6, 'MUS1', 'production', '2027-02-15', '2027-02-25'),
      line(6, 'MUS1', 'production', '2027-02-22', '2027-03-04'),
      line(8, 'MUS1', 'production', '2027-03-01', '2027-03-11'),
    ],
  },
]

export const PLANT_NAMES = {
  GRN1: 'Greene NY Plant',
  MUS1: 'Muscatine IA Plant + DC',
  COL1: 'Columbus IN Parts DC',
  SYR1: 'Syracuse NY Parts DC',
}

// Chat thread. Responses use the /tmhna/chat contract:
// {run_id, reply, citations[], options[]?, proposal_id?}
// citations use the evidence shape {source, ref, excerpt}; source drives the chip
// (capacity | s4_stock | sop | kg).
export const CHAT_THREAD = [
  {
    role: 'user',
    text: 'I need 20 electric reach trucks for a warehouse customer in Ohio by March 1.',
  },
  {
    role: 'assistant',
    response: {
      run_id: FLEET_RUN_ID,
      reply:
        'Our electric reach truck is the Raymond 7500 (4,500 lb). Should I quote 20 of those, delivered to Ohio by March 1, 2027?',
      citations: [{ source: 'kg', ref: 'model:7500-R45TT', excerpt: 'Raymond 7500 Reach-Fork truck, BUILT_AT Greene NY and Muscatine IA' }],
    },
  },
  { role: 'user', text: 'Yes, the 7500.' },
  {
    role: 'assistant',
    response: {
      run_id: FLEET_RUN_ID,
      reply:
        'Three ways to supply 20 trucks. Option 1 is the only one that makes March 1: 12 ship now from finished stock at Greene and 8 are built at Muscatine in the weeks of Feb 1 and Feb 8, so the last truck arrives Feb 18. Using one plant only means waiting for its next free build slots (Mar 4 or Mar 10). I recommend option 1.',
      citations: [
        { source: 'capacity', ref: 's4.promise_options option 1', excerpt: 'confirmed 2027-02-18, meets need-by 2027-03-01' },
        { source: 'capacity', ref: 's4.production_capacity MUS1', excerpt: '4 free in weeks of 2027-02-01 and 2027-02-08' },
        { source: 's4_stock', ref: 's4.fg_stock GRN1', excerpt: '12 finished 7500-R45TT available' },
      ],
      options: PROMISE_OPTIONS,
    },
  },
  { role: 'user', text: 'confirm option 1' },
  {
    role: 'assistant',
    response: {
      run_id: FLEET_RUN_ID,
      reply:
        'Done: I proposed the order for option 1 (20 trucks, $640,000 at list). At this value it needs two approvers, so it is waiting in the approvals queue. You will see it here once it posts to S/4.',
      citations: [{ source: 'capacity', ref: 's4.promise_options option 1', excerpt: 'lines copied unchanged into the proposal' }],
      proposal_id: FLEET_PROPOSAL_ID,
    },
  },
]

// The proposal row as the approvals queue reads it (ops.proposed_transactions)
export const FLEET_PROPOSAL = {
  id: FLEET_PROPOSAL_ID,
  run_id: FLEET_RUN_ID,
  origin: 'human',
  action: 'create_sales_order',
  payload: {
    sold_to: 'D2001',
    ship_to_region: 'OH',
    requested_delivery_date: '2027-03-01',
    lines: PROMISE_OPTIONS[0].lines,
  },
  final_payload: null,
  worker_statuses: { supply_planning: 'ok' },
  evidence: [
    { source: 'capacity', ref: 's4.promise_options option 1 of 3', excerpt: 'confirmed 2027-02-18, meets need-by 2027-03-01' },
    { source: 's4_stock', ref: 's4.fg_stock GRN1', excerpt: '12 finished 7500-R45TT available' },
  ],
  agent_cost_estimate_usd: 640000,
  proposed_by: 'chat_orchestrator',
  requested_by: '00000000-0000-4000-8000-000000000001',
  est_value: 640000,
  checks: [
    { check: 'workers_ok', pass: true, detail: 'all workers ok' },
    { check: 'has_lines', pass: true, detail: '3 line(s), all quantities positive' },
    { check: 'model_known', pass: true, detail: 'all models known' },
    { check: 'plant_builds_model', pass: true, detail: 'every production plant builds its model' },
    { check: 'capacity_available', pass: true, detail: 'every line fits free stock or capacity' },
    { check: 'date_supported', pass: true, detail: 'every date supported by stock or capacity (as of 2026-12-17)' },
    { check: 'sold_to_is_dealer', pass: true, detail: 'D2001' },
  ],
  gate_tier: 'dual',
  gate_reasons: ['value 640000.00 above auto limit 50000.00', 'value above dual-approval threshold 250000.00'],
  status: 'awaiting_approval',
  resume_url: 'https://agentic.kelley.iu.edu/webhook-waiting/mock-1',
  s4_document: null,
  error: null,
  demo_session_id: 1,
  created_at: '2026-12-17T15:04:12Z',
}

// After sales_manager approves (1 of 2)
export const FLEET_APPROVALS_ONE_OF_TWO = [
  {
    id: 1,
    proposal_id: FLEET_PROPOSAL_ID,
    approver: '00000000-0000-4000-8000-000000000004',
    decision: 'approve',
    comment: 'dates check out',
    decided_at: '2026-12-17T15:06:40Z',
  },
]

// After ops_director approves (2 of 2) and the gateway executes
export const FLEET_PROPOSAL_EXECUTED = {
  ...FLEET_PROPOSAL,
  status: 'executed',
  s4_document: { sales_order: '2000001', items: 3, confirmed_delivery_date: '2027-02-18' },
  executed_at: '2026-12-17T15:07:55Z',
}

// A proposal that failed date_supported (an agent promised a date earlier than capacity allows)
export const FLEET_PROPOSAL_BAD_DATE = {
  ...FLEET_PROPOSAL,
  id: 'cccccccc-0000-0000-0000-000000000005',
  payload: {
    sold_to: 'D2001',
    ship_to_region: 'OH',
    requested_delivery_date: '2027-03-01',
    lines: [line(8, 'MUS1', 'production', '2027-03-01', '2027-03-05')],
  },
  est_value: 256000,
  checks: FLEET_PROPOSAL.checks.map((c) =>
    c.check === 'date_supported'
      ? { ...c, pass: false, detail: '7500-R45TT@MUS1 wk 2027-03-01 promised 2027-03-05, earliest 2027-03-11' }
      : c,
  ),
  gate_tier: 'dual',
  gate_reasons: [
    'check failed: date_supported (7500-R45TT@MUS1 wk 2027-03-01 promised 2027-03-05, earliest 2027-03-11)',
    'value 256000.00 above auto limit 50000.00',
    'value above dual-approval threshold 250000.00',
  ],
}
