# TMHNA Agent Console: what's left

Updated 2026-12-08 evening. Site visit done 12/8 · team meeting 12/9 · **demo freeze 12/14** · presentation 12/17.
Details live in SPEC.md (scope, beats, contracts), CLAUDE.md (rules) and `n8n/README.md` (workflow setup). Tick boxes as you go.

## Status at a glance
| Piece | State |
|---|---|
| Supabase (schema v0.2 + migrations 001 to 004 + seed v0.3 + SOP text) | **Live** (004 + SOPs added 12/8) |
| Web app | **Live on Vercel**: https://tmhna-demo-web.vercel.app (12/8) |
| n8n: WF1, WF2, WF3, WF4, WF4b, WF5, WF6, WF7, WF9, WF10 | **Live** on the Kelley server; all exported to `n8n/` (12/8) |
| **Beats 1 → 4 (fleet order)** | **Working end to end live** (12/7); duplicate-order guard tested live 12/7 |
| Beats 2 and 3 (truck faults) | **Working end to end live from the app** (12/8): E-221 auto in about 5 s, P0A3F waits for Sam |
| Docs | README, SPEC, CLAUDE.md, todo current as of 12/8 night; diagram: https://claude.ai/artifact/3J6RXJ9H486PLGLtM3PQwP; Demo Guide: https://claude.ai/artifact/Y15ST3z3zjuowwSCttVnB8 |

## Tonight (12/8): demo working end to end (done)
**1. Back up**
- [x] Commit and push (12/8: `6ac1beb`, then the Vercel/origins commit)

**2. Update what's already in n8n (about 20 min)**
- [x] **WF4** (done 12/8, plus a prompt rule against made-up "corrections"; live test passed: clarifying question → 3 options → clean two-sentence confirm, duplicate refused in one sentence): re-import (prompt rule: after an "already submitted" refusal, one sentence, no other tool). After import: credentials, pick **TMHNA WF4b Place fleet order** in the `place_fleet_order` tool (the JSON leaves it blank), check `get_delivery_options` still points at WF7, publish
- [x] **WF1** (re-imported 12/8; live test passed: E-221 and P0A3F routed with operator_id, E-118 ignored with operator_id null): paste the two updated code steps from `n8n/WF1_fog_node.json` ("Normalize to one event shape", "Shape event row": adds `operator_id`) into the live WF1 and publish. Pasting beats re-importing: a second WF1 would clash on the same webhook paths
- [x] **Clear the $640,000 test proposal** (11adc7b8; done 12/8. Test proposal c8610de1 from the 12/8 retest is open: approve or Reset before rehearsing): approve as Morgan Diaz, then Jordan Lee (a free beat 4 test), then **Reset** in the Control Tower

**3. SOP text in Supabase (5 min, no OpenAI key: decided 12/8, WF5 retrieves SOPs through the KG)**
- [x] SQL editor: ran `migrations/004_sop_read_for_agents.sql` and `seed/sops/sop_documents_load.sql` on Supabase (12/8) → 3 rows in `sop_documents`

**4. Fault agents (2 to 4 h; `n8n/README.md` section 2d has test data and expected results)**
- [x] **WF5** Service worker (live 12/8: E-221 ok with SOP-SVC-014, E-305 unknown) (`WF5_service_worker.json`, credentials agent_runtime + Anthropic only): import, test E-221 (`ok`, SOP-SVC-014, RY-ENC-221) and E-305 (`unknown`), publish
- [x] **WF6** Parts worker (live 12/8: 1 x RY-ENC-221 from MUS1, $485): import, test E-221 (1 x RY-ENC-221 from MUS1), publish
- [x] **WF3** Fault orchestrator (live 12/8: run by hand on the E-221 event → 7/7 checks, auto $735, MO 4000003 + reservation 1000003 posted, event executed): import, pick WF5, WF6 and WF9 in its three call nodes, publish
- [x] **WF2** (live 12/8, WF3 enabled): in the live WF2, enable "Start WF3 fault orchestrator", pick WF3, publish (no re-import needed)
- [x] **Beat 2** (live 12/8 from the app: about 5 s fault to MO 4000004, 7/7 checks, no human) from the simulator: RYM-7741 / E-221 → gate **auto**, $735, MO + reservation posted, no human
- [x] **Beat 3** (live 12/8: single $5,550, waited, Sam Patel approved, MO 4000005 + reservation posted): TMH-1042 / P0A3F → gate **single**, $5,550 → approve as Sam Patel → MO posted
- [ ] Optional: RYM-7802 / E-305 → **single** although cheap (no SOP covers it)
- [x] (12/8: all 10 live workflows exported from n8n into `n8n/`, checked: no pinned data, no secrets, all credentials and workflow links set) Export WF3, WF5, WF6 back to `n8n/` once they work (rollback plan)

**Polish found in the live test (12/8, small)**
- [x] (12/8) Control Tower: hide the internal `fog_node` id and the `fog_node: fog-<site>` detail on the event hub consumer card (reads as "fog node" after we say there isn't one)
- [x] (12/8) Control Tower: hide "reasons:" on the gate line when there are none
- [x] (12/8: chip and wording removed; WF4 rule 8 to paste in n8n) Assistant: remove the leftover E-221 fault chip and the "service lookup / fault manuals" wording (chat has no fault tool; faults come from the simulator), or give WF4 a read-only fault lookup tool (team call)
- [ ] WF5: the E-305 summary says "a human should review" twice (cosmetic)

**Review fixes (12/8, from the naming/UI review)**
- [x] "Policy gate" → "Jidoka gate" in the feed, Approvals and status labels (login page too)
- [x] Parts reservation gets its own feed line ("Reserved parts #…") instead of a second "Posted maintenance order"
- [x] Feed and Approvals no longer flash "Loading…" on every live update (an open card and a half-typed comment survive)
- [x] Ignored faults show "Dropped at intake", not "In progress"; headlines for "not routed" and "posting refused"
- [x] Internal ids (agent_runtime, jidoka_gate, s4_gateway) hidden outside `?dev=1`; "Verified sources" pill removed
- [x] WF4 system message (sales assistant, rule 8) live and exported 12/8; live test: a fault question gets the short "handled automatically" answer
- [ ] WF1 "Shape audit row" text ("dropped at intake"), publish, re-export
- [ ] Medium items from the review: one name for the system of record (ERP vs S/4), Reject confirm + reason, plain-language errors (no "Check n8n"), Approvals empty state per filter, simulator button matching the truck's brand, hide run/session ids in chat
- [ ] Low items: accessibility (tab roles, focus outlines, pass/fail text), larger small labels for the projector, sentence case, "— h" / "P—" placeholders, stale doc comments

**Entry screen without a login form (12/9, Microsoft Defender flagged the old login page)**
- [x] Root URL = "Choose a demo role" (one button per persona, no email/password fields, no "Sign in"); `/login` redirects; robots noindex; note "Academic prototype, IU MSIS x TMHNA case. No real data."; header "Switch role"
- [x] Demo-only password set in Supabase; `VITE_DEMO_PASSWORD` live on Vercel (12/9)
- [x] Fixed (12/9, not yet pushed): after Switch role, the next role landed on the previous role's page; fast clicks could log the new person out; a network blip during Switch role could leave every role stuck on "One moment…"; pressing Back after Switch role could send the next role to the old page; mock mode had the same landing bug. Switch role now only goes to the role screen, which closes the previous session (falling back to clearing it on the device if the server call fails). Found by an independent review agent. Retested 12/9 in a real browser: 6 role switches, deep link, Back button, and a blocked sign-out request, all correct in live mode (4 runs) and mock mode (2 runs); Control Tower and Approvals load with no page errors
- [x] Same review: Approvals keeps the last loaded cards on screen when a background refresh fails; Control Tower shows "Posting refused" / "Rejected" pills; no empty detail lines; local-dev error hint; a11y (alert banners, live region, heading order, no hover on disabled roles)
- [ ] Not fixed (low): Refresh button gives no visible feedback; out-of-order Realtime refreshes can briefly show stale state
- [ ] Re-share the link on Teams; if Defender still flags it, report a false positive / ask IU IT
- [ ] Update the Demo Guide, step-by-step walkthrough and Word file: no password step, "Switch role", role buttons

**5. If there's time**
- [ ] Optional, production path: $5 OpenAI credit → WF11 + `WF5_service_worker_vector.json` (vector search). Not needed for the demo
- [x] Vercel live (12/8); WF1, WF4, WF10 re-exported with the new Allowed Origins
- [ ] Click through all four beats on https://tmhna-demo-web.vercel.app, then Reset
- [ ] One full run of the Demo Guide (all four beats), then Reset (can be the same as the live click-through above)

## Team meeting (12/9)
- [ ] **Change 1: every repair waits for a human** (site visit: TMHNA wants a human in the loop, no AI parts ordering in SAP yet). Tip: show it live, run beat 2 as auto, flip the threshold, run it again. If yes: `update ops.gate_rules set auto_max_value = 0 where action in ('service_order_bundle','create_reservation');` in Supabase, send E-221 once (single, $735, approve as Sam), then Claude Code writes migration 005 + test and updates mocks, docs and the Demo Guide (about 1 h). Undo = 2500 / 1500
- [ ] If change 1 is yes, beats 2 and 3 look alike (both single): consider swapping beat 3 for the E-305 "no SOP" case (the gate reacting to evidence, not price)
- [ ] Graduation metric for the deck (illustrative, e.g. 50 routine repairs approved without an override, then raise the auto limit)
- [ ] Confirm A1 (both Raymond plants build the 7500) from the 12/8 notes
- [ ] Models sign-off: Sonnet 5.5 orchestrators, Haiku 5.5 workers, OpenAI text-embedding-3-small
- [ ] Who drives the keyboard during judge free play, and whether judges get the demo password
- [ ] Deck: WF1 is the event hub consumer, fog nodes phase 2 on the plant floor, ECC today / S/4 next with AS400 as peer, Bedrock + Azure OpenAI in production

## Then (12/10 to 12/13)
- [ ] Acceptance runs: every beat 3 times in a row after a reset (section below)
- [ ] Tune thresholds and seed to site-visit input; re-run the tests after any seed change
- [ ] Rehearse with the Demo Guide (12/13)

## Housekeeping and security
- [ ] n8n: delete the 12/6 smoke-test workflow and the old "Postgres account 1" credential if it logs in as `postgres`
- [ ] Ask the server admin to set `WEBHOOK_URL` (WF9 already rewrites resume URLs to the public address, so this is a nice-to-have)
- [ ] Teammate access check: each teammate can log in to the Kelley n8n and see our workflows and credentials
- [ ] Optional: pgvector for local tests (Postgres 18 via Homebrew), then re-run `tests/run_tests.sh` on the unmodified schema
- [x] (already in WF4 prompt rule 6) Optional prompt tweak in WF4: write dates as "March 1, 2027", not 2027-03-01

## Decisions needed (team)
- [ ] Beat 2: built to auto-execute (Will, 12/7); team decides 12/9 whether every repair waits instead (see Team meeting)
- [ ] Approvals as its own route (built that way) vs. inside Control Tower (SPEC.md section 10). Update SPEC.md once agreed
- [ ] Front-end owner
- [x] SOPs (12/8): kept as they are (demo data); "DRAFT" labels changed to "Demo data", WF11 rebuilt. WF5 prompt rule added so on-site diagnosis steps don't make it answer "unknown"
- [x] "IU account": resolved, n8n on Kelley's shared server
- [x] Front-end hosting (12/7): static site on **Vercel** (replaces Render)
- [x] SOP set (12/7): SOP-SVC-014 (beat 2), SOP-SVC-022 (beat 3), SOP-SVC-031 (search distractor); SOP-PRT-007 deleted
- [x] WF7 has no LLM (12/7): the recommendation rule is mechanical; WF4's Sonnet explains it
- [x] Reset demo button always visible with a confirm step (12/7): judges may explore in free time

## Hosting: front end on Vercel (decided 12/7, replaces Render)
The code doesn't change; these connections do:
- [x] `web/vercel.json`: Vite preset, build `npm run build`, output `dist`, rewrite `/*` → `/index.html` (otherwise refreshing `/approvals` 404s)
- [x] Local dev server pinned to port 5173 (`strictPort`), so it never silently moves to a port n8n doesn't allow
- [x] Vercel: project `tmhna-demo-web`, root `web` (12/8). Live: https://tmhna-demo-web.vercel.app
- [x] Vercel env vars (Production): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (publishable key), `VITE_N8N_URL=https://agentic.kelley.iu.edu/webhook/tmhna`; no `VITE_MOCK`. `VITE_` vars are baked in at build time, so redeploy after changing them
- [x] (12/8; CORS pre-check passes on all 4 webhooks) n8n: add the Vercel **production** URL (e.g. `https://tmhna-agent-console.vercel.app`) to Allowed Origins on WF4 chat, WF1 (both webhooks) and WF10, then republish each. Keep the localhost entries. Preview deployments get a new URL each time, so test previews locally
- [x] Supabase Auth > URL Configuration: Site URL = the Vercel URL (only matters for email links)
- [ ] Nothing to change for approvals: WF9's resume reply already allows any origin, and Supabase reads/Realtime work from any origin

## Front end (remaining)
Assistant: no duplicate entries (found 12/7):
- [x] (12/7, test live) **Retry** re-adds the user's message: resend the failed message without adding a second bubble
- [x] (12/7: UI done; re-import + publish WF4b for the server guard, then test live) **Confirm option N** stays clickable after an order is submitted, so a second click would create a **second $640,000 proposal**. Disable the option cards once a proposal exists (show "Submitted" on the chosen card), and add a server-side guard in WF4b: refuse if this user already has an open `create_sales_order` proposal with the same lines in the current demo session
- [x] (12/7, test live) Suggested-prompt chips and Send: ignore clicks while a reply is pending (no double sends) and hide the chips once the conversation has started
- [x] (12/7, test live) **New chat** only exists in mock mode: add it in live mode. It clears the thread and the order panel and starts a new `session_id` (fresh chat memory), so old conversations don't mix into a new one
- [x] (12/7, test once beat 3 runs) Approvals: after approving a service order the message says "Recorded (executed)"; show the MO number like sales orders do
- [x] Live browser check (12/7, read-only, 4 personas): login, headers, Assistant and Approvals PASS; refusal messages confirmed on screen by Will
- [x] Control Tower feed was empty in real mode (asked for a `summary` column that doesn't exist; it's `output->>summary`). Fixed 12/7 and verified against Supabase (9 feed rows)
- [x] Control Tower re-checked in the browser (12/7): page crashed on audit rows without a run_id (demo reset) → fixed; deterministic workers (supply planner, order placement) now tagged System · No LLM; gate shows "checks: 7/7 passed"; posting rows show business fields only; card titles from what happened (Delivery options / Dealer question / Sales order) with "Answered" instead of "In progress"; mock data updated (supply planner = no LLM)
- [x] Simulator button from the app (12/7): Raymond E-221 → edge normalizer → event router, both No LLM, one card per click
- [ ] From the app: send RYM-5530 / E-118 (should be ignored) and click Reset once
- [ ] Optional: group a whole conversation into one feed card (today each chat message is its own run)
- [x] Suggested-prompt chips: drop "Yes, the 7500." as a starter (it only makes sense mid-conversation)
- [x] Add a favicon (404 in the console; cosmetic)
- [ ] Control Tower (stretch): weekly capacity chart that changes when the order posts (needs a read path; `s4` isn't exposed)
- [ ] Confirm brand red #EB0A1E; wordmark only, no Toyota/Raymond logos

## Acceptance (SPEC.md section 13; every box passes 3 runs in a row after a reset)
- [ ] Fleet order: clarifying question when details are missing; options only from `s4.promise_options`; same dates every rehearsal (passed live 12/7, run 1 of 3)
- [ ] Fleet order: confirmed option becomes a dual `create_sales_order` priced from list prices; early date fails `date_supported` (dual $640,000 passed live 12/7, run 1 of 3; date check proven in tests)
- [ ] Fleet order: dealer, over-limit and same-approver-twice refusals; two approvals post and book capacity; re-ask gives a later date (passed live 12/7, run 1 of 3)
- [ ] Beat 2 Raymond fault: auto, order + reservation posted, full feed (gateway part worked live 12/7)
- [ ] Beat 3 Toyota fault: in queue with evidence + reasons, workflow paused (gateway part worked live 12/7)
- [ ] Calling `resume_url` without a valid approval writes nothing
- [ ] Reset restores seed state (including capacity and finished stock); audit log keeps old sessions (worked live 12/7)
- [x] Every workflow's JSON exported to `n8n/` (12/8; WF11 and `WF5_service_worker_vector.json` are drafts, not live; re-export after any change in n8n)
- [ ] Server and Supabase checked on demo morning

## Wrap-up (whole team)
- [x] Site visit (12/8): done; follow-ups in Team meeting above
- [ ] Freeze + backup video (12/14)
- [ ] Demo morning: check the Kelley n8n server and Supabase are up (12/17)

---

## Done 12/8
- [x] Fault path live end to end: WF3 + WF5 (SOP via the KG, migration 004 + SOP text loaded) + WF6, WF2 → WF3 enabled; beat 2 auto (MO 4000004), beat 3 single then approved by Sam (MO 4000005)
- [x] WF1 re-imported with `operator_id`; WF4 prompt rules (no repeat after a refusal, no made-up corrections); live chat tests clean
- [x] Vercel: https://tmhna-demo-web.vercel.app, CORS checked on all 4 webhooks; all 10 live workflows exported to `n8n/`
- [x] No OpenAI key needed: SOP retrieval through the knowledge graph (vector-search WF5 + WF11 kept as the production path)
- [x] "How it works" diagram redrawn as a Claude design canvas (linked from the README)
- [x] Fault agents drafted: WF3, WF5, WF6, WF11 + `seed/sops/build_ingest_workflow.py`; WF3 node enabled in WF2's JSON. Checked locally as `agent_runtime`: queries, gate tiers (E-221 auto $735, P0A3F single $5,550, E-305 single), check steps against good and bad model answers
- [x] WF4 + WF4b live test: clarifying question → 3 options → confirm → dual $640,000; confirming again (same chat and a fresh chat) refused, still 1 proposal (WF4b guard works)
- [x] Front end: Retry without a duplicate bubble, option cards lock after an order, no double sends, chips hidden mid-chat, New chat in live mode, MO number after a service approval, favicon (test live)
- [x] SOPs final (demo data): "DRAFT" → "Demo data"; WF5 rule so on-site diagnosis steps don't make it answer "unknown"; WF11 rebuilt
- [x] Site-visit changes 2 to 5 applied (event hub consumer labels, `operator_id`, ECC/AS400 framing, Bedrock + Azure OpenAI hosting); change 1 left for the team
- [x] Another agent's uncommitted change-1 attempt reverted (it broke the app on load); backup kept outside the repo
- [x] Demo Guide drafted (Claude Docs): personas, flow diagram, run of show, recovery, practice checklist
- [x] Anthropic key and `agent_runtime` password: Will decided not to rotate

## Done 12/7
**Supabase**
- [x] Migration 002: chat memory in its own `chat` schema (n8n's memory node needs create rights; `agent_runtime` gets them only there). Run on Supabase and verified
- [x] Migration 003: Supabase had auto-enabled row-level security on every `s4` table and the chat table, hiding all rows from the n8n logins. Adds read-only rules for `s4`, read/write for chat memory. Run on Supabase and verified (agent sees 1 truck model, 14 stock rows, 6 trucks, 24 capacity weeks)
- [x] Data API: `ops` and `kg` saved under Exposed schemas; dealer sign-in works on the real project
- [x] Test harness: now 5 passes (v0.2 baseline, v0.2 regression, v0.3 fleet order, 002 chat memory, 003 RLS with RLS switched on like Supabase), all green
- [x] Demo reset to session 2 after the WF9 tests; audit history kept

**n8n (Kelley server)**
- [x] Credentials: `TMHNA agent_runtime` and `TMHNA s4_gateway` (session pooler, SSL Require + Ignore SSL Issues), Anthropic
- [x] WF7 Supply planning (no LLM): live; returns 3 options, recommends option 1 (Feb 18), logs a feed row
- [x] WF4 Chat orchestrator v1: live and published; sign-in check, Sonnet with chat memory, truck-models + WF7 tools; options returned straight from the database. Tested: clarifying question, then 3 option cards, about 5 s per reply, all steps logged
- [x] WF9 S/4 gateway: live; auto path posted MO 4000001 + reservation with no human; approval path waited, Sam Patel approved in the app, resumed and posted MO 4000002; events and audit log correct
- [x] Starter files built and tested against the schema with the right logins: WF4b place order, WF1 fog node, WF2 router, WF10 reset

**Web app**
- [x] UI pass 2 ("calm down") reviewed: less red, collapsed cards, plain-English labels; demo controls behind `?dev=1`
- [x] Codex pass: Order-in-focus panel reads only the current conversation's data; override presets dev-only
- [x] Approvals: wake n8n only when the decision is final (approved or rejected), never after the first of two approvals; resume sent as a simple CORS request
- [x] Reset demo always visible with a confirm step
- [x] `web/.env.local` created (mock mode toggle, Supabase URL + publishable key, n8n URL)

**Docs and data**
- [x] SPEC.md: resume rule, `chat` schema, per-step `summary` for the feed, WF7 = no LLM, n8n creates the chat `run_id`, Reset visible
- [x] `AGENTS.md` (rules for Codex/Antigravity: one agent at a time, no agent commits) and mock data for UI work
- [x] SOP-PRT-007 deleted (file + KG node, also removed on Supabase)
- [x] `n8n/README.md`: import and setup steps, troubleshooting

## Done before 12/7
- [x] Schema v0.2, seed v0.3 (Raymond 7500 at Greene + Muscatine, 12 finished at Greene, 12 weeks of capacity, Ohio lanes, 5 users), migration 001 (fleet order)
- [x] n8n on Kelley's server smoke-tested (12/6); docs updated for the hosting move
- [x] SPEC v3, CLAUDE.md, todo updated for the fleet order (12/6)
- [x] Supabase project created and loaded; passwords generated in `.local/` (git-ignored)
- [x] Vite + React app, mock mode, UI pass 1 (Antigravity), login shortcuts for the v0.3 users
- [x] Commits: `1702cb0` (hosting + v3), `9ab1b6e` (UI updates)
