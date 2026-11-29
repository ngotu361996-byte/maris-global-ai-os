-- Sprint 35 (Phase 10): source code repositories and the Git Manager of the AI Development Studio
-- (spec Part 28, 31, M36). A repository is a Git clone in MARIS's own work folder
-- (DEV_WORKSPACE_DIR), never the folder MARIS runs from. Every change is made in a workspace: a
-- Git worktree on its own branch (always named maris/...), so people and AIs never write over
-- each other's work and the default branch is never edited directly.

INSERT INTO identity.permissions (key, description) VALUES
  ('dev.read', 'Xem kho mã nguồn, file, thay đổi và lịch sử'),
  ('dev.write', 'Tạo nhánh làm việc, sửa file, commit trong AI Development Studio'),
  ('dev.manage', 'Thêm hoặc gỡ kho mã nguồn, đọc lại và đẩy nhánh lên kho từ xa');

INSERT INTO identity.role_permissions (tenant_id, role_id, permission_key)
SELECT r.tenant_id, r.id, p.key
FROM identity.roles r
CROSS JOIN (VALUES ('dev.read'), ('dev.write'), ('dev.manage')) AS p(key)
WHERE r.builtin AND r.key IN ('owner', 'administrator')
ON CONFLICT DO NOTHING;

CREATE SCHEMA IF NOT EXISTS dev;

-- A repository: cloned from a remote (https; the token, when needed, is a Secret Vault name) or
-- created empty in MARIS.
CREATE TABLE dev.repositories (
  id              uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL REFERENCES identity.tenants(id),
  name            text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  remote_url      text CHECK (length(remote_url) BETWEEN 1 AND 500),
  secret_name     text CHECK (secret_name ~ '^[a-z0-9][a-z0-9._-]{0,99}$'),
  default_branch  text NOT NULL CHECK (length(default_branch) BETWEEN 1 AND 200),
  status          text NOT NULL CHECK (status IN ('cloning', 'ready', 'failed')),
  error           text CHECK (length(error) <= 1000),
  fetched_at      timestamptz,
  created_by      uuid NOT NULL REFERENCES identity.users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  removed_at      timestamptz,
  CHECK (secret_name IS NULL OR remote_url IS NOT NULL)
);
CREATE UNIQUE INDEX dev_repositories_name ON dev.repositories (tenant_id, lower(name)) WHERE removed_at IS NULL;

-- A workspace: one Git worktree on its own branch, started from a base branch.
CREATE TABLE dev.workspaces (
  id              uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL REFERENCES identity.tenants(id),
  repo_id         uuid NOT NULL REFERENCES dev.repositories(id),
  title           text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  branch          text NOT NULL CHECK (branch ~ '^maris/[a-z0-9][a-z0-9-]{0,80}$'),
  base_branch     text NOT NULL CHECK (length(base_branch) BETWEEN 1 AND 200),
  base_commit     text NOT NULL CHECK (base_commit ~ '^[0-9a-f]{40,64}$'),
  status          text NOT NULL CHECK (status IN ('open', 'discarded')),
  pushed_commit   text CHECK (pushed_commit ~ '^[0-9a-f]{40,64}$'),
  pushed_at       timestamptz,
  created_by      uuid NOT NULL REFERENCES identity.users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  closed_at       timestamptz,
  UNIQUE (repo_id, branch)
);
CREATE INDEX dev_workspaces_repo ON dev.workspaces (tenant_id, repo_id, created_at DESC);

ALTER TABLE dev.repositories ENABLE ROW LEVEL SECURITY;
ALTER TABLE dev.repositories FORCE ROW LEVEL SECURITY;
CREATE POLICY repositories_access ON dev.repositories
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

ALTER TABLE dev.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE dev.workspaces FORCE ROW LEVEL SECURITY;
CREATE POLICY workspaces_access ON dev.workspaces
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

GRANT USAGE ON SCHEMA dev TO maris_app;
GRANT SELECT, INSERT, UPDATE ON dev.repositories TO maris_app;
GRANT SELECT, INSERT, UPDATE ON dev.workspaces TO maris_app;
