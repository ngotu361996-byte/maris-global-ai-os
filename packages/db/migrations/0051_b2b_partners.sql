-- B2B Engine V1.0 (GĐ07.4.9), Sprint B1: partner registration, verification and approval
-- (modules M01–M06, M63). Design: docs/b2b/. Nothing here reaches Shopify or any outside service.
--
-- Two ways in, kept apart:
--   * Staff of the tenant (maris_app, RLS by tenant_id) manage partners with b2b.* permissions.
--   * People of a partner company are NOT tenant members. Their requests run under the role
--     maris_partner (SET LOCAL ROLE), which can read only the views of schema b2b_portal. Each
--     view keeps only the rows of the company in context (maris_ctx.partner_company_id()) or of
--     the signed-in user. maris_partner has no right on any table, so a bug in the API cannot
--     show a partner cost prices, other partners or anything outside the portal views.

INSERT INTO identity.permissions (key, description) VALUES
  ('b2b.read', 'Xem đối tác B2B (đại lý, nhà phân phối, OEM) và hồ sơ của họ'),
  ('b2b.manage', 'Mở cổng đăng ký đối tác, thêm chi nhánh, ghi kết quả xác minh, chuyển hồ sơ sang xét duyệt'),
  ('b2b.approve', 'Duyệt, từ chối, tạm ngưng hoặc mở lại đối tác B2B');

INSERT INTO identity.role_permissions (tenant_id, role_id, permission_key)
SELECT r.tenant_id, r.id, p.key
FROM identity.roles r
CROSS JOIN (VALUES ('b2b.read'), ('b2b.manage'), ('b2b.approve')) AS p(key)
WHERE r.builtin AND r.key IN ('owner', 'administrator')
ON CONFLICT DO NOTHING;

INSERT INTO identity.role_permissions (tenant_id, role_id, permission_key)
SELECT r.tenant_id, r.id, 'b2b.read'
FROM identity.roles r
WHERE r.builtin AND r.key = 'manager'
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION maris_ctx.partner_company_id() RETURNS uuid
  LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.partner_company_id', true), '')::uuid $$;

CREATE SCHEMA IF NOT EXISTS b2b;
CREATE SCHEMA IF NOT EXISTS b2b_portal;

-- The tenant's public registration page: a link with this key, open or closed.
CREATE TABLE b2b.portal_settings (
  tenant_id          uuid PRIMARY KEY REFERENCES identity.tenants(id),
  portal_key         text NOT NULL UNIQUE CHECK (portal_key ~ '^[A-Za-z0-9_-]{16,64}$'),
  registration_open  boolean NOT NULL DEFAULT false,
  updated_by         uuid NOT NULL REFERENCES identity.users(id),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

-- A partner business (M01, M02): a dealer, distributor, exclusive partner, affiliate or OEM client.
CREATE TABLE b2b.companies (
  id            uuid PRIMARY KEY,
  tenant_id     uuid NOT NULL REFERENCES identity.tenants(id),
  legal_name    text NOT NULL CHECK (length(legal_name) BETWEEN 1 AND 200),
  trade_name    text CHECK (length(trade_name) BETWEEN 1 AND 200),
  country       text NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
  tax_id        text CHECK (length(tax_id) BETWEEN 1 AND 50),
  entity_type   text NOT NULL
                CHECK (entity_type IN ('dealer', 'distributor', 'exclusive', 'affiliate', 'oem_client')),
  website       text CHECK (length(website) <= 300),
  phone         text CHECK (length(phone) <= 40),
  email         text CHECK (length(email) <= 254),
  address       text CHECK (length(address) <= 500),
  -- submitted: registered, waiting; verifying: staff checking papers; approved: may use the
  -- portal; rejected: closed; suspended: approved before, blocked now.
  status        text NOT NULL DEFAULT 'submitted'
                CHECK (status IN ('submitted', 'verifying', 'approved', 'rejected', 'suspended')),
  -- What the partner is told about the last decision.
  status_note   text CHECK (length(status_note) <= 1000),
  registered_by uuid REFERENCES identity.users(id),
  reviewed_by   uuid REFERENCES identity.users(id),
  decided_by    uuid REFERENCES identity.users(id),
  decided_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  version       integer NOT NULL DEFAULT 1
);
CREATE INDEX b2b_companies_list ON b2b.companies (tenant_id, status, created_at DESC);
CREATE UNIQUE INDEX b2b_companies_tax ON b2b.companies (tenant_id, country, tax_id)
  WHERE tax_id IS NOT NULL AND status <> 'rejected';

-- A branch or warehouse of a partner (M03).
CREATE TABLE b2b.company_locations (
  id           uuid PRIMARY KEY,
  tenant_id    uuid NOT NULL REFERENCES identity.tenants(id),
  company_id   uuid NOT NULL REFERENCES b2b.companies(id),
  name         text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  country      text NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
  region       text CHECK (length(region) BETWEEN 1 AND 200),
  address      text CHECK (length(address) <= 500),
  is_default   boolean NOT NULL DEFAULT false,
  created_by   uuid REFERENCES identity.users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  archived_at  timestamptz
);
CREATE INDEX b2b_locations_company ON b2b.company_locations (company_id) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX b2b_locations_default ON b2b.company_locations (company_id)
  WHERE is_default AND archived_at IS NULL;

-- A person of a partner company and what they may do there. location_ids empty: every branch.
CREATE TABLE b2b.company_users (
  tenant_id     uuid NOT NULL REFERENCES identity.tenants(id),
  company_id    uuid NOT NULL REFERENCES b2b.companies(id),
  user_id       uuid NOT NULL REFERENCES identity.users(id),
  role          text NOT NULL CHECK (role IN ('owner', 'buyer', 'finance', 'marketing', 'viewer')),
  location_ids  uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(location_ids) <= 200),
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'removed')),
  created_by    uuid REFERENCES identity.users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, user_id)
);
CREATE INDEX b2b_company_users_user ON b2b.company_users (user_id) WHERE status = 'active';

-- A check of a partner's papers (M05). Rows are only added: the newest of each kind counts.
CREATE TABLE b2b.verifications (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES identity.tenants(id),
  company_id  uuid NOT NULL REFERENCES b2b.companies(id),
  kind        text NOT NULL CHECK (kind IN ('business_license', 'tax_id', 'address', 'bank', 'reference')),
  result      text NOT NULL CHECK (result IN ('passed', 'failed')),
  note        text NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
  checked_by  uuid NOT NULL REFERENCES identity.users(id),
  checked_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX b2b_verifications_company ON b2b.verifications (company_id, kind, checked_at DESC);

CREATE OR REPLACE FUNCTION b2b.append_only() RETURNS trigger
  LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER verifications_append_only BEFORE UPDATE OR DELETE ON b2b.verifications
  FOR EACH ROW EXECUTE FUNCTION b2b.append_only();

-- ---------- Row-Level Security (staff path) ----------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['portal_settings', 'companies', 'company_locations', 'company_users', 'verifications'] LOOP
    EXECUTE format('ALTER TABLE b2b.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE b2b.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON b2b.%I USING (tenant_id = maris_ctx.tenant_id()) WITH CHECK (tenant_id = maris_ctx.tenant_id())',
      t || '_access', t);
  END LOOP;
END $$;

-- ---------- Partner portal (maris_partner path) ----------
-- The views run with their owner's rights; each keeps only the rows of the context it is read in.

-- Every company the signed-in person belongs to, in any tenant (to choose one).
CREATE VIEW b2b_portal.my_companies WITH (security_barrier = true) AS
SELECT c.id AS company_id, c.tenant_id, t.name AS tenant_name, c.legal_name, c.trade_name, c.country,
       c.entity_type, c.status, cu.role, cu.location_ids
FROM b2b.company_users cu
JOIN b2b.companies c ON c.id = cu.company_id AND c.tenant_id = cu.tenant_id
JOIN identity.tenants t ON t.id = c.tenant_id AND t.deleted_at IS NULL
WHERE cu.user_id = maris_ctx.user_id() AND cu.status = 'active';

-- The company in context.
CREATE VIEW b2b_portal.company WITH (security_barrier = true) AS
SELECT c.id, c.legal_name, c.trade_name, c.country, c.tax_id, c.entity_type, c.website, c.phone, c.email,
       c.address, c.status, c.status_note, c.created_at, c.decided_at
FROM b2b.companies c
WHERE c.id = maris_ctx.partner_company_id() AND c.tenant_id = maris_ctx.tenant_id();

CREATE VIEW b2b_portal.locations WITH (security_barrier = true) AS
SELECT l.id, l.name, l.country, l.region, l.address, l.is_default
FROM b2b.company_locations l
WHERE l.company_id = maris_ctx.partner_company_id() AND l.tenant_id = maris_ctx.tenant_id()
  AND l.archived_at IS NULL;

CREATE VIEW b2b_portal.members WITH (security_barrier = true) AS
SELECT cu.user_id, u.display_name, u.email, cu.role, cu.location_ids, cu.created_at
FROM b2b.company_users cu
JOIN identity.users u ON u.id = cu.user_id
WHERE cu.company_id = maris_ctx.partner_company_id() AND cu.tenant_id = maris_ctx.tenant_id()
  AND cu.status = 'active';

-- The tenant behind an open registration link, for a visitor who has no session yet.
CREATE OR REPLACE FUNCTION b2b.portal_tenant(key text)
  RETURNS TABLE (tenant_id uuid, tenant_name text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  SELECT s.tenant_id, t.name
  FROM b2b.portal_settings s
  JOIN identity.tenants t ON t.id = s.tenant_id AND t.deleted_at IS NULL
  WHERE s.portal_key = key AND s.registration_open
$$;
REVOKE ALL ON FUNCTION b2b.portal_tenant(text) FROM PUBLIC;

-- ---------- roles and grants ----------
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'maris_partner') THEN
    CREATE ROLE maris_partner NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'maris_app') THEN
    RAISE EXCEPTION 'Role maris_app must exist before migrating (see infra/postgres-init.sql)';
  END IF;
END $$;

-- maris_app may switch to maris_partner for one transaction, but does not inherit its rights.
GRANT maris_partner TO maris_app WITH INHERIT FALSE, SET TRUE;

GRANT USAGE ON SCHEMA b2b TO maris_app;
GRANT EXECUTE ON FUNCTION maris_ctx.partner_company_id() TO maris_app, maris_partner;
GRANT EXECUTE ON FUNCTION b2b.portal_tenant(text) TO maris_app;
GRANT SELECT, INSERT, UPDATE ON b2b.portal_settings, b2b.companies, b2b.company_locations, b2b.company_users
  TO maris_app;
GRANT SELECT, INSERT ON b2b.verifications TO maris_app;

GRANT USAGE ON SCHEMA maris_ctx, b2b_portal TO maris_partner;
GRANT EXECUTE ON FUNCTION maris_ctx.tenant_id(), maris_ctx.user_id() TO maris_partner;
GRANT SELECT ON b2b_portal.my_companies, b2b_portal.company, b2b_portal.locations, b2b_portal.members
  TO maris_partner;
