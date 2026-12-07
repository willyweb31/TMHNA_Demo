# Schema test harness (v0.2 + v0.3)

Runs the schema on plain Postgres 16+ with pgvector and pgcrypto, using small stand-ins for Supabase's `auth` schema, roles and Realtime publication.

1. `supabase_stubs.sql` - creates `extensions` and `auth` schemas, `auth.users` and `auth.identities` (enough columns for the seed), pgcrypto, `auth.uid()` (reads the `request.jwt.uid` setting), the `authenticated` role and the `supabase_realtime` publication.
2. `../tmhna_schema_v0.2.sql`, then `../migrations/001_v0.3_fleet_order.sql`
3. `test_v0.2.sql` - seeds a tiny dataset and runs T1 to T6: forged gate fields, auto tier, idempotent execute, gateway/agent permission denials, single tier, dealer/override/over-limit refusals, SoD refusal on a PR, dual tier, reset, failed post on stock shortage, append-only audit.
4. `test_v0.3.sql` - loads the real `seed/tmhna_seed_v0.3.sql` and runs F0 to F8: promise options and their determinism (`demo_as_of`), agent can't call the S/4 API, the fleet order lands in dual with forged fields blanked, dealer / over-limit / two-person-rule refusals, two approvals post the order and book capacity, asking again gives a later date, overbooking refused at execute, each new gate check failing on purpose, a small clean order auto-executing, the optional sales-rep SoD refusal, and reset restoring capacity and stock.

Run everything (fresh databases each time; roles are cluster-wide so the stubs skip existing ones):

    tests/run_tests.sh

It runs five passes and diffs each against its expected file:

| Pass | Database | Expected |
|---|---|---|
| v0.2 baseline | stubs + schema v0.2 | `test_v0.2_expected_output.txt`, 10 intentional ERROR lines |
| v0.2 regression | stubs + schema v0.2 + all migrations | same file, line for line |
| v0.3 fleet order | stubs + schema v0.2 + migrations + seed v0.3 | `test_v0.3_expected_output.txt`, 7 intentional ERROR lines |
| 002 chat memory | stubs + schema v0.2 + migrations | `test_002_chat_memory_expected_output.txt`, 2 intentional ERROR lines |
| 003 RLS read access | stubs + schema v0.2 + migrations + seed v0.3 | `test_003_rls_read_expected_output.txt`, 2 intentional ERROR lines |

Comparison ignores blank lines (the recorded v0.2 file was saved without them) and also checks the ERROR count. Outputs land in `tests/out/` (git-ignored). The test files run with ON_ERROR_STOP off on purpose; `psql -X -q` keeps the output free of `~/.psqlrc` and command tags.
