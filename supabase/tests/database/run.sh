#!/bin/sh
# Applies every migration to an empty local database, then runs the *.test.sql files.
# It drops and recreates the database "qertiva_test". Point PGHOST/PGUSER at a local Postgres.
set -e
cd "$(dirname "$0")"
export PGOPTIONS='-c client_min_messages=warning'
psql -q -d postgres -c 'DROP DATABASE IF EXISTS qertiva_test' -c 'CREATE DATABASE qertiva_test'
psql -q -v ON_ERROR_STOP=1 -d qertiva_test -f supabase-stub.sql
for file in ../../migrations/*.sql; do
  psql -q -v ON_ERROR_STOP=1 -1 -d qertiva_test -f "$file" || { echo "Failed: $file"; exit 1; }
done
for file in ${1:-*.test.sql}; do
  psql -q -v ON_ERROR_STOP=1 -d qertiva_test -f helpers.sql -f "$file" > /dev/null || { echo "FAILED  $file"; exit 1; }
  echo "ok  $file"
done
