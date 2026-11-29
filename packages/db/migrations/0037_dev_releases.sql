-- Sprint 38 (Phase 10): self-upgrade with approval, Approval Center and Release Manager of the AI
-- Development Studio (spec Part 28, 30). A workspace whose work is committed is submitted as an
-- upgrade: MARIS freezes its commit, classifies it (level 1: configuration, prompts, workflows,
-- agents, documents; 2: plugins, skills, connectors; 3: core, database, backend, security) and
-- runs its checks (security scan, tests of that exact code, cross-check, cost). People with
-- dev.approve approve or reject it; level 3 cannot be released without an approval and passing
-- checks. A release merges the frozen commit into the base branch with a merge commit, tags and
-- signs it (Ed25519), and pushes it; a rollback reverts that merge. The AI has no part in any of
-- this: approving and releasing are only done by people through the API.

INSERT INTO identity.permissions (key, description) VALUES
  ('dev.approve', 'Duyệt, phát hành và hoàn tác bản nâng cấp trong AI Development Studio');

INSERT INTO identity.role_permissions (tenant_id, role_id, permission_key)
SELECT r.tenant_id, r.id, 'dev.approve'
FROM identity.roles r
WHERE r.builtin AND r.key IN ('owner', 'administrator')
ON CONFLICT DO NOTHING;

CREATE TABLE dev.upgrades (
  id              uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL REFERENCES identity.tenants(id),
  repo_id         uuid NOT NULL REFERENCES dev.repositories(id),
  workspace_id    uuid NOT NULL REFERENCES dev.workspaces(id),
  title           text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  description     text NOT NULL DEFAULT '' CHECK (length(description) <= 8000),
  -- Computed from the changed files; a person can only raise it.
  level           integer NOT NULL CHECK (level BETWEEN 1 AND 3),
  computed_level  integer NOT NULL CHECK (computed_level BETWEEN 1 AND 3),
  status          text NOT NULL CHECK (status IN ('review', 'approved', 'rejected', 'released', 'rolled_back', 'withdrawn')),
  base_branch     text NOT NULL,
  base_commit     text NOT NULL CHECK (base_commit ~ '^[0-9a-f]{40,64}$'),
  head_commit     text NOT NULL CHECK (head_commit ~ '^[0-9a-f]{40,64}$'),
  tree_sha        text NOT NULL CHECK (tree_sha ~ '^[0-9a-f]{40,64}$'),
  -- [{path, state, added, removed, level, reason}]
  files           jsonb NOT NULL DEFAULT '[]',
  -- [{key, status: ok|warn|fail|info, label, detail}]
  checks          jsonb NOT NULL DEFAULT '[]',
  test_run_id     uuid REFERENCES dev.test_runs(id),
  cost_usd        numeric(14, 6) NOT NULL DEFAULT 0,
  created_by      uuid NOT NULL REFERENCES identity.users(id),
  decided_by      uuid REFERENCES identity.users(id),
  decided_at      timestamptz,
  decision_note   text CHECK (length(decision_note) <= 2000),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX dev_upgrades_tenant ON dev.upgrades (tenant_id, status, created_at DESC);
-- One upgrade under review per workspace.
CREATE UNIQUE INDEX dev_upgrades_one_open ON dev.upgrades (workspace_id) WHERE status IN ('review', 'approved');

-- The key a tenant signs its releases with. The private key is sealed by the Secret Vault.
CREATE TABLE dev.signing_keys (
  id              uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL REFERENCES identity.tenants(id),
  algorithm       text NOT NULL CHECK (algorithm = 'ed25519'),
  public_key      text NOT NULL,
  fingerprint     text NOT NULL,
  private_sealed  text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id)
);

CREATE TABLE dev.releases (
  id              uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL REFERENCES identity.tenants(id),
  repo_id         uuid NOT NULL REFERENCES dev.repositories(id),
  upgrade_id      uuid NOT NULL REFERENCES dev.upgrades(id),
  version         text NOT NULL CHECK (version ~ '^v[0-9]+\.[0-9]+\.[0-9]+$'),
  branch          text NOT NULL,
  -- The merge commit on the branch, and the branch head before it (where a rollback returns to).
  commit          text NOT NULL CHECK (commit ~ '^[0-9a-f]{40,64}$'),
  previous_commit text NOT NULL CHECK (previous_commit ~ '^[0-9a-f]{40,64}$'),
  notes           text NOT NULL CHECK (length(notes) <= 20000),
  manifest        jsonb NOT NULL,
  signature       text NOT NULL,
  key_id          uuid NOT NULL REFERENCES dev.signing_keys(id),
  pushed          boolean NOT NULL DEFAULT false,
  status          text NOT NULL CHECK (status IN ('released', 'rolled_back')),
  rollback_commit text CHECK (rollback_commit ~ '^[0-9a-f]{40,64}$'),
  rolled_back_by  uuid REFERENCES identity.users(id),
  rolled_back_at  timestamptz,
  created_by      uuid NOT NULL REFERENCES identity.users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (repo_id, version)
);
CREATE INDEX dev_releases_repo ON dev.releases (tenant_id, repo_id, created_at DESC);

ALTER TABLE dev.upgrades ENABLE ROW LEVEL SECURITY;
ALTER TABLE dev.upgrades FORCE ROW LEVEL SECURITY;
CREATE POLICY upgrades_access ON dev.upgrades
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

ALTER TABLE dev.signing_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE dev.signing_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY signing_keys_access ON dev.signing_keys
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

ALTER TABLE dev.releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE dev.releases FORCE ROW LEVEL SECURITY;
CREATE POLICY releases_access ON dev.releases
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

GRANT SELECT, INSERT, UPDATE ON dev.upgrades TO maris_app;
GRANT SELECT, INSERT ON dev.signing_keys TO maris_app;
GRANT SELECT, INSERT, UPDATE ON dev.releases TO maris_app;
