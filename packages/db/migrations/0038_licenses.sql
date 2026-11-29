-- Sprint 39 (Phase 11): License Engine (spec Part 35). The system owner's install issues licenses:
-- signed documents (Ed25519) naming the customer, plan, validity, limits (users, devices, AI spend,
-- storage) and modules. Another install activates one; it trusts only the public keys it was given
-- at installation (MARIS_LICENSE_PUBLIC_KEYS, not in the database, so nobody on that install can
-- add a key). An online license checks in with its issuer, which records usage and can revoke it.

CREATE SCHEMA IF NOT EXISTS license;

INSERT INTO identity.permissions (key, description) VALUES
  ('license.manage', 'Kích hoạt, gỡ và kiểm tra bản quyền của bản cài này'),
  ('license.issue', 'Cấp và thu hồi bản quyền cho bản cài khác (chủ hệ thống)');

INSERT INTO identity.role_permissions (tenant_id, role_id, permission_key)
SELECT r.tenant_id, r.id, p.key
FROM identity.roles r
CROSS JOIN (VALUES ('license.manage'), ('license.issue')) AS p(key)
WHERE r.builtin AND (r.key = 'owner' OR (r.key = 'administrator' AND p.key = 'license.manage'))
ON CONFLICT DO NOTHING;

-- The key licenses are signed with. The private key is sealed by the Secret Vault.
CREATE TABLE license.issuer_keys (
  id              uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL REFERENCES identity.tenants(id),
  algorithm       text NOT NULL CHECK (algorithm = 'ed25519'),
  public_key      text NOT NULL,
  fingerprint     text NOT NULL,
  private_sealed  text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id)
);

-- Licenses this install issued.
CREATE TABLE license.issued (
  id              uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL REFERENCES identity.tenants(id),
  customer        text NOT NULL CHECK (length(customer) BETWEEN 1 AND 200),
  plan            text NOT NULL CHECK (length(plan) BETWEEN 1 AND 60),
  payload         jsonb NOT NULL,
  signature       text NOT NULL,
  key_id          uuid NOT NULL REFERENCES license.issuer_keys(id),
  note            text NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  status          text NOT NULL CHECK (status IN ('issued', 'revoked')),
  revoked_at      timestamptz,
  revoked_by      uuid REFERENCES identity.users(id),
  revoke_reason   text CHECK (length(revoke_reason) <= 2000),
  last_check_at   timestamptz,
  last_usage      jsonb,
  -- [{id, firstSeen, lastSeen}] of the installs that checked in with it.
  installations   jsonb NOT NULL DEFAULT '[]',
  created_by      uuid NOT NULL REFERENCES identity.users(id),
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX issued_tenant ON license.issued (tenant_id, created_at DESC);

-- The license activated on this install (one active at a time).
CREATE TABLE license.activations (
  id              uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL REFERENCES identity.tenants(id),
  license_id      uuid NOT NULL,
  payload         jsonb NOT NULL,
  signature       text NOT NULL,
  key_fingerprint text NOT NULL,
  text            text NOT NULL,
  status          text NOT NULL CHECK (status IN ('active', 'removed')),
  revoked_at      timestamptz,
  revoke_reason   text,
  checked_at      timestamptz,
  check_ok        boolean,
  check_message   text,
  activated_by    uuid NOT NULL REFERENCES identity.users(id),
  activated_at    timestamptz NOT NULL DEFAULT now(),
  removed_at      timestamptz
);
CREATE UNIQUE INDEX activations_one_active ON license.activations (tenant_id) WHERE status = 'active';

ALTER TABLE license.issuer_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE license.issuer_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY issuer_keys_access ON license.issuer_keys
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

ALTER TABLE license.issued ENABLE ROW LEVEL SECURITY;
ALTER TABLE license.issued FORCE ROW LEVEL SECURITY;
CREATE POLICY issued_access ON license.issued
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

ALTER TABLE license.activations ENABLE ROW LEVEL SECURITY;
ALTER TABLE license.activations FORCE ROW LEVEL SECURITY;
CREATE POLICY activations_access ON license.activations
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

GRANT USAGE ON SCHEMA license TO maris_app;
GRANT SELECT, INSERT ON license.issuer_keys TO maris_app;
GRANT SELECT, INSERT, UPDATE ON license.issued TO maris_app;
GRANT SELECT, INSERT, UPDATE ON license.activations TO maris_app;
