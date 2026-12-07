// Live activity feed rows for the Control Tower, grouped by run_id.
// Mixed from ops.audit_log (actor_type, actor_id, action, detail) and ops.agent_runs
// (agent, model, latency_ms, tokens). `kind` says which table a row came from.
// Human actor_id is the user's uuid (as in the real audit log); show ops.profiles.display_name.
// Refused approvals never appear here: the insert is rolled back, so nothing is logged.
// Show refusals inline where the user clicked (see refusals.js), not in the feed.
import { FLEET_RUN_ID, FLEET_PROPOSAL_ID } from './fleetOrder'
import { FAULT_AUTO, FAULT_SINGLE } from './faults'

const at = (s) => `2026-12-17T${s}Z`

export const ACTIVITY = [
  // Beat 1 + 4: fleet order (human trigger)
  { kind: 'agent_run', ts: at('15:03:20'), run_id: FLEET_RUN_ID, agent: 'chat_orchestrator', model: 'claude-sonnet-5-5', latency_ms: 2140, input_tokens: 1830, output_tokens: 96, summary: 'Asked which model (clarifying question)' },
  { kind: 'agent_run', ts: at('15:03:51'), run_id: FLEET_RUN_ID, agent: 'supply_planning_worker', model: 'none (deterministic)', latency_ms: 40, input_tokens: null, output_tokens: null, summary: 's4.promise_options: 3 options, recommends option 1' },
  { kind: 'agent_run', ts: at('15:03:55'), run_id: FLEET_RUN_ID, agent: 'chat_orchestrator', model: 'claude-sonnet-5-5', latency_ms: 2630, input_tokens: 2480, output_tokens: 188, summary: 'Presented 3 options' },
  { kind: 'audit', ts: at('15:04:12'), run_id: FLEET_RUN_ID, actor_type: 'agent', actor_id: 'agent_runtime/chat_orchestrator', action: 'proposal_created', object_type: 'proposed_transaction', object_id: FLEET_PROPOSAL_ID, detail: { action: 'create_sales_order' } },
  { kind: 'audit', ts: at('15:04:12'), run_id: FLEET_RUN_ID, actor_type: 'system', actor_id: 'jidoka_gate', action: 'gate_evaluated', object_type: 'proposed_transaction', object_id: FLEET_PROPOSAL_ID, detail: { tier: 'dual', value: 640000 } },
  { kind: 'audit', ts: at('15:06:40'), run_id: FLEET_RUN_ID, actor_type: 'human', actor_id: '00000000-0000-4000-8000-000000000004', action: 'approval_approve', object_type: 'proposed_transaction', object_id: FLEET_PROPOSAL_ID, detail: { comment: 'dates check out', of: '1 of 2' } },
  { kind: 'audit', ts: at('15:07:52'), run_id: FLEET_RUN_ID, actor_type: 'human', actor_id: '00000000-0000-4000-8000-000000000003', action: 'approval_approve', object_type: 'proposed_transaction', object_id: FLEET_PROPOSAL_ID, detail: { of: '2 of 2' } },
  { kind: 'audit', ts: at('15:07:55'), run_id: FLEET_RUN_ID, actor_type: 'system', actor_id: 's4_gateway/chat_orchestrator', action: 'create', object_type: 'sales_order', object_id: '2000001', detail: { items: 3, confirmed_delivery_date: '2027-02-18' } },

  // Beat 2: Raymond fault, auto
  { kind: 'audit', ts: at('15:10:01'), run_id: FAULT_AUTO.run_id, actor_type: 'system', actor_id: 'fog_node', action: 'event_normalized', object_type: 'event', object_id: FAULT_AUTO.run_id, detail: { source: 'iWAREHOUSE', equipment: 'RYM-7741', fault_code: 'E-221', severity: 'warning' } },
  { kind: 'audit', ts: at('15:10:01'), run_id: FAULT_AUTO.run_id, actor_type: 'system', actor_id: 'event_router', action: 'routed', object_type: 'event', object_id: FAULT_AUTO.run_id, detail: { to: 'fault_orchestrator', llm: false } },
  { kind: 'agent_run', ts: at('15:10:02'), run_id: FAULT_AUTO.run_id, agent: 'service_worker', model: 'claude-haiku-5-5', latency_ms: 1380, input_tokens: 2210, output_tokens: 210, summary: 'SOP-SVC-014: mast encoder, 2.0 h' },
  { kind: 'agent_run', ts: at('15:10:02'), run_id: FAULT_AUTO.run_id, agent: 'parts_worker', model: 'claude-haiku-5-5', latency_ms: 760, input_tokens: 980, output_tokens: 120, summary: 'RY-ENC-221 at MUS1, 6 available, fits 7500-R45TT' },
  { kind: 'agent_run', ts: at('15:10:03'), run_id: FAULT_AUTO.run_id, agent: 'fault_orchestrator', model: 'claude-sonnet-5-5', latency_ms: 1950, input_tokens: 2650, output_tokens: 170, summary: 'One service_order_bundle proposal' },
  { kind: 'audit', ts: at('15:10:03'), run_id: FAULT_AUTO.run_id, actor_type: 'system', actor_id: 'jidoka_gate', action: 'gate_evaluated', object_type: 'proposed_transaction', object_id: FAULT_AUTO.id, detail: { tier: 'auto', value: 735 } },
  { kind: 'audit', ts: at('15:10:04'), run_id: FAULT_AUTO.run_id, actor_type: 'system', actor_id: 's4_gateway/fault_orchestrator', action: 'create', object_type: 'maintenance_order', object_id: '4000001', detail: { reservations: ['1000001'] } },

  // Beat 3: Toyota fault, waits for one approver
  { kind: 'audit', ts: at('15:12:38'), run_id: FAULT_SINGLE.run_id, actor_type: 'system', actor_id: 'fog_node', action: 'event_normalized', object_type: 'event', object_id: FAULT_SINGLE.run_id, detail: { source: 'MyInsights', equipment: 'TMH-1042', fault_code: 'P0A3F', severity: 'critical' } },
  { kind: 'agent_run', ts: at('15:12:40'), run_id: FAULT_SINGLE.run_id, agent: 'fault_orchestrator', model: 'claude-sonnet-5-5', latency_ms: 2310, input_tokens: 2890, output_tokens: 190, summary: 'Traction motor TY-TM-5500 at COL1, 6.0 h' },
  { kind: 'audit', ts: at('15:12:41'), run_id: FAULT_SINGLE.run_id, actor_type: 'system', actor_id: 'jidoka_gate', action: 'gate_evaluated', object_type: 'proposed_transaction', object_id: FAULT_SINGLE.id, detail: { tier: 'single', value: 5550 } },
]
