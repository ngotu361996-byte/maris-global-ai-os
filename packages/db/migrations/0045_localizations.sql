-- Sprint 60 (Media AI, agent "AI Phụ đề và Bản địa hóa"): one run that makes a video ready for
-- another language. It chains what a person did by hand: speech to a subtitle (a worker), the AI
-- translating it, and a voice reading the translation at the subtitle's times. The row says where
-- the run is and which subtitle and voice track it made; those stay ordinary subtitles and items.

CREATE TABLE content.localizations (
  id                  uuid PRIMARY KEY,
  tenant_id           uuid NOT NULL REFERENCES identity.tenants(id),
  asset_id            uuid NOT NULL REFERENCES content.assets(id),
  language            text NOT NULL CHECK (char_length(language) <= 10),
  dub                 boolean NOT NULL,
  voice               text NOT NULL CHECK (char_length(voice) <= 20),
  budget_usd          numeric(10, 4) NOT NULL CHECK (budget_usd > 0),
  status              text NOT NULL
    CHECK (status IN ('transcribing', 'translating', 'dubbing', 'ready', 'failed')),
  -- The subtitle of the speech, and the one in the run's language (the same when no translation
  -- was needed).
  speech_subtitle_id  uuid REFERENCES content.subtitles(id) ON DELETE SET NULL,
  subtitle_id         uuid REFERENCES content.subtitles(id) ON DELETE SET NULL,
  voice_item_id       uuid REFERENCES content.items(id) ON DELETE SET NULL,
  error_message       text CHECK (char_length(error_message) <= 1000),
  created_by          uuid NOT NULL REFERENCES identity.users(id),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX localizations_asset ON content.localizations (tenant_id, asset_id, created_at DESC);
CREATE INDEX localizations_speech ON content.localizations (speech_subtitle_id)
  WHERE status = 'transcribing';
CREATE INDEX localizations_subtitle ON content.localizations (subtitle_id)
  WHERE status = 'translating';

ALTER TABLE content.localizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE content.localizations FORCE ROW LEVEL SECURITY;
CREATE POLICY localizations_access ON content.localizations
  USING (tenant_id = maris_ctx.tenant_id()) WITH CHECK (tenant_id = maris_ctx.tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON content.localizations TO maris_app;
