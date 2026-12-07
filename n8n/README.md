# n8n workflows

Exported workflow JSON (the rollback plan, per CLAUDE.md). After any working change in n8n,
download the workflow and overwrite its file here.

| File | Workflow | Status |
|---|---|---|
| `WF7_supply_planning.json` | WF7 Supply Planning worker. Tool called by WF4. **No LLM**: database call + a code step for the recommendation rule | Starter, 12/7 |
| `WF9_s4_gateway.json` | WF9 S/4 gateway. Called with a `proposal_id`: evaluates the gate, auto-posts, or saves the resume URL and waits for approval. **No LLM**, runs as `s4_gateway` | Starter, 12/7 |
| `WF1_fog_node.json` | WF1 Fog node. `POST /tmhna/telemetry/iwarehouse` and `/myinsights`: stores the raw payload, normalizes both vendor formats to one event, severity from the KG (drops info-level), logs a No LLM feed step, replies `{run_id, status}`, starts WF2. Runs as `agent_runtime`. No sign-in check: it's the machine entry point | Starter, 12/7 |
| `WF2_event_router.json` | WF2 Event router. Truck faults → marked routed, logged, then WF3 (that node is **disabled** until WF3 exists). No LLM, `agent_runtime` | Starter, 12/7 |
| `WF4b_place_fleet_order.json` | WF4b Place fleet order. Tool for WF4: re-derives the confirmed option from `s4.promise_options`, sold_to from the user's profile, inserts the `create_sales_order` proposal, starts WF9 without waiting. No LLM, `agent_runtime` | Starter, 12/7 |
| `WF10_reset.json` | WF10 Reset. `POST /tmhna/reset` (signed-in users): `ops.reset_demo()`; audit log kept. `s4_gateway` | Starter, 12/7 |
| `WF4_chat_orchestrator.json` | WF4 Chat orchestrator. `POST /tmhna/chat`, Claude Sonnet with chat memory and two tools | Starter v1, 12/7: answers and delivery options. Ordering ("confirm option N") comes in v2, after WF9 exists |

Both were written by hand for n8n's current node versions and checked locally (valid JSON, every
connection resolves, code steps parse, every query runs as `agent_runtime` on the real schema).
They have **not** been imported into an n8n instance yet, so expect to re-pick credentials and
possibly re-add a node or two (see Troubleshooting).

## Before you start
- Supabase: schema, migrations 001 and 002, and seed v0.3 loaded (done 12/7).
- n8n credentials:
  - **TMHNA agent_runtime**: Postgres, Supabase session pooler, user `agent_runtime.<project-ref>`
  - **Anthropic**: the new (rotated) API key
- From Supabase: your project ref and the **publishable** key (Settings > API Keys). Public by design.

## 1. Import WF7 first (WF4 needs to pick it)
1. n8n > **Workflows** > **Create workflow** > menu (top right) > **Import from File** > `WF7_supply_planning.json`.
2. Open **Get delivery options (s4.promise_options)** and **Log to ops.agent_runs**: set credential **TMHNA agent_runtime**.
3. **Save.** No need to activate it: WF4 calls it directly.
4. Test it:
   - Open **When called by WF4** and add test data: `{"model":"7500-R45TT","quantity":20,"region":"OH","need_by":"2027-03-01","run_id":""}`.
   - Click **Execute workflow**.
   - **Return result to WF4** should show `status: "ok"`, three options, and `recommendation.option_no: 1` with `confirmed_date` 2027-02-18 on option 1.

## 2. Import WF4
1. Import `WF4_chat_orchestrator.json` the same way.
2. Credentials:
   - **TMHNA agent_runtime** on: Get planning date, Log request (ops.requests), Get options from WF7, Log to ops.agent_runs, Chat memory (Postgres), list_truck_models
   - **Anthropic** on: Claude Sonnet 5.5
3. **Verify Supabase sign-in** (HTTP Request): replace `YOUR-PROJECT-REF` in the URL and `YOUR-SUPABASE-PUBLISHABLE-KEY` in the `apikey` header.
4. **get_delivery_options** (tool):
   - Under Workflow, pick **TMHNA WF7 Supply Planning worker** from the list.
   - Check the inputs show model, quantity, region, need_by and run_id (refresh if they're blank).
   - `run_id` must stay `{{ $json.run_id }}`. The other four are filled in by the model.
5. **Claude Sonnet 5.5:** if `claude-sonnet-5-5` isn't accepted, pick the Sonnet model from the list (pending team sign-off on models).
6. **Chat webhook:** Allowed Origins is set for the local dev site (`http://localhost:5173,http://127.0.0.1:5173`). After the first Vercel deploy, add the Vercel production URL here and on WF1 (both webhooks) and WF10, then republish each.
7. **Save**, then switch the workflow **Active** (or Publish). Production URL: `https://agentic.kelley.iu.edu/webhook/tmhna/chat`.

## 2b. Import WF9 (S/4 gateway)
1. **Credentials:** create a second Postgres credential, **TMHNA s4_gateway**. Same host, database, port, SSL and "Ignore SSL Issues" as agent_runtime; user `s4_gateway.<project-ref>`; password = the second line of `.local/passwords.txt`. Max connections 5.
2. Import `WF9_s4_gateway.json` into a **new, empty** workflow. Set **TMHNA s4_gateway** on all 12 Postgres nodes (never agent_runtime: only the gateway may evaluate and execute).
3. **Save and Publish.** Callers (WF3, WF4 v2) start it without waiting, because it can pause for hours on the Wait node.
4. Test (Claude Code creates the test proposals and checks the results):
   - Run WF9 by hand with test data `{"proposal_id": "<auto test id>"}` → it should post a service order with no human.
   - Run it with the Toyota test proposal → it should stop at **Wait for approval**. Approve it in the app as the service manager → the run resumes and posts.
   - Unpin the test data afterwards.

## 2c. Import WF4b, WF10, WF2, WF1 (in that order; always into a new, empty workflow)
| Workflow | Credentials | Then |
|---|---|---|
| WF4b Place fleet order | `agent_runtime` on 3 Postgres nodes | Start WF9 node: pick **TMHNA WF9 S4 gateway**, check Wait For Sub-Workflow Completion is **off**. Save, Publish |
| WF10 Reset | `s4_gateway` on Reset demo | Verify Supabase sign-in already has the project URL and publishable key. Save, Publish |
| WF2 Event router | `agent_runtime` on 5 Postgres nodes | Leave the WF3 node disabled. Save, Publish |
| WF1 Fog node | `agent_runtime` on 4 Postgres nodes | Start WF2 node: pick **TMHNA WF2 Event router** (Wait For Sub-Workflow Completion **off**). Save, Publish |

Test: Control Tower → Raymond fault (iWAREHOUSE) → the feed should show `fog_node: event_normalized → event_router: routed` and the event marked routed. RYM-5530 with E-118 should come back `ignored`. Reset demo should answer with a new demo session number.

## 3. Test end to end
1. `web/.env.local`: `VITE_MOCK=false`. Run `npm run dev` and sign in as the dealer.
2. Type: *I need 20 electric reach trucks for a warehouse customer in Ohio by March 1.*
   - **Expect** a short question confirming the Raymond 7500 (rule 2 in the system prompt).
3. Type: *Yes, the 7500.*
   - **Expect** a short recommendation plus **three option cards**, option 1 dated 2027-02-18 and meeting March 1. The cards come from the database (WF7's log), not from the model's text.
4. In Supabase, `select agent, output->>'summary' from ops.agent_runs order by id desc limit 5;` shows the steps the Control Tower feed will display.

## Troubleshooting
| Symptom | Likely cause | Fix |
|---|---|---|
| Browser: "Failed to fetch" | WF4 not active; or your dev URL/port isn't in Allowed Origins | Activate; add the exact origin shown in your browser's address bar |
| Browser: 401 | Signed-out session, or wrong project ref/key in Verify Supabase sign-in | Sign out and in; fix the URL/key |
| Chat memory error "permission denied for schema public" | Migration 002 missing, or memory node not on TMHNA agent_runtime | Run the 002 check query; fix the credential |
| Reply talks about options but no cards appear | `run_id` didn't reach WF7 | In WF7's last execution, check the trigger's run_id. If empty, make sure the tool's run_id field is the expression `{{ $json.run_id }}` |
| "bind message supplies N parameters" | n8n split a query parameter on a comma | Tell Claude Code which node; we'll switch it to the insert operation |
| A node shows as unknown / "?" | The server runs an older n8n | Re-add that node from the panel and copy the settings over |
| Agent loops or times out | Model can't satisfy rule 1 | Check the execution log; tweak the system prompt in the agent node |

## Design notes (why it's built this way)
- **The browser's options never pass through the model.** WF7 logs the exact `s4.promise_options` rows; WF4 reads them back by `run_id` and sends them to the page. Sonnet only writes the explanation.
- **Who's asking comes from Supabase, not the request body.** WF4 checks the sign-in token with Supabase (`/auth/v1/user`) before doing anything.
- **`run_id` is created by n8n** (the new `ops.requests` row). The browser's own `run_id` is ignored because it isn't a database id.
- **Two database logins:** everything here runs as `agent_runtime`, which can read S/4 and write logs, but can't write S/4, approve or execute.
