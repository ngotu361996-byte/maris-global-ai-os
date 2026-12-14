#!/bin/sh
# First start of the database only: the API's runtime role. Not a superuser and not the table
# owner, so Row-Level Security applies to it. Its password comes from .env, never from a file here.
set -eu
: "${MARIS_APP_DB_PASSWORD:?MARIS_APP_DB_PASSWORD is required}"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -v pw="$MARIS_APP_DB_PASSWORD" -v db="$POSTGRES_DB" <<'SQL'
CREATE ROLE maris_app LOGIN PASSWORD :'pw' NOSUPERUSER NOBYPASSRLS;
GRANT CONNECT ON DATABASE :"db" TO maris_app;
-- B2B partner portal (migration 0051): created here too so a backup restores on a fresh volume.
CREATE ROLE maris_partner NOLOGIN NOSUPERUSER NOBYPASSRLS;
GRANT maris_partner TO maris_app WITH INHERIT FALSE, SET TRUE;
SQL
