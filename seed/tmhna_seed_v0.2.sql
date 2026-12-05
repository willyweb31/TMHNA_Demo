-- =====================================================================
-- TMHNA Headless ERP Prototype | seed data for schema v0.2
-- Run after tmhna_schema_v0.2.sql, in the Supabase SQL editor (runs as postgres).
-- Safe to re-run: every insert is on conflict do nothing / do update.
--
-- BEFORE RUNNING: replace CHANGE_ME_demo_password below (one place).
--
-- This file ends with kg.sync_from_s4() and ops.snapshot_seed(), so the
-- post-seed step in CLAUDE.md is already done when it finishes.
--
-- All companies, part numbers, prices and SOPs are invented for a class case.
-- Model names (8FBE20U, 8FGCU25, 7500, 8210) are used only as labels.
--
-- How the numbers land the demo beats (labor rate $125/h from ops.settings)
--   Beat 1  TMH-1042 asks for hydraulic pump TY-HP-2041: 4 at COL1 (Columbus IN). Read only.
--   Beat 2  Bin low, Line 3 at GRN1: RY-HH-0310 reorder point 40. Reserve 30 x $38 = $1,140
--           (create_reservation auto limit $1,500, so auto).
--   Beat 3  RYM-7741 (Raymond, iWAREHOUSE) E-221 -> mast encoder RY-ENC-221 at MUS1:
--           $485 + 2.0 h x $125 = $735 (service_order_bundle auto limit $2,500, so auto).
--   Beat 4  TMH-1042 (Toyota, MyInsights) P0A3F -> traction motor TY-TM-5500 at COL1:
--           $4,800 + 6.0 h x $125 = $5,550 (above $2,500, below $10,000 dual, so single).
--   Beat 5  Override to reman motor TY-TM-5500R: $2,900 + $750 = $3,650, fits 8FBE20U, passes.
--           Override to RY-DM-7500 (Raymond part) fails parts_fit_model, refused.
--           svc_manager requests 1 x RY-DM-7500 at MUS1 by chat ($3,600 PR, single):
--           svc_manager approving it is refused (SoD); ops_director approves.
--           Over-limit test: a PR for 3 x RY-DM-7500 = $10,800 is dual, and
--           svc_manager (limit $10,000) is refused.
--   Uncertain variant: E-305 on a Raymond truck has no SOP (no COVERED_BY edge), so the
--           sop_evidence check fails and even a cheap bundle waits for a human.
--   Triage variant: E-118 and U0100 are severity "info"; the fog node drops them.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Demo users: auth.users + auth.identities + ops.profiles
-- Fixed UUIDs so the seed is deterministic. Emails use the reserved .test TLD.
-- If sign-in fails with "Database error querying schema", create the three users
-- in Authentication > Users (auto-confirm) instead, then run only the
-- ops.profiles insert below: it matches on email.
-- ---------------------------------------------------------------------
do $$
declare
  v_password text := 'CHANGE_ME_demo_password';
  u record;
begin
  if v_password = 'CHANGE_ME_demo_password' then
    raise exception 'Set v_password in the seed file before running it';
  end if;

  for u in
    select * from (values
      ('00000000-0000-4000-8000-000000000001'::uuid, 'dealer@demo.tmhna.test'),
      ('00000000-0000-4000-8000-000000000002'::uuid, 'svc.manager@demo.tmhna.test'),
      ('00000000-0000-4000-8000-000000000003'::uuid, 'ops.director@demo.tmhna.test')
    ) as t(id, email)
  loop
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password,
                            email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                            created_at, updated_at,
                            confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
            extensions.crypt(v_password, extensions.gen_salt('bf')),
            now(), '{"provider":"email","providers":["email"]}', '{}',
            now(), now(), '', '', '', '')
    on conflict (id) do nothing;

    insert into auth.identities (id, user_id, provider_id, identity_data, provider,
                                 last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), u.id, u.id::text,
            jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
            'email', now(), now(), now())
    on conflict do nothing;
  end loop;
end $$;

insert into ops.profiles (user_id, display_name, persona, can_approve, approval_limit)
select u.id, p.display_name, p.persona, p.can_approve, p.approval_limit
  from (values
    ('dealer@demo.tmhna.test',       'Dana Ruiz (Crossroads Lift)', 'dealer',          false,     0.00),
    ('svc.manager@demo.tmhna.test',  'Sam Patel (Service Mgr)',     'service_manager', true,  10000.00),
    ('ops.director@demo.tmhna.test', 'Jordan Lee (Ops Director)',   'ops_director',    true,  50000.00)
  ) as p(email, display_name, persona, can_approve, approval_limit)
  join auth.users u on u.email = p.email
on conflict (user_id) do update
  set display_name = excluded.display_name, persona = excluded.persona,
      can_approve = excluded.can_approve, approval_limit = excluded.approval_limit;

-- =====================================================================
-- s4: master data
-- =====================================================================
insert into s4.plant (plant, plant_name, brand) values
  ('COL1', 'Columbus IN Parts DC',     'Toyota'),
  ('SYR1', 'Syracuse NY Parts DC',     'Raymond'),
  ('GRN1', 'Greene NY Plant',          'Raymond'),
  ('MUS1', 'Muscatine IA Plant + DC',  'Raymond')
on conflict (plant) do nothing;

insert into s4.business_partner (business_partner, name, partner_role, brand, region) values
  -- customers (sites where the trucks run)
  ('C1001', 'Hoosier Distribution Co. (Columbus IN)', 'customer', 'Toyota',  'Midwest'),
  ('C1002', 'Riverbend Foods DC (Muscatine IA)',      'customer', 'Raymond', 'Midwest'),
  ('C1003', 'Finger Lakes Cold Storage (Syracuse NY)', 'customer', 'Both',   'Northeast'),
  -- dealers
  ('D2001', 'Crossroads Lift Co.',                    'dealer',   'Toyota',  'Midwest'),
  ('D2002', 'Mississippi Valley Handling',            'dealer',   'Raymond', 'Midwest'),
  ('D2003', 'Empire State Material Handling',         'dealer',   'Both',    'Northeast'),
  -- suppliers
  ('S3001', 'Midwest Hydraulics Inc.',                'supplier', null,      'Midwest'),
  ('S3002', 'Allied Motor Reman',                     'supplier', null,      'Midwest'),
  ('S3003', 'Precision Sensor Corp.',                 'supplier', null,      'Northeast')
on conflict (business_partner) do nothing;

-- Trucks on both telematics sources. The simulator's truck picker lists these.
insert into s4.equipment (equipment, equipment_name, model, brand, telematics_source,
                          customer, servicing_dealer, site_location, hour_meter) values
  ('TMH-1042', 'Hoosier #12 counterbalance', '8FBE20U',     'Toyota',  'MyInsights', 'C1001', 'D2001', 'COL-DC', 8450.5),
  ('TMH-1077', 'Hoosier #19 IC cushion',     '8FGCU25',     'Toyota',  'MyInsights', 'C1001', 'D2001', 'COL-DC', 11230.0),
  ('TMH-2210', 'Finger Lakes #3',            '8FBE20U',     'Toyota',  'MyInsights', 'C1003', 'D2003', 'SYR-CS', 2310.0),
  ('RYM-7741', 'Riverbend reach #4',         '7500-R45TT',  'Raymond', 'iWAREHOUSE', 'C1002', 'D2002', 'MUS-DC', 6120.0),
  ('RYM-7802', 'Riverbend reach #9',         '7500-R45TT',  'Raymond', 'iWAREHOUSE', 'C1002', 'D2002', 'MUS-DC', 4875.0),
  ('RYM-5530', 'Finger Lakes walkie #2',     '8210',        'Raymond', 'iWAREHOUSE', 'C1003', 'D2003', 'SYR-CS', 3390.0)
on conflict (equipment) do nothing;

-- compatible_models drives the FITS edges (kg.sync_from_s4), which drive parts_fit_model
insert into s4.material (product, description, base_unit, standard_price, compatible_models) values
  -- Toyota
  ('TY-HP-2041',  'Hydraulic pump assembly',             'EA', 1850.00, array['8FBE20U','8FGCU25']),
  ('TY-TM-5500',  'Traction motor assembly, new',        'EA', 4800.00, array['8FBE20U']),
  ('TY-TM-5500R', 'Traction motor assembly, reman',      'EA', 2900.00, array['8FBE20U']),
  ('TY-BS-0410',  'Brake shoe set',                      'EA',  165.00, array['8FBE20U','8FGCU25']),
  ('TY-LC-0880',  'Lift chain, 2-stage mast',            'EA',  620.00, array['8FGCU25']),
  -- Raymond
  ('RY-ENC-221',  'Mast height encoder',                 'EA',  485.00, array['7500-R45TT']),
  ('RY-DM-7500',  'Drive motor assembly',                'EA', 3600.00, array['7500-R45TT']),
  ('RY-HH-0310',  'Hydraulic hose assembly, mast',       'EA',   38.00, array['7500-R45TT']),
  ('RY-BC-0072',  'Battery connector, 175A',             'EA',   72.00, array['7500-R45TT','8210']),
  ('RY-CW-8210',  'Caster wheel assembly',               'EA',  210.00, array['8210'])
on conflict (product) do nothing;

-- Stock. reorder_point on GRN1/DC01 for RY-HH-0310 doubles as the Line 3 bin trigger (beat 2).
insert into s4.stock (product, plant, storage_location, unrestricted_qty, reserved_qty, reorder_point) values
  ('TY-HP-2041',  'COL1', 'DC01',   4, 0,  2),   -- beat 1
  ('TY-HP-2041',  'SYR1', 'DC01',   1, 0,  1),
  ('TY-TM-5500',  'COL1', 'DC01',   2, 0,  1),   -- beat 4
  ('TY-TM-5500R', 'COL1', 'DC01',   3, 0,  1),   -- beat 5 override target
  ('TY-BS-0410',  'COL1', 'DC01',  24, 0, 10),
  ('TY-LC-0880',  'COL1', 'DC01',   6, 0,  2),
  ('RY-ENC-221',  'MUS1', 'DC01',   6, 0,  2),   -- beat 3
  ('RY-ENC-221',  'SYR1', 'DC01',  10, 0,  4),
  ('RY-DM-7500',  'MUS1', 'DC01',   0, 0,  1),   -- beat 5: none at Muscatine, so a PR makes sense
  ('RY-DM-7500',  'SYR1', 'DC01',   2, 0,  1),
  ('RY-HH-0310',  'GRN1', 'DC01', 400, 0, 40),   -- beat 2 (Line 3 bin)
  ('RY-HH-0310',  'MUS1', 'DC01',  60, 0, 20),
  ('RY-BC-0072',  'SYR1', 'DC01',  30, 0, 10),
  ('RY-CW-8210',  'SYR1', 'DC01',  12, 0,  4)
on conflict (product, plant, storage_location) do nothing;

-- Master data nodes and edges must exist before the hand-authored edges below point at them
select kg.sync_from_s4();

-- =====================================================================
-- kg: engineering knowledge S/4 does not hold (hand-authored)
-- =====================================================================
-- Fault codes. props.severity is what the fog node triages on.
insert into kg.nodes (id, node_type, label, props) values
  ('fault:E-221', 'fault_code', 'E-221 Mast height encoder signal lost',
     '{"brand":"Raymond","source":"iWAREHOUSE","severity":"warning"}'),
  ('fault:E-305', 'fault_code', 'E-305 Hydraulic pressure low',
     '{"brand":"Raymond","source":"iWAREHOUSE","severity":"warning"}'),
  ('fault:E-118', 'fault_code', 'E-118 Battery state of charge low',
     '{"brand":"Raymond","source":"iWAREHOUSE","severity":"info"}'),
  ('fault:P0A3F', 'fault_code', 'P0A3F Drive motor position sensor / traction motor fault',
     '{"brand":"Toyota","source":"MyInsights","severity":"critical"}'),
  ('fault:P0C12', 'fault_code', 'P0C12 Hydraulic pump motor overcurrent',
     '{"brand":"Toyota","source":"MyInsights","severity":"warning"}'),
  ('fault:U0100', 'fault_code', 'U0100 Lost communication with controller',
     '{"brand":"Toyota","source":"MyInsights","severity":"info"}')
on conflict (id) do update set label = excluded.label, props = excluded.props;

-- Components. std_labor_hours matches the SOPs, so the agent's labor_hours can be checked by eye.
insert into kg.nodes (id, node_type, label, props) values
  ('comp:ry_mast_encoder',   'component', 'Mast height encoder (Raymond 7500)',   '{"std_labor_hours":2.0}'),
  ('comp:ry_drive_motor',    'component', 'Drive motor (Raymond 7500)',           '{"std_labor_hours":5.0}'),
  ('comp:ry_mast_hydraulics','component', 'Mast hydraulic circuit (Raymond 7500)','{"std_labor_hours":1.5}'),
  ('comp:ty_traction_motor', 'component', 'Traction motor (Toyota 8FBE20U)',      '{"std_labor_hours":6.0}'),
  ('comp:ty_hydraulic_pump', 'component', 'Hydraulic pump (Toyota)',              '{"std_labor_hours":3.0}')
on conflict (id) do update set label = excluded.label, props = excluded.props;

-- SOP nodes. Text lives in seed/sops/*.md and is embedded into public.sop_documents by n8n.
insert into kg.nodes (id, node_type, label, props) values
  ('sop:SOP-SVC-014', 'sop', 'Mast height encoder replacement (Raymond 7500)',  '{"process":"service"}'),
  ('sop:SOP-SVC-022', 'sop', 'Traction motor diagnosis and replacement (Toyota 8FBE20U)', '{"process":"service"}'),
  ('sop:SOP-SVC-031', 'sop', 'Hydraulic pump replacement (Toyota)',              '{"process":"service"}'),
  ('sop:SOP-PRT-007', 'sop', 'Line-side bin replenishment',                      '{"process":"parts"}')
on conflict (id) do update set label = excluded.label, props = excluded.props;

insert into kg.edges (src, rel, dst, props) values
  -- model HAS_COMPONENT component
  ('model:7500-R45TT', 'HAS_COMPONENT', 'comp:ry_mast_encoder',    '{}'),
  ('model:7500-R45TT', 'HAS_COMPONENT', 'comp:ry_drive_motor',     '{}'),
  ('model:7500-R45TT', 'HAS_COMPONENT', 'comp:ry_mast_hydraulics', '{}'),
  ('model:8FBE20U',    'HAS_COMPONENT', 'comp:ty_traction_motor',  '{}'),
  ('model:8FBE20U',    'HAS_COMPONENT', 'comp:ty_hydraulic_pump',  '{}'),
  ('model:8FGCU25',    'HAS_COMPONENT', 'comp:ty_hydraulic_pump',  '{}'),

  -- fault INDICATES component
  ('fault:E-221', 'INDICATES', 'comp:ry_mast_encoder',    '{"likelihood":"high"}'),
  ('fault:E-305', 'INDICATES', 'comp:ry_mast_hydraulics', '{"likelihood":"medium"}'),
  ('fault:P0A3F', 'INDICATES', 'comp:ty_traction_motor',  '{"likelihood":"high"}'),
  ('fault:P0C12', 'INDICATES', 'comp:ty_hydraulic_pump',  '{"likelihood":"high"}'),

  -- component REPLACED_BY material
  ('comp:ry_mast_encoder',    'REPLACED_BY', 'mat:RY-ENC-221',  '{"preferred":true}'),
  ('comp:ry_drive_motor',     'REPLACED_BY', 'mat:RY-DM-7500',  '{"preferred":true}'),
  ('comp:ry_mast_hydraulics', 'REPLACED_BY', 'mat:RY-HH-0310',  '{"preferred":true}'),
  ('comp:ty_traction_motor',  'REPLACED_BY', 'mat:TY-TM-5500',  '{"preferred":true}'),
  ('comp:ty_traction_motor',  'REPLACED_BY', 'mat:TY-TM-5500R', '{"preferred":false,"note":"reman, allowed per SOP-SVC-022"}'),
  ('comp:ty_hydraulic_pump',  'REPLACED_BY', 'mat:TY-HP-2041',  '{"preferred":true}'),

  -- fault COVERED_BY sop (E-305 deliberately has none: the "uncertain" variant)
  ('fault:E-221', 'COVERED_BY', 'sop:SOP-SVC-014', '{}'),
  ('fault:P0A3F', 'COVERED_BY', 'sop:SOP-SVC-022', '{}'),
  ('fault:P0C12', 'COVERED_BY', 'sop:SOP-SVC-031', '{}'),

  -- material SUPPLIED_BY supplier
  ('mat:TY-HP-2041',  'SUPPLIED_BY', 'bp:S3001', '{"lead_time_days":5}'),
  ('mat:RY-HH-0310',  'SUPPLIED_BY', 'bp:S3001', '{"lead_time_days":3}'),
  ('mat:TY-TM-5500',  'SUPPLIED_BY', 'bp:S3002', '{"lead_time_days":10}'),
  ('mat:TY-TM-5500R', 'SUPPLIED_BY', 'bp:S3002', '{"lead_time_days":4}'),
  ('mat:RY-DM-7500',  'SUPPLIED_BY', 'bp:S3002', '{"lead_time_days":7}'),
  ('mat:RY-ENC-221',  'SUPPLIED_BY', 'bp:S3003', '{"lead_time_days":6}'),

  -- equipment NEAREST_DC plant (rank 1 = try first)
  ('eq:TMH-1042', 'NEAREST_DC', 'plant:COL1', '{"rank":1,"miles":4}'),
  ('eq:TMH-1042', 'NEAREST_DC', 'plant:SYR1', '{"rank":2,"miles":640}'),
  ('eq:TMH-1077', 'NEAREST_DC', 'plant:COL1', '{"rank":1,"miles":4}'),
  ('eq:TMH-2210', 'NEAREST_DC', 'plant:SYR1', '{"rank":1,"miles":12}'),
  ('eq:TMH-2210', 'NEAREST_DC', 'plant:COL1', '{"rank":2,"miles":640}'),
  ('eq:RYM-7741', 'NEAREST_DC', 'plant:MUS1', '{"rank":1,"miles":6}'),
  ('eq:RYM-7741', 'NEAREST_DC', 'plant:SYR1', '{"rank":2,"miles":930}'),
  ('eq:RYM-7802', 'NEAREST_DC', 'plant:MUS1', '{"rank":1,"miles":6}'),
  ('eq:RYM-5530', 'NEAREST_DC', 'plant:SYR1', '{"rank":1,"miles":12}')
on conflict (src, rel, dst) do update set props = excluded.props;

-- =====================================================================
-- Post-seed (same as CLAUDE.md): refresh the graph, snapshot stock for reset
-- =====================================================================
select kg.sync_from_s4();
select ops.snapshot_seed();
