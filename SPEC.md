# TMHNA Agent Console: Prototype Build Spec v2

Updated 2026-12-03 · Will · supersedes v1 (2026-11-30)

## 1. Overview

We are building a web app on top of n8n agents that proves one claim: **one governed agent layer can act on S/4HANA from both a person and a machine trigger, and a deterministic gate, not the model, decides when a human must approve.**

- Site visit: 12/8
- Demo freeze: **12/14**
- Presentation: 12/17

**In scope**
- Four inputs: dealer chat, a routine machine event (bin low), and truck faults from two telematics sources (iWAREHOUSE for Raymond, MyInsights for Toyota)
- A fog node that normalizes both telematics payloads into one event shape
- One fault orchestrator, one chat orchestrator, and worker agents (Service, Parts; Procurement as a stretch goal) in n8n
- One rule-based workflow with no LLM (bin-low replenishment)
- A jidoka gate with four tiers (auto, single, dual, block), plus approve, reject and override
- SoD and approval limits enforced in the database
- Mock S/4 endpoints modeled on SAP's Maintenance Order, Reservation and Purchase Requisition APIs
- Two screens: Assistant (chat) and Control Tower (approvals queue, live activity feed, device simulator)

**Out of scope (on slides instead)**
- Live SAP, BTP Integration Suite, API Management, MCP or A2A gateways
- Joule (in the architecture as the internal door for TMHNA staff and as an orchestrator handoff target, but not built)
- Real edge devices, AMRs, real telematics feeds or real vendor API shapes
- Self-hosted models or fine-tuning (roadmap item)
- A graph database (Postgres `kg.nodes` and `kg.edges` stand in)
- Production auth, multiple tenants, mobile or voice

## 2. What changed since v1

| Area | v1 (11/30) | v2 (12/3) | Why |
|---|---|---|---|
| Hosting | Next.js on Vercel, n8n Cloud | Vite + React static site and self-hosted n8n, both on Render; Supabase backs n8n | Static site never sleeps; one less framework layer to debug; team decision |
| Autonomy | Truck fault always waits for a human | The gate decides: a routine fault auto-executes, an expensive or uncertain one waits | Team moved automation up a layer; TMH already has humans in the loop and wants more autonomy |
| Gate input | Evidence shown, tier fixed per path | Deterministic checks plus value thresholds from `ops.gate_rules`; no model-reported confidence | LLM confidence is poorly calibrated and easy for judges to attack |
| Parts reservation | Parts worker reserves stock before approval | Parts worker proposes only; the gateway writes the service order and reservation together after the gate | v1 left an orphaned reservation when a fault was rejected, and contradicted "agents only propose" |
| Telematics | One `/event/fault` shape | Two raw shapes plus a fog-node workflow that normalizes them | Both sources from day one (planning assumption until told otherwise) |
| Knowledge graph | Four master-data tables | `kg.nodes` and `kg.edges` with fault → component → part edges, synced from S/4 plus hand-authored engineering knowledge | Lookups alone don't ground the orchestrator |
| Approvals | One table, webhook decides | `ops.proposed_transactions` plus `ops.approvals`; the DB checks SoD and limits on insert, then the UI resumes n8n | Enables dual approval and keeps SoD out of UI code |
| Audit | `activity_log`, cleared on reset | `ops.audit_log` is append-only and survives reset; the UI filters by demo session | "The audit log survives a reset" is a GRC point |
| Freeze | 12/14 | 12/14 (unchanged) | |

## 3. System flow

```mermaid
flowchart LR
  subgraph Inputs
    CHAT[Dealer chat]
    BIN[Bin low, Line 3]
    IW[iWAREHOUSE fault<br/>Raymond]
    MI[MyInsights fault<br/>Toyota]
  end

  IW --> FOG[Fog node<br/>triage + normalize<br/>no LLM]
  MI --> FOG
  FOG --> ROUTER[Event router<br/>Switch, no LLM]
  ROUTER --> FO[Fault orchestrator<br/>Claude]
  FO --> SVC[Service worker<br/>RAG on SOPs]
  FO --> PRT[Parts worker<br/>read-only]

  CHAT --> CO[Chat orchestrator<br/>Claude + KG lookup]
  CO -->|answer only| CHAT
  CO -->|request that needs a write| PROP

  BIN --> RULE[Bin-low rule<br/>no LLM]

  FO --> PROP[(Proposed transaction)]
  RULE --> PROP
  PROP --> GATE{Jidoka gate<br/>rules in data}
  GATE -->|auto| GW[S/4 gateway]
  GATE -->|single / dual| Q[Approvals queue<br/>Wait node paused]
  Q -->|approved or override| GW
  Q -->|rejected| LOG[Audit log]
  GATE -->|block| LOG
  GW --> S4[(Mock S/4)]
  GW --> LOG
```

**Every write goes through the gate, including the rule-based path.** Nothing reaches mock S/4 except the gateway workflow, which is the only thing that connects as the `s4_gateway` role.

**Demo beats**

| Beat | Input | Path | Tier | What the judges see |
|---|---|---|---|---|
| 1 | Dealer asks "Is a hydraulic pump for SN 1042 in stock near Columbus?" | Chat orchestrator, read only | none (no write) | Cited answer in under 15 s |
| 2 | Bin low, Line 3 | Rule, no LLM | auto | Reservation plus "AMR mission sent" in under 5 s |
| 3 | Routine Raymond fault via iWAREHOUSE (low-cost part) | Fog → router → fault orchestrator → gate | auto | Service order and reservation posted with no human; every step in the feed |
| 4 | Expensive Toyota fault via MyInsights | Same path | single or dual | Proposal in the queue with evidence and gate reasons; workflow paused |
| 5 | Decisions on beat 4 | Approvals | | SoD rejection shown on purpose, then approve or override; the order posts |

## 4. Tech stack and environments

| Layer | Choice | Notes |
|---|---|---|
| Front end | Vite + React, Render static site | Free and never sleeps; supabase-js for auth, reads, approvals and Realtime |
| Orchestration | n8n self-hosted on Render (IU account) | `DB_TYPE=postgresdb`, schema `n8n` in Supabase; see gotchas below |
| Data, auth, realtime | Supabase (Postgres, pgvector, Auth, Realtime) | Free projects pause after inactivity; touch it weekly or upgrade through 12/17 |
| Orchestrator LLM | Claude, one pinned model version, temperature 0 | Model choice still open (section 13) |
| Worker LLM | One pinned model, temperature 0 | Open model via OpenRouter was discussed; decide with the orchestrator model |
| Embeddings | One pinned embedding model | Schema assumes 1536 dims (OpenAI text-embedding-3-small); change both table and function if it differs |
| Source control | One GitHub repo: web app, SQL, n8n workflow JSON exports | Export workflows after every working change; this replaces v1's dev/prod split |
| Secrets | Render env vars and n8n credentials only | Never in the repo; `VITE_` vars are public by design |

**n8n on Render gotchas**
- Free web services have an ephemeral filesystem and spin down after 15 minutes idle (about 1 minute to wake). Never rely on local SQLite.
- Connect to Supabase through the Supavisor session pooler, not the direct host.
- Set a fixed `N8N_ENCRYPTION_KEY`, or saved credentials become unreadable after a restart.
- Set `WEBHOOK_URL` to the onrender.com URL so Wait node resume URLs are correct.
- Set allowed CORS origins on every webhook the browser calls to the static site URL.
- Demo day: a Starter instance for December, or warm the service 5 minutes before presenting.

**Front-end env vars:** `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_N8N_URL`.

## 5. Data model

Three schemas plus one RAG table. Source of truth: `tmhna_schema_v0.2.sql` (v0.1 plus the changes in section 12).

| Schema | Tables | Role | Replaces (v1) |
|---|---|---|---|
| `s4` | `business_partner`, `plant`, `equipment`, `material`, `stock`, `maintenance_order`, `reservation`, `purchase_requisition` | Mock S/4, SAP OData field names. Never exposed in the Supabase API. | `trucks`, `parts`, `dealers`, `plants`, `s4_*` |
| `ops` | `profiles`, `telemetry_raw`, `events`, `requests`, `agent_runs`, `gate_rules`, `proposed_transactions`, `approvals`, `audit_log`, `demo_session` | Governance and demo control | `approvals`, `activity_log` |
| `kg` | `nodes`, `edges` | Knowledge graph for orchestrator grounding | master-data tables |
| `public` | `sop_documents` + `match_sop_documents()` | RAG store in n8n's Supabase Vector Store shape | `sop_chunks` |

**Key rules**
- Every call carries a `run_id` (the event id or request id). Every `ops` and `s4` row written during a run stores it, so the feed can stitch a run together.
- S/4 enforces its own rules: a reservation insert fails if stock isn't available, whatever the agent believed.
- `ops.audit_log` is append-only (update, delete and truncate are blocked by trigger). Every gate decision, approval and S/4 write is logged by the database.
- **Reset:** `ops.reset_demo()` restores `s4` to seed state, clears `events`, `requests`, `agent_runs`, `proposed_transactions` and `approvals`, and starts a new row in `ops.demo_session`. It does not touch `audit_log`; the Control Tower filters the feed by the current `demo_session_id`.

**KG node and edge types**
- Nodes: equipment, model, component, fault_code, material, plant, dealer, customer, supplier, sop
- Edges: INSTANCE_OF, OWNED_BY, SERVICED_BY, HAS_COMPONENT, INDICATES (fault → component), REPLACED_BY (component → material), FITS (material → model), STOCKED_AT, NEAREST_DC, SUPPLIED_BY, COVERED_BY (fault → sop)
- Master data syncs from S/4 through `kg.sync_from_s4()`; engineering knowledge (faults, components, SOP coverage) is loaded from the seed file. That split is the answer to "how is the graph built and refreshed."

## 6. Jidoka gate

`ops.evaluate_gate(proposal_id)` is deterministic SQL. The model never sets the tier, and it never sets the inputs either: the database computes the checks and the dollar value itself (S/4 standard price × quantity, plus labor hours × the rate in `ops.settings`). An agent's own cost estimate is stored for comparison only. A trigger blanks any gate-owned column an agent tries to pre-fill.

**Order of evaluation**
1. No enabled rule for the action → **block**.
2. Run the checks below. Any failed check → at least **single**, with the failure listed in `gate_reasons`.
3. Value above `auto_max_value` → at least **single**.
4. Value above `dual_above_value` → **dual**.
5. Nothing tripped → **auto**.

**Deterministic checks (replace confidence)**

| Check | Applies to | Source |
|---|---|---|
| Every worker returned `status: ok`, not `unknown` or `error` | all agent proposals | worker output |
| At least one SOP evidence item and one stock evidence item | fault bundles | proposal `evidence` |
| Fault code exists in the KG | fault bundles | `kg.nodes` |
| Proposed part FITS the truck's model | fault bundles, reservations | `kg.edges` |
| Stock available at the proposed plant | anything that reserves | `s4.stock` |

**Starting thresholds (seed values, tune after the site visit)**

| Action | Auto at or below | Dual above | Note |
|---|---|---|---|
| `service_order_bundle` (order + reservation) | $2,500 | $10,000 | Beats 3 and 4 |
| `create_reservation` | $1,500 | $7,500 | Bin-low path |
| `create_purchase_req` | $0 | $10,000 | Spending money always gets a human |

**Decisions on a waiting proposal:** approve, reject, or override (approve with a changed payload, for example a different part). An override is re-checked and re-valued on the new payload before it is accepted, logs both the original and the new payload, and counts as that approver's approval.

**Execution:** `ops.execute_proposal(proposal_id)` is the only path to S/4. It re-checks `approval_satisfied()`, posts through the mock S/4 API functions (`s4.post_*`) in one transaction, and is idempotent. If S/4 rejects the post (for example, stock was taken after the gate ran), nothing is written and the proposal is marked `failed` with the error.

## 7. API contracts

The browser reads and listens through Supabase and acts through n8n webhooks; n8n writes everything back to Supabase. All webhooks use header auth. Browser calls also send the user's Supabase access token as `Authorization: Bearer`, and n8n resolves it through `/auth/v1/user` so `requested_by` can be trusted.

**Webhooks**

| Endpoint | Called by | Request | Response |
|---|---|---|---|
| `POST /chat` | Assistant screen | `{run_id, message}` + bearer token | `{run_id, reply, citations[], proposal_id?}` (Respond to Webhook node) |
| `POST /telemetry/iwarehouse` | Simulator | iWAREHOUSE-style raw payload | `{run_id, status: "accepted"}` |
| `POST /telemetry/myinsights` | Simulator | MyInsights-style raw payload | `{run_id, status: "accepted"}` |
| `POST /event/bin-low` | Simulator | `{run_id, plant, line, product, qty_on_hand}` | `{run_id, status: "accepted"}` |
| `POST <resume_url>` | Control Tower, after a successful approval insert | `{proposal_id}` | `{status, s4_document?}` |
| `POST /reset` | Control Tower | none | `{status: "reset", demo_session_id}` |
| `GET /s4/stock` | Parts worker, chat orchestrator, bin-low rule | `product, plant?` | stock rows |

**S/4 writes have no webhook.** The mock S/4 API is three database functions (`s4.post_service_order_bundle`, `s4.post_reservation`, `s4.post_purchase_req`) that only `ops.execute_proposal()` can call. No role, including `s4_gateway`, can insert into `s4` tables directly. In production this is the BTP API Management layer in front of S/4's OData APIs.

**Proposal payloads** (what agents and the rule insert into `ops.proposed_transactions.payload`)

| Action | Payload |
|---|---|
| `service_order_bundle` | `{equipment, description, priority, fault_code, labor_hours, requirement_date?, parts: [{product, plant, storage_location?, quantity}]}` |
| `create_reservation` | `{product, plant, storage_location?, quantity, requirement_date?, equipment?}` |
| `create_purchase_req` | `{product, plant, quantity, supplier?}` |

Alongside the payload, agents fill `worker_statuses` (for example `{"service":"ok","parts":"ok"}`), `evidence`, `agent_cost_estimate_usd`, `proposed_by` and, for chat, `requested_by`.

**Mock telemetry payloads** (invented shapes so the fog node has real work; not the vendors' actual APIs)

```json
// iWAREHOUSE (Raymond)
{ "truckSerial": "RYM-7741", "eventCode": "E-221", "eventTime": "2026-12-14T15:02:11Z",
  "hourMeter": 6120, "siteId": "MUS-DC" }

// MyInsights (Toyota)
{ "serialNumber": "TMH-1042", "dtc": "P0A3F", "timestamp": 1797260531,
  "hours": 8450.5, "location": { "site": "COL-DC", "zone": "B" } }
```

The fog node maps both to one `ops.events` row: `{source_system, event_type: "truck_fault", equipment, fault_code, severity, normalized{...}}`. It drops `info`-level events (logs them as `ignored`) so only actionable faults reach the cloud path.

**Approvals (Supabase, not a webhook)**
1. The browser inserts into `ops.approvals`: `{proposal_id, decision: "approve" | "reject" | "override", comment, override_payload?}`. The DB trigger checks the approver's role, SoD and approval limit, and refuses a bad insert before n8n is involved.
2. On success, the browser POSTs the proposal's `resume_url`. The gateway re-checks `ops.approval_satisfied()` before any write, so calling the URL directly can't skip approval.

## 8. n8n workflows

Ten workflows. Four call an LLM. The Wait node lives in the gateway (a main workflow), never inside a tool sub-workflow.

| # | Workflow | Trigger | What it does | LLM? | DB role |
|---|---|---|---|---|---|
| WF1 | Fog node | `/telemetry/*` | Store raw payload, triage severity, map to one event shape, drop info-level | No | agent_runtime |
| WF2 | Event router | WF1 | Switch on `event_type`: `truck_fault` → WF3 | No | agent_runtime |
| WF3 | Fault orchestrator | WF2 | KG neighborhood of the truck and fault; calls WF5 then WF6; assembles one `service_order_bundle` proposal; calls WF9 | Yes | agent_runtime |
| WF4 | Chat orchestrator | `/chat` | KG lookup and workers as tools; answers with citations; writes a proposal only when the user asks for a change | Yes | agent_runtime |
| WF5 | Service worker | tool | SOP retrieval; returns likely component, recommended part and evidence as JSON | Yes | agent_runtime |
| WF6 | Parts worker | tool | Reads stock (`GET /s4/stock`) and KG FITS edges; proposes part, plant and quantity; never writes | Yes, light | agent_runtime |
| WF7 | Procurement worker (stretch) | tool | Proposes a purchase requisition when stock is short | Yes, light | agent_runtime |
| WF8 | Bin-low rule | `/event/bin-low` | Below reorder point → `create_reservation` proposal → WF9; logs "AMR mission sent to Line 3" on execute | No | agent_runtime |
| WF9 | S/4 gateway | WF3, WF4, WF8 | `evaluate_gate`; auto → `execute_proposal`; single/dual → store `resume_url`, Wait; on resume → `execute_proposal` (re-checks approval, posts override payload if any, syncs KG) → update event status | No | s4_gateway |
| WF10 | Reset | `/reset` | Calls `ops.reset_demo()` | No | s4_gateway |

Every workflow writes `ops.agent_runs` (LLM steps) or `ops.audit_log` (everything else) at each step with the `run_id`, so the Control Tower can stream the run and we can report task time and token cost.

## 9. Agent design

Each agent has a short system prompt, only the tools it needs, temperature 0, and a fixed output schema enforced by a structured output parser.

| Agent | Tools | Prompt essentials |
|---|---|---|
| Fault orchestrator | KG neighborhood, Service worker, Parts worker | Plan the steps; never invent part numbers, stock or prices; return one proposal; never write |
| Chat orchestrator | KG lookup, stock read, Service worker, Parts worker | Answer from tool results only and cite them; propose a change only when the user asks for one; say what you don't know |
| Service worker | SOP retrieval | Diagnose from the fault code and SOP text only; cite the SOP passage; say `unknown` when unsure |
| Parts worker | Stock read, KG FITS edges | Propose only parts that fit the model and exist in stock; prefer the nearest plant (NEAREST_DC); report what you checked |

**Worker output schema**

```json
{
  "agent": "service | parts | procurement",
  "status": "ok | unknown | error",
  "proposed_action": { "type": "service_order_bundle | reservation | purchase_req | none", "fields": {} },
  "evidence": [ { "source": "sop | s4_stock | kg", "ref": "", "excerpt": "" } ],
  "cost_estimate_usd": 0
}
```

Workers no longer return a tier; the gate sets it. The approvals queue shows evidence and gate reasons, never a model confidence score.

## 10. Front end

Two screens, a shared header, and a persona switcher (sign in as a seeded demo user). Vite + React, deployed as a Render static site.

**How data reaches the screen**
- Reads: supabase-js queries on `ops` and `kg` (exposed schemas)
- Live: Realtime subscriptions on `ops.events`, `ops.proposed_transactions`, `ops.agent_runs`, `ops.audit_log`, filtered by `demo_session_id`, plus a manual refresh button as a fallback
- Actions: `fetch` to n8n webhooks with the bearer token
- Approvals: Supabase insert, then POST `resume_url`

**Screen 1: Assistant (dealer / parts counter)**
- Chat thread with cited answers (source chips for stock, SOP or KG)
- Suggested prompts, for example "Is a hydraulic pump for truck SN 1042 in stock near Columbus?"
- Side panel with the truck or part the conversation is about

**Screen 2: Control Tower (service manager)**
- Approvals queue: proposal, evidence list, gate reasons, cost, tier badge, and Approve, Reject, Override
- Live activity feed: one row per step, with timestamp, actor and identity, grouped by `run_id`
- Device simulator: "Bin low, Line 3", "Raymond fault (iWAREHOUSE)" and "Toyota fault (MyInsights)" with a truck picker
- AMR mission status line and a Reset demo button

**States to design for:** empty queue, agent working (streamed steps), auto-executed, awaiting approval (single, dual with one of two), approved, overridden, rejected, SoD refusal message, error with retry.

**Branding**

| Token | Value | Use |
|---|---|---|
| Primary red | #EB0A1E (confirm against TMHNA's brand guide) | Primary buttons, approval-tier badges, active nav |
| White | #FFFFFF | Page and card backgrounds |
| Charcoal | #1A1A1A | Header bar, body text |
| Light gray | #F4F4F5 | Panels, table stripes |
| Status green, amber | Standard success and warning tones | Executed, awaiting |

Use a text wordmark ("TMHNA Agent Console") and no Toyota or Raymond logos: the prototype is a concept for a class case, not an official TMHNA product.

## 11. Identity and SoD

| Identity | Type | Can do | Cannot do |
|---|---|---|---|
| `dealer_user` | Person (dealer / parts counter) | Chat, read stock, request changes | Approve anything |
| `svc_manager` | Person, approver, limit $10,000 | Approve, reject, override | Approve its own request; approve above $10,000 |
| `ops_director` | Person, approver, limit $50,000 | Second approver for dual-tier proposals | Approve its own request |
| `agent_runtime` | n8n agents, fog node, bin-low rule | Read S/4 and KG, write logs and proposals | Write S/4, approve, execute |
| `s4_gateway` | n8n gateway workflow | Evaluate the gate, write S/4 after the gate passes | Approve |

**SoD moment in the demo:** `svc_manager` asks in chat for a spare drive motor at Muscatine, which creates a `create_purchase_req` proposal requested by `svc_manager`. `svc_manager` tries to approve it and the database refuses with a visible message. `ops_director` approves it instead.

## 12. Schema v0.2 changes (from v0.1)

Done in `tmhna_schema_v0.2.sql` and tested on Postgres 16 + pgvector with Supabase auth stubs (gate tiers, SoD, approval limits, override re-checks, idempotent execution, failed post, reset, append-only audit, and role permission denials).

- [x] Rename `correlation_id` to `run_id` everywhere
- [x] Gate no longer reads confidence; the DB computes `checks` and `est_value` (`ops.compute_checks`, `ops.payload_value`)
- [x] Trigger blanks gate-owned columns on insert, so agents can't pre-fill a tier or value
- [x] `service_order_bundle` action replaces `create_maintenance_order`; order and reservations post atomically
- [x] `override` decision with `override_payload`; re-checked and re-valued; `final_payload` is what posts
- [x] `ops.execute_proposal()` is the only path to S/4; `s4_gateway` has no direct S/4 writes
- [x] `ops.demo_session`, `demo_session_id` on run tables and `audit_log`; `ops.snapshot_seed()` and `ops.reset_demo()`
- [x] `kg.sync_from_s4()` writes FITS edges from `material.compatible_models`; `kg.edges.rel` is constrained to the edge types in section 5
- [x] `ops_director` persona; PR dual threshold raised to $10,000 so one director can approve the beat 5 PR
- [ ] Seed file: plants (Columbus IN, Syracuse NY parts DCs; Greene NY; Muscatine IA), trucks on both telematics sources, parts priced so beat 3 lands under $2,500 and beat 4 above it, stock with reorder points, fault codes, components, INDICATES / REPLACED_BY / COVERED_BY / NEAREST_DC edges, 3 to 5 SOPs, demo users (then `select ops.snapshot_seed(); select kg.sync_from_s4();`)

## 13. Acceptance criteria

The demo is done when every box passes **three runs in a row** after a reset.

**Beat 1: Dealer asks (no write)**
- [ ] Answer returns in under 15 seconds with stock quantity and plant
- [ ] Answer cites at least one source; no proposal is created

**Beat 2: Bin low (rule, auto)**
- [ ] Reservation created and "AMR mission sent to Line 3" appears within 5 seconds
- [ ] Feed shows `agent_runtime` and `s4_gateway` as identities and no LLM step
- [ ] Gate decision `auto` is in the audit log

**Beat 3: Routine Raymond fault (auto)**
- [ ] iWAREHOUSE payload is normalized by the fog node and routed with no LLM
- [ ] Proposal passes all checks and is under the auto limit; order and reservation post with no human
- [ ] Feed shows every step with timestamps and who acted

**Beat 4: Expensive Toyota fault (approval)**
- [ ] MyInsights payload is normalized into the same event shape as beat 3
- [ ] Proposal lands in the queue with at least one SOP and one stock evidence item and its gate reasons
- [ ] Workflow stays paused until a decision

**Beat 5: Decisions**
- [ ] Self-approval by the requester is refused with a visible message
- [ ] Approval above the approver's limit is refused
- [ ] An override to a part that doesn't fit the truck is refused
- [ ] Approve posts the bundle; Reject posts nothing; Override changes the part, then posts
- [ ] Calling `resume_url` without a valid approval writes nothing

**Reliability**
- [ ] Reset returns `s4` and run tables to seed state; audit log keeps prior sessions
- [ ] n8n restart on Render keeps workflows and credentials
- [ ] Backup video recorded after the 12/14 freeze

## 14. Open decisions, workstreams and timeline

**Decisions still open**
- [ ] Orchestrator, worker and embedding models to pin (cost, data handling, embedding dimensions)
- [ ] "IU account": Render account under IU email running self-hosted n8n, or an IU-provided n8n instance?
- [ ] Render plan for n8n through 12/17 (Starter or warm-up routine), and who pays
- [ ] Front-end owner
- [ ] SOP authors and which 3 to 5 SOPs we write for the fault use case
- [ ] Team sign-off on beats 3 to 5 replacing v1's "fault always waits for a human"

**Workstreams**

| Workstream | Owner | Due |
|---|---|---|
| Supabase schema v0.2 (done 12/3), seed data | Will | 12/5 |
| Infra: Supabase project, n8n on Render, static site shell | Will | 12/5 |
| SOP documents (3 to 5 short pages) | TBD | 12/5 |
| Telemetry loop end to end (WF1, WF2, WF3, WF5, WF6, WF9) | Will | 12/9 |
| Front end, Screens 1 and 2 | TBD | 12/11 |
| Chat path, RAG, bin-low rule (WF4, WF8, WF10) | Will | 12/12 |
| Tune to site-visit input, rehearse | Whole team | 12/13 |
| Freeze and backup video | Whole team | 12/14 |
