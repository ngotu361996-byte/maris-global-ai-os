-- B2B Engine V1.0 (GĐ07.4.9), Sprint B2: partner self-service and dealer tiers
-- (modules M02–M05, M07). Design: docs/b2b/. Nothing here reaches Shopify or any outside service.
--
--   * Partner papers: people of a partner upload their business licence, tax papers and the like.
--     The bytes live in file storage under a key MARIS builds; staff read them and record the
--     verification result against the paper. Papers are never deleted, a newer upload of the same
--     kind simply comes later.
--   * Partner invitations: the partner's owner invites colleagues by a one-time link (the token is
--     stored only as a SHA-256 hash), like tenant invitations.
--   * Dealer tiers: the tenant's tier list (silver, gold, diamond, ...) and the tier of each
--     company. Tiers carry no prices yet: price lists come in PHASE 07 and stay off LIVE.

-- ---------- partner papers ----------
CREATE TABLE b2b.documents (
  id           uuid PRIMARY KEY,
  tenant_id    uuid NOT NULL REFERENCES identity.tenants(id),
  company_id   uuid NOT NULL REFERENCES b2b.companies(id),
  kind         text NOT NULL CHECK (kind IN ('business_license', 'tax_id', 'address', 'bank', 'reference', 'other')),
  name         text NOT NULL CHECK (length(name) BETWEEN 1 AND 255),
  mime         text NOT NULL CHECK (length(mime) BETWEEN 3 AND 100),
  size_bytes   bigint NOT NULL CHECK (size_bytes > 0),
  sha256       text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  storage_key  text NOT NULL,
  uploaded_by  uuid NOT NULL REFERENCES identity.users(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX b2b_documents_company ON b2b.documents (company_id, created_at DESC);
CREATE TRIGGER documents_append_only BEFORE UPDATE OR DELETE ON b2b.documents
  FOR EACH ROW EXECUTE FUNCTION b2b.append_only();

-- A verification result may name the paper it was checked against.
ALTER TABLE b2b.verifications ADD COLUMN document_id uuid REFERENCES b2b.documents(id);

-- ---------- partner invitations ----------
CREATE TABLE b2b.company_invites (
  id           uuid PRIMARY KEY,
  tenant_id    uuid NOT NULL REFERENCES identity.tenants(id),
  company_id   uuid NOT NULL REFERENCES b2b.companies(id),
  email        text NOT NULL CHECK (email = lower(email) AND length(email) BETWEEN 3 AND 254),
  role         text NOT NULL CHECK (role IN ('buyer', 'finance', 'marketing', 'viewer')),
  token_hash   bytea NOT NULL UNIQUE,
  invited_by   uuid NOT NULL REFERENCES identity.users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  accepted_at  timestamptz,
  accepted_by  uuid REFERENCES identity.users(id),
  revoked_at   timestamptz
);
CREATE UNIQUE INDEX b2b_company_invites_open ON b2b.company_invites (company_id, email)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;

-- The invitee has no context yet: the only way to an invitation is its token hash.
CREATE OR REPLACE FUNCTION b2b.invite_by_token(p_token_hash bytea)
  RETURNS TABLE (id uuid, tenant_id uuid, company_id uuid, company_name text, company_status text,
                 email text, role text, expires_at timestamptz, accepted_at timestamptz, revoked_at timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  SELECT i.id, i.tenant_id, i.company_id, coalesce(c.trade_name, c.legal_name), c.status,
         i.email, i.role, i.expires_at, i.accepted_at, i.revoked_at
  FROM b2b.company_invites i
  JOIN b2b.companies c ON c.id = i.company_id AND c.tenant_id = i.tenant_id
  WHERE i.token_hash = p_token_hash
$$;
REVOKE ALL ON FUNCTION b2b.invite_by_token(bytea) FROM PUBLIC;

-- ---------- dealer tiers ----------
CREATE TABLE b2b.tiers (
  id           uuid PRIMARY KEY,
  tenant_id    uuid NOT NULL REFERENCES identity.tenants(id),
  key          text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  name         text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  rank         integer NOT NULL CHECK (rank BETWEEN 0 AND 1000),
  description  text NOT NULL DEFAULT '' CHECK (length(description) <= 1000),
  -- Conditions to move up or down (minimum yearly revenue, minimum orders...), checked by Zod.
  -- Shown to staff only; nothing moves a company between tiers automatically.
  rules        jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(rules) = 'object'),
  created_by   uuid NOT NULL REFERENCES identity.users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  archived_at  timestamptz,
  UNIQUE (tenant_id, key)
);

ALTER TABLE b2b.companies ADD COLUMN tier_id uuid REFERENCES b2b.tiers(id);
CREATE INDEX b2b_companies_tier ON b2b.companies (tier_id) WHERE tier_id IS NOT NULL;

-- ---------- Row-Level Security (staff path) ----------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['documents', 'company_invites', 'tiers'] LOOP
    EXECUTE format('ALTER TABLE b2b.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE b2b.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON b2b.%I USING (tenant_id = maris_ctx.tenant_id()) WITH CHECK (tenant_id = maris_ctx.tenant_id())',
      t || '_access', t);
  END LOOP;
END $$;

-- ---------- Partner portal (maris_partner path) ----------
-- The company in context, now with its tier's name (columns are only added at the end).
CREATE OR REPLACE VIEW b2b_portal.company WITH (security_barrier = true) AS
SELECT c.id, c.legal_name, c.trade_name, c.country, c.tax_id, c.entity_type, c.website, c.phone, c.email,
       c.address, c.status, c.status_note, c.created_at, c.decided_at, t.name AS tier_name
FROM b2b.companies c
LEFT JOIN b2b.tiers t ON t.id = c.tier_id AND t.tenant_id = c.tenant_id
WHERE c.id = maris_ctx.partner_company_id() AND c.tenant_id = maris_ctx.tenant_id();

-- The company's papers: what was sent, never the storage key.
CREATE VIEW b2b_portal.documents WITH (security_barrier = true) AS
SELECT d.id, d.kind, d.name, d.mime, d.size_bytes, d.created_at, u.display_name AS uploaded_by_name
FROM b2b.documents d
JOIN identity.users u ON u.id = d.uploaded_by
WHERE d.company_id = maris_ctx.partner_company_id() AND d.tenant_id = maris_ctx.tenant_id();

-- The company's invitations (the API shows them to the partner's owner only); never the token.
CREATE VIEW b2b_portal.invites WITH (security_barrier = true) AS
SELECT i.id, i.email, i.role, i.created_at, i.expires_at, i.accepted_at, i.revoked_at
FROM b2b.company_invites i
WHERE i.company_id = maris_ctx.partner_company_id() AND i.tenant_id = maris_ctx.tenant_id();

-- ---------- grants ----------
GRANT EXECUTE ON FUNCTION b2b.invite_by_token(bytea) TO maris_app;
GRANT SELECT, INSERT ON b2b.documents TO maris_app;
GRANT SELECT, INSERT, UPDATE ON b2b.company_invites, b2b.tiers TO maris_app;
GRANT SELECT ON b2b_portal.company, b2b_portal.documents, b2b_portal.invites TO maris_partner;
