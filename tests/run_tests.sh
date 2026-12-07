#!/usr/bin/env bash
# Schema test harness. Run from anywhere: tests/run_tests.sh
# Needs createdb/dropdb/psql for Postgres 16+ with pgvector and pgcrypto available.
# Creates and drops three throwaway databases: tmhna_t_v02, tmhna_t_v02m, tmhna_t_v03.
set -u
cd "$(dirname "$0")/.."
OUT=tests/out
mkdir -p "$OUT"
PSQL="psql -X -q"
fail=0

fresh() {   # fresh <db> <sql files...>: new database with the stubs and the given schema files
  local db=$1; shift
  dropdb --if-exists "$db" && createdb "$db" || return 1
  $PSQL -d "$db" -v ON_ERROR_STOP=1 -f tests/supabase_stubs.sql > /dev/null 2>&1 || return 1
  for f in "$@"; do
    $PSQL -d "$db" -v ON_ERROR_STOP=1 -f "$f" > "$OUT/load_$(basename "$f").log" 2>&1 \
      || { echo "LOAD FAILED: $f (see $OUT/load_$(basename "$f").log)"; return 1; }
  done
}

check() {   # check <name> <actual> <expected> <expected ERROR count>
  # Blank lines are ignored: the recorded v0.2 expected file was saved without them.
  local errors; errors=$(grep -c ERROR "$2")
  grep -v '^$' "$2" > "$2.cmp"
  if diff -q "$2.cmp" <(grep -v '^$' "$3") > /dev/null && [ "$errors" -eq "$4" ]; then
    echo "PASS  $1: output matches $(basename "$3") ($errors intentional ERROR lines, expected $4)"
  else
    echo "FAIL  $1: output differs from $(basename "$3") ($errors ERROR lines, expected $4)"
    diff "$2.cmp" <(grep -v '^$' "$3") | head -40
    fail=1
  fi
}

# 1. v0.2 schema alone (baseline: proves the harness and schema still match the recorded run)
fresh tmhna_t_v02 tmhna_schema_v0.2.sql || exit 1
$PSQL -d tmhna_t_v02 -f tests/test_v0.2.sql > "$OUT/v02.txt" 2>&1
check "v0.2 baseline" "$OUT/v02.txt" tests/test_v0.2_expected_output.txt 10

# 2. v0.2 tests on v0.2 + migration 001 (regression: v0.3 changes nothing v0.2 relied on)
fresh tmhna_t_v02m tmhna_schema_v0.2.sql migrations/001_v0.3_fleet_order.sql || exit 1
$PSQL -d tmhna_t_v02m -f tests/test_v0.2.sql > "$OUT/v02_migrated.txt" 2>&1
check "v0.2 regression on v0.3" "$OUT/v02_migrated.txt" tests/test_v0.2_expected_output.txt 10

# 3. v0.3 tests on v0.2 + migration 001 + the real v0.3 seed (test-only password)
fresh tmhna_t_v03 tmhna_schema_v0.2.sql migrations/001_v0.3_fleet_order.sql || exit 1
sed '/v_password text :=/s/CHANGE_ME_demo_password/local-test-only/' seed/tmhna_seed_v0.3.sql \
  | $PSQL -d tmhna_t_v03 -v ON_ERROR_STOP=1 > "$OUT/load_seed_v0.3.log" 2>&1 \
  || { echo "LOAD FAILED: seed v0.3 (see $OUT/load_seed_v0.3.log)"; exit 1; }
$PSQL -d tmhna_t_v03 -f tests/test_v0.3.sql > "$OUT/v03.txt" 2>&1
check "v0.3 fleet order" "$OUT/v03.txt" tests/test_v0.3_expected_output.txt 7

exit $fail
