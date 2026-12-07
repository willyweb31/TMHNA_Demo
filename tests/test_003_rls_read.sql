\set ON_ERROR_STOP 0
\pset pager off
-- Runs on: stubs + schema v0.2 + migrations 001 to 003 + seed v0.3 (see run_tests.sh).
-- Migration 003 turns RLS on for s4 and chat, like Supabase does. These checks prove the
-- n8n roles can read what they need and still can't write S/4.
-- Expected: exactly 2 ERROR lines, both intentional.

\echo '=== R1 agent_runtime reads S/4 master data (RLS on, read policy present)'
set role agent_runtime;
select (select count(*) from s4.truck_model) as truck_models,
       (select count(*) from s4.stock) > 0 as stock_visible,
       (select count(*) from s4.equipment) as trucks,
       (select count(*) from s4.production_capacity) as capacity_weeks;
\echo '--- chat memory: n8n startup statement, save and read a message'
set search_path = chat, public, extensions;
CREATE TABLE IF NOT EXISTS n8n_chat_histories (id SERIAL PRIMARY KEY, session_id VARCHAR(255) NOT NULL, message JSONB NOT NULL);
insert into n8n_chat_histories (session_id, message) values ('rls-test', '{"type":"human"}');
select count(*) as my_messages from n8n_chat_histories where session_id = 'rls-test';
reset search_path;
\echo '--- still read-only on S/4 (expect 2 permission errors)'
insert into s4.truck_model (model, description, brand, list_price) values ('X', 'x', 'Raymond', 1);
update s4.stock set reserved_qty = 0;
reset role;

\echo '=== R2 s4_gateway reads S/4 too'
set role s4_gateway;
select count(*) as truck_models from s4.truck_model;
reset role;

\echo '=== R3 RLS is on for every s4 table, each with the read policy'
select count(*) filter (where c.relrowsecurity) = count(*) as all_rls_on,
       count(*) filter (where exists (select 1 from pg_policy p
                                       where p.polrelid = c.oid and p.polname = 'n8n roles read')) = count(*) as all_have_policy
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 's4' and c.relkind = 'r';
