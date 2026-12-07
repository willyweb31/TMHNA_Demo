-- =====================================================================
-- TMHNA Headless ERP Prototype | migration 002: chat memory for WF4
-- Run once, after migration 001. Atomic: all or nothing.
--
-- n8n's Postgres Chat Memory node (WF4) stores the conversation so the
-- dealer can answer a clarifying question and then "confirm option N" in
-- a later message. On every start it runs
--   CREATE TABLE IF NOT EXISTS n8n_chat_histories (...)
-- and Postgres checks CREATE permission on the schema even when the table
-- already exists. agent_runtime must never create tables in s4, ops, kg or
-- public, so chat memory gets its own schema:
--   * chat is NOT in Supabase's exposed schemas: the browser can't read it
--   * agent_runtime may create tables only in chat
--   * agent_runtime's search_path starts with chat, so the node's default
--     table name (n8n_chat_histories) lands here with no extra config.
--     All workflow SQL schema-qualifies s4., ops. and kg., so nothing else moves.
-- =====================================================================
begin;

create schema if not exists chat;

create table if not exists chat.n8n_chat_histories (   -- exact shape n8n creates
  id          serial primary key,
  session_id  varchar(255) not null,
  message     jsonb not null
);
create index if not exists n8n_chat_histories_session_idx on chat.n8n_chat_histories (session_id);

grant usage, create on schema chat to agent_runtime;
grant select, insert, delete on chat.n8n_chat_histories to agent_runtime;  -- delete: the node's "clear memory"
grant usage, select on sequence chat.n8n_chat_histories_id_seq to agent_runtime;

-- Takes effect on agent_runtime's next connection (n8n credential test or workflow run)
alter role agent_runtime set search_path = chat, public, extensions;

commit;
