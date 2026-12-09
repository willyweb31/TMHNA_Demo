# TMHNA Agent Console

A working prototype of a governed AI agent layer for SAP (ECC on Azure today, S/4HANA after TMHNA's migration), built for the MSIS 2026 core final (TMHNA Digital Momentum case). Presentation 12/17/2026.

> **The claim:** one governed agent layer can act on SAP from both a person and a machine trigger, and a deterministic gate, not the model, decides when a human must approve.
>
> **In one line for the deck:** the AI proposes, the database decides.

Class prototype only. All companies, part numbers, prices, capacities and procedures are invented, and no Toyota or Raymond logos are used.

## What the demo shows (about 7 minutes)

| Beat | Trigger | What happens |
|---|---|---|
| 1 | A dealer types: *"I need 20 electric reach trucks for a warehouse customer in Ohio by March 1."* | Claude asks a clarifying question, then shows 3 delivery options. The dates come from a database function over plant stock and weekly capacity; **the AI never calculates a date**. The dealer confirms one. |
| 2 | A Raymond truck reports fault E-221 (iWAREHOUSE) | The event arrives the way TMHNA's cloud event hubs would deliver it and is normalized to one truck model, a router sends it to the fault agent, workers check the service manual and parts stock, and a cheap repair **posts automatically** with no human. |
| 3 | A Toyota truck reports P0A3F (MyInsights) | Same path, but the repair is expensive, so it **waits in the approvals queue** with its evidence. |
| 4 | Approvals on the $640,000 fleet order | The database refuses the wrong approvers on purpose (the dealer; an approver over their limit; the same approver twice). Two different approvers sign off, the sales order posts, and capacity is booked: asking again gives a later date. |

Every step appears live in the Control Tower feed, tagged as **LLM agent**, **No LLM** (deterministic code) or **Human**. The audit log survives a demo reset.

## How it works

```
Web app (Vite + React)
   │  chat, telemetry simulator, approvals
   ▼
n8n on Kelley's server ── agents propose ──► ops.proposed_transactions
   │                                              │
   │                                    Jidoka gate (SQL): computes checks,
   │                                    dollar value and tier from S/4 data
   │                                              │
   │                         auto ── post ◄───────┼──► single / dual: wait for approval
   ▼                                              ▼
Supabase Postgres: mock S/4 (s4), governance (ops), knowledge graph (kg), chat memory, SOP search
```

- **Agents only propose.** They connect as `agent_runtime`, which can read S/4 and write proposals and logs, but cannot write S/4, approve or execute.
- **Only the gateway writes S/4**, as `s4_gateway`, and only through `ops.execute_proposal()`, which re-checks approval.
- **The gate is code, not a prompt.** Tiers come from rules in `ops.gate_rules`; checks (stock, part fit, capacity, date supported, worker status) are computed by the database. No model confidence scores.
- **Segregation of duties, approval limits and the two-person rule** are enforced by database triggers. The UI only shows the database's message.

## Stack

| Layer | Choice |
|---|---|
| Front end | Vite + React, supabase-js; static site on Vercel (planned), `npm run dev` locally |
| Orchestration | n8n on Kelley's shared server (`https://agentic.kelley.iu.edu`), webhooks under `/webhook/tmhna/` |
| Data, auth, realtime | Supabase (Postgres, pgvector, Auth, Realtime) |
| Models | Proposed: Claude Sonnet 5.5 (orchestrators), Claude Haiku 5.5 (workers), OpenAI text-embedding-3-small (SOP search), temperature 0 |
| Production framing | Prototype in n8n; production on SAP BTP (Integration Suite + API Management) |

## Workflows

| Workflow | Role | Uses an LLM | Status |
|---|---|---|---|
| WF1 Event hub consumer | Stands in for a subscription to TMHNA's cloud event hubs; normalizes iWAREHOUSE and MyInsights payloads to one truck model (with operator), triages severity | No | Live (re-import for the operator field) |
| WF2 Event router | Routes truck faults to the fault orchestrator | No | Live (WF3 hand-off off until WF3 exists) |
| WF3 Fault orchestrator | Diagnoses a fault, calls WF5 + WF6, proposes one service order | Yes | Planned |
| WF4 Chat orchestrator | Dealer chat, clarifying questions, delivery options, order confirm | Yes | Live |
| WF4b Place fleet order | Turns a confirmed option into a sales order proposal | No | Live |
| WF5 Service worker | Finds the SOP through the knowledge graph, diagnoses from its text and cites it | Yes | Drafted 12/8 |
| WF6 Parts worker | Checks stock and part fit | Yes | Planned |
| WF7 Supply planning | Delivery options from `s4.promise_options` + recommendation rule | No | Live |
| WF9 S/4 gateway | Gate → auto-post, or wait for approval → post | No | Live |
| WF10 Reset | Restores the demo data; audit history kept | No | Live |

## Repo map

| Path | What |
|---|---|
| `SPEC.md` | **Source of truth**: scope, demo beats, contracts, gate rules, acceptance criteria |
| `CLAUDE.md` | Standing rules and decisions |
| `AGENTS.md` | Rules for coding agents (Codex, Antigravity, Claude Code) |
| `todo.md` | What's done and what's left |
| `tmhna_schema_v0.2.sql` + `migrations/` | Database (source of truth). Run order: schema, 001, 002, 003, then the seed |
| `seed/` | Demo data (`tmhna_seed_v0.3.sql`) and the draft SOPs |
| `tests/` | Schema test harness (`tests/run_tests.sh`, 5 passes) |
| `n8n/` | Exported workflow JSON and setup steps (`n8n/README.md`) |
| `web/` | The web app |

## Run the web app locally

```bash
cd web
cp .env.example .env.local     # fill in the Supabase URL and publishable key
npm install
npm run dev                    # http://localhost:5173 (n8n only accepts this port)
```

- **Live mode:** `VITE_MOCK=false` in `web/.env.local`; sign in as a demo persona (the password is shared privately, never in the repo).
- **Mock mode:** `VITE_MOCK=true` runs every screen on sample data with no Supabase or n8n. Dev server only; builds ignore it.

## Out of scope (shown on slides instead)

Live SAP (ECC or S/4HANA) or BTP, AS400 (on-prem peer; capacity tables stand in for its data), fog/edge nodes (phase 2, plant floor only), Joule, real telematics devices or AMRs, real production planning (ATP, pricing, credit checks), self-hosted models or fine-tuning, a graph database (Postgres tables stand in), production-grade auth.

## Security notes

- Secrets live only in n8n credentials and a git-ignored `.local/` folder. `VITE_` variables (Supabase URL, publishable key, n8n URL) are public by design.
- The `s4` and `chat` schemas are never exposed to the browser.
