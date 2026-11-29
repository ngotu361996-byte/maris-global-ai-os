-- Sprint 40 (Phase 11): Release Server and updates (spec Part 37). The system owner's install
-- publishes update packages (server, desktop, worker, code runner, plugin, skill) on the stable,
-- beta or DEMO channel, each with a version, changelog, checksum, signature, compatibility,
-- migration and rollback plans, test report and SBOM, and rolls them out to canary installs and a
-- share of the rest. A licensed install asks the issuer named in its license, checks the signature
-- with the key it trusts for licenses and the checksum of the file before anything is installed.

CREATE SCHEMA IF NOT EXISTS updates;

INSERT INTO identity.permissions (key, description) VALUES
  ('updates.read', 'Xem cập nhật phần mềm'),
  ('updates.manage', 'Kiểm tra, tải và chuẩn bị cài cập nhật cho bản cài này'),
  ('updates.publish', 'Phát hành gói cập nhật cho các bản cài khác (chủ hệ thống)');

INSERT INTO identity.role_permissions (tenant_id, role_id, permission_key)
SELECT r.tenant_id, r.id, p.key
FROM identity.roles r
CROSS JOIN (VALUES ('updates.read'), ('updates.manage'), ('updates.publish')) AS p(key)
WHERE r.builtin AND (r.key = 'owner' OR (r.key = 'administrator' AND p.key <> 'updates.publish'))
ON CONFLICT DO NOTHING;

-- Packages published by this install (the Release Server side).
CREATE TABLE updates.packages (
  id               uuid PRIMARY KEY,
  tenant_id        uuid NOT NULL REFERENCES identity.tenants(id),
  component        text NOT NULL CHECK (component IN ('server', 'desktop', 'worker', 'code_runner', 'plugin', 'skill')),
  name             text NOT NULL CHECK (name ~ '^[a-z0-9][a-z0-9._-]{0,79}$'),
  version          text NOT NULL CHECK (length(version) BETWEEN 5 AND 100),
  channel          text NOT NULL CHECK (channel IN ('stable', 'beta', 'demo')),
  status           text NOT NULL CHECK (status IN ('draft', 'published', 'withdrawn')),
  changelog        text NOT NULL DEFAULT '',
  compatibility    jsonb NOT NULL,
  migration_plan   text NOT NULL DEFAULT '',
  rollback_plan    text NOT NULL DEFAULT '',
  test_report      text NOT NULL DEFAULT '',
  sbom             jsonb NOT NULL DEFAULT '[]',
  file_name        text,
  file_size        bigint,
  file_sha256      text,
  storage_key      text,
  release_id       uuid REFERENCES dev.releases(id),
  manifest         jsonb,
  signature        text,
  key_fingerprint  text,
  rollout_percent  integer NOT NULL DEFAULT 0 CHECK (rollout_percent BETWEEN 0 AND 100),
  canary           jsonb NOT NULL DEFAULT '[]',
  paused           boolean NOT NULL DEFAULT false,
  withdrawn_at     timestamptz,
  withdrawn_by     uuid REFERENCES identity.users(id),
  withdraw_reason  text CHECK (length(withdraw_reason) <= 2000),
  created_by       uuid NOT NULL REFERENCES identity.users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  published_at     timestamptz,
  published_by     uuid REFERENCES identity.users(id)
);
-- One package per version of a component on a channel.
CREATE UNIQUE INDEX packages_version ON updates.packages (tenant_id, component, name, channel, version);
CREATE INDEX packages_tenant ON updates.packages (tenant_id, created_at DESC);

-- Installs that asked this Release Server, and what they run.
CREATE TABLE updates.installations (
  tenant_id        uuid NOT NULL REFERENCES identity.tenants(id),
  installation_id  uuid NOT NULL,
  license_id       uuid NOT NULL,
  channel          text NOT NULL CHECK (channel IN ('stable', 'beta', 'demo')),
  versions         jsonb NOT NULL DEFAULT '{}',
  -- Package ids last offered to it.
  offered          jsonb NOT NULL DEFAULT '[]',
  first_seen       timestamptz NOT NULL DEFAULT now(),
  last_seen        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, installation_id)
);

-- This install as a client: its channel and the last signed answer of its Release Server.
CREATE TABLE updates.client (
  tenant_id        uuid PRIMARY KEY REFERENCES identity.tenants(id),
  channel          text NOT NULL DEFAULT 'stable' CHECK (channel IN ('stable', 'beta', 'demo')),
  auto_download    boolean NOT NULL DEFAULT false,
  feed             jsonb,
  feed_signature   text,
  checked_at       timestamptz,
  check_ok         boolean,
  check_message    text,
  updated_at       timestamptz NOT NULL DEFAULT now()
);

-- Packages this install downloaded and checked.
CREATE TABLE updates.downloads (
  id               uuid PRIMARY KEY,
  tenant_id        uuid NOT NULL REFERENCES identity.tenants(id),
  package_id       uuid NOT NULL,
  manifest         jsonb NOT NULL,
  signature        text NOT NULL,
  storage_key      text,
  status           text NOT NULL CHECK (status IN ('verified', 'failed', 'ready', 'installed')),
  error            text,
  rollback         boolean NOT NULL DEFAULT false,
  previous_version text,
  downloaded_by    uuid REFERENCES identity.users(id),
  downloaded_at    timestamptz NOT NULL DEFAULT now(),
  ready_at         timestamptz,
  ready_by         uuid REFERENCES identity.users(id),
  installed_at     timestamptz
);
CREATE INDEX downloads_tenant ON updates.downloads (tenant_id, downloaded_at DESC);

ALTER TABLE updates.packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE updates.packages FORCE ROW LEVEL SECURITY;
CREATE POLICY packages_access ON updates.packages
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

ALTER TABLE updates.installations ENABLE ROW LEVEL SECURITY;
ALTER TABLE updates.installations FORCE ROW LEVEL SECURITY;
CREATE POLICY installations_access ON updates.installations
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

ALTER TABLE updates.client ENABLE ROW LEVEL SECURITY;
ALTER TABLE updates.client FORCE ROW LEVEL SECURITY;
CREATE POLICY client_access ON updates.client
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

ALTER TABLE updates.downloads ENABLE ROW LEVEL SECURITY;
ALTER TABLE updates.downloads FORCE ROW LEVEL SECURITY;
CREATE POLICY downloads_access ON updates.downloads
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

GRANT USAGE ON SCHEMA updates TO maris_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON updates.packages TO maris_app;
GRANT SELECT, INSERT, UPDATE ON updates.installations TO maris_app;
GRANT SELECT, INSERT, UPDATE ON updates.client TO maris_app;
GRANT SELECT, INSERT, UPDATE ON updates.downloads TO maris_app;
