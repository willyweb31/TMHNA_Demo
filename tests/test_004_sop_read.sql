\set ON_ERROR_STOP 0
\pset pager off
-- Runs on: stubs + schema v0.2 + migrations 001 to 004 + seed v0.3 + seed/sops/sop_documents_load.sql
-- Migration 004: agent_runtime reads SOP text (KG retrieval for WF5); the browser still can't.
-- Expected: exactly 1 ERROR line, intentional (authenticated has no access).

\echo '=== S1 SOP rows loaded (embedding left null)'
select metadata->>'sop_id' as sop_id, metadata->>'fault_codes' as fault_codes,
       metadata->>'models' as models, length(content) > 1000 as has_text
  from public.sop_documents order by 1;

\echo '=== S2 agent_runtime: WF5 retrieval through the KG (E-221, P0A3F, E-305 = none)'
set role agent_runtime;
select f.code, d.metadata->>'sop_id' as sop_id
  from (values ('E-221'), ('P0A3F'), ('E-305')) f(code)
  left join kg.edges e on e.src = 'fault:' || f.code and e.rel = 'COVERED_BY'
  left join public.sop_documents d on d.metadata->>'sop_id' = replace(e.dst, 'sop:', '')
 order by 1;
reset role;

\echo '=== S3 browser role cannot read SOPs (expect permission denied)'
set role authenticated;
select count(*) from public.sop_documents;
reset role;
