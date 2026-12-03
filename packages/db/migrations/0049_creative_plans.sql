-- Sprint 84 (Media AI, the AI Creative Director): a plan the AI proposed is kept, so a person can
-- come back to it after leaving the page and tick the steps they have done. The steps are what was
-- shown to the person when the plan was made (tool, file, note, cost estimate) plus the tick.

CREATE TABLE content.creative_plans (
  id             uuid PRIMARY KEY,
  tenant_id      uuid NOT NULL REFERENCES identity.tenants(id),
  request        text NOT NULL CHECK (char_length(request) <= 1000),
  folder_id      uuid REFERENCES content.folders(id) ON DELETE SET NULL,
  summary        text NOT NULL CHECK (char_length(summary) <= 600),
  steps          jsonb NOT NULL CHECK (jsonb_typeof(steps) = 'array'),
  total_usd      numeric(10, 3) NOT NULL,
  unpriced       integer NOT NULL,
  total_minutes  integer NOT NULL,
  dropped        integer NOT NULL,
  assets         integer NOT NULL,
  model          text NOT NULL CHECK (char_length(model) <= 200),
  created_by     uuid NOT NULL REFERENCES identity.users(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX creative_plans_newest ON content.creative_plans (tenant_id, created_at DESC, id DESC);

ALTER TABLE content.creative_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE content.creative_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY creative_plans_access ON content.creative_plans
  USING (tenant_id = maris_ctx.tenant_id()) WITH CHECK (tenant_id = maris_ctx.tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON content.creative_plans TO maris_app;
