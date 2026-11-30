-- Sprint 49 (Phase 13): the DEMO for the system owner's acceptance. A tenant can be marked DEMO
-- (sample data, shown with a DEMO label in every screen), and the Acceptance Center records, for
-- each of the 40 centers of spec Part 05, whether the owner accepted it after trying it, with a
-- note. Each verdict is audited; the list of centers itself lives in the code (contracts).

ALTER TABLE identity.tenants ADD COLUMN is_demo boolean NOT NULL DEFAULT false;

CREATE SCHEMA IF NOT EXISTS demo;

INSERT INTO identity.permissions (key, description) VALUES
  ('acceptance.manage', 'Ghi kết quả nghiệm thu từng trung tâm của bản DEMO');

INSERT INTO identity.role_permissions (tenant_id, role_id, permission_key)
SELECT r.tenant_id, r.id, 'acceptance.manage'
FROM identity.roles r
WHERE r.builtin AND r.key IN ('owner', 'administrator')
ON CONFLICT DO NOTHING;

CREATE TABLE demo.acceptance (
  tenant_id   uuid NOT NULL REFERENCES identity.tenants(id),
  center      text NOT NULL CHECK (center ~ '^M(0[1-9]|[1-3][0-9]|40)$'),
  status      text NOT NULL CHECK (status IN ('pass', 'fail', 'skip')),
  note        text NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  decided_by  uuid NOT NULL REFERENCES identity.users(id),
  decided_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, center)
);

ALTER TABLE demo.acceptance ENABLE ROW LEVEL SECURITY;
ALTER TABLE demo.acceptance FORCE ROW LEVEL SECURITY;
CREATE POLICY acceptance_access ON demo.acceptance
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

GRANT USAGE ON SCHEMA demo TO maris_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON demo.acceptance TO maris_app;
