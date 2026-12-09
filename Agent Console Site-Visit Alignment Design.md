# Agent Console: Site-Visit Alignment Design

Dec 8, 2026 · @Will

## Summary

The agent console's core design already matches the team's decisions. Five changes bring it in line with what TMHNA told us at the 12/8 site visit, and only the first one changes how the demo behaves.

| # | Change | Why | Size |
| --- | --- | --- | --- |
| 1 | The pilot keeps a human in the loop: every repair waits for one approval, with a defined path to graduate to human on the loop | TMHNA requires a human in the loop and has not approved AI ordering parts in SAP | One migration, demo script, mocks, docs |
| 2 | Rename WF1 from "fog node" to "event hub consumer"; fog nodes become phase 2 on the plant floor | Trucks go over cellular straight to TMHNA's cloud event hubs | Labels and docs only |
| 3 | Add `operator_id` to the canonical truck model | The model has to cover truck, event, hours, fault and operator before the two telematics platforms merge | Small code change in WF1 and the simulator |
| 4 | Frame the system of record as ECC on Azure today, S/4HANA next, with AS400 as an on-prem peer | That is TMHNA's current landscape | Docs and one diagram |
| 5 | State that production uses Claude via Bedrock and OpenAI via Azure | TMHNA uses approved hosted models only | One line in SPEC and README |

The code lives in `~/Desktop/Core-Final-Project/05 Agent Console prototype`. SPEC.md is the source of truth, so each change below lists the SPEC sections it touches.

## What already aligns

No change is needed for these decisions; each is backed by a file in the repo.

| Decision | Where it shows in the code |
| --- | --- |
| n8n orchestrator calling per-workflow worker agents | WF3 calls WF5 (service) and WF6 (parts); WF4 calls WF7 (supply planning) |
| Supabase, static Vite + React front end | `web/` plus `tmhna_schema_v0.2.sql` and `migrations/`. Hosting moved from Render to Vercel on 12/7 (SPEC section 2) |
| Orchestrator grounded in a knowledge graph; workers use RAG | `kg.nodes` and `kg.edges`, synced by `kg.sync_from_s4()`; WF5 searches `public.sop_documents` |
| Code, not the model, validates and writes to SAP | `ops.evaluate_gate()` sets the tier in SQL; `ops.execute_proposal()` is the only write path; SoD, limits and the two-person rule are database triggers |
| Two entry points: people and telemetry | Chat (WF4) and the two telematics webhooks (WF1); a router with no LLM (WF2) |
| One UI for customers and dealers; Joule only as an internal door | One web app; Joule is listed in SPEC section 1 as a handoff target, not built |
| SAP only needs batch, not the raw stream | Raw payloads stay in `ops.telemetry_raw`; only proposals reach mock S/4 |
| No self-hosted or open-weight models | Sonnet 5.5 and Haiku 5.5 orchestrate and work; OpenAI `text-embedding-3-small` for SOP search |
| Demo plan | Beat 1 is the 20-truck order with dates only from `s4.promise_options`; beats 2 and 3 are the event-based fault loop |

## Change 1: Human in the loop for the pilot, with a path to graduate

During the pilot, every truck-fault repair waits for one human approval. Once the agents prove accurate, routine repairs graduate to human on the loop by raising one threshold.

**The problem today.** Beat 2 auto-executes: fault E-221 ($735) posts a maintenance order and a parts reservation with no one approving. That conflicts with two things TMHNA said on 12/8: a human must stay in the loop, and AI ordering parts in SAP is not approved yet. A reservation sets aside parts already in stock rather than buying new ones, but judges will likely see it as the AI ordering parts.

**Design.**

- Add `migrations/004_human_approves_repairs.sql`, which sets `auto_max_value` to $0 for `service_order_bundle` and `create_reservation` in `ops.gate_rules`. The dual thresholds stay as they are. Sales orders keep their $50,000 auto limit, and purchase requisitions already require a human.
- Beat 2 becomes "one-click approval": the repair arrives with its diagnosis, SOP citation and stock check, and its only gate reason is the $0 limit. Sam Patel (service manager) approves it, and the order and reservation post. Beat 3 stays an approval too; the difference is the value and the evidence.
- The gate code doesn't change. The tier logic in `ops.evaluate_gate()` already handles this, and WF9 already takes the Wait path for single-tier proposals.

**Graduation path.** This is the story for the deck.

| Stage | Mode | Routine repair auto limit | Moves on when |
| --- | --- | --- | --- |
| Pilot | Human in the loop: every repair is approved | $0 | The agents reach an agreed accuracy, for example approved without an override over an agreed number of runs |
| Graduated | Human on the loop: routine repairs auto-post; expensive or uncertain ones still wait | Raised again (for example $2,500) | Reviewed periodically from `ops.audit_log` |

Graduating is a one-row change, made as a new migration so it is reviewed and logged like any other. The evidence needed (approval, override and rejection counts per action) is already in `ops.approvals` and `ops.audit_log`.

**Files touched.**

- SPEC.md: section 2 (add a site-visit change table), section 3 (beat 2 row), section 6 (thresholds table), section 13 (beat 2 criteria), section 14 (resolve the open beat 2 sign-off)
- CLAUDE.md design decisions; README beat 2 row; todo.md lines 41, 54 and 99; `n8n/README.md` test steps for beats 2 and 3
- `web/src/mocks/faults.js` (rename `FAULT_AUTO` to `FAULT_ROUTINE`, set it to single and awaiting approval), `mocks/activity.js`, `lib/mockStore.js` (the simulated gate always returns single, and mock order numbers no longer collide when both faults post)
- New test pass: `tests/test_004_human_approves_repairs.sql` plus its expected output, run as pass 6 in `tests/run_tests.sh`. Passes 1 to 5 stay on migrations 001 to 003, which are the thresholds those tests were written for.

**Already verified.** I ran a draft of migration 004 and the new test on a local copy of the schema plus the v0.3 seed. All five existing passes still pass. The new pass shows E-221 landing in single at $735.00 with the reason "value 735.00 above auto limit 0.00". Executing it before approval is refused, and one approval from the service manager posts the maintenance order.

## Change 2: WF1 becomes the event hub consumer

WF1 keeps its logic but is presented as one more consumer on TMHNA's existing cloud event hubs, not as a fog node. Fog nodes move to phase 2, as a plant-floor edge layer.

**Why.** Truck telematics goes over cellular straight to the cloud event hubs, and nobody mentioned fog nodes on the truck path. The team now leans toward keeping fog nodes as a phase 2 investment for the plant floor (AGVs, the move from 2 to 6 robotic welders, kanban bin sensors). That gives them a real use case without putting them where TMHNA doesn't need them.

**Design.**

- In the docs and UI, WF1 is the "event hub consumer." Its two webhooks stand in for the event hub subscription. Triage, normalization and dropping info-level events stay the same; they now happen as the cloud consumer's intake filter.
- SPEC section 3 diagram: rename the `FOG` node to `EHC[Event hub consumer]`. Add fog nodes to the out-of-scope list as phase 2 on the plant floor, not on trucks.
- Keep the database actor id `fog_node` and the file name `WF1_fog_node.json`. Renaming the id would break audit history and the No-LLM tag in the Control Tower, so change only what people see: `web/src/lib/format.js:122` ("Edge normalizer" becomes "Event hub consumer") and `pages/ControlTower.jsx:98` ("at the edge" becomes "at intake").
- The `ops.events.fog_node` column can stay. It is filled as `fog-<site>`, and no screen shows it.

**Files touched.** SPEC sections 1, 3, 7, 8 and 11; CLAUDE.md; README (beat 2 and the WF1 row); `n8n/README.md`; comments in the seed; the two web files above.

## Change 3: Operator in the canonical truck model

The normalized event gets a nullable `operator_id`, so it covers all five fields the team agreed on: truck, event, hours, fault and operator.

**Today.** WF1's "Normalize to one event shape" step maps the truck, fault code, event time, hour meter, site and zone. It has no operator, and SPEC calls the result "one event shape" rather than the canonical truck model shown in the deck.

**Design.**

| Source | Raw field (mock) | Canonical field |
| --- | --- | --- |
| iWAREHOUSE (Raymond) | `operatorId` | `operator_id` |
| MyInsights (Toyota) | `operator.badge` | `operator_id` |
| Either, field missing | none | `null` |

- In `n8n/WF1_fog_node.json`, the normalize step adds `operator_id`, and "Shape event row" writes it into `ops.events.normalized`. That is a jsonb column, so no schema change is needed. Will has to re-import WF1 and publish it.
- In SPEC section 7, add the field to both mock payloads and rename "one event shape" to "canonical truck model." Note that `operator_id` is null when a truck doesn't report one, since Raymond telematics is optional on older trucks.
- Add the field to the simulator payloads in `web/src/pages/ControlTower.jsx` (the preview and the live call).

No agent uses the operator yet. It is there so the model survives the merge of the two platforms, and so operator-linked use cases (training, impact events) have a field to build on.

## Change 4: ECC on Azure today, AS400 as a peer

The prototype's claim becomes "act on SAP," and the docs explain that mock S/4 stands in for ECC on Azure today and S/4HANA after the migration. AS400 appears as an on-prem peer that we don't build.

**Why.** Right now, every document says "S/4HANA." At the site visit we learned that TMHNA runs SAP ECC on Azure IaaS over ExpressRoute and is moving to S/4. AS400/iSeries runs the shop floor on-prem and stays there. Per the plant tour, AS400 also handles sales orders and series orders before passing them to SAP.

**Design.**

- Change the claim in SPEC section 1 and the README to "act on SAP." Add one paragraph: mock S/4 stands in for whichever SAP is live, and the integration layer (BTP in production) keeps the agents the same through the switch.
- Name what stands in for AS400. In reality, `s4.production_capacity` and `s4.fg_stock` are plant data that AS400 owns and syncs to SAP in batch. That is the honest answer if a judge asks where capacity data comes from.
- In the SPEC section 3 diagram, add `AS400 (on-prem peer, not built)` with a dashed batch-sync arrow into mock S/4.
- Leave the schema names alone. `s4` stays as the schema name, since SAP's OData API names are the same in ECC and S/4 for these objects at the prototype's level of detail.

**Files touched.** SPEC sections 1 and 3; README intro and out-of-scope line; CLAUDE.md design decisions.

## Change 5: Production model hosting

Document it, don't rebuild it: the prototype keeps calling the Anthropic and OpenAI APIs directly, and SPEC and the README state that production runs Claude on Amazon Bedrock and OpenAI on Azure OpenAI.

**Today.** WF3, WF4, WF5 and WF6 use n8n's Anthropic chat model node with an `anthropicApi` credential. WF5 and WF11 use the OpenAI embeddings node directly. The docs never say where models are hosted.

**Trade-off.**

| Option | Effort before the 12/14 freeze | Risk | What the deck can say |
| --- | --- | --- | --- |
| Document only (recommended) | One row in SPEC section 4, one line in the README and CLAUDE.md | None | "Same models; production endpoint is Bedrock and Azure OpenAI" |
| Switch the n8n nodes | Needs AWS and Azure accounts and credentials on Kelley's shared server, plus re-testing every LLM workflow | High: new credentials and a new failure point days before the freeze | "Running on approved hosting today" |

The prompts, temperature and output schemas are the same on either endpoint, so the switch is an infrastructure change, not a design change. That is why documenting it is enough for a class prototype.

The model choice itself (Sonnet 5.5 orchestrators, Haiku 5.5 workers, `text-embedding-3-small`) is still marked "pending team sign-off" in SPEC section 14.

## Input from the plant-tour notes

The teammate's 12/8 notes support all five changes and add no new code work before the freeze. They do add four points for the deck and one phase 2 event source.

| Note from the visit | Effect on this design |
| --- | --- |
| Business units fund pilots; corporate scales the ones that prove out | Supports change 1. The human-in-the-loop pilot is what a business unit funds, and the graduation metric is the evidence for corporate investment |
| About 1,500 parts orders for customer issues (period not stated) | Gives the graduation threshold in change 1 a realistic volume to count against. The period still needs confirming |
| AS400 handles sales orders, series orders, parts and plans, and transfers to SAP | Confirms change 4: capacity and finished stock are AS400 data passed to SAP |
| Checking homegrown apps against the target S/4HANA release (2502) before migration | Supports change 4. Because agents reach SAP only through the integration layer, the console is one app that doesn't need rework at the migration. (The notes recorded this as "application compatibility against the knowledge graph," which was a transcription slip.) |
| No infrastructure to host open-source models on-prem; possibly in the future, not now | Confirms change 5: approved hosted models only. On-prem stays on the roadmap |
| Knowledge graph suggested with a forklift BOM as the example | The KG already holds a service slice of the BOM (model HAS\_COMPONENT component, REPLACED\_BY material, FITS model). Present it in TMHNA's terms as "the forklift BOM, linked to faults, SOPs and stock." No schema change |
| High dealer technician turnover | The service worker's SOP citations are the knowledge-retention story, and they pair with TMHNA's existing tech assistant (about 6,000 dealer techs). This is deck framing only |
| Paper parent and child kanban cards (about 12 uses a day) to be replaced by sensors | A phase 2 plant-edge event source. A bin-low sensor event would enter the same router (WF2) as truck faults. `ops.events.event_type` already allows `bin_low`, so this fits the fog node phase 2 story in change 2 |
| Target of 95% efficiency and under 25 minutes of downtime a day | Gives the deck success metrics to tie the console to. Fault-to-approved-order time and truck downtime are the console's contribution |

## Rollout and testing

Do change 1 first, because it is the only one that changes demo behavior and needs a rehearsal. The rest are labels and docs that can land together.

1. Approve this design, then apply change 1: add migration 004, run `tests/run_tests.sh` (six passes), run 004 on Supabase from the SQL editor, update the mocks and docs.
2. Rehearse beat 2 live. Send E-221 from the simulator, check that the gate shows single at $735, approve as Sam Patel, and check that the order and reservation post.
3. Apply changes 2 to 5 to the docs and UI labels, then re-import WF1 with the operator field and publish it.
4. Update the deck: beat 2 as one-click approval with the graduation table, WF1 as the event hub consumer, fog nodes as phase 2 on the plant floor, ECC today and S/4 next, and Bedrock plus Azure OpenAI in production.
5. Run `npm run build` and click through mock mode, which AGENTS.md requires before finishing UI work.

## Open questions

- What accuracy bar does a repair need to graduate to human on the loop, and over how many runs? The deck needs a number, even if it's illustrative.
- Is assumption A1 (both Raymond plants build the 7500) confirmed by the 12/8 notes? CLAUDE.md question 4 and todo.md still list it as open.
- Does the team sign off on the models (SPEC section 14)?

## 
