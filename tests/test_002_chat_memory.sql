\set ON_ERROR_STOP 0
\pset pager off
-- Runs on: stubs + schema v0.2 + migrations 001 and 002 (see run_tests.sh).
-- Expected: exactly 2 ERROR lines, both intentional.
-- New connection settings (search_path) only apply to new sessions, so this file
-- sets the role's configured search_path explicitly, the way a fresh n8n connection gets it.

\echo '=== M1 agent_runtime runs n8n chat memory startup and writes a message'
set role agent_runtime;
select set_config('search_path', (select split_part(c, '=', 2) from pg_db_role_setting s,
         unnest(s.setconfig) c where s.setrole = 'agent_runtime'::regrole and c like 'search_path=%'), false) as search_path;
CREATE TABLE IF NOT EXISTS n8n_chat_histories (id SERIAL PRIMARY KEY, session_id VARCHAR(255) NOT NULL, message JSONB NOT NULL);
insert into n8n_chat_histories (session_id, message)
values ('chat-test-1', '{"type":"human","data":{"content":"I need 20 electric reach trucks"}}');
select session_id, message->>'type' as type from n8n_chat_histories;
select count(*) as rows_in_chat_schema from chat.n8n_chat_histories;

\echo '--- agent_runtime still cannot create tables in s4 or ops (expect 2 permission errors)'
create table s4.sneaky (x int);
create table ops.sneaky (x int);
reset role;
reset search_path;

\echo '--- the chat schema is not exposed to the browser role'
select has_schema_privilege('authenticated', 'chat', 'usage') as authenticated_can_use_chat;
