# TMHNA Agent Console: what's left

Updated 2026-12-06 evening (v3: fleet order). Site visit 12/8 · **demo freeze 12/14** · presentation 12/17.
Details live in SPEC.md (scope, beats, contracts) and CLAUDE.md (rules). Tick boxes as you go.

## Done
- [x] Schema v0.2 (`tmhna_schema_v0.2.sql`), tested on Postgres 16
- [x] Draft SOPs (`seed/sops/`, 4 files, marked DRAFT)
- [x] Vite + React scaffold (`web/`): login with persona from `ops.profiles`, routes for Assistant, Control Tower, Approvals
- [x] n8n on Kelley's server (`https://agentic.kelley.iu.edu`) smoke-tested 12/6: public webhooks, Supabase via session pooler, Claude tool calling, Wait resume
- [x] Docs updated for the hosting move (12/6): Render hosts only the static site, webhooks prefixed `tmhna/`
- [x] SPEC v3, CLAUDE.md and this list updated for the fleet order (12/6)
- [x] Schema v0.3 as `migrations/001_v0.3_fleet_order.sql`: capacity tables, `s4.promise_options`, `s4.post_sales_order`, gate rule + checks, two-person message, personas, KG, reset
- [x] Seed `seed/tmhna_seed_v0.3.sql`: Raymond 7500 at Greene + Muscatine, 12 finished at Greene, 12 weeks of capacity, Ohio lanes, 5 users. Seed v0.2 deleted (in git history)
- [x] `tests/run_tests.sh` passes all three passes (12/6, local copy without pgvector)
- [x] Login shortcuts updated for the v0.3 users (`web/src/lib/personas.js`)

## Housekeeping (Will, now)
- [ ] Rotate the Anthropic API key that was in `Test_Script .textClipping`; keep both `.textClipping` files out of the repo (now git-ignored)
- [x] Commit and push hosting change + v3 (12/6, `1702cb0`)
- [ ] Optional: pgvector for local tests (Postgres 18 via Homebrew), then re-run `tests/run_tests.sh` on the unmodified schema. The RAG part already loaded cleanly on Supabase (12/6)

## Decisions needed (team)
- [ ] Sign off on beat 2: routine faults auto-execute, expensive ones wait (replaces v1 "fault always waits")
- [ ] Confirm assumptions A1 to A3 (SPEC.md section 14) at the 12/8 site visit, especially that both Raymond plants build the 7500
- [ ] Approvals as its own route (built that way) vs. inside Control Tower (SPEC.md section 10). Update SPEC.md once agreed
- [ ] Models: proposed: Sonnet 5.5 orchestrators, Haiku 5.5 workers, OpenAI text-embedding-3-small, pending team sign-off
- [x] "IU account": resolved, n8n on Kelley's shared server; Render hosts only the static site
- [ ] Front-end owner
- [ ] SOP authors: keep 2 to 3 SOPs for the fault beats (SOP-PRT-007, bin replenishment, is no longer needed)

## Supabase (Will, was due 12/5, now 12/7)
- [x] Create the project (fresh: schema v0.2 runs only once)
- [x] Passwords generated (12/6) in `.local/passwords.txt` (git-ignored); copy them into a password manager
- [x] SQL editor: run the filled-in copies in `.local/` in order: `1_schema_v0.2_SUPABASE.sql`, `2_migration_001_SUPABASE.sql`, `3_seed_v0.3_SUPABASE.sql`. Never commit `.local/`
- [x] Check: `select * from s4.promise_options('7500-R45TT', 20, 'OH', '2027-03-01');` returns 3 options, option 1 a split confirmed 2027-02-18 (12/6: also 5 users, 6 trucks, 24 capacity weeks + snapshot, 10 BUILT_AT/SERVES edges)
- [x] Settings > API > Exposed schemas: add `ops`, `kg` (never `s4`) (12/6)
- [ ] Confirm the 5 demo users can sign in (fallback in the seed header if not)

## Hosting and n8n setup (Will, now 12/7)
- [ ] `render.yaml`: static site only
  - [ ] Rewrite `/*` to `/index.html` (otherwise refreshing `/approvals` 404s), set `VITE_` env vars (`VITE_N8N_URL=https://agentic.kelley.iu.edu/webhook/tmhna`)
- [ ] n8n Postgres credentials for `agent_runtime` and `s4_gateway` via the session pooler; user format is `<role>.<project-ref>`
- [ ] Webhook paths all prefixed `tmhna/`; CORS set to the static site URL; header auth on all webhooks
- [ ] Ask the server admin to set `WEBHOOK_URL` (so resume URLs drop `:5678`)
- [ ] Teammate access check: each teammate can log in to the Kelley n8n and see our workflows and credentials
- [ ] Delete the 12/6 smoke-test workflow

## n8n workflows (export JSON to `n8n/` after every working change)
Telemetry loop, Will, due 12/9:
- [ ] WF1 Fog node: store raw, triage severity (drop info-level E-118 / U0100), normalize both shapes
- [ ] WF2 Event router (Switch, no LLM)
- [ ] WF3 Fault orchestrator (KG neighborhood, calls WF5 + WF6, one `service_order_bundle` proposal)
- [ ] WF5 Service worker (SOP RAG, cites SOP)
- [ ] WF6 Parts worker (stock + FITS, read only)
- [ ] WF9 S/4 gateway (evaluate gate, auto execute, or store `resume_url` with `:5678` removed and Wait)

Fleet order, RAG, reset, Will, due 12/12:
- [ ] SOP ingestion into `public.sop_documents` (needs embedding model)
- [ ] WF7 Supply Planning worker (calls `s4.promise_options`, recommends an option with `capacity` evidence, never invents dates)
- [ ] WF4 Chat orchestrator (`/tmhna/chat`): resolves bearer token for `requested_by` and `sold_to` (`ops.profiles.business_partner`), asks for missing details, Postgres chat memory keyed by `session_id`, proposes `create_sales_order` only after "confirm option N"
- [ ] WF10 Reset

## Front end (owner TBD, due 12/11)
- [ ] Assistant: chat thread, citation chips, suggested prompt (fleet order), side panel
- [ ] Assistant: option cards (plant, stock vs. production, qty, date, meets need-by) with Confirm ("confirm option N")
- [ ] Control Tower: Realtime feed grouped by `run_id`, filtered by `demo_session_id`, refresh fallback
- [ ] Control Tower: device simulator (Raymond fault, Toyota fault + truck picker), Reset. No bin-low button
- [ ] Control Tower (stretch): weekly capacity chart that changes when the order posts (needs a read path; `s4` isn't exposed)
- [x] UI groundwork for agents (12/6): `AGENTS.md`, mock data in `web/src/mocks/`, mock mode (`VITE_MOCK=true`, dev only), v3 text in the page stubs
- [x] UI pass 1 with Antigravity (12/6): all screens built in mock mode; reviewed, rules OK; fixed resume_url being called after the first of two approvals
- [ ] UI pass 2 with Antigravity, "calm down": less red, collapsed cards, hide demo controls unless ?dev=1, plain-English labels, fix overlap and wrapping bugs
- [ ] Decide with WF4: each agent writes a one-line `summary` inside `ops.agent_runs.output` for the Control Tower feed; add to SPEC.md section 9
- [ ] Approvals: Approve / Reject / Override (insert into `ops.approvals`, show the DB error as-is, then POST `resume_url`)
- [ ] Approvals: evidence list, gate reasons, tier badge, dual "1 of 2" state, Realtime
- [ ] Approvals for sales orders: lines, requested vs. confirmed date, capacity evidence
- [ ] States: empty, working, clarifying question, options awaiting confirm, auto-executed, awaiting, approved, overridden, rejected, refusals (not an approver, over limit, two-person rule, SoD), error + retry
- [ ] Confirm brand red #EB0A1E; wordmark only, no Toyota/Raymond logos

## Acceptance (SPEC.md section 13; every box passes 3 runs in a row after a reset)
- [ ] Fleet order: clarifying question when details are missing; options only from `s4.promise_options`; same dates every rehearsal
- [ ] Fleet order: confirmed option becomes a dual `create_sales_order` priced from list prices; early date fails `date_supported`
- [ ] Fleet order: dealer, over-limit and same-approver-twice refusals; two approvals post and book capacity; re-ask gives a later date
- [ ] Beat 2 Raymond fault: auto, order + reservation posted, full feed
- [ ] Beat 3 Toyota fault: in queue with evidence + reasons, workflow paused
- [ ] Calling `resume_url` without a valid approval writes nothing
- [ ] Reset restores seed state (including capacity and finished stock); audit log keeps old sessions
- [ ] Every workflow's JSON exported to `n8n/`
- [ ] Server and Supabase checked on demo morning

## Wrap-up (whole team)
- [ ] Site visit (12/8): confirm A1 to A3, collect input for thresholds and capacity numbers
- [ ] Tune thresholds and seed to site-visit input (12/8 to 12/13); re-run `tests/run_tests.sh` and update the v0.3 expected output after any seed change
- [ ] Rehearse (12/13)
- [ ] Freeze + backup video (12/14)
- [ ] Demo morning: check the Kelley n8n server and Supabase are up (12/17)
