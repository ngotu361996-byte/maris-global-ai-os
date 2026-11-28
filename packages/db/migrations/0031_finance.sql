-- Sprint 31 (Phase 9): revenue in MARIS Business Intelligence (spec Part 21, M27).
-- MARIS counts revenue from the orders of the Shopify and POSCake stores it reads (Sprint 28).
-- Revenue is worked out by formulas the business can change; each change is a new version and
-- the old ones are kept. Orders that appear in two stores (for example an order that POSCake
-- copied from Shopify) are counted once, and a store can be left out of revenue. Every order is
-- estimated, not yet reconciled or confirmed: a person confirms a period after checking it, and
-- MARIS keeps the totals they confirmed. No AI takes part in these sums.

INSERT INTO identity.permissions (key, description) VALUES
  ('finance.read', 'Xem doanh thu, lợi nhuận và báo cáo tài chính'),
  ('finance.manage', 'Sửa công thức tính, chọn nguồn doanh thu, xác nhận kỳ đã đối soát');

INSERT INTO identity.role_permissions (tenant_id, role_id, permission_key)
SELECT r.tenant_id, r.id, 'finance.read'
FROM identity.roles r
WHERE r.builtin AND r.key IN ('owner', 'administrator', 'manager')
ON CONFLICT DO NOTHING;

INSERT INTO identity.role_permissions (tenant_id, role_id, permission_key)
SELECT r.tenant_id, r.id, 'finance.manage'
FROM identity.roles r
WHERE r.builtin AND r.key IN ('owner', 'administrator')
ON CONFLICT DO NOTHING;

-- The money of an order, as the store reports it. NULL: not read yet (orders read before this
-- sprint until they are read again); MARIS then estimates from the items and the total.
ALTER TABLE commerce.orders
  ADD COLUMN subtotal          numeric(16, 2),
  ADD COLUMN discount          numeric(16, 2),
  ADD COLUMN shipping          numeric(16, 2),
  ADD COLUMN tax               numeric(16, 2),
  ADD COLUMN refunded          numeric(16, 2),
  ADD COLUMN financial_status  text CHECK (financial_status IN
    ('pending', 'paid', 'partially_paid', 'refunded', 'partially_refunded', 'voided', 'other')),
  ADD COLUMN cancelled_at      timestamptz;

-- Read the recent orders again so they get these amounts (the first read covers 60 days).
UPDATE commerce.stores SET orders_cursor = NULL WHERE status <> 'removed';

CREATE SCHEMA IF NOT EXISTS finance;

-- Whether a store's orders count as revenue. No row: they count.
CREATE TABLE finance.store_settings (
  store_id    uuid PRIMARY KEY REFERENCES commerce.stores(id),
  tenant_id   uuid NOT NULL REFERENCES identity.tenants(id),
  counted     boolean NOT NULL,
  updated_by  uuid NOT NULL REFERENCES identity.users(id),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Versions of a revenue formula. No row: MARIS's built-in formula (version 0). The newest
-- version is the one in use; older ones are kept.
CREATE TABLE finance.formulas (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES identity.tenants(id),
  key         text NOT NULL CHECK (key IN ('gross_revenue', 'net_revenue')),
  version     integer NOT NULL CHECK (version >= 1),
  expression  text NOT NULL CHECK (length(expression) BETWEEN 1 AND 300),
  note        text CHECK (length(note) <= 500),
  created_by  uuid NOT NULL REFERENCES identity.users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, key, version)
);

-- Two orders MARIS took for one sale, that a person said are different sales (both count).
CREATE TABLE finance.not_duplicates (
  tenant_id   uuid NOT NULL REFERENCES identity.tenants(id),
  order_id    uuid NOT NULL REFERENCES commerce.orders(id),
  other_id    uuid NOT NULL REFERENCES commerce.orders(id),
  decided_by  uuid NOT NULL REFERENCES identity.users(id),
  decided_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (order_id, other_id),
  CHECK (order_id <> other_id)
);

-- A period a person checked and confirmed, with the totals they confirmed. Reopening keeps the
-- row (and why).
CREATE TABLE finance.closes (
  id             uuid PRIMARY KEY,
  tenant_id      uuid NOT NULL REFERENCES identity.tenants(id),
  day_from       date NOT NULL,
  day_to         date NOT NULL,
  -- [{currency, orders, gross, net}]
  totals         jsonb NOT NULL,
  -- {gross_revenue: version, net_revenue: version}
  formula_versions jsonb NOT NULL,
  note           text CHECK (length(note) <= 500),
  confirmed_by   uuid NOT NULL REFERENCES identity.users(id),
  confirmed_at   timestamptz NOT NULL DEFAULT now(),
  reopened_by    uuid REFERENCES identity.users(id),
  reopened_at    timestamptz,
  reopen_reason  text CHECK (length(reopen_reason) <= 500),
  CHECK (day_from <= day_to AND day_to - day_from < 400),
  CHECK ((reopened_at IS NULL) = (reopened_by IS NULL))
);
CREATE INDEX finance_closes_tenant ON finance.closes (tenant_id, day_from);

ALTER TABLE finance.store_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance.store_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY store_settings_access ON finance.store_settings
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

ALTER TABLE finance.formulas ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance.formulas FORCE ROW LEVEL SECURITY;
CREATE POLICY formulas_access ON finance.formulas
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

ALTER TABLE finance.not_duplicates ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance.not_duplicates FORCE ROW LEVEL SECURITY;
CREATE POLICY not_duplicates_access ON finance.not_duplicates
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

ALTER TABLE finance.closes ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance.closes FORCE ROW LEVEL SECURITY;
CREATE POLICY closes_access ON finance.closes
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

GRANT USAGE ON SCHEMA finance TO maris_app;
GRANT SELECT, INSERT, UPDATE ON finance.store_settings TO maris_app;
-- Formula versions are only added, never changed.
GRANT SELECT, INSERT ON finance.formulas TO maris_app;
GRANT SELECT, INSERT, DELETE ON finance.not_duplicates TO maris_app;
GRANT SELECT, INSERT, UPDATE ON finance.closes TO maris_app;
