-- Sprint 59 (Media AI, skill vid.analyze): what an AI that looks at pictures wrote about the scenes
-- of a video. One row per analysis (the media.analyze worker job that found the scenes): a short
-- description of every scene, in the scenes' order, and a summary of the whole video. Describing
-- again replaces the row. The scenes themselves stay in the job's result.

CREATE TABLE content.scene_notes (
  job_id       uuid PRIMARY KEY REFERENCES infra.worker_jobs(id) ON DELETE CASCADE,
  tenant_id    uuid NOT NULL REFERENCES identity.tenants(id),
  asset_id     uuid NOT NULL REFERENCES content.assets(id),
  -- One text per scene, in order.
  scenes       jsonb NOT NULL CHECK (jsonb_typeof(scenes) = 'array'),
  summary      text NOT NULL CHECK (char_length(summary) <= 1000),
  provider_id  uuid REFERENCES ai.providers(id) ON DELETE SET NULL,
  model        text NOT NULL CHECK (char_length(model) <= 200),
  created_by   uuid NOT NULL REFERENCES identity.users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX scene_notes_asset ON content.scene_notes (tenant_id, asset_id);

ALTER TABLE content.scene_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE content.scene_notes FORCE ROW LEVEL SECURITY;
CREATE POLICY scene_notes_access ON content.scene_notes
  USING (tenant_id = maris_ctx.tenant_id()) WITH CHECK (tenant_id = maris_ctx.tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON content.scene_notes TO maris_app;
