-- =====================================================================
-- TMHNA Headless ERP Prototype | migration 001: schema v0.2 -> v0.3
-- Fleet order flow (SPEC.md v3). Run once, after tmhna_schema_v0.2.sql
-- and before the v0.3 seed. Atomic: all or nothing.
--
-- Core rule: the AI never calculates a delivery date.
--   s4.promise_options()   computes what stock and capacity allow (deterministic)
--   the agent              picks one option and explains the trade-off
--   ops.compute_checks()   re-checks every line's date and capacity at the gate
--   s4.post_sales_order()  refuses to overbook, whatever the agent thought
--
-- Every v0.2 rule still holds: agents only propose, the gate computes its
-- own inputs, ops.execute_proposal() is the only path to S/4, audit_log is
-- append-only.
--
-- Adds
--   s4   truck_model, plant_model, production_capacity, fg_stock, transit_lane,
--        sales_order, sales_order_item (+ _seed snapshots for reset)
--   s4   line_ship_date(), promise_options(), post_sales_order()
--   ops  demo_as_of(), sales_lines(); create_sales_order gate rule and checks;
--        two-person-rule message in check_approval(); sales_manager and
--        sales_rep personas; profiles.business_partner (dealer the user acts for)
--   kg   region nodes, BUILT_AT (model -> plant) and SERVES (plant -> region) edges
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- s4: finished goods, capacity and sales orders
-- ---------------------------------------------------------------------
create table s4.truck_model (                   -- A_Product, finished goods
  model           text primary key,             -- matches s4.equipment.model, e.g. 7500-R45TT
  description     text not null,
  brand           text not null check (brand in ('Toyota','Raymond')),
  capacity_class  text,
  list_price      numeric(12,2) not null check (list_price > 0)
);

create table s4.plant_model (                   -- which plants build which model
  plant  text not null references s4.plant,
  model  text not null references s4.truck_model,
  primary key (plant, model)
);

create table s4.production_capacity (           -- weekly build slots per plant and model
  plant            text not null,
  model            text not null,
  week_start       date not null,               -- the truck is built that week and ships 7 days later
  capacity_units   int  not null check (capacity_units >= 0),
  committed_units  int  not null default 0 check (committed_units >= 0),
  primary key (plant, model, week_start),
  foreign key (plant, model) references s4.plant_model,
  check (committed_units <= capacity_units)
);

create table s4.fg_stock (                      -- finished trucks ready to ship
  plant          text not null references s4.plant,
  model          text not null references s4.truck_model,
  qty_available  int  not null default 0 check (qty_available >= 0),
  qty_committed  int  not null default 0 check (qty_committed >= 0),
  primary key (plant, model),
  check (qty_committed <= qty_available)
);

create table s4.transit_lane (
  plant         text not null references s4.plant,
  region        text not null,                  -- ship-to region, e.g. OH
  transit_days  int  not null check (transit_days >= 0),
  primary key (plant, region)
);

-- Snapshots restored by ops.reset_demo()
create table s4.production_capacity_seed (like s4.production_capacity including all);
create table s4.fg_stock_seed            (like s4.fg_stock including all);

create sequence s4.sales_order_seq start 2000001;

create table s4.sales_order (                   -- API_SALES_ORDER_SRV
  sales_order              text primary key default nextval('s4.sales_order_seq')::text,
  sold_to                  text not null references s4.business_partner,
  ship_to_region           text not null,
  requested_delivery_date  date,
  status                   text not null default 'OPEN',
  run_id                   uuid,
  created_by               text not null,
  created_at               timestamptz not null default now()
);

create table s4.sales_order_item (
  sales_order              text not null references s4.sales_order,
  item                     int  not null,       -- 10, 20, 30 ... (SAP style)
  model                    text not null references s4.truck_model,
  quantity                 int  not null check (quantity > 0),
  plant                    text not null references s4.plant,
  source                   text not null check (source in ('stock','production')),
  production_week          date,                -- null for stock
  confirmed_delivery_date  date not null,
  primary key (sales_order, item),
  check ((source = 'stock') = (production_week is null))
);

create trigger trg_audit_so after insert on s4.sales_order
  for each row execute function ops.audit_s4_insert('sales_order');

-- ---------------------------------------------------------------------
-- Demo as-of date: every rehearsal promises the same dates.
-- ops.settings.value is numeric, so the date is stored as YYYYMMDD (e.g. 20261217).
-- Unset -> current_date.
-- ---------------------------------------------------------------------
create or replace function ops.demo_as_of() returns date
language sql stable security definer set search_path = ops, public as $$
  select coalesce((select to_date(value::bigint::text, 'YYYYMMDD')
                     from ops.settings where key = 'demo_as_of'),
                  current_date);
$$;

-- The one date rule, shared by the promise function and the gate:
--   stock ships at as_of + transit; production ships at week_start + 7 + transit.
-- Null when the plant has no lane to the region (it cannot serve it).
create or replace function s4.line_ship_date(p_plant text, p_region text, p_source text,
                                             p_week date, p_as_of date) returns date
language sql stable security definer set search_path = s4, public as $$
  select case p_source
           when 'stock'      then p_as_of + t.transit_days
           when 'production' then p_week + 7 + t.transit_days
         end
    from s4.transit_lane t
   where t.plant = p_plant and t.region = p_region;
$$;

-- ---------------------------------------------------------------------
-- Deterministic promise function (read only). Up to 3 options, sorted by date:
--   single_plant  one per plant that can fill the quantity: stock first,
--                 then that plant's earliest free weeks
--   split         fill from the earliest-delivering stock or capacity across all plants
-- Each line is already in the create_sales_order payload shape, so the agent
-- copies it rather than computing anything.
-- ---------------------------------------------------------------------
create or replace function s4.promise_options(p_model text, p_qty int, p_region text,
                                              p_need_by date default null, p_as_of date default null)
returns table (option_no int, option_type text, lines jsonb, total_qty int,
               confirmed_date date, meets_need_by boolean)
language plpgsql stable security definer set search_path = s4, ops, public as $$
declare
  v_as_of date := coalesce(p_as_of, ops.demo_as_of());
begin
  if p_qty is null or p_qty <= 0 then
    raise exception 'Quantity must be a positive whole number';
  end if;

  return query
  with supply as (            -- every free unit that can reach the region, with its delivery date
    select s.plant, 'stock'::text as source, null::date as production_week,
           s.qty_available - s.qty_committed as free_qty,
           s4.line_ship_date(s.plant, p_region, 'stock', null, v_as_of) as line_date
      from s4.fg_stock s
     where s.model = p_model and s.qty_available > s.qty_committed
    union all
    select c.plant, 'production', c.week_start,
           c.capacity_units - c.committed_units,
           s4.line_ship_date(c.plant, p_region, 'production', c.week_start, v_as_of)
      from s4.production_capacity c
     where c.model = p_model and c.week_start >= v_as_of and c.capacity_units > c.committed_units
  ),
  usable as (
    select * from supply where line_date is not null
  ),
  grp as (                    -- '*' = split across all plants
    select distinct u.plant as g, 'single_plant'::text as otype from usable u
    union all
    select '*', 'split'
  ),
  filled as (                 -- take from the earliest slots until the quantity is met
    select grp.g, grp.otype, u.plant, u.source, u.production_week, u.line_date,
           least(u.free_qty,
                 p_qty - coalesce(sum(u.free_qty) over (
                           partition by grp.g
                           order by u.line_date, u.source desc, u.plant, u.production_week
                           rows between unbounded preceding and 1 preceding), 0)) as take
      from grp
      join usable u on grp.g = '*' or u.plant = grp.g
  ),
  opts as (
    select f.g, f.otype,
           jsonb_agg(jsonb_build_object(
                       'model', p_model, 'quantity', f.take, 'plant', f.plant,
                       'source', f.source, 'production_week', f.production_week,
                       'confirmed_delivery_date', f.line_date)
                     order by f.line_date, f.source desc, f.plant, f.production_week) as olines,
           sum(f.take)::int as qty,
           max(f.line_date) as cdate
      from filled f
     where f.take > 0
     group by f.g, f.otype
    having sum(f.take) = p_qty
  ),
  distinct_opts as (          -- a split that uses one plant only is the same as that plant's option
    select distinct on (o.olines) o.*
      from opts o
     order by o.olines, o.otype   -- 'single_plant' sorts before 'split'
  )
  select (row_number() over (order by d.cdate, d.otype, d.g))::int,
         d.otype, d.olines, d.qty, d.cdate,
         case when p_need_by is null then null else d.cdate <= p_need_by end
    from distinct_opts d
   order by d.cdate, d.otype, d.g
   limit 3;
end $$;

-- ---------------------------------------------------------------------
-- Mock S/4 API: sales order. Books capacity and stock in the same
-- transaction and refuses any line that would overbook.
-- payload: {sold_to, ship_to_region, requested_delivery_date,
--           lines:[{model, quantity, plant, source, production_week?, confirmed_delivery_date}]}
-- ---------------------------------------------------------------------
create or replace function s4.post_sales_order(p jsonb, p_run_id uuid, p_created_by text)
returns jsonb language plpgsql security definer set search_path = s4, public as $$
declare
  v_so    text;
  v_item  int := 0;
  v_free  int;
  l       record;
begin
  if jsonb_array_length(coalesce(p->'lines', '[]')) = 0 then
    raise exception 'Sales order has no lines';
  end if;

  insert into s4.sales_order (sold_to, ship_to_region, requested_delivery_date, run_id, created_by)
  values (p->>'sold_to', p->>'ship_to_region', (p->>'requested_delivery_date')::date,
          p_run_id, p_created_by)
  returning sales_order into v_so;

  for l in
    select * from jsonb_to_recordset(p->'lines')
      as x(model text, quantity int, plant text, source text,
           production_week date, confirmed_delivery_date date)
  loop
    v_item := v_item + 10;
    if l.source = 'stock' then
      select qty_available - qty_committed into v_free
        from s4.fg_stock where plant = l.plant and model = l.model for update;
      if coalesce(v_free, 0) < l.quantity then
        raise exception 'Insufficient finished stock for % at %: available %, requested %',
          l.model, l.plant, coalesce(v_free, 0), l.quantity;
      end if;
      update s4.fg_stock set qty_committed = qty_committed + l.quantity
       where plant = l.plant and model = l.model;
    elsif l.source = 'production' then
      select capacity_units - committed_units into v_free
        from s4.production_capacity
       where plant = l.plant and model = l.model and week_start = l.production_week for update;
      if coalesce(v_free, 0) < l.quantity then
        raise exception 'Insufficient capacity for % at % week %: available %, requested %',
          l.model, l.plant, l.production_week, coalesce(v_free, 0), l.quantity;
      end if;
      update s4.production_capacity set committed_units = committed_units + l.quantity
       where plant = l.plant and model = l.model and week_start = l.production_week;
    else
      raise exception 'Unknown source % on line %', l.source, v_item;
    end if;

    insert into s4.sales_order_item (sales_order, item, model, quantity, plant, source,
                                     production_week, confirmed_delivery_date)
    values (v_so, v_item, l.model, l.quantity, l.plant, l.source,
            l.production_week, l.confirmed_delivery_date);
  end loop;

  return jsonb_build_object(
    'sales_order', v_so,
    'items', v_item / 10,
    'confirmed_delivery_date', (select max(confirmed_delivery_date)
                                  from s4.sales_order_item where sales_order = v_so));
end $$;

-- ---------------------------------------------------------------------
-- ops: personas, profiles.business_partner, gate rule
-- ---------------------------------------------------------------------
alter table ops.profiles drop constraint profiles_persona_check;
alter table ops.profiles add constraint profiles_persona_check check (persona in
  ('dealer','parts_counter','service_manager','ops_director',
   'planner','buyer','finance_analyst','sales_manager','sales_rep'));

-- The dealer (or other partner) the user acts for. n8n reads it to fill
-- sold_to, so the model never picks the customer account.
alter table ops.profiles add column business_partner text references s4.business_partner;

insert into ops.gate_rules values
  ('create_sales_order', 50000.00, 250000.00, true);  -- seed values; tune after the site visit

-- Sales order lines, typed
create or replace function ops.sales_lines(p jsonb)
returns table (model text, quantity int, plant text, source text,
               production_week date, confirmed_delivery_date date)
language sql immutable as $$
  select x.model, x.quantity, x.plant, x.source, x.production_week, x.confirmed_delivery_date
    from jsonb_to_recordset(coalesce(p->'lines', '[]')) as x(model text, quantity int, plant text,
           source text, production_week date, confirmed_delivery_date date);
$$;

-- Dollar value: v0.2 rules, plus quantity x list price for sales orders
create or replace function ops.payload_value(p_action text, p jsonb) returns numeric
language sql stable security definer set search_path = ops, s4, public as $$
  select case when p_action = 'create_sales_order' then
           coalesce((select sum(l.quantity * t.list_price)
                       from ops.sales_lines(p) l
                       join s4.truck_model t on t.model = l.model), 0)
         else
           coalesce((select sum(l.quantity * m.standard_price)
                       from ops.payload_lines(p_action, p) l
                       join s4.material m on m.product = l.product), 0)
         + case when p_action = 'service_order_bundle'
                then coalesce((p->>'labor_hours')::numeric, 0)
                     * (select value from ops.settings where key = 'labor_rate_usd')
                else 0 end
         end;
$$;

-- v0.2 checks unchanged, plus the create_sales_order block (marked v0.3)
create or replace function ops.compute_checks(p ops.proposed_transactions) returns jsonb
language plpgsql stable security definer set search_path = ops, s4, kg, public as $$
declare
  pl      jsonb := coalesce(p.final_payload, p.payload);
  checks  jsonb := '[]';
  v_model text;
  v_as_of date;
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

  -- 7. (v0.3) sales orders: the date and capacity are re-derived from S/4, never trusted
  if p.action = 'create_sales_order' then
    v_as_of := ops.demo_as_of();

    checks := checks || jsonb_build_object('check', 'has_lines',
                'pass', exists (select 1 from ops.sales_lines(pl))
                        and not exists (select 1 from ops.sales_lines(pl) l
                                         where coalesce(l.quantity, 0) <= 0),
                'detail', (select count(*) from ops.sales_lines(pl)) || ' line(s), all quantities positive');

    select string_agg(distinct coalesce(l.model, '(none)'), ', ') into bad
      from ops.sales_lines(pl) l
     where not exists (select 1 from s4.truck_model t where t.model = l.model);
    checks := checks || jsonb_build_object('check', 'model_known', 'pass', bad is null,
                          'detail', coalesce('unknown model: ' || bad, 'all models known'));

    select string_agg(distinct l.model || '@' || l.plant, ', ') into bad
      from ops.sales_lines(pl) l
     where l.source = 'production'
       and not exists (select 1 from s4.plant_model pm
                        where pm.plant = l.plant and pm.model = l.model);
    checks := checks || jsonb_build_object('check', 'plant_builds_model', 'pass', bad is null,
                          'detail', coalesce('not built at: ' || bad, 'every production plant builds its model'));

    -- requested per slot (lines for the same slot are summed) vs. what is free now
    select string_agg(format('%s %s@%s%s (free %s)', n.need, n.model, n.plant,
                             coalesce(' wk ' || n.production_week, ' stock'), n.free), ', ') into bad
      from (select a.model, a.plant, a.source, a.production_week, a.need,
                   case a.source
                     when 'stock'      then coalesce(s.qty_available - s.qty_committed, 0)
                     when 'production' then coalesce(c.capacity_units - c.committed_units, 0)
                     else 0 end as free
              from (select l.model, l.plant, l.source, l.production_week, sum(l.quantity) as need
                      from ops.sales_lines(pl) l
                     group by 1, 2, 3, 4) a
              left join s4.fg_stock s
                     on a.source = 'stock' and s.plant = a.plant and s.model = a.model
              left join s4.production_capacity c
                     on a.source = 'production' and c.plant = a.plant and c.model = a.model
                    and c.week_start = a.production_week) n
     where n.need > n.free;
    checks := checks || jsonb_build_object('check', 'capacity_available', 'pass', bad is null,
                          'detail', coalesce('short: ' || bad, 'every line fits free stock or capacity'));

    -- no line may promise earlier than the date rule allows
    select string_agg(format('%s@%s%s promised %s, earliest %s', l.model, l.plant,
                             coalesce(' wk ' || l.production_week, ' stock'),
                             coalesce(l.confirmed_delivery_date::text, 'none'),
                             coalesce(e.earliest::text, 'no lane to ' || coalesce(pl->>'ship_to_region', '?'))),
                      '; ') into bad
      from ops.sales_lines(pl) l
      cross join lateral (select s4.line_ship_date(l.plant, pl->>'ship_to_region', l.source,
                                                   l.production_week, v_as_of) as earliest) e
     where e.earliest is null
        or l.confirmed_delivery_date is null
        or l.confirmed_delivery_date < e.earliest;
    checks := checks || jsonb_build_object('check', 'date_supported', 'pass', bad is null,
                          'detail', coalesce(bad, 'every date supported by stock or capacity (as of ' || v_as_of || ')'));

    checks := checks || jsonb_build_object('check', 'sold_to_is_dealer',
                'pass', exists (select 1 from s4.business_partner b
                                 where b.business_partner = pl->>'sold_to' and b.partner_role = 'dealer'),
                'detail', coalesce(pl->>'sold_to', 'no sold_to'));
  end if;

  return checks;
end $$;

-- v0.2 approval checks, plus an explicit two-person-rule message (marked v0.3)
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

  -- (v0.3) two-person rule: say so plainly instead of surfacing the unique-constraint
  -- error. Placed last so the v0.2 checks above keep their exact behavior.
  if exists (select 1 from ops.approvals a
              where a.proposal_id = new.proposal_id and a.approver = new.approver) then
    raise exception 'Two-person rule: you have already approved this proposal; a second, different approver is required';
  end if;
  return new;
end $$;

-- v0.2 execution path, plus create_sales_order -> s4.post_sales_order (marked v0.3)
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
      when 'create_sales_order'   then s4.post_sales_order(v_pl, p.run_id, v_by)   -- v0.3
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
    -- S/4 rejected the post (e.g. stock or capacity gone since the gate ran): nothing was written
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

-- ---------------------------------------------------------------------
-- kg: regions, BUILT_AT, SERVES
-- ---------------------------------------------------------------------
alter table kg.nodes drop constraint nodes_node_type_check;
alter table kg.nodes add constraint nodes_node_type_check check (node_type in
  ('equipment','model','component','fault_code','material','plant','dealer','customer','supplier','sop',
   'region'));

alter table kg.edges drop constraint edges_rel_check;
alter table kg.edges add constraint edges_rel_check check (rel in
  ('INSTANCE_OF','OWNED_BY','SERVICED_BY','HAS_COMPONENT','INDICATES','REPLACED_BY',
   'FITS','STOCKED_AT','NEAREST_DC','SUPPLIED_BY','COVERED_BY',
   'BUILT_AT','SERVES'));

-- v0.2 sync, plus truck models, regions, BUILT_AT and SERVES (marked v0.3)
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

  -- v0.3: finished-goods models carry their description and list price
  insert into kg.nodes (id, node_type, label, props)
  select 'model:' || model, 'model', description,
         jsonb_build_object('brand', brand, 'capacity_class', capacity_class, 'list_price', list_price)
    from s4.truck_model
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

  -- v0.3: ship-to regions
  insert into kg.nodes (id, node_type, label)
  select distinct 'region:' || region, 'region', region from s4.transit_lane
  on conflict (id) do nothing;

  insert into kg.edges (src, rel, dst)
  select 'eq:' || equipment, 'INSTANCE_OF', 'model:' || model from s4.equipment where model is not null
  union all
  select 'eq:' || equipment, 'SERVICED_BY', 'bp:' || servicing_dealer from s4.equipment where servicing_dealer is not null
  union all
  select 'eq:' || equipment, 'OWNED_BY', 'bp:' || customer from s4.equipment where customer is not null
  union all
  select 'mat:' || product, 'FITS', 'model:' || m from s4.material, unnest(compatible_models) as m
  union all
  select 'model:' || model, 'BUILT_AT', 'plant:' || plant from s4.plant_model          -- v0.3
  on conflict do nothing;

  insert into kg.edges (src, rel, dst, props)
  select 'mat:' || product, 'STOCKED_AT', 'plant:' || plant,
         jsonb_build_object('available', sum(unrestricted_qty - reserved_qty))
    from s4.stock
   group by product, plant
  on conflict (src, rel, dst) do update set props = excluded.props;

  insert into kg.edges (src, rel, dst, props)                                         -- v0.3
  select 'plant:' || plant, 'SERVES', 'region:' || region,
         jsonb_build_object('transit_days', transit_days)
    from s4.transit_lane
  on conflict (src, rel, dst) do update set props = excluded.props;
$$;

-- ---------------------------------------------------------------------
-- Demo control: snapshot and restore capacity and finished stock too
-- ---------------------------------------------------------------------
create or replace function ops.snapshot_seed() returns void
language sql security definer set search_path = ops, s4, public as $$
  truncate s4.stock_seed;
  insert into s4.stock_seed select * from s4.stock;
  truncate s4.production_capacity_seed;                                                -- v0.3
  insert into s4.production_capacity_seed select * from s4.production_capacity;
  truncate s4.fg_stock_seed;
  insert into s4.fg_stock_seed select * from s4.fg_stock;
$$;

create or replace function ops.reset_demo(p_label text default null) returns bigint
language plpgsql security definer set search_path = ops, s4, kg, public as $$
declare v_session bigint;
begin
  if not exists (select 1 from s4.stock_seed) then
    raise exception 'No stock snapshot: run select ops.snapshot_seed(); after seeding';
  end if;

  -- S/4 back to seed (document numbers keep counting so the audit log never sees a duplicate)
  truncate s4.sales_order_item, s4.sales_order;                                        -- v0.3
  truncate s4.reservation, s4.maintenance_order, s4.purchase_requisition;
  truncate s4.stock;
  insert into s4.stock select * from s4.stock_seed;
  truncate s4.production_capacity;                                                     -- v0.3
  insert into s4.production_capacity select * from s4.production_capacity_seed;
  truncate s4.fg_stock;
  insert into s4.fg_stock select * from s4.fg_stock_seed;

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

-- ---------------------------------------------------------------------
-- Grants. New functions are executable by PUBLIC by default: lock them,
-- then grant back only what each role needs (same pattern as v0.2).
-- ---------------------------------------------------------------------
revoke execute on function
  s4.line_ship_date(text, text, text, date, date),
  s4.promise_options(text, int, text, date, date),
  s4.post_sales_order(jsonb, uuid, text),
  ops.demo_as_of(),
  ops.sales_lines(jsonb)
  from public;

grant select on s4.truck_model, s4.plant_model, s4.production_capacity, s4.fg_stock,
                s4.transit_lane, s4.sales_order, s4.sales_order_item,
                s4.production_capacity_seed, s4.fg_stock_seed
  to agent_runtime, s4_gateway;

-- the Supply Planning worker calls the promise function; nobody gets post_sales_order
grant execute on function s4.promise_options(text, int, text, date, date) to agent_runtime;
grant execute on function ops.demo_as_of() to agent_runtime, s4_gateway, authenticated;

commit;
