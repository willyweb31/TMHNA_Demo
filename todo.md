# TMHNA Agent Console: what's left

Updated 2026-12-07 evening. Site visit 12/8 · **demo freeze 12/14** · presentation 12/17.
Details live in SPEC.md (scope, beats, contracts), CLAUDE.md (rules) and `n8n/README.md` (workflow setup). Tick boxes as you go.

## Status at a glance
| Piece | State |
|---|---|
| Supabase (schema v0.2 + migrations 001 to 003 + seed v0.3) | **Live**, verified 12/7 |
| Web app (mock mode + real sign-in) | **Live locally**, UI passes 1 and 2 done; Vercel deploy pending |
| Fleet order chat: WF4 + WF7 | **Live**: clarifying question, then 3 option cards from the database |
| Gateway: WF9 | **Live**: auto-post and wait-for-approval both tested |
| Place order (WF4b), fog node (WF1), router (WF2), reset (WF10) | **Live** (12/7) |
| **Beats 1 → 4 (fleet order)** | **Working end to end live** (12/7) |
| Fault agents: WF3, WF5, WF6 + SOP ingestion | Not built (planned 12/9, after the site visit) |

## Tonight (12/7): finish everything with no AI (or little)
- [x] Import + publish WF4b, WF10, WF2, WF1 (12/7; publish order matters: a called workflow must be published first)
- [x] Download WF4 from n8n (12/7) and patch it (v2). Still to download: WF7, WF9 (and the other live ones) as backups
- [x] WF4 v2 patch (12/7): `place_fleet_order` tool → WF4b, `proposal_id` in the reply, prompt rule 5, human-readable dates; re-imported and published
- [x] Beats 1 → 4 live (12/7): clarifying question (asked for region) → 3 options → confirm → dual $640,000, 7/7 checks → Morgan Diaz (1 of 2) → Jordan Lee (2 of 2) → SO 2000001 posted (3 items, Feb 18) → 12 finished trucks + MUS1 weeks 2/1 and 2/8 booked → re-ask gives March 10. Refusals happen before anything is written, so they're confirmed on screen only
- [x] (12/7: re-import + publish WF4) WF4 Build response: when a proposal was created this turn, don't also return options (the agent re-checked delivery before ordering, so the option cards came back a second time)
- [x] (12/7: re-import + publish WF4) WF4 prompt: don't print proposal ids or internal codes in replies; keep the confirm reply to two sentences
- [x] Test the machine path (12/7): Raymond E-221 and Toyota P0A3F accepted → one event shape → routed; E-118 ignored at the edge; raw payloads kept; CORS OK. Still to click it once from the app's simulator
- [x] Test Reset via WF10 (12/7): 401 without sign-in; signed in → session 3, events cleared, 14 audit rows kept. Still to click it once from the Control Tower
- [x] Unpin WF9's test data
- [ ] Commit everything from 12/7 (see "Done 12/7"), then push

## Tomorrow (12/8, after the site visit): do first
- [x] WF4 + WF4b imported and published (12/7). Live test passed: clarifying question → 3 options → confirm → dual $640,000 proposal; confirming again (same chat and a fresh chat) refused, still 1 proposal (WF4b guard works)
- [ ] **Re-import WF4** (prompt rule added 12/7 night: after an "already submitted" refusal, answer in one sentence and call no other tool). Found in the live test: after the refusal the agent re-checked delivery, the option cards came back and it added a made-up "I need to correct my first reply" line. Re-check tools still point at WF7 and WF4b after import
- [ ] **Clear the test proposal** (11adc7b8, $640,000, awaiting approval, WF9 waiting on it): approve as Morgan Diaz then Jordan Lee to test beat 4 live, or click Reset in the Control Tower. Until then the dealer's same order is refused as a duplicate
- [ ] Vercel setup (steps under "Hosting" below)
- [ ] Fault agents import: WF11 (after `python3 seed/sops/build_ingest_workflow.py` with the reviewed SOPs) → WF5 → WF6 → WF3 → WF2. Needs OpenAI + Supabase service-key credentials. Steps: `n8n/README.md` section 2d

## Next (12/9, after the site visit): the fault agents
- [ ] OpenAI API key in n8n + team sign-off on the embedding model (text-embedding-3-small proposed)
- [ ] SOP ingestion into `public.sop_documents`: WF11 drafted 12/7 (`n8n/WF11_sop_ingest.json`). After the team's SOP review tonight: `python3 seed/sops/build_ingest_workflow.py`, import, add Supabase (service key) + OpenAI credentials, run once
- [ ] WF6 Parts worker (Haiku: stock + FITS, read only): drafted 12/7, import + test
- [ ] WF5 Service worker (Haiku: SOP search, cites the SOP): drafted 12/7, import + test
- [ ] WF3 Fault orchestrator (Sonnet: KG lookup, calls WF5 + WF6, one `service_order_bundle` proposal, starts WF9): drafted 12/7, import + test. Tiers checked on the local gate: E-221 auto $735, P0A3F single $5,550, E-305 single
- [ ] Enable the WF3 node in WF2 and pick WF3: enabled in the JSON 12/7; re-import WF2 and pick WF3
- [ ] Test beats 2 and 3 live

## Housekeeping and security
- [x] Anthropic key and `agent_runtime` password: Will decided 12/7 not to rotate (keys stay as they are)
- [ ] n8n: delete the 12/6 smoke-test workflow and the old "Postgres account 1" credential if it logs in as `postgres`
- [ ] Ask the server admin to set `WEBHOOK_URL` (WF9 already rewrites resume URLs to the public address, so this is a nice-to-have)
- [ ] Teammate access check: each teammate can log in to the Kelley n8n and see our workflows and credentials
- [ ] Optional: pgvector for local tests (Postgres 18 via Homebrew), then re-run `tests/run_tests.sh` on the unmodified schema
- [x] (already in WF4 prompt rule 6) Optional prompt tweak in WF4: write dates as "March 1, 2027", not 2027-03-01

## Decisions needed (team)
- [x] Beat 2: routine faults auto-execute, expensive ones wait. Will decided 12/7 to build it this way; tell the team (switching to "always wait" is a gate threshold change)
- [ ] Confirm assumptions A1 to A3 (SPEC.md section 14) at the 12/8 site visit, especially that both Raymond plants build the 7500
- [ ] Models: proposed Sonnet 5.5 orchestrators, Haiku 5.5 workers, OpenAI text-embedding-3-small (pending team sign-off)
- [ ] Approvals as its own route (built that way) vs. inside Control Tower (SPEC.md section 10). Update SPEC.md once agreed
- [ ] Front-end owner
- [ ] Judge free play: someone from the team at the keyboard to switch personas, or share the demo password with judges
- [ ] SOPs: Codex expansion pass, then teammates review and approve before SOP ingestion
- [x] "IU account": resolved, n8n on Kelley's shared server
- [x] Front-end hosting (12/7): static site on **Vercel** (replaces Render)
- [x] SOP set (12/7): SOP-SVC-014 (beat 2), SOP-SVC-022 (beat 3), SOP-SVC-031 (search distractor); SOP-PRT-007 deleted
- [x] WF7 has no LLM (12/7): the recommendation rule is mechanical; WF4's Sonnet explains it
- [x] Reset demo button always visible with a confirm step (12/7): judges may explore in free time

## Hosting: front end on Vercel (decided 12/7, replaces Render)
The code doesn't change; these connections do:
- [x] `web/vercel.json`: Vite preset, build `npm run build`, output `dist`, rewrite `/*` → `/index.html` (otherwise refreshing `/approvals` 404s)
- [x] Local dev server pinned to port 5173 (`strictPort`), so it never silently moves to a port n8n doesn't allow
- [ ] Vercel: import the GitHub repo, **Root Directory = `web`**
- [ ] Vercel env vars (Production): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (publishable key), `VITE_N8N_URL=https://agentic.kelley.iu.edu/webhook/tmhna`; no `VITE_MOCK`. `VITE_` vars are baked in at build time, so redeploy after changing them
- [ ] n8n: add the Vercel **production** URL (e.g. `https://tmhna-agent-console.vercel.app`) to Allowed Origins on WF4 chat, WF1 (both webhooks) and WF10, then republish each. Keep the localhost entries. Preview deployments get a new URL each time, so test previews locally
- [ ] Supabase Auth > URL Configuration: Site URL = the Vercel URL (only matters for email links)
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
- [ ] Every workflow's JSON exported to `n8n/`
- [ ] Server and Supabase checked on demo morning

## Wrap-up (whole team)
- [ ] Site visit (12/8): confirm A1 to A3, collect input for thresholds and capacity numbers
- [ ] Tune thresholds and seed to site-visit input (12/8 to 12/13); re-run `tests/run_tests.sh` and update the expected outputs after any seed change
- [ ] Rehearse (12/13)
- [ ] Freeze + backup video (12/14)
- [ ] Demo morning: check the Kelley n8n server and Supabase are up (12/17)

---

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
