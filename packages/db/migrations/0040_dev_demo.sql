-- Sprint 48 (Phase 13): Build DEMO and preview (spec Part 30, steps 14 and 15). After a test run's
-- steps pass, the Code Runner starts the built application in its sandbox and a headless browser
-- takes a screenshot of each page named in the repository's test profile. The pages and their
-- HTTP status are kept on the run; the screenshots are files (one row each) that the people who
-- approve an upgrade look at before they decide.

-- [{index, page, status, ok, error}] or NULL when the run had no DEMO.
ALTER TABLE dev.test_runs ADD COLUMN demo jsonb;

CREATE TABLE dev.test_previews (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES identity.tenants(id),
  run_id      uuid NOT NULL REFERENCES dev.test_runs(id),
  idx         integer NOT NULL CHECK (idx BETWEEN 0 AND 7),
  size_bytes  integer NOT NULL CHECK (size_bytes > 0),
  sha256      text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  -- <tenant id>/<preview id> in the file storage.
  storage_key text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, idx)
);

ALTER TABLE dev.test_previews ENABLE ROW LEVEL SECURITY;
ALTER TABLE dev.test_previews FORCE ROW LEVEL SECURITY;
CREATE POLICY test_previews_access ON dev.test_previews
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

GRANT SELECT, INSERT ON dev.test_previews TO maris_app;
