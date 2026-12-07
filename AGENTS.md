# AGENTS.md: rules for coding agents (Codex, Antigravity, Claude Code)

TMHNA Agent Console, an MSIS class prototype. Demo freeze 12/14, presentation 12/17.
Read this file first, then **CLAUDE.md** (standing rules) and **SPEC.md** (scope, contracts, screens).
If anything here, in CLAUDE.md and in SPEC.md disagrees, SPEC.md wins. If code and SPEC.md disagree, stop and ask; don't pick one.

## How we work
- **One agent at a time.** Nobody else edits the repo while you work.
- **Never commit, push, create branches or rewrite git history.** Will reviews `git diff` and commits himself.
- **Stay inside the task's folder.** A UI task touches only `web/`. Never edit `tmhna_schema_v0.2.sql`, `migrations/`, `seed/`, `tests/`, `SPEC.md` or `CLAUDE.md` unless the task says so.
- **No new npm packages** without asking first; say why it's needed.
- **End with a short summary**: files changed, what changed and why, anything you weren't sure about. This is a class project, so the team has to be able to explain every design choice.

## Never break these
1. **The database decides, the UI shows.** Approval limits, segregation of duties, the two-person rule and gate tiers are enforced by Postgres triggers and `ops.evaluate_gate()`. The UI inserts into `ops.approvals` and shows the returned `error.message` exactly as written. Don't hide or disable buttons by re-computing limits or roles in JavaScript (showing a persona's limit as information is fine).
2. **No secrets in the frontend.** Only `VITE_` env vars (public by design). Never the Supabase service key, database passwords or LLM keys. Never read or print `.local/` or any `.env*` file other than `.env.example`.
3. **Don't invent API shapes.** Webhook requests and responses, proposal payloads, worker output and evidence follow SPEC.md sections 7 and 9. The mock data in `web/src/mocks/` already uses them; keep the same field names.
4. **Branding:** text wordmark "TMHNA Agent Console" only. No Toyota or Raymond logos or trademarks as images. Tokens from SPEC.md section 10: primary red `#EB0A1E`, white `#FFFFFF`, charcoal `#1A1A1A`, light gray `#F4F4F5`, standard success green and warning amber.
5. **The AI never calculates a delivery date.** Dates and quantities on screen come from `s4.promise_options` output (the option cards) or the proposal payload. Never compute or adjust a date in the UI.
6. `s4` is never exposed to the browser. The UI reads `ops` and `kg` through supabase-js and acts through n8n webhooks (`VITE_N8N_URL`, paths prefixed `tmhna/`).

## Working on the web app (`web/`)
- Stack: Vite + React, react-router, supabase-js. Plain CSS in `src/styles.css`.
- Run with no Supabase or n8n: put `VITE_MOCK=true` in `web/.env.local`, then `npm install && npm run dev`. Sign in by clicking any persona chip; any password works. Mock mode only runs on the dev server; `npm run build` ignores it.
- Mock data (`web/src/mocks/`), all from real seed and test output:
  - `fleetOrder.js`: the 3 delivery options, the chat thread (clarifying question, options, confirm), the $640,000 dual-tier sales order, its executed state, a proposal failing `date_supported`
  - `faults.js`: beat 2 (auto, executed) and beat 3 (single, waiting) service orders; simulator trucks
  - `refusals.js`: the exact DB refusal messages and the beat 4 order they're shown in
  - `activity.js`: Control Tower feed rows grouped by `run_id`
  - `personas.js`: the five demo users and limits
- Screens and every state to design: SPEC.md section 10. Demo story: SPEC.md section 3.
- Before you finish: `npm run build` must pass, and every screen must still work in mock mode.

## Repo map
| Path | What | Who edits |
|---|---|---|
| `SPEC.md`, `CLAUDE.md`, `todo.md` | Spec, rules, task list | Will / Claude Code |
| `tmhna_schema_v0.2.sql`, `migrations/` | Database (source of truth) | Claude Code, on request |
| `seed/` | Demo data and draft SOPs | Claude Code, on request |
| `tests/` | Schema test harness (`tests/run_tests.sh`) | Claude Code, on request |
| `web/` | Frontend | UI tasks (Antigravity, Codex, Claude Code) |
| `n8n/` (not yet) | Exported workflow JSON | Will |
| `.local/` | Generated passwords and filled-in SQL. **Never read, never commit** | nobody |
