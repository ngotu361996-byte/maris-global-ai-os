-- Sprint 32 (Phase 9): costs and profit in MARIS Business Intelligence (spec Part 21, M27).
-- Cost of goods comes from a unit cost per SKU that the business enters (each with the day it
-- starts to apply, so old orders keep their old cost). Platform fees and shipping costs are set
-- per store. Operating costs are entered as expenses spread over the days they cover. Ad spend is
-- read from the Meta, Google Ads and TikTok Ads figures MARIS already keeps. Profit is worked out by
-- versioned formulas, like revenue; no AI takes part.

-- Platform fee (a share of net revenue and an amount per order) and the shipping MARIS pays per
-- order, per store.
ALTER TABLE finance.store_settings
  ALTER COLUMN counted SET DEFAULT true,
  ADD COLUMN fee_percent              numeric(5, 2) NOT NULL DEFAULT 0 CHECK (fee_percent BETWEEN 0 AND 100),
  ADD COLUMN fee_per_order            numeric(16, 2) NOT NULL DEFAULT 0 CHECK (fee_per_order >= 0),
  ADD COLUMN shipping_cost_per_order  numeric(16, 2) NOT NULL DEFAULT 0 CHECK (shipping_cost_per_order >= 0);

-- Profit formulas are versioned the same way as revenue formulas.
ALTER TABLE finance.formulas DROP CONSTRAINT formulas_key_check;
ALTER TABLE finance.formulas ADD CONSTRAINT formulas_key_check
  CHECK (key IN ('gross_revenue', 'net_revenue', 'gross_profit', 'profit'));

-- What one unit of a SKU costs the business, from a day on. The newest row on or before an order's
-- day applies.
CREATE TABLE finance.unit_costs (
  id              uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL REFERENCES identity.tenants(id),
  -- As commerce.variants.sku_norm: no spaces, capitals.
  sku_norm        text NOT NULL CHECK (sku_norm ~ '^[^\s]{1,200}$'),
  sku             text NOT NULL CHECK (length(sku) BETWEEN 1 AND 200),
  cost            numeric(16, 2) NOT NULL CHECK (cost >= 0),
  currency        text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  effective_from  date NOT NULL,
  set_by          uuid NOT NULL REFERENCES identity.users(id),
  set_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, sku_norm, currency, effective_from)
);

-- An operating cost (rent, salaries...), spread evenly over the days it covers.
CREATE TABLE finance.expenses (
  id           uuid PRIMARY KEY,
  tenant_id    uuid NOT NULL REFERENCES identity.tenants(id),
  category     text NOT NULL CHECK (category IN
    ('rent', 'salary', 'utilities', 'software', 'logistics', 'marketing', 'other')),
  description  text NOT NULL CHECK (length(description) BETWEEN 1 AND 300),
  amount       numeric(16, 2) NOT NULL CHECK (amount > 0),
  currency     text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  day_from     date NOT NULL,
  day_to       date NOT NULL,
  created_by   uuid NOT NULL REFERENCES identity.users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  deleted_by   uuid REFERENCES identity.users(id),
  deleted_at   timestamptz,
  CHECK (day_from <= day_to AND day_to - day_from < 400),
  CHECK ((deleted_at IS NULL) = (deleted_by IS NULL))
);
CREATE INDEX finance_expenses_tenant ON finance.expenses (tenant_id, day_from) WHERE deleted_at IS NULL;

ALTER TABLE finance.unit_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance.unit_costs FORCE ROW LEVEL SECURITY;
CREATE POLICY unit_costs_access ON finance.unit_costs
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

ALTER TABLE finance.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance.expenses FORCE ROW LEVEL SECURITY;
CREATE POLICY expenses_access ON finance.expenses
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON finance.unit_costs TO maris_app;
-- Expenses are removed by marking them deleted, so the record stays.
GRANT SELECT, INSERT, UPDATE ON finance.expenses TO maris_app;
