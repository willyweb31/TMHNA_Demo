\set ON_ERROR_STOP 0
\pset pager off
-- seed (as superuser)
insert into auth.users values ('11111111-1111-1111-1111-111111111111','mgr'),('22222222-2222-2222-2222-222222222222','dir'),('33333333-3333-3333-3333-333333333333','dealer');
insert into ops.profiles values
 ('11111111-1111-1111-1111-111111111111','Sam Manager','service_manager',true,10000),
 ('22222222-2222-2222-2222-222222222222','Dana Director','ops_director',true,50000),
 ('33333333-3333-3333-3333-333333333333','Dee Dealer','dealer',false,0);
insert into s4.business_partner values ('D100','Muscatine Dealer','dealer','Raymond','IA'),('C200','Acme Foods','customer',null,'IA'),('S300','Parts Supplier','supplier',null,null);
insert into s4.plant values ('MUS1','Muscatine DC','Raymond'),('COL1','Columbus DC','Toyota');
insert into s4.equipment values ('RYM-7741','Reach truck 7741','7500 Reach','Raymond','iWAREHOUSE','C200','D100','MUS-DC',6120),
                                ('TMH-1042','Forklift 1042','8FGCU25','Toyota','MyInsights','C200','D100','COL-DC',8450);
insert into s4.material values ('P-SENS','Seat switch sensor','EA',180,'{7500 Reach}'),
                               ('P-MOTOR','Drive motor','EA',6800,'{8FGCU25}'),
                               ('P-MAST','Mast cylinder','EA',12500,'{8FGCU25}');
insert into s4.stock (product,plant,unrestricted_qty,reserved_qty,reorder_point) values ('P-SENS','MUS1',10,0,4),('P-MOTOR','COL1',2,0,1),('P-MAST','COL1',1,0,0);
select kg.sync_from_s4();
insert into kg.nodes values ('fault:E-221','fault_code','E-221 seat switch','{}'),('fault:P0A3F','fault_code','P0A3F drive motor','{}');
select ops.snapshot_seed();

\echo '=== T1 agent inserts cheap bundle with forged gate fields'
set role agent_runtime;
insert into ops.proposed_transactions (id, run_id, origin, action, payload, worker_statuses, evidence, proposed_by, gate_tier, status, est_value)
values ('aaaaaaaa-0000-0000-0000-000000000001', gen_random_uuid(), 'event', 'service_order_bundle',
 '{"equipment":"RYM-7741","description":"Replace seat switch","priority":2,"fault_code":"E-221","labor_hours":1,"parts":[{"product":"P-SENS","plant":"MUS1","quantity":1}]}',
 '{"service":"ok","parts":"ok"}', '[{"source":"sop","ref":"SOP-1"},{"source":"s4_stock","ref":"MUS1"}]', 'fault_orchestrator', 'auto', 'approved', 1);
select status, gate_tier, est_value from ops.proposed_transactions where id='aaaaaaaa-0000-0000-0000-000000000001';
\echo '--- agent tries direct S/4 write and execute (expect 2 permission errors)'
insert into s4.maintenance_order (equipment, description, priority, created_by) values ('RYM-7741','x',1,'agent');
select ops.execute_proposal('aaaaaaaa-0000-0000-0000-000000000001');
reset role;

\echo '=== T2 gateway evaluates + executes cheap bundle (expect auto, executed)'
set role s4_gateway;
select gate_tier, est_value, status, gate_reasons from ops.evaluate_gate('aaaaaaaa-0000-0000-0000-000000000001');
select status, s4_document from ops.execute_proposal('aaaaaaaa-0000-0000-0000-000000000001');
\echo '--- execute twice (idempotent, no new docs)'
select status from ops.execute_proposal('aaaaaaaa-0000-0000-0000-000000000001');
\echo '--- gateway tries direct S/4 write and status forge (expect 2 permission errors)'
insert into s4.maintenance_order (equipment, description, priority, created_by) values ('RYM-7741','x',1,'gw');
update ops.proposed_transactions set status='approved';
reset role;
select count(*) as orders from s4.maintenance_order;
select reserved_qty from s4.stock where product='P-SENS';

\echo '=== T3 expensive Toyota bundle (expect single), execute before approval fails'
set role agent_runtime;
insert into ops.proposed_transactions (id, run_id, origin, action, payload, worker_statuses, evidence, proposed_by)
values ('aaaaaaaa-0000-0000-0000-000000000002', gen_random_uuid(), 'event', 'service_order_bundle',
 '{"equipment":"TMH-1042","description":"Replace drive motor","priority":1,"fault_code":"P0A3F","labor_hours":4,"parts":[{"product":"P-MOTOR","plant":"COL1","quantity":1}]}',
 '{"service":"ok","parts":"ok"}', '[{"source":"sop","ref":"SOP-2"},{"source":"s4_stock","ref":"COL1"}]', 'fault_orchestrator');
reset role;
set role s4_gateway;
select gate_tier, est_value, status, gate_reasons from ops.evaluate_gate('aaaaaaaa-0000-0000-0000-000000000002');
select status, error from ops.execute_proposal('aaaaaaaa-0000-0000-0000-000000000002');
reset role;

\echo '=== T4 approvals as authenticated'
set role authenticated;
set request.jwt.uid = '33333333-3333-3333-3333-333333333333';
\echo '--- dealer approves (expect not an approver)'
insert into ops.approvals (proposal_id, decision) values ('aaaaaaaa-0000-0000-0000-000000000002','approve');
set request.jwt.uid = '11111111-1111-1111-1111-111111111111';
\echo '--- manager overrides with part that does not fit (expect override fails checks)'
insert into ops.approvals (proposal_id, decision, override_payload) values ('aaaaaaaa-0000-0000-0000-000000000002','override',
 '{"equipment":"TMH-1042","description":"x","priority":1,"fault_code":"P0A3F","labor_hours":4,"parts":[{"product":"P-SENS","plant":"MUS1","quantity":1}]}');
\echo '--- manager overrides to mast cylinder over limit (expect exceeds limit)'
insert into ops.approvals (proposal_id, decision, override_payload) values ('aaaaaaaa-0000-0000-0000-000000000002','override',
 '{"equipment":"TMH-1042","description":"x","priority":1,"fault_code":"P0A3F","labor_hours":4,"parts":[{"product":"P-MAST","plant":"COL1","quantity":1}]}');
\echo '--- manager approves (ok)'
insert into ops.approvals (proposal_id, decision, comment) values ('aaaaaaaa-0000-0000-0000-000000000002','approve','looks right');
select status from ops.proposed_transactions where id='aaaaaaaa-0000-0000-0000-000000000002';
reset role; reset request.jwt.uid;
set role s4_gateway;
select status, s4_document from ops.execute_proposal('aaaaaaaa-0000-0000-0000-000000000002');
reset role;

\echo '=== T5 PR requested by manager: SoD refusal, director approves'
set role agent_runtime;
insert into ops.proposed_transactions (id, run_id, origin, action, payload, worker_statuses, proposed_by, requested_by)
values ('aaaaaaaa-0000-0000-0000-000000000003', gen_random_uuid(), 'human', 'create_purchase_req',
 '{"product":"P-MOTOR","plant":"COL1","quantity":1,"supplier":"S300"}', '{"procurement":"ok"}', 'chat_orchestrator', '11111111-1111-1111-1111-111111111111');
reset role;
set role s4_gateway; select gate_tier, est_value, gate_reasons from ops.evaluate_gate('aaaaaaaa-0000-0000-0000-000000000003'); reset role;
set role authenticated; set request.jwt.uid = '11111111-1111-1111-1111-111111111111';
\echo '--- manager approves own request (expect SoD error)'
insert into ops.approvals (proposal_id, decision) values ('aaaaaaaa-0000-0000-0000-000000000003','approve');
set request.jwt.uid = '22222222-2222-2222-2222-222222222222';
insert into ops.approvals (proposal_id, decision) values ('aaaaaaaa-0000-0000-0000-000000000003','approve');
reset role; reset request.jwt.uid;
set role s4_gateway; select status, s4_document from ops.execute_proposal('aaaaaaaa-0000-0000-0000-000000000003'); reset role;

\echo '=== T6 dual tier: mast + labor > 10k, needs two approvers'
set role agent_runtime;
insert into ops.proposed_transactions (id, run_id, origin, action, payload, worker_statuses, evidence, proposed_by)
values ('aaaaaaaa-0000-0000-0000-000000000004', gen_random_uuid(), 'event', 'service_order_bundle',
 '{"equipment":"TMH-1042","description":"Replace mast cylinder","priority":1,"fault_code":"P0A3F","labor_hours":6,"parts":[{"product":"P-MAST","plant":"COL1","quantity":1}]}',
 '{"service":"unknown","parts":"ok"}', '[{"source":"s4_stock","ref":"COL1"}]', 'fault_orchestrator');
reset role;
set role s4_gateway; select gate_tier, est_value, gate_reasons from ops.evaluate_gate('aaaaaaaa-0000-0000-0000-000000000004'); reset role;
set role authenticated; set request.jwt.uid = '22222222-2222-2222-2222-222222222222';
insert into ops.approvals (proposal_id, decision) values ('aaaaaaaa-0000-0000-0000-000000000004','approve');
reset role; reset request.jwt.uid;
select status from ops.proposed_transactions where id='aaaaaaaa-0000-0000-0000-000000000004';
\echo '--- reset_demo then stock and audit'
set role s4_gateway; select ops.reset_demo('test'); reset role;
select product, reserved_qty from s4.stock order by 1;
select count(*) as proposals from ops.proposed_transactions;
select demo_session_id, count(*) from ops.audit_log group by 1 order by 1;
\echo '--- stock short at execute: drain stock then execute approved reservation'
set role agent_runtime;
insert into ops.proposed_transactions (id, run_id, origin, action, payload, proposed_by)
values ('aaaaaaaa-0000-0000-0000-000000000005', gen_random_uuid(), 'rule', 'create_reservation',
 '{"product":"P-SENS","plant":"MUS1","quantity":3}', 'bin_low_rule');
reset role;
set role s4_gateway; select gate_tier, est_value from ops.evaluate_gate('aaaaaaaa-0000-0000-0000-000000000005'); reset role;
update s4.stock set reserved_qty = 9 where product='P-SENS';
set role s4_gateway; select status, error from ops.execute_proposal('aaaaaaaa-0000-0000-0000-000000000005'); reset role;
select count(*) as reservations from s4.reservation;
\echo '--- agent tries to update audit log (expect error)'
delete from ops.audit_log;
