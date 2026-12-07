\set ON_ERROR_STOP 0
\pset pager off
-- Runs on: supabase_stubs.sql + tmhna_schema_v0.2.sql + migrations/001_v0.3_fleet_order.sql
--          + seed/tmhna_seed_v0.3.sql (the real demo seed; see run_tests.sh)
-- Seeded users: ...001 dealer, ...002 svc_manager ($10k), ...003 ops_director ($2M),
--               ...004 sales_manager ($750k), ...005 sales_rep ($25k)
-- Expected: exactly 7 ERROR lines, all intentional (see test_v0.3_expected_output.txt).

-- test helpers (superuser-owned, outside the app schemas)
create schema test;
grant usage on schema test to public;
create function test.options(p_qty int default 20, p_region text default 'OH',
                             p_need_by date default '2027-03-01')
returns table (opt int, type text, confirmed date, meets boolean, lines text)
language sql as $$
  select o.option_no, o.option_type, o.confirmed_date, o.meets_need_by,
         (select string_agg(format('%s %s %s%s -> %s', l->>'quantity', l->>'plant', l->>'source',
                                   coalesce(' wk ' || (l->>'production_week'), ''),
                                   l->>'confirmed_delivery_date'), '; ' order by ord)
            from jsonb_array_elements(o.lines) with ordinality as x(l, ord))
    from s4.promise_options('7500-R45TT', p_qty, p_region, p_need_by) o
   order by 1;
$$;
create function test.failed(p_id uuid) returns text[] language sql as $$
  select array(select c->>'check' from ops.proposed_transactions p, jsonb_array_elements(p.checks) c
                where p.id = p_id and not (c->>'pass')::boolean order by 1);
$$;
create function test.order_payload(p_lines jsonb, p_sold_to text default 'D2001') returns jsonb
language sql as $$
  select jsonb_build_object('sold_to', p_sold_to, 'ship_to_region', 'OH',
                            'requested_delivery_date', '2027-03-01', 'lines', p_lines);
$$;
grant execute on all functions in schema test to public;

\echo '=== F0 seed loaded'
select ops.demo_as_of() as as_of;
select * from ops.gate_rules where action = 'create_sales_order';
select persona, can_approve, approval_limit, business_partner from ops.profiles order by approval_limit, persona;
select rel, count(*) from kg.edges where rel in ('BUILT_AT','SERVES') group by 1 order by 1;

\echo '=== F1 promise options as the Supply Planning worker (expect split 02-18 meets; MUS1 03-04, GRN1 03-10 miss)'
set role agent_runtime;
select * from test.options();
\echo '--- default as-of equals explicit demo_as_of (same dates every rehearsal)'
select (select array_agg(o order by o.option_no) from s4.promise_options('7500-R45TT', 20, 'OH', '2027-03-01') o)
     = (select array_agg(o order by o.option_no) from s4.promise_options('7500-R45TT', 20, 'OH', '2027-03-01', '2026-12-17') o)
       as deterministic;
\echo '--- no lane to the region: no options'
select count(*) as options_tx from test.options(20, 'TX');
\echo '--- zero quantity (expect error)'
select * from test.options(0);
\echo '--- agent calls the S/4 sales order API directly (expect permission error)'
select s4.post_sales_order('{}', null, 'agent');
reset role;

\echo '=== F2 agent proposes option 1 (copied from the function) with forged gate fields; B is an identical second order'
set role agent_runtime;
insert into ops.proposed_transactions (id, run_id, origin, action, payload, worker_statuses, evidence,
                                       proposed_by, requested_by, gate_tier, status, est_value)
select 'bbbbbbbb-0000-0000-0000-000000000001', gen_random_uuid(), 'human', 'create_sales_order',
       test.order_payload(o.lines), '{"supply_planning":"ok"}',
       jsonb_build_array(jsonb_build_object('source','capacity','ref','promise_options option 1',
                                            'excerpt', o.confirmed_date::text)),
       'chat_orchestrator', '00000000-0000-4000-8000-000000000001', 'auto', 'approved', 1
  from s4.promise_options('7500-R45TT', 20, 'OH', '2027-03-01') o where o.option_no = 1;
insert into ops.proposed_transactions (id, run_id, origin, action, payload, worker_statuses, proposed_by, requested_by)
select 'bbbbbbbb-0000-0000-0000-000000000002', gen_random_uuid(), 'human', 'create_sales_order',
       payload, worker_statuses, proposed_by, requested_by
  from ops.proposed_transactions where id = 'bbbbbbbb-0000-0000-0000-000000000001';
select id, status, gate_tier, est_value from ops.proposed_transactions order by id;
reset role;
set role s4_gateway;
select gate_tier, est_value, status, gate_reasons from ops.evaluate_gate('bbbbbbbb-0000-0000-0000-000000000001');
select gate_tier, est_value, status from ops.evaluate_gate('bbbbbbbb-0000-0000-0000-000000000002');
reset role;
select test.failed('bbbbbbbb-0000-0000-0000-000000000001') as failed_checks_a;

\echo '=== F3 decisions on A as authenticated'
set role authenticated;
set request.jwt.uid = '00000000-0000-4000-8000-000000000001';
\echo '--- dealer approves (expect not an approver)'
insert into ops.approvals (proposal_id, decision) values ('bbbbbbbb-0000-0000-0000-000000000001','approve');
set request.jwt.uid = '00000000-0000-4000-8000-000000000002';
\echo '--- svc_manager approves (expect exceeds limit 10000)'
insert into ops.approvals (proposal_id, decision) values ('bbbbbbbb-0000-0000-0000-000000000001','approve');
set request.jwt.uid = '00000000-0000-4000-8000-000000000004';
\echo '--- sales_manager approves (ok, 1 of 2)'
insert into ops.approvals (proposal_id, decision, comment) values ('bbbbbbbb-0000-0000-0000-000000000001','approve','dates check out');
select status, (select count(*) from ops.approvals where proposal_id = p.id) as approvals
  from ops.proposed_transactions p where id = 'bbbbbbbb-0000-0000-0000-000000000001';
\echo '--- sales_manager approves again (expect two-person rule)'
insert into ops.approvals (proposal_id, decision) values ('bbbbbbbb-0000-0000-0000-000000000001','approve');
reset role; reset request.jwt.uid;
\echo '--- gateway executes after one approval (expect not approved)'
set role s4_gateway; select status from ops.execute_proposal('bbbbbbbb-0000-0000-0000-000000000001'); reset role;
set role authenticated; set request.jwt.uid = '00000000-0000-4000-8000-000000000003';
\echo '--- ops_director approves (ok, 2 of 2)'
insert into ops.approvals (proposal_id, decision) values ('bbbbbbbb-0000-0000-0000-000000000001','approve');
select status from ops.proposed_transactions where id = 'bbbbbbbb-0000-0000-0000-000000000001';
reset role; reset request.jwt.uid;
set role s4_gateway;
select status, s4_document from ops.execute_proposal('bbbbbbbb-0000-0000-0000-000000000001');
reset role;

\echo '=== F4 capacity and stock booked in the same transaction; asking again gives a later date'
select plant, qty_available, qty_committed from s4.fg_stock;
select plant, week_start, capacity_units, committed_units from s4.production_capacity
 where week_start in ('2027-02-01','2027-02-08') order by 1, 2;
select item, quantity, plant, source, production_week, confirmed_delivery_date from s4.sales_order_item order by item;
select count(*) as so_audit_rows from ops.audit_log where action = 'create' and object_type = 'sales_order';
set role agent_runtime;
select * from test.options();
reset role;

\echo '=== F5 B passed the gate earlier, but its stock and capacity are gone: S/4 refuses at execute'
set role authenticated;
set request.jwt.uid = '00000000-0000-4000-8000-000000000004';
insert into ops.approvals (proposal_id, decision) values ('bbbbbbbb-0000-0000-0000-000000000002','approve');
set request.jwt.uid = '00000000-0000-4000-8000-000000000003';
insert into ops.approvals (proposal_id, decision) values ('bbbbbbbb-0000-0000-0000-000000000002','approve');
reset role; reset request.jwt.uid;
set role s4_gateway;
select status, error from ops.execute_proposal('bbbbbbbb-0000-0000-0000-000000000002');
reset role;
select count(*) as sales_orders from s4.sales_order;
select qty_committed from s4.fg_stock where plant = 'GRN1';

\echo '=== F6 each new check failing on purpose (failed checks per proposal)'
set role agent_runtime;
insert into ops.proposed_transactions (id, run_id, origin, action, payload, worker_statuses, proposed_by, requested_by)
values
 -- C1 empty order
 ('cccccccc-0000-0000-0000-000000000001', gen_random_uuid(), 'human', 'create_sales_order',
  test.order_payload('[]'), '{"supply_planning":"ok"}', 'chat_orchestrator', '00000000-0000-4000-8000-000000000001'),
 -- C2 unknown model
 ('cccccccc-0000-0000-0000-000000000002', gen_random_uuid(), 'human', 'create_sales_order',
  test.order_payload('[{"model":"X-999","quantity":1,"plant":"MUS1","source":"production","production_week":"2027-03-08","confirmed_delivery_date":"2027-03-18"}]'),
  '{"supply_planning":"ok"}', 'chat_orchestrator', '00000000-0000-4000-8000-000000000001'),
 -- C3 plant that does not build the 7500
 ('cccccccc-0000-0000-0000-000000000003', gen_random_uuid(), 'human', 'create_sales_order',
  test.order_payload('[{"model":"7500-R45TT","quantity":1,"plant":"COL1","source":"production","production_week":"2027-03-08","confirmed_delivery_date":"2027-03-18"}]'),
  '{"supply_planning":"ok"}', 'chat_orchestrator', '00000000-0000-4000-8000-000000000001'),
 -- C4 more than the free capacity (MUS1 wk 3/8 has 10 free)
 ('cccccccc-0000-0000-0000-000000000004', gen_random_uuid(), 'human', 'create_sales_order',
  test.order_payload('[{"model":"7500-R45TT","quantity":11,"plant":"MUS1","source":"production","production_week":"2027-03-08","confirmed_delivery_date":"2027-03-18"}]'),
  '{"supply_planning":"ok"}', 'chat_orchestrator', '00000000-0000-4000-8000-000000000001'),
 -- C5 date earlier than capacity allows (MUS1 wk 3/1 -> earliest 3/11, promised 3/5)
 ('cccccccc-0000-0000-0000-000000000005', gen_random_uuid(), 'human', 'create_sales_order',
  test.order_payload('[{"model":"7500-R45TT","quantity":8,"plant":"MUS1","source":"production","production_week":"2027-03-01","confirmed_delivery_date":"2027-03-05"}]'),
  '{"supply_planning":"ok"}', 'chat_orchestrator', '00000000-0000-4000-8000-000000000001'),
 -- C6 sold_to is a customer, not a dealer
 ('cccccccc-0000-0000-0000-000000000006', gen_random_uuid(), 'human', 'create_sales_order',
  test.order_payload('[{"model":"7500-R45TT","quantity":1,"plant":"MUS1","source":"production","production_week":"2027-03-08","confirmed_delivery_date":"2027-03-18"}]', 'C1001'),
  '{"supply_planning":"ok"}', 'chat_orchestrator', '00000000-0000-4000-8000-000000000001'),
 -- C7 worker said unknown
 ('cccccccc-0000-0000-0000-000000000007', gen_random_uuid(), 'human', 'create_sales_order',
  test.order_payload('[{"model":"7500-R45TT","quantity":1,"plant":"MUS1","source":"production","production_week":"2027-03-08","confirmed_delivery_date":"2027-03-18"}]'),
  '{"supply_planning":"unknown"}', 'chat_orchestrator', '00000000-0000-4000-8000-000000000001'),
 -- C8 clean single truck, $32,000 (under the $50,000 auto limit)
 ('cccccccc-0000-0000-0000-000000000008', gen_random_uuid(), 'human', 'create_sales_order',
  test.order_payload('[{"model":"7500-R45TT","quantity":1,"plant":"MUS1","source":"production","production_week":"2027-03-08","confirmed_delivery_date":"2027-03-18"}]'),
  '{"supply_planning":"ok"}', 'chat_orchestrator', '00000000-0000-4000-8000-000000000001');
reset role;
set role s4_gateway;
select right(g.id::text, 1) as c, g.gate_tier, g.est_value
  from generate_series(1, 8) n
  cross join lateral ops.evaluate_gate(('cccccccc-0000-0000-0000-00000000000' || n)::uuid) g
 order by 1;
reset role;
select right(id::text, 1) as c, test.failed(id) as failed_checks
  from ops.proposed_transactions where id::text like 'cccccccc%' order by id;
select checks -> -2 ->> 'detail' as c5_date_detail
  from ops.proposed_transactions where id = 'cccccccc-0000-0000-0000-000000000005';
\echo '--- C8 auto tier executes with no human'
set role s4_gateway;
select status, s4_document from ops.execute_proposal('cccccccc-0000-0000-0000-000000000008');
reset role;

\echo '=== F7 sales_rep places an order for the dealer, then approves it (expect SoD error)'
set role agent_runtime;
insert into ops.proposed_transactions (id, run_id, origin, action, payload, worker_statuses, proposed_by, requested_by)
values ('cccccccc-0000-0000-0000-000000000009', gen_random_uuid(), 'human', 'create_sales_order',
  test.order_payload('[{"model":"7500-R45TT","quantity":2,"plant":"MUS1","source":"production","production_week":"2027-03-08","confirmed_delivery_date":"2027-03-18"}]'),
  '{"supply_planning":"ok"}', 'chat_orchestrator', '00000000-0000-4000-8000-000000000005');
reset role;
set role s4_gateway; select gate_tier, est_value from ops.evaluate_gate('cccccccc-0000-0000-0000-000000000009'); reset role;
set role authenticated; set request.jwt.uid = '00000000-0000-4000-8000-000000000005';
insert into ops.approvals (proposal_id, decision) values ('cccccccc-0000-0000-0000-000000000009','approve');
reset role; reset request.jwt.uid;

\echo '=== F8 reset restores capacity and stock; the first answer comes back'
set role s4_gateway; select ops.reset_demo('test v0.3') > 0 as reset_ok; reset role;
select plant, qty_available, qty_committed from s4.fg_stock;
select plant, sum(committed_units) as committed from s4.production_capacity group by 1 order by 1;
select (select count(*) from s4.sales_order) as sales_orders, (select count(*) from s4.sales_order_item) as items,
       (select count(*) from ops.proposed_transactions) as proposals;
select count(*) > 0 as audit_kept from ops.audit_log where object_type = 'sales_order';
set role agent_runtime;
select * from test.options();
reset role;
