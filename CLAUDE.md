# TMHNA Headless ERP Prototype

MSIS 2026 core final (TMHNA Digital Momentum case). Site visit 12/8, demo freeze 12/14, presentation 12/17.
The prototype proves one claim: one governed agent layer can act on S/4HANA from both a person and a machine trigger, and a deterministic gate, not the model, decides when a human must approve.

## Source of truth
- **SPEC.md is the source of truth for scope, demo beats, API contracts, workflows and acceptance criteria.** Read it before building anything. If code and SPEC.md disagree, stop and ask; don't silently pick one.
- **tmhna_schema_v0.2.sql is the source of truth for the database.** Change the schema there (or in a new numbered migration), never ad hoc in the Supabase UI.
- This file holds standing context and rules. SPEC.md holds the detail.

## Stack
- **n8n**: self-hosted on Render (IU account), backed by Supabase Postgres (schema `n8n`)
- **Supabase**: mock S/4 system of record, governance layer, knowledge graph, pgvector RAG, Auth, Realtime
- **Frontend**: Vite + React static site on Render (free, never sleeps). supabase-js for auth, reads, approvals and Realtime; `fetch` to n8n webhooks for actions
- **LLM**: Claude for the orchestrators, temperature 0, pinned version. Worker and embedding models still open
- Deck framing: "prototype in n8n, production on SAP BTP (Integration Suite + API Management)"

## Render + n8n gotchas
- Free web services have an ephemeral filesystem and spin down after 15 min idle (about 1 min to wake). Never rely on local SQLite.
- Set `DB_TYPE=postgresdb`, `DB_POSTGRESDB_SCHEMA=n8n`, and connect through the Supabase Supavisor session pooler.
- Set a fixed `N8N_ENCRYPTION_KEY`, or credentials become unreadable after a restart.
- Set `WEBHOOK_URL` to the onrender.com URL so Wait node resume URLs are correct.
- Set allowed CORS origins on browser-called webhooks to the static site URL.
- Demo day: Starter instance for December, or warm the service 5 min before presenting.

## Database rules (schema v0.2)
- Schemas: `s4` (mock S/4, SAP OData-style names, never exposed in the Supabase API), `ops` (governance), `kg` (nodes + edges), `public.sop_documents` (RAG, 1536 dims).
- `agent_runtime` (agents, fog node, bin-low rule): reads S/4 and KG, writes logs and proposals. Cannot write S/4, approve or execute.
- `s4_gateway` (gateway workflow): calls `ops.evaluate_gate()`, `ops.execute_proposal()`, `ops.reset_demo()`. Has no direct write on `s4` tables.
- The gate computes its own checks and dollar value from S/4 data. Never pass a tier, value or confidence from an agent; a trigger blanks them anyway.
- `ops.execute_proposal()` is the only path to S/4. It re-checks approval, posts atomically and is idempotent.
- SoD and approval limits are enforced by triggers on `ops.approvals`. Don't re-implement them in the UI; just show the DB's error message.
- `ops.audit_log` is append-only and survives `ops.reset_demo()`. Filter UI feeds by `demo_session_id`.
- Every call and row carries a `run_id` (event id or request id).
- After seeding: `select ops.snapshot_seed(); select kg.sync_from_s4();`

## Design decisions (already made)
- Two entry points: humans (one web UI for customers and dealers; Joule only as an internal door for TMHNA staff, not built) and telemetry events.
- Truck faults arrive from both iWAREHOUSE (Raymond) and MyInsights (Toyota). The fog node normalizes both before the cloud path.
- Telemetry events go through a deterministic router, not an LLM. The orchestrator LLM handles messy human requests and fault diagnosis.
- Agents only propose. Every write, including the rule-based bin-low path, goes through the gate.
- Team wants more autonomy: routine faults auto-execute; expensive or uncertain ones wait for a human.
- No self-hosted models or fine-tuning in the prototype (roadmap only).

## Repo conventions
- Export every n8n workflow as JSON into `n8n/` after each working change. That is the rollback plan.
- Secrets live in Render env vars and n8n credentials only. `VITE_` vars are public by design; the Supabase service key and LLM keys never go in the frontend.
- No Toyota or Raymond logos. Text wordmark "TMHNA Agent Console".

## Next tasks
See **todo.md** for the full checklist (owners, due dates, decisions). Keep it current: tick items off when they're done.

## Open questions
1. "IU account": Render account under IU email running self-hosted n8n, or an IU-provided n8n instance?
2. Orchestrator, worker and embedding models to pin
3. Front-end owner and SOP authors
4. Team sign-off on auto-executing routine faults (SPEC.md demo beats 3 to 5)

## Working style
- Will: address as Will once at the start, answer first, bullets, explain trade-offs, never use em dashes.
- Team project; professors want students' own thinking, so explain design choices rather than just generating them.
