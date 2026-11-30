-- Sprint 53 (Media AI, Sprint B): subtitles of the videos and audio of the content library.
-- A subtitle is timed text in one language: made from the speech by a worker (Whisper in the
-- Media AI container, job media.transcribe), imported from an SRT or WebVTT file, or translated
-- by an AI task from another subtitle. People fix it by hand (revision counts the saves), and a
-- video job can print it on the picture.

CREATE TABLE content.subtitles (
  id                 uuid PRIMARY KEY,
  tenant_id          uuid NOT NULL REFERENCES identity.tenants(id),
  asset_id           uuid NOT NULL REFERENCES content.assets(id),
  title              text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  -- Null while a speech job has not said which language it heard.
  language           text CHECK (language ~ '^[a-z]{2}$'),
  source             text NOT NULL CHECK (source IN ('speech', 'translation', 'import')),
  from_id            uuid REFERENCES content.subtitles(id) ON DELETE SET NULL,
  status             text NOT NULL CHECK (status IN ('transcribing', 'translating', 'ready', 'failed')),
  cues               jsonb NOT NULL DEFAULT '[]',
  revision           integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  job_id             uuid REFERENCES infra.worker_jobs(id),
  task_id            uuid REFERENCES ai.tasks(id),
  detected_language  text CHECK (char_length(detected_language) <= 10),
  error_message      text CHECK (char_length(error_message) <= 1000),
  created_by         uuid NOT NULL REFERENCES identity.users(id),
  updated_by         uuid REFERENCES identity.users(id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX subtitles_asset ON content.subtitles (tenant_id, asset_id, created_at DESC);
CREATE UNIQUE INDEX subtitles_job ON content.subtitles (job_id);
CREATE UNIQUE INDEX subtitles_task ON content.subtitles (task_id);

ALTER TABLE content.subtitles ENABLE ROW LEVEL SECURITY;
ALTER TABLE content.subtitles FORCE ROW LEVEL SECURITY;
CREATE POLICY subtitles_access ON content.subtitles
  USING (tenant_id = maris_ctx.tenant_id()) WITH CHECK (tenant_id = maris_ctx.tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON content.subtitles TO maris_app;

-- The AI task that translates a subtitle: its prompt is sent as it is and its answer parsed back.
ALTER TABLE ai.tasks ADD COLUMN subtitle_id uuid REFERENCES content.subtitles(id) ON DELETE SET NULL;
