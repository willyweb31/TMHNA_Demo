# TMHNA Agent Console: what's left

Updated 2026-12-03. Site visit 12/8 · **demo freeze 12/14** · presentation 12/17.
Details live in SPEC.md (scope, beats, contracts) and CLAUDE.md (rules). Tick boxes as you go.

## Done
- [x] Schema v0.2 (`tmhna_schema_v0.2.sql`), tested on Postgres 16
- [x] Seed data (`seed/tmhna_seed_v0.2.sql`): plants, partners, 6 trucks, parts, stock, KG, 3 demo users. All demo beats tested against the gate locally
- [x] Draft SOPs (`seed/sops/`, 4 files, marked DRAFT)
- [x] Vite + React scaffold (`web/`): login with persona from `ops.profiles`, routes for Assistant, Control Tower, Approvals

## Decisions needed (team)
- [ ] Sign off on beats 3 to 5: routine faults auto-execute, expensive ones wait (replaces v1 "fault always waits")
- [ ] Approvals as its own route (built that way) vs. inside Control Tower (SPEC.md section 10). Update SPEC.md once agreed
- [ ] Orchestrator, worker and embedding models to pin (embedding must be 1536 dims or the schema changes)
- [ ] "IU account": our own Render account under IU email, or an IU-provided n8n?
- [ ] Render plan through 12/17 (Starter vs. warm-up routine) and who pays
- [ ] Front-end owner
- [ ] SOP authors: replace or approve the 4 draft SOPs

## Setup (Will, due 12/5)
- [ ] Create Supabase project, run schema, then seed (replace `CHANGE_ME` passwords first)
- [ ] Supabase Settings > API > Exposed schemas: add `ops`, `kg` (never `s4`)
- [ ] Confirm the 3 demo users can sign in on real Supabase (fallback in the seed header if not)
- [ ] `render.yaml`: n8n web service + static site
  - [ ] n8n env: `DB_TYPE=postgresdb`, `DB_POSTGRESDB_SCHEMA=n8n`, Supavisor session pooler, fixed `N8N_ENCRYPTION_KEY`, `WEBHOOK_URL`
  - [ ] Static site: rewrite `/*` to `/index.html` (otherwise refreshing `/approvals` 404s), set `VITE_` env vars
- [ ] n8n Postgres credentials for `agent_runtime` and `s4_gateway`
- [ ] Webhook CORS set to the static site URL; header auth on all webhooks

## n8n workflows (export JSON to `n8n/` after every working change)
Telemetry loop, Will, due 12/9:
- [ ] WF1 Fog node: store raw, triage severity (drop info-level E-118 / U0100), normalize both shapes
- [ ] WF2 Event router (Switch, no LLM)
- [ ] WF3 Fault orchestrator (KG neighborhood, calls WF5 + WF6, one `service_order_bundle` proposal)
- [ ] WF5 Service worker (SOP RAG, cites SOP)
- [ ] WF6 Parts worker (stock + FITS, read only)
- [ ] WF9 S/4 gateway (evaluate gate, auto execute, or store `resume_url` and Wait)

Chat, rule, reset, Will, due 12/12:
- [ ] SOP ingestion into `public.sop_documents` (needs embedding model)
- [ ] WF4 Chat orchestrator (`/chat`, resolves bearer token for `requested_by`)
- [ ] WF8 Bin-low rule (no LLM, "AMR mission sent to Line 3")
- [ ] WF10 Reset
- [ ] WF7 Procurement worker (stretch)

## Front end (owner TBD, due 12/11)
- [ ] Assistant: chat thread, citation chips, suggested prompts, side panel for truck/part
- [ ] Control Tower: Realtime feed grouped by `run_id`, filtered by `demo_session_id`, refresh fallback
- [ ] Control Tower: device simulator (bin low, Raymond fault, Toyota fault + truck picker), AMR status, Reset
- [ ] Approvals: Approve / Reject / Override (insert into `ops.approvals`, show the DB error as-is, then POST `resume_url`)
- [ ] Approvals: evidence list, gate reasons, tier badge, dual "1 of 2" state, Realtime
- [ ] States: empty, working, auto-executed, awaiting, approved, overridden, rejected, SoD refusal, error + retry
- [ ] Confirm brand red #EB0A1E; wordmark only, no Toyota/Raymond logos

## Acceptance (SPEC.md section 13; every box passes 3 runs in a row after a reset)
- [ ] Beat 1 dealer question: cited answer under 15 s, no proposal
- [ ] Beat 2 bin low: reservation + AMR line under 5 s, auto in audit log
- [ ] Beat 3 Raymond fault: auto, order + reservation posted, full feed
- [ ] Beat 4 Toyota fault: in queue with evidence + reasons, workflow paused
- [ ] Beat 5: SoD refusal, over-limit refusal, bad override refused, approve / reject / override all behave
- [ ] Reset restores seed state; audit log keeps old sessions
- [ ] n8n restart on Render keeps workflows and credentials

## Wrap-up (whole team)
- [ ] Tune thresholds and seed to site-visit input (12/8 to 12/13)
- [ ] Rehearse (12/13)
- [ ] Freeze + backup video (12/14)
- [ ] Demo day: warm n8n 5 min before presenting (12/17)
