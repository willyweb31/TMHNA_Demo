# TMHNA Headless ERP Prototype

MSIS 2026 core final (TMHNA Digital Momentum case). Site visit 12/8, demo freeze 12/14, presentation 12/17.
The prototype proves one claim: one governed agent layer can act on SAP from both a person and a machine trigger, and a deterministic gate, not the model, decides when a human must approve. The person trigger is a dealer's 20-truck fleet order; the machine trigger is the truck-fault loop.

## Source of truth
- **SPEC.md is the source of truth for scope, demo beats, API contracts, workflows and acceptance criteria.** Read it before building anything. If code and SPEC.md disagree, stop and ask; don't silently pick one.
- **tmhna_schema_v0.2.sql plus the numbered migrations in `migrations/` are the source of truth for the database** (001 = v0.3, fleet order). Make new changes as the next numbered migration, never ad hoc in the Supabase UI, and run `tests/run_tests.sh` after any schema change.
- This file holds standing context and rules. SPEC.md holds the detail.

## Stack
- **n8n**: Kelley's shared server at https://agentic.kelley.iu.edu (smoke-tested 12/6: public webhooks, Supabase via session pooler, Claude tool calling and Wait resume all work)
- **Supabase**: mock S/4 system of record, governance layer, knowledge graph, pgvector RAG, Auth, Realtime
- **Frontend**: Vite + React static site on **Vercel**, live at https://tmhna-demo-web.vercel.app (project `tmhna-demo-web`, root `web`, deployed 12/8; every push to `main` redeploys; `web/vercel.json`). Locally: `cd web && npm run dev` on port 5173 (strict). The root URL is a "Choose a demo role" screen with no credential fields (12/9, after Microsoft Defender flagged the old login form): each role button creates a real Supabase session with the demo-only `VITE_DEMO_PASSWORD` (public by design). supabase-js for auth, reads, approvals and Realtime; `fetch` to n8n webhooks for actions
- **LLM**: temperature 0, pinned versions. Sonnet 5.5 orchestrators, Haiku 5.5 workers (pending team sign-off). No embeddings API in the demo: WF5 retrieves SOPs through the KG (12/8); OpenAI text-embedding-3-small is the production vector-search path (WF11)
- Deck framing: "prototype in n8n, production on SAP BTP (Integration Suite + API Management)"

## n8n server notes
- Shared server: prefix every webhook path with `tmhna/` (full URL `https://agentic.kelley.iu.edu/webhook/tmhna/...`).
- Port `:5678` is blocked from outside IU. WF9 stores `resume_url` with `:5678` removed (needed until the admin sets `WEBHOOK_URL`).
- Supabase credentials go through the Supavisor session pooler; the Postgres user is `<role>.<project-ref>`.
- Allowed Origins on browser-called webhooks (WF4 chat, WF1 telemetry x2, WF10 reset) = `https://tmhna-demo-web.vercel.app,http://localhost:5173,http://127.0.0.1:5173` (set 12/8). Vercel preview URLs change per deploy, so they are not allowed; test previews locally.
- We don't control server env vars or restarts, so the JSON exports in `n8n/` are the rollback plan.

## Database rules (schema v0.2 + migration 001 = v0.3)
- Schemas: `s4` (mock S/4, SAP OData-style names, never exposed in the Supabase API), `ops` (governance), `kg` (nodes + edges), `public.sop_documents` (SOP text for RAG; 1536-dim embedding column left empty in the prototype). WF5 retrieves SOPs through the KG (fault COVERED_BY sop, migration 004), so the demo needs no embeddings API; production adds vector search on the same table (WF11).
- `agent_runtime` (agents, event hub consumer): reads S/4 and KG, calls `s4.promise_options()`, writes logs and proposals. Cannot write S/4, approve or execute.
- `s4_gateway` (gateway workflow): calls `ops.evaluate_gate()`, `ops.execute_proposal()`, `ops.reset_demo()`. Has no direct write on `s4` tables.
- The gate computes its own checks and dollar value from S/4 data. Never pass a tier, value or confidence from an agent; a trigger blanks them anyway.
- `ops.execute_proposal()` is the only path to S/4. It re-checks approval, posts atomically and is idempotent.
- SoD and approval limits are enforced by triggers on `ops.approvals`. Don't re-implement them in the UI; just show the DB's error message.
- `ops.audit_log` is append-only and survives `ops.reset_demo()`. Filter UI feeds by `demo_session_id`.
- Every call and row carries a `run_id` (event id or request id).
- Run order: `tmhna_schema_v0.2.sql`, `migrations/001_v0.3_fleet_order.sql`, `migrations/002_chat_memory.sql`, `migrations/003_rls_read_policies.sql`, `migrations/004_sop_read_for_agents.sql`, `seed/tmhna_seed_v0.3.sql` (the seed ends with `kg.sync_from_s4()` and `ops.snapshot_seed()`), then `seed/sops/sop_documents_load.sql` (SOP text; regenerate with `python3 seed/sops/build_ingest_workflow.py` after any SOP edit).
- Supabase switches row-level security on for every new table. RLS with no policy hides all rows from `agent_runtime` and `s4_gateway` (security definer functions are unaffected). Every new `s4` table needs the "n8n roles read" select policy (see migration 003); new `ops`/`kg`/`chat` tables need policies too. Local Postgres doesn't auto-enable RLS, so tests must enable it explicitly.
- Chat memory (WF4) lives in schema `chat` (never exposed). `agent_runtime` can create tables only there, and its search_path starts with `chat`, so always schema-qualify `s4.`, `ops.` and `kg.` in workflow SQL.
- Delivery dates come only from `s4.promise_options()`. The gate re-derives every line's date and capacity (`date_supported`, `capacity_available`) and `s4.post_sales_order()` refuses to overbook.
- `ops.check_approval()` gives the two-person-rule message when the same approver decides twice; show it as-is.

## Design decisions (already made)
- Two entry points: humans (one web UI for customers and dealers; Joule only as an internal door for TMHNA staff, not built) and telemetry events.
- Truck faults arrive from both iWAREHOUSE (Raymond) and MyInsights (Toyota). WF1, the event hub consumer, normalizes both into one canonical truck model (truck, event, hours, fault, operator), since the two platforms will merge. In production it subscribes to TMHNA's existing cloud event hubs; trucks go cellular straight to the cloud, so there is no fog node on the truck path. Fog/edge nodes are phase 2, for the plant floor (AGVs, robotic welders, kanban bin sensors). The `fog_node` actor id in the database is kept; only labels changed.
- System of record: TMHNA runs SAP ECC on Azure today (S/4HANA next). Mock S/4 stands in for whichever is live; the BTP layer keeps the agents the same through the switch. AS400 stays on-prem as a peer system; `s4.production_capacity` and `s4.fg_stock` stand in for its batch-synced data. SAP only needs hourly/daily batch from telematics, so raw telemetry never goes to S/4.
- Telemetry events go through a deterministic router, not an LLM. The orchestrator LLM handles messy human requests and fault diagnosis.
- Fleet order (v3, 12/6): a dealer orders 20 trucks in chat; the Supply Planning worker gets options from the database; the dealer confirms one; it posts as a sales order through the gate (dual, two approvers). **The AI never calculates a delivery date**: a deterministic function computes what stock and capacity allow, the agent picks and explains, and the gate re-checks the date. Deck line: "the AI can't promise a date the factory can't hit."
- Bin-low rule, the purchase-requisition SoD moment and the parts-question beat were cut in v3.
- Agents only propose. Every write, including auto-executed faults, goes through the gate.
- Team wants more autonomy: routine faults auto-execute; expensive or uncertain ones wait for a human.
- No self-hosted models or fine-tuning in the prototype (roadmap only). Production hosting: Claude via Amazon Bedrock, OpenAI via Azure OpenAI (TMHNA's approved hosted models); the prototype calls the APIs directly.

## Repo conventions
- Export every n8n workflow as JSON into `n8n/` after each working change. That is the rollback plan.
- Secrets live in n8n credentials only. The Vercel project holds only `VITE_` vars, which are public by design; the Supabase service key and LLM keys never go in the frontend.
- No Toyota or Raymond logos. Text wordmark "TMHNA Agent Console".
- Other coding agents (Codex, Antigravity) follow `AGENTS.md`: one agent at a time, no agent commits; Will reviews `git diff` and commits. UI work can run on mock data (`VITE_MOCK=true`, dev server only).

## Next tasks
See **todo.md** for the full checklist (owners, due dates, decisions). Keep it current: tick items off when they're done.

## Open questions
1. Models: Sonnet 5.5 orchestrators, Haiku 5.5 workers, pending team sign-off (no embeddings model needed for the demo)
2. Front-end owner
3. Team sign-off on auto-executing routine faults (SPEC.md beat 2). Site visit 12/8: TMHNA wants a human in the loop; team decides 12/9 whether every repair waits (one threshold change)
4. Assumption A1: both Raymond plants (Greene, Muscatine) build the 7500; confirm at the 12/8 site visit (SPEC.md section 14)

Resolved: "IU account" (12/6). n8n runs on Kelley's shared server. Front end: static site on Vercel (12/7, live 12/8). SOPs: kept as demo data (12/8). Status 12/8: all four demo beats work end to end live.

## Working style
- Will: address as Will once at the start, answer first, bullets, explain trade-offs, never use em dashes.
- Team project; professors want students' own thinking, so explain design choices rather than just generating them.
