-- =====================================================================
-- TMHNA Headless ERP Prototype | migration 004: SOP text readable by the agents
-- Run once, after migration 003. Atomic: all or nothing. Idempotent.
--
-- Decided 12/8: the prototype retrieves SOPs through the knowledge graph
-- (fault COVERED_BY sop) instead of a vector search, so no embeddings API
-- (and no OpenAI credit) is needed for the demo. WF5 reads the SOP text with
-- the agent_runtime login, which needs read access to public.sop_documents:
--   * RLS stays on: the browser (anon, authenticated) still can't read SOPs
--   * agent_runtime gets SELECT and an "n8n agents read SOPs" policy
-- The SOP rows themselves are loaded by seed/sops/sop_documents_load.sql
-- (generated from the .md files) with embedding left null. Production fills
-- the embedding column (WF11) and adds vector search on the same table; the
-- KG lookup stays as the precise path for faults the graph already links.
-- =====================================================================
begin;

grant usage on schema public to agent_runtime;
grant select on public.sop_documents to agent_runtime;

alter table public.sop_documents enable row level security;
drop policy if exists "n8n agents read SOPs" on public.sop_documents;
create policy "n8n agents read SOPs" on public.sop_documents
  for select to agent_runtime using (true);

commit;
