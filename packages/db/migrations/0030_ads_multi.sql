-- Sprint 30 (Phase 8): Google Ads and TikTok Ads in the Ads Command Center (spec Part 16 Google
-- Ads, Part 17 TikTok Ads, Part 19 multi-platform ads), and the shared publishing calendar (M16).
-- MARIS reads ad accounts, campaigns and daily figures of Google Ads (through a Google account on
-- the Google Center with the "Google Ads" service and the tenant's developer token from the
-- Secret Vault) and of TikTok Ads (through a TikTok for Business app the business creates, signed
-- in once per advertiser owner). Nothing is changed on Google Ads or TikTok Ads from this sprint.
-- Reading and managing reuse the ads.read and ads.manage permissions of Sprint 25.

CREATE SCHEMA IF NOT EXISTS ads;

-- Per tenant: the Secret Vault name of the Google Ads developer token, and the TikTok for
-- Business app (its secret is in the Secret Vault too).
CREATE TABLE ads.settings (
  tenant_id                  uuid PRIMARY KEY REFERENCES identity.tenants(id),
  google_dev_token_secret    text CHECK (google_dev_token_secret ~ '^[a-zA-Z0-9._-]{1,100}$'),
  tiktok_app_id              text CHECK (tiktok_app_id ~ '^[0-9]{5,30}$'),
  tiktok_secret_name         text CHECK (tiktok_secret_name ~ '^[a-zA-Z0-9._-]{1,100}$'),
  updated_by                 uuid NOT NULL REFERENCES identity.users(id),
  updated_at                 timestamptz NOT NULL DEFAULT now()
);

-- One TikTok for Business sign-in: a long-lived access token (sealed) for the advertisers the
-- person allowed.
CREATE TABLE ads.tiktok_auths (
  id              uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL REFERENCES identity.tenants(id),
  token_sealed    text,
  advertiser_ids  text[] NOT NULL DEFAULT '{}',
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'invalid', 'removed')),
  error           text CHECK (length(error) <= 500),
  connected_by    uuid NOT NULL REFERENCES identity.users(id),
  connected_at    timestamptz NOT NULL DEFAULT now()
);

-- An ad account of Google Ads (customer id, 10 digits) or TikTok Ads (advertiser id).
CREATE TABLE ads.accounts (
  id                    uuid PRIMARY KEY,
  tenant_id             uuid NOT NULL REFERENCES identity.tenants(id),
  platform              text NOT NULL CHECK (platform IN ('google_ads', 'tiktok_ads')),
  external_id           text NOT NULL CHECK (external_id ~ '^[0-9]{1,30}$'),
  name                  text NOT NULL CHECK (length(name) BETWEEN 1 AND 300),
  currency              text CHECK (currency ~ '^[A-Z]{3}$'),
  time_zone             text CHECK (length(time_zone) <= 60),
  -- What the platform says about the account (ENABLED, SUSPENDED, STATUS_ENABLE...).
  platform_status       text CHECK (length(platform_status) <= 60),
  -- Google Ads: read through this Google connection; login_customer_id is the manager account
  -- the access goes through, when there is one.
  google_connection_id  uuid REFERENCES google.connections(id),
  login_customer_id     text CHECK (login_customer_id ~ '^[0-9]{10}$'),
  -- TikTok Ads: read with this sign-in.
  tiktok_auth_id        uuid REFERENCES ads.tiktok_auths(id),
  enabled               boolean NOT NULL DEFAULT true,
  synced_at             timestamptz,
  sync_error            text CHECK (length(sync_error) <= 500),
  created_by            uuid NOT NULL REFERENCES identity.users(id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  removed_at            timestamptz,
  CHECK ((platform = 'google_ads') = (google_connection_id IS NOT NULL)),
  CHECK ((platform = 'tiktok_ads') = (tiktok_auth_id IS NOT NULL))
);
CREATE UNIQUE INDEX ads_accounts_live ON ads.accounts (tenant_id, platform, external_id)
  WHERE removed_at IS NULL;

-- Campaigns of an account, as the platform lists them.
CREATE TABLE ads.campaigns (
  id            uuid PRIMARY KEY,
  tenant_id     uuid NOT NULL REFERENCES identity.tenants(id),
  account_id    uuid NOT NULL REFERENCES ads.accounts(id),
  external_id   text NOT NULL CHECK (external_id ~ '^[0-9]{1,30}$'),
  name          text NOT NULL CHECK (length(name) BETWEEN 1 AND 400),
  -- Google: ENABLED, PAUSED; TikTok: ENABLE, DISABLE (operation status).
  status        text NOT NULL CHECK (status ~ '^[A-Z_]{1,60}$'),
  -- Google: advertising channel (SEARCH, PERFORMANCE_MAX...); TikTok: objective.
  channel       text CHECK (length(channel) <= 60),
  -- Daily budget in the account currency, major units; null when there is none.
  daily_budget  numeric(18, 2) CHECK (daily_budget >= 0),
  present       boolean NOT NULL DEFAULT true,
  synced_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, external_id)
);

-- Daily figures of a campaign, on the date of the account's time zone. Conversions and their
-- value are what the platform reports, not revenue received.
CREATE TABLE ads.campaign_daily (
  campaign_id       uuid NOT NULL REFERENCES ads.campaigns(id),
  tenant_id         uuid NOT NULL REFERENCES identity.tenants(id),
  account_id        uuid NOT NULL REFERENCES ads.accounts(id),
  day               date NOT NULL,
  spend             numeric(18, 2) NOT NULL DEFAULT 0 CHECK (spend >= 0),
  impressions       bigint NOT NULL DEFAULT 0 CHECK (impressions >= 0),
  clicks            bigint NOT NULL DEFAULT 0 CHECK (clicks >= 0),
  conversions       numeric(14, 2) NOT NULL DEFAULT 0 CHECK (conversions >= 0),
  conversion_value  numeric(18, 2) NOT NULL DEFAULT 0 CHECK (conversion_value >= 0),
  PRIMARY KEY (campaign_id, day)
);
CREATE INDEX ads_campaign_daily_account ON ads.campaign_daily (tenant_id, account_id, day);

-- The reader lists accounts across tenants (app.system = 'ads_sync'), then reads each one in its
-- tenant.
ALTER TABLE ads.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE ads.settings FORCE ROW LEVEL SECURITY;
CREATE POLICY settings_access ON ads.settings
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

ALTER TABLE ads.tiktok_auths ENABLE ROW LEVEL SECURITY;
ALTER TABLE ads.tiktok_auths FORCE ROW LEVEL SECURITY;
CREATE POLICY tiktok_auths_access ON ads.tiktok_auths
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

ALTER TABLE ads.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ads.accounts FORCE ROW LEVEL SECURITY;
CREATE POLICY accounts_access ON ads.accounts
  USING (tenant_id = maris_ctx.tenant_id() OR current_setting('app.system', true) = 'ads_sync')
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

ALTER TABLE ads.campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE ads.campaigns FORCE ROW LEVEL SECURITY;
CREATE POLICY campaigns_access ON ads.campaigns
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

ALTER TABLE ads.campaign_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE ads.campaign_daily FORCE ROW LEVEL SECURITY;
CREATE POLICY campaign_daily_access ON ads.campaign_daily
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

GRANT USAGE ON SCHEMA ads TO maris_app;
GRANT SELECT, INSERT, UPDATE ON ads.settings TO maris_app;
GRANT SELECT, INSERT, UPDATE ON ads.tiktok_auths TO maris_app;
GRANT SELECT, INSERT, UPDATE ON ads.accounts TO maris_app;
GRANT SELECT, INSERT, UPDATE ON ads.campaigns TO maris_app;
GRANT SELECT, INSERT, UPDATE ON ads.campaign_daily TO maris_app;
