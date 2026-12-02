-- Sprint 77 (Media AI, skill vid.image_to_video): a cloud AI (Kling) makes a short video from an
-- image of the library. Making it takes minutes, so the row keeps the provider's task and where it
-- is; when the video is ready it is downloaded and becomes a draft item, which a person reviews
-- like any content.

CREATE TABLE content.video_generations (
  id             uuid PRIMARY KEY,
  tenant_id      uuid NOT NULL REFERENCES identity.tenants(id),
  asset_id       uuid NOT NULL REFERENCES content.assets(id),
  model          text NOT NULL CHECK (char_length(model) <= 60),
  resolution     text NOT NULL CHECK (resolution IN ('720p', '1080p')),
  duration_sec   integer NOT NULL CHECK (duration_sec BETWEEN 1 AND 60),
  prompt         text NOT NULL CHECK (char_length(prompt) <= 2000),
  title          text CHECK (char_length(title) <= 200),
  folder_id      uuid REFERENCES content.folders(id) ON DELETE SET NULL,
  status         text NOT NULL CHECK (status IN ('submitted', 'processing', 'succeeded', 'failed')),
  -- The provider's own id of the task.
  provider_task  text NOT NULL CHECK (char_length(provider_task) <= 200),
  message        text CHECK (char_length(message) <= 1000),
  item_id        uuid REFERENCES content.items(id) ON DELETE SET NULL,
  -- The estimate while it runs; what the provider billed for once it is done.
  cost_usd       numeric(10, 4),
  created_by     uuid NOT NULL REFERENCES identity.users(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX video_generations_asset
  ON content.video_generations (tenant_id, asset_id, created_at DESC);

ALTER TABLE content.video_generations ENABLE ROW LEVEL SECURITY;
ALTER TABLE content.video_generations FORCE ROW LEVEL SECURITY;
CREATE POLICY video_generations_access ON content.video_generations
  USING (tenant_id = maris_ctx.tenant_id()) WITH CHECK (tenant_id = maris_ctx.tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON content.video_generations TO maris_app;
