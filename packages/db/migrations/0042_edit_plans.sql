-- Sprint 52 (Media AI, Sprint A): edit plans for image editing with AI models on a worker.
-- A plan is a list of fixed media skills (remove the background, upscale, white background, a
-- platform size) for one source image. MARIS checks the plan and the image's rights, a worker
-- makes a small preview, a person approves it, and only then the worker edits the full image,
-- which becomes a new image item in draft.

CREATE TABLE content.edit_plans (
  id                 uuid PRIMARY KEY,
  tenant_id          uuid NOT NULL REFERENCES identity.tenants(id),
  asset_id           uuid NOT NULL REFERENCES content.assets(id),
  folder_id          uuid REFERENCES content.folders(id),
  title              text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  recipe             text CHECK (recipe ~ '^[a-z][a-z0-9_]{1,39}$'),
  steps              jsonb NOT NULL,
  format             text NOT NULL CHECK (format IN ('jpeg', 'webp', 'png')),
  status             text NOT NULL CHECK (status IN ('previewing', 'ready', 'approved', 'done', 'rejected')),
  preview_job_id     uuid REFERENCES infra.worker_jobs(id),
  preview_key        text,
  preview_width      integer,
  preview_height     integer,
  job_id             uuid REFERENCES infra.worker_jobs(id),
  item_id            uuid REFERENCES content.items(id),
  target_device_id   uuid REFERENCES infra.devices(id),
  created_by         uuid NOT NULL REFERENCES identity.users(id),
  decided_by         uuid REFERENCES identity.users(id),
  decided_at         timestamptz,
  decision_note      text NOT NULL DEFAULT '' CHECK (char_length(decision_note) <= 2000),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX edit_plans_asset ON content.edit_plans (tenant_id, asset_id, created_at DESC);
CREATE UNIQUE INDEX edit_plans_preview_job ON content.edit_plans (preview_job_id);
CREATE UNIQUE INDEX edit_plans_job ON content.edit_plans (job_id);

ALTER TABLE content.edit_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE content.edit_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY edit_plans_access ON content.edit_plans
  USING (tenant_id = maris_ctx.tenant_id()) WITH CHECK (tenant_id = maris_ctx.tenant_id());

GRANT SELECT, INSERT, UPDATE ON content.edit_plans TO maris_app;
