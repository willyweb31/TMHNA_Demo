-- =====================================================================
-- TMHNA Headless ERP Prototype | Supabase schema v0.2
-- Run once on a fresh Supabase project (SQL editor). Not re-runnable as-is.
-- Spec: SPEC.md (v2). Seed data lives in a separate file.
--
-- Changes from v0.1
--   * correlation_id -> run_id everywhere
--   * Gate no longer reads model confidence. The DATABASE computes the
--     checks (worker status, evidence, fault code in KG, part fits model,
--     stock available) and the dollar value (S/4 prices x qty + labor),
--     so an agent never sets the numbers that decide its own autonomy
--   * service_order_bundle action (order + reservations, posted atomically)
--   * override decision with override_payload; final_payload is what posts
--   * demo sessions + ops.reset_demo(); audit_log survives resets
--   * s4.post_* functions = the mock S/4 API; ops.execute_proposal() is the
--     only path to them and re-checks approval first. No role writes s4
--     tables directly, including s4_gateway
--   * agents cannot pre-set gate-owned columns (trigger resets them on insert)
--   * an override is re-checked and re-valued on the new payload
--   * KG sync writes FITS edges from material.compatible_models
--   * ops_director persona (second approver for dual tier)
--
-- Schemas
--   s4   mock S/4HANA system of record (field names modeled on SAP OData APIs)
--   ops  events, agent runs, proposals, jidoka gate, approvals, audit
--   kg   knowledge graph (nodes + edges) for orchestrator grounding
--   public.sop_documents   RAG store in the shape n8n's Supabase Vector Store expects
--
-- Database roles (least privilege, used by n8n Postgres credentials)
--   agent_runtime  reads S/4 + KG, writes logs and PROPOSALS. Cannot write S/4,
--                  cannot approve, cannot execute.
--   s4_gateway     the "BTP integration layer" stand-in. Only role that can
--                  evaluate the gate and execute approved proposals into S/4
--                  (through ops.execute_proposal; no direct table writes).
--
-- After running:
--   1. Settings > API > Exposed schemas: add ops, kg  (do NOT expose s4)
--   2. Replace the CHANGE_ME passwords below
--   3. n8n connects as <role>.<project-ref> through the Supavisor session pooler
--   4. Run the seed file, then: select ops.snapshot_seed(); select kg.sync_from_s4();
-- =====================================================================

create extension if not exists vector with schema extensions;

create schema if not exists s4;
create schema if not exists ops;
create schema if not exists kg;

-- ---------------------------------------------------------------------
-- Roles
-- ---------------------------------------------------------------------
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'agent_runtime') then
    create role agent_runtime login password 'CHANGE_ME_agent_runtime';
  end if;
  if not exists (select 1 from pg_roles where rolname = 's4_gateway') then
    create role s4_gateway login password 'CHANGE_ME_s4_gateway';
  end if;
end $$;

-- =====================================================================
-- ops.demo_session + settings (created first: other tables default to them)
-- =====================================================================
create table ops.demo_session (
  id          bigserial primary key,
  started_at  timestamptz not null default now(),
  label       text
);
insert into ops.demo_session (label) values ('initial');

create or replace function ops.current_demo_session() returns bigint
language sql stable as $$
  select max(id) from ops.demo_session;
$$;

create table ops.settings (
  key    text primary key,
  value  numeric not null,
  note   text
);
insert into ops.settings values
  ('labor_rate_usd', 125, 'Blended technician rate used to value service orders');

-- =====================================================================
-- s4: mock system of record
-- =====================================================================
create table s4.business_partner (            -- A_BusinessPartner
  business_partner text primary key,
  name             text not null,
  partner_role     text not null check (partner_role in ('customer','dealer','supplier')),
  brand            text check (brand in ('Toyota','Raymond','Both')),
  region           text
);

create table s4.plant (                       -- plants and parts DCs
  plant       text primary key,               -- e.g. COL1, SYR1, GRN1, MUS1
  plant_name  text not null,
  brand       text
);

create table s4.equipment (                   -- API_EQUIPMENT (the truck)
  equipment          text primary key,        -- truck serial
  equipment_name     text,
  model              text,
  brand              text not null check (brand in ('Toyota','Raymond')),
  telematics_source  text check (telematics_source in ('MyInsights','iWAREHOUSE')),
  customer           text references s4.business_partner,
  servicing_dealer   text references s4.business_partner,
  site_location      text,
  hour_meter         numeric
);

create table s4.material (                    -- A_Product
  product            text primary key,
  description        text not null,
  base_unit          text not null default 'EA',
  standard_price     numeric(12,2) not null,
  compatible_models  text[]
);

create table s4.stock (                       -- A_MatlStkInAcctMod
  product           text references s4.material,
  plant             text references s4.plant,
  storage_location  text not null default 'DC01',
  unrestricted_qty  numeric not null default 0,
  reserved_qty      numeric not null default 0,
  reorder_point     numeric not null default 0,
  primary key (product, plant, storage_location)
);

-- Snapshot of seeded stock, restored by ops.reset_demo()
create table s4.stock_seed (like s4.stock including all);

create sequence s4.maint_order_seq start 4000001;
create sequence s4.reservation_seq start 1000001;
create sequence s4.pr_seq          start 10000001;

create table s4.maintenance_order (           -- API_MAINTENANCEORDER (service order)
  maintenance_order    text primary key default nextval('s4.maint_order_seq')::text,
  order_type           text not null default 'SM01',
  equipment            text not null references s4.equipment,
  description          text not null,
  priority             smallint not null check (priority between 1 and 4),
  status               text not null default 'CRTD' check (status in ('CRTD','REL','TECO','CLSD')),
  servicing_dealer     text references s4.business_partner,
  fault_code           text,
  planned_labor_hours  numeric,
  run_id               uuid,
  created_by           text not null,
  created_at           timestamptz not null default now()
);

create table s4.reservation (                 -- API_RESERVATION_DOCUMENT
  reservation        text primary key default nextval('s4.reservation_seq')::text,
  maintenance_order  text references s4.maintenance_order,
  product            text not null references s4.material,
  plant              text not null references s4.plant,
  storage_location   text not null default 'DC01',
  quantity           numeric not null check (quantity > 0),
  requirement_date   date not null,
  run_id             uuid,
  created_by         text not null,
  created_at         timestamptz not null default now()
);

create table s4.purchase_requisition (        -- API_PURCHASEREQ
  purchase_requisition  text primary key default nextval('s4.pr_seq')::text,
  product               text not null references s4.material,
  plant                 text not null references s4.plant,
  quantity              numeric not null check (quantity > 0),
  supplier              text references s4.business_partner,
  est_value             numeric(12,2),
  status                text not null default 'OPEN',
  run_id                uuid,
  created_by            text not null,
  created_at            timestamptz not null default now()
);

-- The system of record enforces its own rules, like SAP would:
-- a reservation fails if stock is not available, no matter what the agent thought.
create or replace function s4.apply_reservation() returns trigger
language plpgsql as $$
declare avail numeric;
begin
  select unrestricted_qty - reserved_qty into avail
    from s4.stock
   where product = new.product and plant = new.plant and storage_location = new.storage_location
     for update;
  if avail is null or avail < new.quantity then
    raise exception 'Insufficient stock for % at %: available %, requested %',
      new.product, new.plant, coalesce(avail, 0), new.quantity;
  end if;
  update s4.stock set reserved_qty = reserved_qty + new.quantity
   where product = new.product and plant = new.plant and storage_location = new.storage_location;
  return new;
end $$;

create trigger trg_apply_reservation before insert on s4.reservation
  for each row execute function s4.apply_reservation();

-- ---------------------------------------------------------------------
-- Mock S/4 API: each call posts its documents atomically or not at all.
-- Only ops.execute_proposal() calls these. No role is granted them directly,
-- and no role has insert/update on s4 tables, so S/4 cannot be written
-- except by executing an approved proposal.
-- ---------------------------------------------------------------------
-- payload: {equipment, description, priority, fault_code, labor_hours,
--           requirement_date?, parts:[{product, plant, storage_location?, quantity}]}
create or replace function s4.post_service_order_bundle(p jsonb, p_run_id uuid, p_created_by text)
returns jsonb language plpgsql security definer set search_path = s4, public as $$
declare
  v_order  text;
  v_res    text;
  v_list   jsonb := '[]';
  part     jsonb;
begin
  insert into s4.maintenance_order (equipment, description, priority, servicing_dealer,
                                    fault_code, planned_labor_hours, run_id, created_by)
  select p->>'equipment', p->>'description', coalesce((p->>'priority')::smallint, 2),
         e.servicing_dealer, p->>'fault_code', (p->>'labor_hours')::numeric, p_run_id, p_created_by
    from s4.equipment e where e.equipment = p->>'equipment'
  returning maintenance_order into v_order;
  if v_order is null then
    raise exception 'Unknown equipment %', p->>'equipment';
  end if;

  for part in select * from jsonb_array_elements(coalesce(p->'parts', '[]')) loop
    insert into s4.reservation (maintenance_order, product, plant, storage_location, quantity,
                                requirement_date, run_id, created_by)
    values (v_order, part->>'product', part->>'plant', coalesce(part->>'storage_location', 'DC01'),
            (part->>'quantity')::numeric,
            coalesce((p->>'requirement_date')::date, current_date + 1), p_run_id, p_created_by)
    returning reservation into v_res;
    v_list := v_list || to_jsonb(v_res);
  end loop;

  return jsonb_build_object('maintenance_order', v_order, 'reservations', v_list);
end $$;

-- payload: {product, plant, storage_location?, quantity, requirement_date?}
create or replace function s4.post_reservation(p jsonb, p_run_id uuid, p_created_by text)
returns jsonb language plpgsql security definer set search_path = s4, public as $$
declare v_res text;
begin
  insert into s4.reservation (product, plant, storage_location, quantity, requirement_date, run_id, created_by)
  values (p->>'product', p->>'plant', coalesce(p->>'storage_location', 'DC01'),
          (p->>'quantity')::numeric, coalesce((p->>'requirement_date')::date, current_date),
          p_run_id, p_created_by)
  returning reservation into v_res;
  return jsonb_build_object('reservation', v_res);
end $$;

-- payload: {product, plant, quantity, supplier?}
create or replace function s4.post_purchase_req(p jsonb, p_run_id uuid, p_created_by text)
returns jsonb language plpgsql security definer set search_path = s4, public as $$
declare v_pr text;
begin
  insert into s4.purchase_requisition (product, plant, quantity, supplier, est_value, run_id, created_by)
  select p->>'product', p->>'plant', (p->>'quantity')::numeric, p->>'supplier',
         m.standard_price * (p->>'quantity')::numeric, p_run_id, p_created_by
    from s4.material m where m.product = p->>'product'
  returning purchase_requisition into v_pr;
  if v_pr is null then
    raise exception 'Unknown product %', p->>'product';
  end if;
  return jsonb_build_object('purchase_requisition', v_pr);
end $$;

-- =====================================================================
-- ops: governance layer
-- =====================================================================
create table ops.profiles (
  user_id         uuid primary key references auth.users on delete cascade,
  display_name    text not null,
  persona         text not null check (persona in
                    ('dealer','parts_counter','service_manager','ops_director',
                     'planner','buyer','finance_analyst')),
  can_approve     boolean not null default false,
  approval_limit  numeric(12,2) not null default 0
);

create table ops.telemetry_raw (              -- exactly what the source sent
  id               bigserial primary key,
  source_system    text not null check (source_system in ('MyInsights','iWAREHOUSE')),
  payload          jsonb not null,
  demo_session_id  bigint not null default ops.current_demo_session() references ops.demo_session,
  received_at      timestamptz not null default now()
);

create table ops.events (                     -- after fog-node triage + normalization
  id               uuid primary key default gen_random_uuid(),   -- this is the run_id for machine runs
  raw_id           bigint references ops.telemetry_raw,
  source_system    text not null,
  event_type       text not null,             -- truck_fault, bin_low, supplier_delay
  equipment        text,
  fault_code       text,
  severity         text check (severity in ('info','warning','critical')),
  fog_node         text,
  normalized       jsonb not null default '{}',
  status           text not null default 'received' check (status in
                     ('received','routed','proposed','executed','closed','ignored','error')),
  demo_session_id  bigint not null default ops.current_demo_session() references ops.demo_session,
  received_at      timestamptz not null default now()
);

create table ops.requests (                   -- human entry point
  id               uuid primary key default gen_random_uuid(),   -- this is the run_id for chat runs
  channel          text not null default 'web' check (channel in ('web','joule','api')),
  user_id          uuid references auth.users,
  persona          text,
  message          text not null,
  response         text,
  demo_session_id  bigint not null default ops.current_demo_session() references ops.demo_session,
  created_at       timestamptz not null default now()
);

create table ops.agent_runs (                 -- every model call, for cost + audit
  id               bigserial primary key,
  run_id           uuid not null,             -- event id or request id
  agent            text not null,             -- fault_orchestrator, chat_orchestrator, service_worker, parts_worker, procurement_worker
  model            text,
  input            jsonb,
  output           jsonb,
  latency_ms       int,
  input_tokens     int,
  output_tokens    int,
  demo_session_id  bigint not null default ops.current_demo_session() references ops.demo_session,
  created_at       timestamptz not null default now()
);

-- Jidoka gate thresholds live in data, so the deck can show the exact rules
create table ops.gate_rules (
  action            text primary key,
  auto_max_value    numeric(12,2) not null,   -- at or below this, with all checks passing: auto-execute
  dual_above_value  numeric(12,2) not null,   -- above this: two distinct approvers
  enabled           boolean not null default true
);

insert into ops.gate_rules values
  ('service_order_bundle', 2500.00, 10000.00, true),
  ('create_reservation',   1500.00,  7500.00, true),
  ('create_purchase_req',     0.00, 10000.00, true);  -- spending money always gets a human

create table ops.proposed_transactions (
  id               uuid primary key default gen_random_uuid(),
  run_id           uuid not null,
  origin           text not null check (origin in ('event','human','rule')),
  action           text not null references ops.gate_rules(action),
  payload          jsonb not null,            -- what the agent or rule proposed
  final_payload    jsonb,                     -- set by an override; what actually posts
  worker_statuses  jsonb not null default '{}',  -- {"service":"ok","parts":"ok"}, copied from worker outputs
  evidence         jsonb not null default '[]',  -- [{source: sop|s4_stock|kg, ref, excerpt}]
  agent_cost_estimate_usd numeric(12,2),      -- shown for comparison only; the gate ignores it
  proposed_by      text not null,             -- agent or rule id
  requested_by     uuid references auth.users, -- human requester, if any (drives SoD)
  -- set by ops.evaluate_gate(), never by an agent:
  est_value        numeric(12,2),
  checks           jsonb,                     -- [{check, pass, detail}]
  gate_tier        text check (gate_tier in ('auto','single','dual','block')),
  gate_reasons     text[],
  status           text not null default 'pending' check (status in
                     ('pending','awaiting_approval','approved','rejected','executed','failed')),
  resume_url       text,                      -- n8n Wait node resume URL
  s4_document      jsonb,                     -- documents posted, e.g. {"maintenance_order": "...", "reservations": [...]}
  error            text,
  demo_session_id  bigint not null default ops.current_demo_session() references ops.demo_session,
  created_at       timestamptz not null default now(),
  decided_at       timestamptz,
  executed_at      timestamptz
);

-- Agents can insert proposals but cannot pre-set the fields the gate owns
create or replace function ops.guard_new_proposal() returns trigger
language plpgsql as $$
begin
  new.est_value     := null;
  new.checks        := null;
  new.gate_tier     := null;
  new.gate_reasons  := null;
  new.final_payload := null;
  new.status        := 'pending';
  new.s4_document   := null;
  new.decided_at    := null;
  new.executed_at   := null;
  return new;
end $$;

create trigger trg_guard_new_proposal before insert on ops.proposed_transactions
  for each row execute function ops.guard_new_proposal();

create table ops.approvals (
  id                bigserial primary key,
  proposal_id       uuid not null references ops.proposed_transactions on delete cascade,
  approver          uuid not null default auth.uid() references auth.users,
  decision          text not null check (decision in ('approve','reject','override')),
  override_payload  jsonb,
  comment           text,
  decided_at        timestamptz not null default now(),
  unique (proposal_id, approver),             -- dual approval means two different people
  check ((decision = 'override') = (override_payload is not null))
);

create table ops.audit_log (
  id               bigserial primary key,
  ts               timestamptz not null default now(),
  actor_type       text not null check (actor_type in ('human','agent','system')),
  actor_id         text not null,
  action           text not null,
  object_type      text,
  object_id        text,
  run_id           uuid,
  demo_session_id  bigint default ops.current_demo_session(),
  detail           jsonb
);

-- Append-only audit log (survives ops.reset_demo)
create or replace function ops.block_audit_mutation() returns trigger
language plpgsql as $$
begin
  raise exception 'audit_log is append-only';
end $$;

create trigger trg_audit_no_update before update or delete on ops.audit_log
  for each row execute function ops.block_audit_mutation();
create trigger trg_audit_no_truncate before truncate on ops.audit_log
  for each statement execute function ops.block_audit_mutation();

-- ---------------------------------------------------------------------
-- Gate helpers: the DB, not the agent, decides what a proposal touches
-- and what it is worth
-- ---------------------------------------------------------------------
-- Every stock line a payload would reserve or buy
create or replace function ops.payload_lines(p_action text, p jsonb)
returns table (product text, plant text, storage_location text, quantity numeric)
language sql immutable as $$
  select x->>'product', x->>'plant', coalesce(x->>'storage_location', 'DC01'), (x->>'quantity')::numeric
    from jsonb_array_elements(case when p_action = 'service_order_bundle'
                                   then coalesce(p->'parts', '[]')
                                   else jsonb_build_array(p) end) as x;
$$;

-- Dollar value from S/4 prices (+ labor for service orders)
create or replace function ops.payload_value(p_action text, p jsonb) returns numeric
language sql stable security definer set search_path = ops, s4, public as $$
  select coalesce((select sum(l.quantity * m.standard_price)
                     from ops.payload_lines(p_action, p) l
                     join s4.material m on m.product = l.product), 0)
       + case when p_action = 'service_order_bundle'
              then coalesce((p->>'labor_hours')::numeric, 0)
                   * (select value from ops.settings where key = 'labor_rate_usd')
              else 0 end;
$$;

create or replace function ops.compute_checks(p ops.proposed_transactions) returns jsonb
language plpgsql stable security definer set search_path = ops, s4, kg, public as $$
declare
  pl      jsonb := coalesce(p.final_payload, p.payload);
  checks  jsonb := '[]';
  v_model text;
  bad     text;
begin
  -- 1. every worker that contributed returned ok
  if p.worker_statuses <> '{}' then
    select string_agg(key || '=' || value, ', ') into bad
      from jsonb_each_text(p.worker_statuses) where value <> 'ok';
    checks := checks || jsonb_build_object('check', 'workers_ok', 'pass', bad is null,
                          'detail', coalesce('not ok: ' || bad, 'all workers ok'));
  end if;

  if p.action = 'service_order_bundle' then
    -- 2. evidence from both an SOP and live stock
    checks := checks || jsonb_build_object('check', 'sop_evidence',
                'pass', jsonb_path_exists(p.evidence, '$[*] ? (@.source == "sop")'),
                'detail', 'at least one SOP citation');
    checks := checks || jsonb_build_object('check', 'stock_evidence',
                'pass', jsonb_path_exists(p.evidence, '$[*] ? (@.source == "s4_stock")'),
                'detail', 'at least one stock lookup');
    -- 3. fault code is known to the graph
    checks := checks || jsonb_build_object('check', 'fault_code_known',
                'pass', exists (select 1 from kg.nodes where id = 'fault:' || (pl->>'fault_code')),
                'detail', coalesce(pl->>'fault_code', 'no fault code'));
    -- 4. must have at least one part
    checks := checks || jsonb_build_object('check', 'has_parts',
                'pass', jsonb_array_length(coalesce(pl->'parts', '[]')) > 0,
                'detail', jsonb_array_length(coalesce(pl->'parts', '[]')) || ' part line(s)');
  end if;

  -- 5. every part fits the truck's model (when a truck is named)
  select e.model into v_model from s4.equipment e where e.equipment = pl->>'equipment';
  if v_model is not null then
    select string_agg(l.product, ', ') into bad
      from ops.payload_lines(p.action, pl) l
     where not exists (select 1 from kg.edges
                        where src = 'mat:' || l.product and rel = 'FITS' and dst = 'model:' || v_model);
    checks := checks || jsonb_build_object('check', 'parts_fit_model', 'pass', bad is null,
                          'detail', coalesce('does not fit ' || v_model || ': ' || bad, 'all fit ' || v_model));
  end if;

  -- 6. stock is available for anything that reserves (a PR exists because it is not)
  if p.action in ('service_order_bundle', 'create_reservation') then
    select string_agg(l.product || '@' || l.plant, ', ') into bad
      from ops.payload_lines(p.action, pl) l
      left join s4.stock s on s.product = l.product and s.plant = l.plant
                          and s.storage_location = l.storage_location
     where coalesce(s.unrestricted_qty - s.reserved_qty, 0) < l.quantity;
    checks := checks || jsonb_build_object('check', 'stock_available', 'pass', bad is null,
                          'detail', coalesce('short: ' || bad, 'available'));
  end if;

  return checks;
end $$;

-- ---------------------------------------------------------------------
-- Jidoka gate: deterministic code, not a prompt
-- ---------------------------------------------------------------------
create or replace function ops.evaluate_gate(p_id uuid) returns ops.proposed_transactions
language plpgsql security definer set search_path = ops, public as $$
declare
  p        ops.proposed_transactions;
  r        ops.gate_rules;
  v_checks jsonb;
  v_value  numeric;
  reasons  text[] := '{}';
  tier     text;
begin
  select * into p from ops.proposed_transactions where id = p_id for update;
  if not found then
    raise exception 'Proposal % not found', p_id;
  end if;
  if p.status <> 'pending' then
    raise exception 'Proposal % already evaluated (status %)', p_id, p.status;
  end if;

  v_checks := ops.compute_checks(p);
  v_value  := ops.payload_value(p.action, p.payload);

  select * into r from ops.gate_rules where action = p.action;
  if not found or not r.enabled then
    tier := 'block';
    reasons := array['no enabled gate rule for ' || p.action];
  else
    select coalesce(array_agg(format('check failed: %s (%s)', c->>'check', c->>'detail')), '{}')
      into reasons
      from jsonb_array_elements(v_checks) c
     where not (c->>'pass')::boolean;
    if v_value > r.auto_max_value then
      reasons := reasons || format('value %s above auto limit %s', v_value, r.auto_max_value);
    end if;
    if v_value > r.dual_above_value then
      tier := 'dual';
      reasons := reasons || format('value above dual-approval threshold %s', r.dual_above_value);
    elsif cardinality(reasons) > 0 then
      tier := 'single';
    else
      tier := 'auto';
    end if;
  end if;

  update ops.proposed_transactions
     set est_value    = v_value,
         checks       = v_checks,
         gate_tier    = tier,
         gate_reasons = reasons,
         status       = case tier when 'auto'  then 'approved'
                                  when 'block' then 'rejected'
                                  else 'awaiting_approval' end,
         decided_at   = case when tier in ('auto','block') then now() else null end
   where id = p_id
  returning * into p;

  insert into ops.audit_log (actor_type, actor_id, action, object_type, object_id, run_id, demo_session_id, detail)
  values ('system', 'jidoka_gate', 'gate_evaluated', 'proposed_transaction', p.id::text, p.run_id, p.demo_session_id,
          jsonb_build_object('tier', tier, 'reasons', reasons, 'value', v_value, 'checks', v_checks));
  return p;
end $$;

create or replace function ops.approval_satisfied(p_id uuid) returns boolean
language sql stable security definer set search_path = ops, public as $$
  select case
    when p.gate_tier = 'auto' then true
    when p.gate_tier in ('block') or p.gate_tier is null then false
    when exists (select 1 from ops.approvals a where a.proposal_id = p.id and a.decision = 'reject') then false
    else (select count(distinct a.approver) from ops.approvals a
           where a.proposal_id = p.id and a.decision in ('approve','override'))
         >= case p.gate_tier when 'single' then 1 when 'dual' then 2 else 999 end
  end
  from ops.proposed_transactions p
  where p.id = p_id;
$$;

-- SoD + approval authority enforced in the database, not the UI
create or replace function ops.check_approval() returns trigger
language plpgsql security definer set search_path = ops, public as $$
declare
  p        ops.proposed_transactions;
  prof     ops.profiles;
  v_value  numeric;
  bad      text;
begin
  select * into p from ops.proposed_transactions where id = new.proposal_id;
  if not found then
    raise exception 'Proposal % not found', new.proposal_id;
  end if;
  if p.status <> 'awaiting_approval' then
    raise exception 'Proposal % is not awaiting approval (status %)', p.id, p.status;
  end if;

  select * into prof from ops.profiles where user_id = new.approver;
  if not found or not prof.can_approve then
    raise exception 'User is not an approver';
  end if;
  if p.requested_by is not null and p.requested_by = new.approver then
    raise exception 'Segregation of duties: requester cannot approve their own request';
  end if;

  if new.decision = 'override' then
    -- an override must still pass the checks, judged on the new payload
    p.final_payload := new.override_payload;
    select string_agg(c->>'check' || ' (' || (c->>'detail') || ')', '; ') into bad
      from jsonb_array_elements(ops.compute_checks(p)) c
     where not (c->>'pass')::boolean;
    if bad is not null then
      raise exception 'Override fails checks: %', bad;
    end if;
  end if;

  if new.decision in ('approve','override') then
    -- valued on what will actually post
    v_value := ops.payload_value(p.action, coalesce(p.final_payload, p.payload));
    if v_value > prof.approval_limit then
      raise exception 'Value % exceeds approval limit %', v_value, prof.approval_limit;
    end if;
  end if;
  return new;
end $$;

create or replace function ops.after_approval() returns trigger
language plpgsql security definer set search_path = ops, public as $$
declare
  p     ops.proposed_transactions;
  done  boolean;
begin
  select * into p from ops.proposed_transactions where id = new.proposal_id;

  if new.decision = 'override' then
    update ops.proposed_transactions set final_payload = new.override_payload where id = p.id;
  end if;

  insert into ops.audit_log (actor_type, actor_id, action, object_type, object_id, run_id, demo_session_id, detail)
  values ('human', new.approver::text, 'approval_' || new.decision, 'proposed_transaction',
          p.id::text, p.run_id, p.demo_session_id,
          jsonb_build_object('comment', new.comment)
          || case when new.decision = 'override'
                  then jsonb_build_object('original_payload', coalesce(p.final_payload, p.payload),
                                          'override_payload', new.override_payload)
                  else '{}'::jsonb end);

  done := ops.approval_satisfied(new.proposal_id);

  update ops.proposed_transactions
     set status     = case when new.decision = 'reject' then 'rejected'
                           when done then 'approved'
                           else status end,
         decided_at = case when new.decision = 'reject' or done then now() else decided_at end
   where id = new.proposal_id;
  return new;
end $$;

create trigger trg_check_approval before insert on ops.approvals
  for each row execute function ops.check_approval();
create trigger trg_after_approval after insert on ops.approvals
  for each row execute function ops.after_approval();

-- ---------------------------------------------------------------------
-- The only path from a proposal to S/4. Idempotent; re-checks approval.
-- ---------------------------------------------------------------------
create or replace function ops.execute_proposal(p_id uuid) returns ops.proposed_transactions
language plpgsql security definer set search_path = ops, s4, kg, public as $$
declare
  p       ops.proposed_transactions;
  v_pl    jsonb;
  v_by    text;
  v_docs  jsonb;
begin
  select * into p from ops.proposed_transactions where id = p_id for update;
  if not found then
    raise exception 'Proposal % not found', p_id;
  end if;
  if p.status = 'executed' then
    return p;                                  -- resume_url called twice: no double posting
  end if;
  if p.status <> 'approved' or not ops.approval_satisfied(p_id) then
    raise exception 'Proposal % is not approved (status %, tier %)', p_id, p.status, p.gate_tier;
  end if;

  v_pl := coalesce(p.final_payload, p.payload);
  v_by := 's4_gateway/' || p.proposed_by;

  begin
    v_docs := case p.action
      when 'service_order_bundle' then s4.post_service_order_bundle(v_pl, p.run_id, v_by)
      when 'create_reservation'   then s4.post_reservation(v_pl, p.run_id, v_by)
      when 'create_purchase_req'  then s4.post_purchase_req(v_pl, p.run_id, v_by)
    end;
    if v_docs is null then
      raise exception 'No S/4 API mapped for action %', p.action;
    end if;

    update ops.proposed_transactions
       set status = 'executed', s4_document = v_docs, executed_at = now(), error = null
     where id = p_id
    returning * into p;

    perform kg.sync_from_s4();                -- keep STOCKED_AT availability current
  exception when others then
    -- S/4 rejected the post (e.g. stock gone since the gate ran): nothing was written
    update ops.proposed_transactions
       set status = 'failed', error = sqlerrm
     where id = p_id
    returning * into p;
    insert into ops.audit_log (actor_type, actor_id, action, object_type, object_id, run_id, demo_session_id, detail)
    values ('system', 's4_gateway', 'execute_failed', 'proposed_transaction', p.id::text, p.run_id,
            p.demo_session_id, jsonb_build_object('error', sqlerrm));
  end;
  return p;
end $$;

-- Every write to the system of record is audited by the database itself
create or replace function ops.audit_s4_insert() returns trigger
language plpgsql security definer set search_path = ops, s4, public as $$
begin
  insert into ops.audit_log (actor_type, actor_id, action, object_type, object_id, run_id, detail)
  values ('system', new.created_by, 'create', TG_TABLE_NAME,
          to_jsonb(new) ->> TG_ARGV[0], new.run_id, to_jsonb(new));
  return new;
end $$;

create trigger trg_audit_mo  after insert on s4.maintenance_order
  for each row execute function ops.audit_s4_insert('maintenance_order');
create trigger trg_audit_res after insert on s4.reservation
  for each row execute function ops.audit_s4_insert('reservation');
create trigger trg_audit_pr  after insert on s4.purchase_requisition
  for each row execute function ops.audit_s4_insert('purchase_requisition');

-- =====================================================================
-- kg: knowledge graph
-- Built two ways: synced from S/4 master data (kg.sync_from_s4), plus
-- hand-authored engineering knowledge SAP does not hold (fault codes,
-- components, SOP coverage, nearest DC) loaded in the seed file.
-- =====================================================================
create table kg.nodes (
  id         text primary key,                -- eq:<serial>, model:<m>, fault:<code>, comp:<c>, mat:<p>, plant:<p>, bp:<id>, sop:<id>
  node_type  text not null check (node_type in
               ('equipment','model','component','fault_code','material','plant','dealer','customer','supplier','sop')),
  label      text not null,
  props      jsonb not null default '{}'
);

create table kg.edges (
  src    text not null references kg.nodes on delete cascade,
  rel    text not null check (rel in
           ('INSTANCE_OF','OWNED_BY','SERVICED_BY','HAS_COMPONENT','INDICATES','REPLACED_BY',
            'FITS','STOCKED_AT','NEAREST_DC','SUPPLIED_BY','COVERED_BY')),
  dst    text not null references kg.nodes on delete cascade,
  props  jsonb not null default '{}',
  primary key (src, rel, dst)
);
create index edges_dst_idx on kg.edges (dst);

-- Orchestrator tool: "what is connected to this truck / fault / part?"
create or replace function kg.neighborhood(start_id text, max_depth int default 2)
returns table (depth int, src text, rel text, dst text, src_label text, dst_label text, props jsonb)
language sql stable as $$
  with recursive walk as (
    select 1 as depth, e.src, e.rel, e.dst
      from kg.edges e
     where e.src = start_id or e.dst = start_id
    union
    select w.depth + 1, e.src, e.rel, e.dst
      from walk w
      join kg.edges e on e.src in (w.src, w.dst) or e.dst in (w.src, w.dst)
     where w.depth < max_depth
  )
  select min(w.depth)::int, w.src, w.rel, w.dst, s.label, d.label, e.props
    from walk w
    join kg.nodes s on s.id = w.src
    join kg.nodes d on d.id = w.dst
    join kg.edges e on e.src = w.src and e.rel = w.rel and e.dst = w.dst
   group by w.src, w.rel, w.dst, s.label, d.label, e.props
   order by 1;
$$;

-- Refresh the master-data part of the graph from S/4
create or replace function kg.sync_from_s4() returns void
language sql security definer set search_path = kg, s4, public as $$
  insert into kg.nodes (id, node_type, label, props)
  select 'plant:' || plant, 'plant', plant_name, jsonb_build_object('brand', brand) from s4.plant
  on conflict (id) do update set label = excluded.label, props = excluded.props;

  insert into kg.nodes (id, node_type, label, props)
  select 'bp:' || business_partner, partner_role, name, jsonb_build_object('brand', brand, 'region', region)
    from s4.business_partner
  on conflict (id) do update set label = excluded.label, props = excluded.props;

  insert into kg.nodes (id, node_type, label, props)
  select 'mat:' || product, 'material', description, jsonb_build_object('price', standard_price)
    from s4.material
  on conflict (id) do update set label = excluded.label, props = excluded.props;

  insert into kg.nodes (id, node_type, label)
  select distinct 'model:' || model, 'model', model from s4.equipment where model is not null
  union
  select distinct 'model:' || m, 'model', m from s4.material, unnest(compatible_models) as m
  on conflict (id) do nothing;

  insert into kg.nodes (id, node_type, label, props)
  select 'eq:' || equipment, 'equipment', coalesce(equipment_name, equipment),
         jsonb_build_object('brand', brand, 'telematics', telematics_source,
                            'site', site_location, 'hours', hour_meter)
    from s4.equipment
  on conflict (id) do update set label = excluded.label, props = excluded.props;

  insert into kg.edges (src, rel, dst)
  select 'eq:' || equipment, 'INSTANCE_OF', 'model:' || model from s4.equipment where model is not null
  union all
  select 'eq:' || equipment, 'SERVICED_BY', 'bp:' || servicing_dealer from s4.equipment where servicing_dealer is not null
  union all
  select 'eq:' || equipment, 'OWNED_BY', 'bp:' || customer from s4.equipment where customer is not null
  union all
  select 'mat:' || product, 'FITS', 'model:' || m from s4.material, unnest(compatible_models) as m
  on conflict do nothing;

  insert into kg.edges (src, rel, dst, props)
  select 'mat:' || product, 'STOCKED_AT', 'plant:' || plant,
         jsonb_build_object('available', sum(unrestricted_qty - reserved_qty))
    from s4.stock
   group by product, plant
  on conflict (src, rel, dst) do update set props = excluded.props;
$$;

-- =====================================================================
-- Demo control: snapshot after seeding, reset between runs
-- =====================================================================
create or replace function ops.snapshot_seed() returns void
language sql security definer set search_path = ops, s4, public as $$
  truncate s4.stock_seed;
  insert into s4.stock_seed select * from s4.stock;
$$;

create or replace function ops.reset_demo(p_label text default null) returns bigint
language plpgsql security definer set search_path = ops, s4, kg, public as $$
declare v_session bigint;
begin
  if not exists (select 1 from s4.stock_seed) then
    raise exception 'No stock snapshot: run select ops.snapshot_seed(); after seeding';
  end if;

  -- S/4 back to seed (document numbers keep counting so the audit log never sees a duplicate)
  truncate s4.reservation, s4.maintenance_order, s4.purchase_requisition;
  truncate s4.stock;
  insert into s4.stock select * from s4.stock_seed;

  -- run tables cleared; audit_log is untouched
  truncate ops.approvals, ops.proposed_transactions, ops.agent_runs, ops.requests,
           ops.events, ops.telemetry_raw;

  insert into ops.demo_session (label) values (coalesce(p_label, 'reset ' || now()::text))
  returning id into v_session;

  perform kg.sync_from_s4();

  insert into ops.audit_log (actor_type, actor_id, action, object_type, object_id, demo_session_id)
  values ('system', 'reset', 'demo_reset', 'demo_session', v_session::text, v_session);
  return v_session;
end $$;

-- =====================================================================
-- RAG store (n8n Supabase Vector Store shape: table + match function)
-- 1536 dims = OpenAI text-embedding-3-small. Change both if you pick another model.
-- =====================================================================
create table public.sop_documents (
  id         bigserial primary key,
  content    text,
  metadata   jsonb,                           -- {"process":"service","sop_id":"SOP-SVC-014","fault_codes":["E-221"],"title":"..."}
  embedding  extensions.vector(1536)
);
alter table public.sop_documents enable row level security;  -- n8n uses the service key, which bypasses RLS

create or replace function public.match_sop_documents(
  query_embedding extensions.vector(1536),
  match_count int default null,
  filter jsonb default '{}'
) returns table (id bigint, content text, metadata jsonb, similarity float)
language plpgsql as $$
begin
  return query
  select d.id, d.content, d.metadata, 1 - (d.embedding <=> query_embedding) as similarity
    from public.sop_documents d
   where d.metadata @> filter
   order by d.embedding <=> query_embedding
   limit match_count;
end $$;

-- =====================================================================
-- Grants: the agent can propose, only the gateway can execute
-- =====================================================================
grant usage on schema s4, ops, kg to agent_runtime, s4_gateway;
grant usage on schema ops, kg to authenticated;

-- Functions are executable by PUBLIC by default in Postgres: lock them all,
-- then grant back only what each role needs
revoke execute on all functions in schema s4, ops, kg from public;

-- defaults and triggers still need these
grant execute on function ops.current_demo_session() to public;

-- agent_runtime: read the SoR and graph, write logs and proposals
grant select on all tables in schema s4, kg to agent_runtime;
grant select, insert on ops.telemetry_raw, ops.events, ops.requests, ops.agent_runs,
                        ops.proposed_transactions, ops.audit_log to agent_runtime;
grant update (status) on ops.events to agent_runtime;
grant update (response) on ops.requests to agent_runtime;
grant select on ops.gate_rules, ops.profiles, ops.settings, ops.demo_session to agent_runtime;
grant usage on all sequences in schema ops to agent_runtime;
grant execute on function kg.neighborhood(text, int) to agent_runtime;

-- s4_gateway: evaluates the gate and executes. It has NO direct write on s4
-- or on gate-owned proposal columns: S/4 changes only through execute_proposal()
grant select on all tables in schema s4, kg to s4_gateway;
grant select on ops.proposed_transactions to s4_gateway;
grant update (resume_url) on ops.proposed_transactions to s4_gateway;
grant select on ops.approvals, ops.gate_rules, ops.events, ops.settings, ops.demo_session to s4_gateway;
grant update (status) on ops.events to s4_gateway;
grant insert on ops.audit_log to s4_gateway;
grant usage on all sequences in schema ops to s4_gateway;
grant execute on function
  ops.evaluate_gate(uuid), ops.approval_satisfied(uuid), ops.execute_proposal(uuid),
  ops.reset_demo(text), ops.snapshot_seed(), kg.sync_from_s4(), kg.neighborhood(text, int)
  to s4_gateway;

-- Web app (signed-in users): read the governance layer, submit requests and approvals
grant select on all tables in schema ops, kg to authenticated;
grant insert on ops.requests, ops.approvals to authenticated;
grant usage on sequence ops.approvals_id_seq to authenticated;
grant execute on function kg.neighborhood(text, int) to authenticated;

-- =====================================================================
-- Row level security
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array['profiles','telemetry_raw','events','requests','agent_runs','gate_rules',
                           'proposed_transactions','approvals','audit_log','demo_session','settings'] loop
    execute format('alter table ops.%I enable row level security', t);
    execute format('create policy "signed-in read" on ops.%I for select to authenticated using (true)', t);
    execute format('create policy "n8n roles" on ops.%I for all to agent_runtime, s4_gateway using (true) with check (true)', t);
  end loop;
  foreach t in array array['nodes','edges'] loop
    execute format('alter table kg.%I enable row level security', t);
    execute format('create policy "signed-in read" on kg.%I for select to authenticated using (true)', t);
    execute format('create policy "n8n roles" on kg.%I for all to agent_runtime, s4_gateway using (true) with check (true)', t);
  end loop;
end $$;

create policy "approve as yourself" on ops.approvals
  for insert to authenticated with check (approver = auth.uid());
create policy "request as yourself" on ops.requests
  for insert to authenticated with check (user_id = auth.uid());

-- =====================================================================
-- Realtime: the control tower subscribes to these
-- =====================================================================
alter publication supabase_realtime add table
  ops.events, ops.proposed_transactions, ops.agent_runs, ops.audit_log;
