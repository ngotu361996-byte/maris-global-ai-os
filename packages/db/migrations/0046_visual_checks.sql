-- Sprint 76 (Media AI, skill qa.visual): what an AI that looks at pictures found when it compared
-- an image item with the image it was made from. One row per version of an item; checking again
-- replaces the row. The findings are shown with the automatic quality checks as warnings, so a
-- person still decides.

CREATE TABLE content.visual_checks (
  item_id         uuid NOT NULL REFERENCES content.items(id) ON DELETE CASCADE,
  version         integer NOT NULL CHECK (version >= 1),
  tenant_id       uuid NOT NULL REFERENCES identity.tenants(id),
  source_asset_id uuid NOT NULL REFERENCES content.assets(id),
  verdict         text NOT NULL CHECK (verdict IN ('same', 'minor', 'changed')),
  -- [{ kind, note }], most important first.
  findings        jsonb NOT NULL CHECK (jsonb_typeof(findings) = 'array'),
  summary         text NOT NULL CHECK (char_length(summary) <= 1000),
  provider_id     uuid REFERENCES ai.providers(id) ON DELETE SET NULL,
  model           text NOT NULL CHECK (char_length(model) <= 200),
  created_by      uuid NOT NULL REFERENCES identity.users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, version)
);

ALTER TABLE content.visual_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE content.visual_checks FORCE ROW LEVEL SECURITY;
CREATE POLICY visual_checks_access ON content.visual_checks
  USING (tenant_id = maris_ctx.tenant_id()) WITH CHECK (tenant_id = maris_ctx.tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON content.visual_checks TO maris_app;
