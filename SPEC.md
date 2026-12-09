# TMHNA Agent Console: Prototype Build Spec v3

Updated 2026-12-08 (site-visit changes, end of section 2) · Will · supersedes v2 (2026-12-03) and v1 (2026-11-30)

## 1. Overview

We are building a web app on top of n8n agents that proves one claim: **one governed agent layer can act on SAP from both a person and a machine trigger, and a deterministic gate, not the model, decides when a human must approve.**

**What "SAP" means here (site visit 12/8).** TMHNA runs SAP ECC on Azure IaaS today and is moving to S/4HANA. The mock S/4 below stands in for whichever is live; the integration layer (BTP in production) keeps the agents the same through that switch. AS400/iSeries stays on-prem as a peer system for the shop floor (sales and series orders, nightly sync with Takahama); `s4.production_capacity` and `s4.fg_stock` stand in for the plant data AS400 owns and passes to SAP in batch.

The person trigger is a fleet order: **a dealership needs 20 forklifts for a customer; the agents check which plants can supply them and set an expected delivery date from production capacity.** The machine trigger is the truck-fault loop.

- Site visit: 12/8
- Demo freeze: **12/14**
- Presentation: 12/17

**In scope**
- Three inputs: a dealer fleet order in chat, and truck faults from two telematics sources (iWAREHOUSE for Raymond, MyInsights for Toyota)
- An event hub consumer (WF1) that normalizes both telematics payloads into one canonical truck model (truck, event, hours, fault, operator). In production it subscribes to TMHNA's existing cloud event hubs as one more consumer; the simulator's webhooks stand in for that subscription
- One fault orchestrator, one chat orchestrator, and worker agents (Service, Parts, Supply Planning) in n8n
- A deterministic promise function in the database that computes delivery options from finished stock, weekly production capacity and transit days. **The AI never calculates a delivery date.**
- A jidoka gate with four tiers (auto, single, dual, block), plus approve, reject and override
- SoD, approval limits and the two-person rule enforced in the database
- Mock S/4 endpoints modeled on SAP's Sales Order, Maintenance Order and Reservation APIs (Purchase Requisition stays in the schema but isn't demoed)
- Two screens: Assistant (chat with delivery option cards) and Control Tower (approvals queue, live activity feed, device simulator)

**Out of scope (on slides instead)**
- Live SAP, BTP Integration Suite, API Management, MCP or A2A gateways
- Joule (in the architecture as the internal door for TMHNA staff and as an orchestrator handoff target, but not built)
- Real edge devices, AMRs, real telematics feeds or real vendor API shapes
- Fog/edge nodes: phase 2, as a plant-floor edge layer (AGVs, robotic welders, kanban bin sensors). Not on trucks: truck data goes over cellular straight to TMHNA's cloud event hubs
- AS400 (stays on-prem as a peer; the capacity and finished-stock tables stand in for its data)
- Production model hosting: Claude via Amazon Bedrock and OpenAI via Azure OpenAI (the prototype calls the Anthropic and OpenAI APIs directly)
- Real production planning, S/4 ATP, pricing conditions and credit checks (the promise function and list prices stand in)
- Self-hosted models or fine-tuning (roadmap item)
- A graph database (Postgres `kg.nodes` and `kg.edges` stand in)
- Production auth, multiple tenants, mobile or voice

## 2. What changed since v1

| Area | v1 (11/30) | v2 (12/3) | Why |
|---|---|---|---|
| Hosting | Next.js on Vercel, n8n Cloud | Vite + React static site on Render; n8n on Kelley's shared server (`https://agentic.kelley.iu.edu`, smoke-tested 12/6) | Static site never sleeps; one less framework layer to debug; the shared server removes Render spin-down and n8n hosting setup |
| Autonomy | Truck fault always waits for a human | The gate decides: a routine fault auto-executes, an expensive or uncertain one waits | Team moved automation up a layer; TMH already has humans in the loop and wants more autonomy |
| Gate input | Evidence shown, tier fixed per path | Deterministic checks plus value thresholds from `ops.gate_rules`; no model-reported confidence | LLM confidence is poorly calibrated and easy for judges to attack |
| Parts reservation | Parts worker reserves stock before approval | Parts worker proposes only; the gateway writes the service order and reservation together after the gate | v1 left an orphaned reservation when a fault was rejected, and contradicted "agents only propose" |
| Telematics | One `/event/fault` shape | Two raw shapes plus a fog-node workflow that normalizes them | Both sources from day one (planning assumption until told otherwise) |
| Knowledge graph | Four master-data tables | `kg.nodes` and `kg.edges` with fault → component → part edges, synced from S/4 plus hand-authored engineering knowledge | Lookups alone don't ground the orchestrator |
| Approvals | One table, webhook decides | `ops.proposed_transactions` plus `ops.approvals`; the DB checks SoD and limits on insert, then the UI resumes n8n | Enables dual approval and keeps SoD out of UI code |
| Audit | `activity_log`, cleared on reset | `ops.audit_log` is append-only and survives reset; the UI filters by demo session | "The audit log survives a reset" is a GRC point |
| Freeze | 12/14 | 12/14 (unchanged) | |

**v3 (12/6)**

| Area | v2 (12/3) | v3 (12/6) | Why |
|---|---|---|---|
| Human use case | Dealer asks a read-only parts question | Dealer places a 20-truck fleet order; agents check which plants can supply it; the order posts through the gate (dual) | Team decision: shows the agent acting on S/4 for a person, not just answering |
| Delivery dates | n/a | `s4.promise_options()` computes options from stock, capacity and transit; the agent only picks and explains; the gate re-checks every date | "The AI can't promise a date the factory can't hit" |
| Rule-based path | Bin-low rule (WF8), auto reservation | Removed, with the purchase-requisition SoD moment and the parts-question beat | The fleet order already shows approval and SoD; fewer beats to rehearse |
| Approval | SoD and limits | Plus an explicit two-person-rule message for dual tier | The UI shows a clear sentence instead of a unique-constraint error |
| Schema | v0.2 | v0.2 plus `migrations/001_v0.3_fleet_order.sql` | Keeps the tested v0.2 file intact; harness checks v0.2 still passes after the migration |
| Front-end hosting (12/7) | Render static site | Vercel static site | Team decision; Vite builds deploy natively, no cold start |

**Site-visit changes (12/8)**

| Area | Before (v3) | Now | Why |
|---|---|---|---|
| Telematics ingestion | WF1 "fog node" | WF1 "event hub consumer" (same logic) | Trucks go cellular straight to TMHNA's cloud event hubs; the agents subscribe as one more consumer. Fog nodes move to phase 2 on the plant floor |
| Event shape | One event shape | Canonical truck model with a nullable `operator_id` | The Toyota and Raymond telematics platforms will merge; the model is what survives the merge |
| System of record | "S/4HANA" | ECC on Azure today, S/4HANA next; AS400 on-prem peer | Site visit |
| Model hosting | Not stated | Production: Claude via Bedrock, OpenAI via Azure OpenAI | TMHNA uses approved hosted models only; no open-weight or self-hosted |

Still open for the team (12/9): TMHNA said a human must stay in the loop and AI ordering parts in SAP is not approved yet. Beat 2 auto-executes today; making every repair wait for a human is one threshold change (`service_order_bundle` auto limit to $0), decided at the 12/9 team meeting.

## 3. System flow

```mermaid
flowchart LR
  subgraph Inputs
    CHAT[Dealer chat<br/>fleet order]
    IW[iWAREHOUSE fault<br/>Raymond]
    MI[MyInsights fault<br/>Toyota]
  end

  IW --> EHC[Event hub consumer<br/>triage + normalize<br/>no LLM]
  MI --> EHC
  EHC --> ROUTER[Event router<br/>Switch, no LLM]
  ROUTER --> FO[Fault orchestrator<br/>Claude]
  FO --> SVC[Service worker<br/>RAG on SOPs via the KG]
  FO --> PRT[Parts worker<br/>read-only]

  CHAT --> CO[Chat orchestrator<br/>Claude + KG lookup + memory]
  CO --> SP[Supply Planning worker]
  SP --> PROM[[s4.promise_options<br/>deterministic SQL]]
  CO -->|options, dealer confirms one| CHAT
  CO -->|confirmed option| PROP

  FO --> PROP[(Proposed transaction)]
  PROP --> GATE{Jidoka gate<br/>rules in data}
  GATE -->|auto| GW[S/4 gateway]
  GATE -->|single / dual| Q[Approvals queue<br/>Wait node paused]
  Q -->|approved or override| GW
  Q -->|rejected| LOG[Audit log]
  GATE -->|block| LOG
  GW --> S4[(Mock S/4<br/>stands in for ECC today)]
  AS400[(AS400 shop floor<br/>on-prem peer, not built)] -.->|batch sync| S4
  GW --> LOG
```

**Every write goes through the gate, including auto-executed faults.** Nothing reaches mock S/4 except the gateway workflow, which is the only thing that connects as the `s4_gateway` role.

**Core rule for the fleet order: the AI never calculates a delivery date.** A deterministic database function computes what stock and capacity allow; the agent picks among those options and explains the trade-off; the gate re-checks every date before anything posts; S/4 refuses to overbook. Deck line: "the AI can't promise a date the factory can't hit."

**Demo beats**

| Beat | Trigger | Path | Tier | What the judges see |
|---|---|---|---|---|
| 1 | Dealer in chat: "I need 20 electric reach trucks for a warehouse customer in Ohio by March 1" | Chat orchestrator asks for anything missing, Supply Planning worker gets options from the capacity function, dealer confirms one | dual | 2 to 3 options with plants, quantities and dates; the confirmed option becomes a proposal in the queue with capacity evidence |
| 2 | Routine Raymond fault (iWAREHOUSE) | Event hub consumer → router → fault orchestrator → gate | auto | Service order + reservation post with no human |
| 3 | Expensive Toyota fault (MyInsights) | Same | single | Proposal waits in the queue with SOP and stock evidence |
| 4 | Decisions on the fleet order | Approvals | | Refusals shown on purpose (below), then two approvers post the order and book capacity; asking for the same 20 trucks again now returns a later date |

**Refusals shown in beat 4**
- The dealer tries to approve: refused (not an approver).
- `svc_manager` (limit $10,000) tries to approve: refused (over limit).
- `sales_manager` approves, then tries to approve a second time: refused with "a second, different approver is required" (two-person rule). `ops_director` approves second and the order posts.
- Requester-cannot-approve (classic SoD) stays enforced and tested. Optional if time allows: the `sales_rep` persona places the order for the dealer, then tries to approve it.

**What the seeded numbers do** (seed v0.3, as of 2026-12-17; Raymond 7500 reach truck, list price $32,000)
- Option 1, split: 12 from Greene finished stock plus 8 from Muscatine production (weeks of 2/1 and 2/8). Delivered by 2027-02-18, meets March 1.
- Option 2, Muscatine only: four production weeks, 2027-03-04, misses.
- Option 3, Greene only: stock plus two production weeks, 2027-03-10, misses.
- 20 × $32,000 = $640,000, above the $250,000 dual threshold. After the order posts, the same request returns 2027-03-10 at best.

If time runs short, cut beat 3 (the Toyota approval) first; the fleet order already shows an approval (assumption A3).

## 4. Tech stack and environments

| Layer | Choice | Notes |
|---|---|---|
| Front end | Vite + React, static site on Vercel (`web/vercel.json`) | Decided 12/7 (replaces Render): free, no cold start. supabase-js for auth, reads, approvals and Realtime. Locally: `npm run dev` on port 5173 |
| Orchestration | n8n on Kelley's shared server, `https://agentic.kelley.iu.edu` | Smoke-tested 12/6: public webhooks, Supabase via session pooler, Claude tool calling and Wait resume all work; see notes below |
| Data, auth, realtime | Supabase (Postgres, pgvector, Auth, Realtime) | Free projects pause after inactivity; touch it weekly or upgrade through 12/17 |
| Orchestrator LLM | Claude, one pinned model version, temperature 0 | Proposed: Sonnet 5.5, pending team sign-off (section 14) |
| Worker LLM | One pinned model, temperature 0 | Proposed: Haiku 5.5, pending team sign-off |
| Production model hosting | Claude via Amazon Bedrock, OpenAI via Azure OpenAI | TMHNA's approved hosted models (12/8). The prototype calls the Anthropic and OpenAI APIs directly from n8n: same models, different endpoint, so no prompt or workflow logic changes |
| Embeddings | One pinned embedding model | Proposed: OpenAI text-embedding-3-small (1536 dims, matches the schema), pending team sign-off; change both table and function if it differs |
| Source control | One GitHub repo: web app, SQL, n8n workflow JSON exports | Export workflows after every working change; this replaces v1's dev/prod split |
| Secrets | n8n credentials on the Kelley server only | Never in the repo; the Vercel project holds only `VITE_` vars, which are public by design |

**n8n on the Kelley server**
- The server is shared with other teams. Prefix every webhook path with `tmhna/` so ours can't collide.
- Port `:5678` is blocked from outside IU. Until the admin sets `WEBHOOK_URL`, n8n builds Wait resume URLs with `:5678` in them, so WF9 strips it before storing `resume_url`.
- Connect to Supabase through the Supavisor session pooler, not the direct host. The Postgres user is `<role>.<project-ref>` (for example `agent_runtime.<project-ref>`).
- Set allowed CORS origins on every webhook the browser calls to the static site URL.
- We don't control server env vars or restarts; the workflow JSON in `n8n/` is the rollback plan.

**Front-end env vars:** `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_N8N_URL` (set to `https://agentic.kelley.iu.edu/webhook/tmhna`, so the app calls `${VITE_N8N_URL}/chat`).

## 5. Data model

Three schemas plus one RAG table and a chat-memory schema. Source of truth: `tmhna_schema_v0.2.sql` plus `migrations/` (001 fleet order, 002 chat memory, 003 RLS read rules, 004 SOP read for agents; changes in section 12).

| Schema | Tables | Role | Replaces (v1) |
|---|---|---|---|
| `s4` | `business_partner`, `plant`, `equipment`, `material`, `stock`, `maintenance_order`, `reservation`, `purchase_requisition`; v0.3: `truck_model`, `plant_model`, `production_capacity`, `fg_stock`, `transit_lane`, `sales_order`, `sales_order_item` | Mock S/4, SAP OData field names. Never exposed in the Supabase API. | `trucks`, `parts`, `dealers`, `plants`, `s4_*` |
| `ops` | `profiles`, `telemetry_raw`, `events`, `requests`, `agent_runs`, `gate_rules`, `proposed_transactions`, `approvals`, `audit_log`, `demo_session` | Governance and demo control | `approvals`, `activity_log` |
| `kg` | `nodes`, `edges` | Knowledge graph for orchestrator grounding | master-data tables |
| `public` | `sop_documents` + `match_sop_documents()` | RAG store in n8n's Supabase Vector Store shape. Prototype (12/8): SOP text loaded with the embedding left null; WF5 finds the SOP through the KG (fault COVERED_BY sop) and reads its text as `agent_runtime` (migration 004). Production fills the embeddings (WF11) and adds vector search for manuals the graph doesn't link yet | `sop_chunks` |
| `chat` | `n8n_chat_histories` (migration 002) | WF4 conversation memory, keyed by `session_id`. Not exposed to the browser; the only schema where `agent_runtime` may create tables | n/a |

**Key rules**
- Every call carries a `run_id` (the event id or request id). Every `ops` and `s4` row written during a run stores it, so the feed can stitch a run together.
- S/4 enforces its own rules: a reservation insert fails if stock isn't available, and a sales order fails if any line would overbook finished stock or weekly capacity, whatever the agent believed.
- `ops.audit_log` is append-only (update, delete and truncate are blocked by trigger). Every gate decision, approval and S/4 write is logged by the database.
- **Reset:** `ops.reset_demo()` restores `s4` to seed state (stock, production capacity and finished stock; sales orders cleared), clears `events`, `requests`, `agent_runs`, `proposed_transactions` and `approvals`, and starts a new row in `ops.demo_session`. It does not touch `audit_log`; the Control Tower filters the feed by the current `demo_session_id`.

**KG node and edge types**
- Nodes: equipment, model, component, fault_code, material, plant, dealer, customer, supplier, sop, region
- Edges: INSTANCE_OF, OWNED_BY, SERVICED_BY, HAS_COMPONENT, INDICATES (fault → component), REPLACED_BY (component → material), FITS (material → model), STOCKED_AT, NEAREST_DC, SUPPLIED_BY, COVERED_BY (fault → sop), BUILT_AT (model → plant), SERVES (plant → region, `transit_days`)
- Master data (including BUILT_AT from `s4.plant_model` and SERVES from `s4.transit_lane`) syncs from S/4 through `kg.sync_from_s4()`; engineering knowledge (faults, components, SOP coverage) is loaded from the seed file. That split is the answer to "how is the graph built and refreshed."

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
| `has_lines`: at least one line, every quantity positive | sales orders | payload |
| `model_known`: model exists | sales orders | `s4.truck_model` |
| `plant_builds_model`: every production line's plant builds that model | sales orders | `s4.plant_model` |
| `capacity_available`: every line fits free stock or weekly capacity right now | sales orders | `s4.fg_stock`, `s4.production_capacity` |
| `date_supported`: no line promises earlier than its date rule allows | sales orders | `s4.line_ship_date()`, `s4.transit_lane` |
| `sold_to_is_dealer`: the sold-to account is a dealer | sales orders | `s4.business_partner` |

**Starting thresholds (seed values, tune after the site visit)**

| Action | Auto at or below | Dual above | Note |
|---|---|---|---|
| `service_order_bundle` (order + reservation) | $2,500 | $10,000 | Beats 2 and 3 |
| `create_reservation` | $1,500 | $7,500 | Kept in the schema; bin-low beat removed in v3 |
| `create_purchase_req` | $0 | $10,000 | Spending money always gets a human (not demoed in v3) |
| `create_sales_order` | $50,000 | $250,000 | Beat 1: 20 × $32,000 list = $640,000, so dual. Value = quantity × `truck_model.list_price` |

**Delivery dates (fleet order).** `s4.promise_options(model, qty, region, need_by, as_of?)` is read-only SQL that returns up to 3 options, each with `option_no`, `option_type`, `lines` (already in payload shape), `confirmed_date` (latest line date) and `meets_need_by`.
- Date rule (`s4.line_ship_date()`, shared with the gate): stock ships at `as_of + transit_days`; production ships at `week_start + 7 + transit_days`.
- Options: one per plant that can fill the quantity on its own (stock first, then its earliest free weeks), plus a split that takes the earliest-delivering stock or capacity across plants. Duplicates are dropped; sorted by date.
- `as_of` defaults to `ops.settings.demo_as_of` (stored as YYYYMMDD, seeded 20261217) so every rehearsal gets the same dates; unset, it falls back to today.
- `agent_runtime` can execute it; nothing else in the fleet path computes a date.

**Decisions on a waiting proposal:** approve, reject, or override (approve with a changed payload, for example a different part). An override is re-checked and re-valued on the new payload before it is accepted, logs both the original and the new payload, and counts as that approver's approval. The same approver can't decide twice on one proposal: the database answers with the two-person-rule message.

**Execution:** `ops.execute_proposal(proposal_id)` is the only path to S/4. It re-checks `approval_satisfied()`, posts through the mock S/4 API functions (`s4.post_*`) in one transaction, and is idempotent. If S/4 rejects the post (for example, stock or capacity was taken after the gate ran), nothing is written and the proposal is marked `failed` with the error.

## 7. API contracts

The browser reads and listens through Supabase and acts through n8n webhooks; n8n writes everything back to Supabase. All webhooks use header auth. Browser calls also send the user's Supabase access token as `Authorization: Bearer`, and n8n resolves it through `/auth/v1/user` so `requested_by` can be trusted.

**Webhooks** (all paths are prefixed `tmhna/` because the n8n server is shared; full URL is `https://agentic.kelley.iu.edu/webhook/tmhna/...`)

| Endpoint | Called by | Request | Response |
|---|---|---|---|
| `POST /tmhna/chat` | Assistant screen | `{session_id, message}` + bearer token (a browser `run_id` is ignored; n8n creates the run_id as the new `ops.requests` id and returns it) | `{run_id, reply, citations[], options[]?, proposal_id?}` (Respond to Webhook node). `session_id` keys the chat memory; `options[]` drives the option cards |
| `POST /tmhna/telemetry/iwarehouse` | Simulator | iWAREHOUSE-style raw payload | `{run_id, status: "accepted"}` |
| `POST /tmhna/telemetry/myinsights` | Simulator | MyInsights-style raw payload | `{run_id, status: "accepted"}` |
| `POST <resume_url>` | Approvals screen, only once the proposal's status is final (`approved` or `rejected`) | `{proposal_id}` as a simple CORS request (`text/plain`, no Authorization header, so no preflight; the database re-checks approval) | `{status, s4_document?, error?}` with `Access-Control-Allow-Origin` |
| `POST /tmhna/reset` | Control Tower | none | `{status: "reset", demo_session_id}` |
| `GET /tmhna/s4/stock` | Not built (12/8): WF6 reads stock with one read-only SQL query as `agent_runtime` instead | `product, plant?` | stock rows |

**S/4 writes have no webhook.** The mock S/4 API is four database functions (`s4.post_sales_order`, `s4.post_service_order_bundle`, `s4.post_reservation`, `s4.post_purchase_req`) that only `ops.execute_proposal()` can call. No role, including `s4_gateway`, can insert into `s4` tables directly. In production this is the BTP API Management layer in front of S/4's OData APIs.

**Proposal payloads** (what agents insert into `ops.proposed_transactions.payload`)

| Action | Payload |
|---|---|
| `service_order_bundle` | `{equipment, description, priority, fault_code, labor_hours, requirement_date?, parts: [{product, plant, storage_location?, quantity}]}` |
| `create_reservation` | `{product, plant, storage_location?, quantity, requirement_date?, equipment?}` |
| `create_purchase_req` | `{product, plant, quantity, supplier?}` |
| `create_sales_order` | `{sold_to, ship_to_region, requested_delivery_date, lines: [{model, quantity, plant, source: "stock" \| "production", production_week?, confirmed_delivery_date}]}`. Lines are copied from the chosen `s4.promise_options` option; `sold_to` comes from the requester's `ops.profiles.business_partner`, not from the model |

Alongside the payload, agents fill `worker_statuses` (for example `{"service":"ok","parts":"ok"}` or `{"supply_planning":"ok"}`), `evidence` (sources `sop`, `s4_stock`, `kg`, or `capacity` for the option the dealer picked with the function's output), `agent_cost_estimate_usd`, `proposed_by` and, for chat, `requested_by`.

**Mock telemetry payloads** (invented shapes so the event hub consumer has real work; not the vendors' actual APIs)

```json
// iWAREHOUSE (Raymond)
{ "truckSerial": "RYM-7741", "eventCode": "E-221", "eventTime": "2026-12-14T15:02:11Z",
  "hourMeter": 6120, "siteId": "MUS-DC", "operatorId": "OP-2231" }

// MyInsights (Toyota)
{ "serialNumber": "TMH-1042", "dtc": "P0A3F", "timestamp": 1797260531,
  "hours": 8450.5, "location": { "site": "COL-DC", "zone": "B" }, "operator": { "badge": "TMH-OP-0418" } }
```

The event hub consumer maps both to the canonical truck model, stored as one `ops.events` row: `{source_system, event_type: "truck_fault", equipment, fault_code, severity, normalized{event_time, hour_meter, site, zone, operator_id}}`. `operator_id` is null when the payload has none (Raymond telematics is optional, and older trucks may not report an operator). It drops `info`-level events (logs them as `ignored`) so only actionable faults reach the cloud path.

**Approvals (Supabase, not a webhook)**
1. The browser inserts into `ops.approvals`: `{proposal_id, decision: "approve" | "reject" | "override", comment, override_payload?}`. The DB trigger checks the approver's role, SoD and approval limit, and refuses a bad insert before n8n is involved.
2. On success, the browser re-reads the proposal's `status`. Only when it is final (`approved` or `rejected`) does it POST the proposal's `resume_url`. A Wait node resumes once, so calling it after the first of two approvals would end the run before the second approver acts and the order would never post. The gateway re-checks `ops.approval_satisfied()` before any write, so calling the URL directly can't skip approval.

## 8. n8n workflows

Nine workflows (WF8 retired in v3; numbers kept so exports stay stable). Four call an LLM (WF3, WF4, WF5, WF6). The Wait node lives in the gateway (a main workflow), never inside a tool sub-workflow.

| # | Workflow | Trigger | What it does | LLM? | DB role |
|---|---|---|---|---|---|
| WF1 | Event hub consumer | `/tmhna/telemetry/*` (stands in for the cloud event hub subscription) | Store raw payload, triage severity, map to the canonical truck model, drop info-level | No | agent_runtime |
| WF2 | Event router | WF1 | Switch on `event_type`: `truck_fault` → WF3 | No | agent_runtime |
| WF3 | Fault orchestrator | WF2 | Reads the event, truck and KG links (fault INDICATES component, COVERED_BY sop); calls WF5 then WF6; Sonnet reviews the findings and writes the order text (it can only escalate: an inconsistency becomes a non-ok worker status); assembles one `service_order_bundle` proposal (parts from WF6, labor hours from the KG standard); calls WF9 without waiting | Yes | agent_runtime |
| WF4 | Chat orchestrator | `/tmhna/chat` | KG lookup, stock read and the Supply Planning worker as tools; asks for missing details (model or capacity class, quantity, delivery region, need-by date) before calling the worker; writes a `create_sales_order` proposal only after the dealer confirms an option (second message, so it uses n8n Postgres chat memory keyed by `session_id`); calls WF9 | Yes | agent_runtime |
| WF5 | Service worker | tool | SOP retrieval through the KG (no embeddings API needed); Haiku diagnoses from the SOP text; a code step checks the answer against it; returns likely component, recommended part and evidence as JSON. Vector-search variant kept as `WF5_service_worker_vector.json` | Yes | agent_runtime |
| WF6 | Parts worker | tool | One read-only query for candidate parts (KG REPLACED_BY + FITS, S/4 stock, NEAREST_DC); Haiku picks part, plant and quantity; a code step checks the pick is a real candidate that fits and is in stock; never writes | Yes, light | agent_runtime |
| WF7 | Supply Planning worker | tool | Calls `s4.promise_options`; a code step applies the recommendation rule (earliest option that meets the need-by date, else earliest overall); returns the options plus the recommendation in the standard worker schema with `capacity` evidence; logs to `ops.agent_runs`; never writes S/4 | No (decided 12/7: the rule is mechanical, so a model adds a failure point and no judgment) | agent_runtime |
| WF8 | Retired in v3 (was the bin-low rule) | | | | |
| WF9 | S/4 gateway | WF3, WF4 (called without waiting for it to finish, since it may pause for approval) | `evaluate_gate`; auto → `execute_proposal`; single/dual → store `resume_url` with `:5678` removed (blocked outside IU), Wait; on resume → `execute_proposal` (re-checks approval, posts override payload if any, syncs KG) → update event status | No | s4_gateway |
| WF10 | Reset | `/tmhna/reset` | Calls `ops.reset_demo()` | No | s4_gateway |
| WF11 | SOP ingestion (production path, not used in the demo) | Manual | Deletes and re-embeds every SOP in `seed/sops/` into `public.sop_documents` with OpenAI embeddings. The demo loads the same text with `seed/sops/sop_documents_load.sql` instead (no embeddings). Both generated by `seed/sops/build_ingest_workflow.py` | Embeddings only | Supabase service key (n8n credential) |

Every workflow writes `ops.agent_runs` (LLM steps) or `ops.audit_log` (everything else) at each step with the `run_id`, so the Control Tower can stream the run and we can report task time and token cost. Each `ops.agent_runs.output` includes a one-line `summary` in plain English (for example "s4.promise_options: 3 options, recommends option 1"); the Control Tower feed shows it.

## 9. Agent design

Each agent has a short system prompt, only the tools it needs, temperature 0, and a fixed output schema enforced by a structured output parser.

| Agent | Tools | Prompt essentials |
|---|---|---|
| Fault orchestrator | KG neighborhood, Service worker, Parts worker | Plan the steps; never invent part numbers, stock or prices; return one proposal; never write |
| Chat orchestrator | KG lookup, stock read, Supply Planning worker | Ask for any missing detail before calling a worker; answer from tool results only and cite them; never state a date or quantity a tool didn't return; propose a sales order only after the dealer confirms an option; say what you don't know |
| Service worker | SOP retrieval | Diagnose from the fault code and SOP text only; cite the SOP passage; say `unknown` when unsure |
| Parts worker | Stock read, KG FITS edges | Propose only parts that fit the model and exist in stock; prefer the nearest plant (NEAREST_DC); report what you checked |
| Supply Planning worker (no LLM, WF7) | `s4.promise_options` | Not a model: a code step recommends the earliest option that meets the need-by date, otherwise the earliest overall. The chat orchestrator explains the choice to the dealer (for example "split across two plants to make March 1") |

**Worker output schema**

```json
{
  "agent": "service | parts | supply_planning",
  "status": "ok | unknown | error",
  "proposed_action": { "type": "service_order_bundle | sales_order | none", "fields": {} },
  "evidence": [ { "source": "sop | s4_stock | kg | capacity", "ref": "", "excerpt": "" } ],
  "cost_estimate_usd": 0
}
```

Workers no longer return a tier; the gate sets it. (12/7) Each worker's answer is checked by a code step against the data it was given (SOP text, candidate stock rows); a mismatch becomes `unknown`. The fault orchestrator's review adds `orchestrator_review` to `worker_statuses`: it can only escalate a proposal to a human, never lower its tier. Labor hours come from the KG standard, not the model, because the gate values the order from them. The approvals queue shows evidence and gate reasons, never a model confidence score.

## 10. Front end

Two screens, a shared header, and a role picker. Vite + React, deployed as a static site on Vercel.

**Entering the demo (changed 12/9).** The root URL is a "Choose a demo role" screen with one button per seeded demo user; there is no email or password field anywhere (`/login` redirects to it). Microsoft Defender Safe Links flagged the site when shared over IU Teams and email, most likely because a new domain opened on a password form. Each button still creates a real Supabase session for that user (`signInWithPassword` with a demo-only password, `VITE_DEMO_PASSWORD`), because the chat (WF4), Reset (WF10), RLS and the approval triggers all depend on `auth.uid()`. That password is public by design: anyone with the link can use the demo, and all data is invented. The page carries a robots noindex tag and the note "Academic prototype, IU MSIS x TMHNA case. No real data."

**How data reaches the screen**
- Reads: supabase-js queries on `ops` and `kg` (exposed schemas)
- Live: Realtime subscriptions on `ops.events`, `ops.proposed_transactions`, `ops.agent_runs`, `ops.audit_log`, filtered by `demo_session_id`, plus a manual refresh button as a fallback
- Actions: `fetch` to n8n webhooks with the bearer token
- Approvals: Supabase insert, then POST `resume_url` once the status is final (see section 7)
- `s4` is never exposed, so screens read order and capacity facts from proposal payloads, evidence and the audit log

**Screen 1: Assistant (dealer)**
- Chat thread with cited answers (source chips for capacity, stock, SOP or KG)
- Option cards: plant, stock vs. production, quantity, date, meets need-by yes/no, and a Confirm button that sends "confirm option N"
- Suggested prompt: "I need 20 electric reach trucks for a warehouse customer in Ohio by March 1"
- Side panel with the order or model the conversation is about

**Screen 2: Control Tower (service manager, sales manager, ops director)**
- Approvals queue: proposal, evidence list, gate reasons, cost, tier badge, and Approve, Reject, Override
- Sales order approvals: lines, requested vs. confirmed date, capacity evidence, gate reasons and the dual "1 of 2" state
- Live activity feed: one row per step, with timestamp, actor and identity, grouped by `run_id`
- Device simulator: "Raymond fault (iWAREHOUSE)" and "Toyota fault (MyInsights)" with a truck picker
- Reset demo button, always visible (judges may explore in free time), with a confirm step. Resetting keeps the audit history, which is worth pointing out to judges
- Stretch: a small weekly capacity chart that changes when the order posts (needs a read path, since `s4` isn't exposed)

**States to design for:** empty queue, agent working (streamed steps), clarifying question, options awaiting confirm, auto-executed, awaiting approval (single, dual with one of two), approved, overridden, rejected, refusal messages (not an approver, over limit, two-person rule, SoD), error with retry.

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
| `dealer_user` | Person (dealer), acts for business partner D2001 | Chat, read stock, place fleet orders (confirm an option) | Approve anything |
| `svc_manager` | Person, approver, limit $10,000 | Approve, reject, override | Approve its own request; approve above $10,000 |
| `sales_manager` | Person, approver, limit $750,000 | Approve sales orders (first of two on the fleet order) | Approve its own request; approve twice; approve above $750,000 |
| `ops_director` | Person, approver, limit $2,000,000 | Second approver for dual-tier proposals | Approve its own request; approve twice |
| `sales_rep` (optional) | Person (TMHNA), approver, limit $25,000 | Place an order for a dealer | Approve its own request |
| `agent_runtime` | n8n agents, event hub consumer | Read S/4 and KG, call `s4.promise_options`, write logs and proposals | Write S/4, approve, execute |
| `s4_gateway` | n8n gateway workflow | Evaluate the gate, write S/4 after the gate passes | Approve |

Each person's session is created by its role button on the entry screen (section 10); the rules in this table are unchanged and still enforced by the database for whoever entered. Persona values in `ops.profiles` are `dealer`, `service_manager`, `sales_manager`, `ops_director` and `sales_rep`. `ops.profiles.business_partner` records the account a user acts for, and n8n fills `sold_to` from it.

**Refusal moments in the demo (beat 4):** the dealer can't approve (not an approver); `svc_manager` is over its limit; `sales_manager` approving a second time gets the two-person-rule message. Requester-cannot-approve stays enforced and tested; showing it with `sales_rep` is optional.

## 12. Schema changes

**v0.2 (from v0.1)**, in `tmhna_schema_v0.2.sql`, tested on Postgres 16 + pgvector with Supabase auth stubs (gate tiers, SoD, approval limits, override re-checks, idempotent execution, failed post, reset, append-only audit, and role permission denials).

- [x] Rename `correlation_id` to `run_id` everywhere
- [x] Gate no longer reads confidence; the DB computes `checks` and `est_value` (`ops.compute_checks`, `ops.payload_value`)
- [x] Trigger blanks gate-owned columns on insert, so agents can't pre-fill a tier or value
- [x] `service_order_bundle` action replaces `create_maintenance_order`; order and reservations post atomically
- [x] `override` decision with `override_payload`; re-checked and re-valued; `final_payload` is what posts
- [x] `ops.execute_proposal()` is the only path to S/4; `s4_gateway` has no direct S/4 writes
- [x] `ops.demo_session`, `demo_session_id` on run tables and `audit_log`; `ops.snapshot_seed()` and `ops.reset_demo()`
- [x] `kg.sync_from_s4()` writes FITS edges from `material.compatible_models`; `kg.edges.rel` is constrained to the edge types in section 5
- [x] `ops_director` persona; PR dual threshold raised to $10,000 so one director can approve the v2 beat 5 PR
- [x] Seed file (`seed/tmhna_seed_v0.2.sql`; deleted 12/6, replaced by the v0.3 seed, still in git history)

**v0.3 (fleet order)**, in `migrations/001_v0.3_fleet_order.sql` (run after v0.2) and `seed/tmhna_seed_v0.3.sql` (replaces the v0.2 seed). Tests: `tests/run_tests.sh`.

- [x] `s4.truck_model`, `plant_model`, `production_capacity` (committed ≤ capacity), `fg_stock`, `transit_lane`, `sales_order`, `sales_order_item`
- [x] `s4.promise_options()` and the shared date rule `s4.line_ship_date()`; `ops.settings.demo_as_of` via `ops.demo_as_of()`
- [x] `s4.post_sales_order()` books capacity and stock and refuses an overbooking; `execute_proposal` maps `create_sales_order` to it
- [x] Gate rule `create_sales_order` ($50,000 / $250,000); value from list prices; checks `has_lines`, `model_known`, `plant_builds_model`, `capacity_available`, `date_supported`, `sold_to_is_dealer`
- [x] Two-person-rule message in `ops.check_approval()`
- [x] Personas `sales_manager`, `sales_rep`; `ops_director` limit $2,000,000 (seed); `ops.profiles.business_partner`
- [x] KG `region` nodes, `BUILT_AT` and `SERVES` edges, synced from S/4
- [x] Snapshot and reset cover `production_capacity` and `fg_stock` and clear sales orders
- [x] Seed: Raymond 7500 at Greene and Muscatine (A1), 12 finished at Greene, 12 weeks of capacity, Ohio lanes, five demo users
- [x] Harness: v0.2 tests pass unchanged on the migrated schema; v0.3 tests pass (12/6, on a local copy without pgvector)
- [ ] Re-run `tests/run_tests.sh` on the unmodified schema once pgvector is installed for local Postgres 16

**Migration 002 (chat memory, 12/7)**, in `migrations/002_chat_memory.sql`, run after 001.

- [x] Schema `chat` with `n8n_chat_histories` in the exact shape n8n's Postgres Chat Memory creates; `agent_runtime` gets create rights on `chat` only, and its search_path starts with `chat`
- [x] Harness pass 4: n8n's startup statement succeeds as `agent_runtime`; creating tables in `s4` or `ops` is still refused; the browser role can't use `chat`

**Migration 003 (RLS read rules, 12/7)**, in `migrations/003_rls_read_policies.sql`, run after 002.

- [x] Found on the live project: Supabase auto-enabled RLS on every `s4` table and on `chat.n8n_chat_histories` with no policies, so the n8n roles saw 0 rows in S/4 and chat memory couldn't save (gate and posting kept working: security definer)
- [x] RLS enabled explicitly; `s4` gets a SELECT-only policy for `agent_runtime` and `s4_gateway`; `chat` gets read/write for `agent_runtime`
- [x] Harness pass 5 (RLS on, like Supabase): both roles read S/4, chat memory saves, S/4 writes still refused; passes 1 to 4 unchanged

## 13. Acceptance criteria

The demo is done when every box passes **three runs in a row** after a reset.

**Fleet order (beats 1 and 4)**
- [ ] Missing details trigger a clarifying question, not a guess
- [ ] Options come only from `s4.promise_options` (each date and quantity traceable to capacity rows)
- [ ] Same request on two rehearsals returns the same dates (`demo_as_of`)
- [ ] Confirmed option becomes a `create_sales_order` proposal; the gate prices it from list prices and puts it in dual
- [ ] A proposal with a date earlier than the capacity allows fails `date_supported`
- [ ] Dealer approval refused; over-limit approval refused; same approver twice refused with the two-person-rule message
- [ ] Two approvals post the order and book capacity in one transaction; the same request afterwards returns a later date
- [ ] Reset restores capacity and stock

**Beat 2: Routine Raymond fault (auto)**
- [ ] iWAREHOUSE payload is normalized by the event hub consumer (operator included) and routed with no LLM
- [ ] Proposal passes all checks and is under the auto limit; order and reservation post with no human
- [ ] Feed shows every step with timestamps and who acted

**Beat 3: Expensive Toyota fault (approval)**
- [ ] MyInsights payload is normalized into the same event shape as beat 2
- [ ] Proposal lands in the queue with at least one SOP and one stock evidence item and its gate reasons
- [ ] Workflow stays paused until a decision
- [ ] Calling `resume_url` without a valid approval writes nothing

**Reliability**
- [ ] Reset returns `s4` and run tables to seed state; audit log keeps prior sessions
- [ ] Every workflow's JSON exported to `n8n/`
- [ ] Server and Supabase checked on demo morning
- [ ] Backup video recorded after the 12/14 freeze

## 14. Open decisions, assumptions, workstreams and timeline

**Decisions still open**
- [ ] Models: proposed: Sonnet 5.5 orchestrators, Haiku 5.5 workers, OpenAI text-embedding-3-small, pending team sign-off
- [x] "IU account": resolved 12/6. n8n runs on Kelley's shared server (`https://agentic.kelley.iu.edu`)
- [x] Front-end hosting: static site on Vercel (12/7, replaces Render); n8n allows the Vercel production URL and localhost:5173
- [ ] Front-end owner
- [ ] SOP authors and which 2 to 3 SOPs we keep (only the fault beats need them)
- [ ] Team sign-off on beat 2 (routine fault auto-executes) replacing v1's "fault always waits for a human"

**Assumptions (team defaults, 12/6; confirm or correct at the 12/8 site visit)**
- **A1. Plant choice:** the demo model is the Raymond 7500 electric reach truck, built at Greene NY and Muscatine IA, with finished stock at Greene. Case p.7: Greene is head office, sales and marketing, and manufacturing; Muscatine is manufacturing; Raymond makes electric trucks only; TMHNA builds 1,500 to 1,900 trucks a week across all plants, so one model line is sized at 20 to 30 a week per plant. Assumes both Raymond plants build the 7500; confirm at the 12/8 site visit.
- **A2. The order posts to S/4 through the gate** (a real sales order that books capacity, not just a quote).
- **A3. Keep both fault beats.** If time runs short, cut the Toyota approval beat (beat 3) first; the fleet order already shows an approval.

**Workstreams**

| Workstream | Owner | Due |
|---|---|---|
| Supabase schema v0.2 (done 12/3), seed data | Will | 12/5 (done) |
| Infra: Supabase project, n8n on Kelley server (smoke-tested 12/6), static site on Vercel (live 12/8: https://tmhna-demo-web.vercel.app) | Will | 12/5 (done) |
| Schema v0.3 migration, seed v0.3, tests; migrations 002 to 004 | Will | 12/7 (done; 004 on 12/8) |
| SOP documents for the fault beats (2 to 3 short pages) | Team | 12/8 (done: kept as demo data) |
| Telemetry loop end to end (WF1, WF2, WF3, WF5, WF6, WF9) | Will | 12/9 (done 12/8: beats 2 and 3 live) |
| Front end, Screens 1 and 2 (option cards, sales order approvals) | Will | 12/11 (done; polish items in todo.md) |
| Fleet order path, RAG, reset (WF4 with memory, WF7, WF10) | Will | 12/12 (done 12/7 to 12/8: beats 1 and 4 live) |
| Tune to site-visit input, rehearse | Whole team | 12/13 |
| Freeze and backup video | Whole team | 12/14 |

