-- =====================================================================
-- TMHNA Headless ERP Prototype | migration 003: RLS read rules for n8n
-- Run once, after migration 002. Atomic: all or nothing.
--
-- Found 12/7 on the live project: Supabase switched on row-level security
-- for every new table (project setting), including s4.* and
-- chat.n8n_chat_histories, with no policies. RLS with no policy hides every
-- row from non-owner roles, so:
--   * agent_runtime and s4_gateway saw 0 rows in s4 (truck models, stock,
--     equipment...), which breaks the agents' read tools (WF4, WF6)
--   * WF4's chat memory could not save messages
-- The gate, promise_options and the post_* functions kept working because
-- they are security definer (run as the table owner, who bypasses RLS).
--
-- This migration enables RLS explicitly (so local Postgres matches Supabase)
-- and adds the missing rules:
--   s4    SELECT only, for agent_runtime and s4_gateway. Writes to S/4 still
--         go only through ops.execute_proposal() (no role has INSERT/UPDATE grants).
--   chat  read/write for agent_runtime (its own conversation memory).
-- public.sop_documents is left as is: RLS on, no policy, so the browser can't
-- read it; n8n writes it with the secret key, which bypasses RLS.
--
-- Any new s4 table needs the same "n8n roles read" policy (see CLAUDE.md).
-- =====================================================================
begin;

do $$
declare t record;
begin
  for t in
    select c.relname
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 's4' and c.relkind = 'r'
  loop
    execute format('alter table s4.%I enable row level security', t.relname);
    execute format('drop policy if exists "n8n roles read" on s4.%I', t.relname);
    execute format('create policy "n8n roles read" on s4.%I for select to agent_runtime, s4_gateway using (true)',
                   t.relname);
  end loop;
end $$;

alter table chat.n8n_chat_histories enable row level security;
drop policy if exists "agent_runtime chat memory" on chat.n8n_chat_histories;
create policy "agent_runtime chat memory" on chat.n8n_chat_histories
  for all to agent_runtime using (true) with check (true);

commit;
