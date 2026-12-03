-- Sprint 89 (Media AI): a one-run localization can be told how the voice should read (a style of
-- an Azure MAI-Voice voice, or words for an OpenAI voice). The run keeps it until it dubs.

ALTER TABLE content.localizations
  ADD COLUMN style text;
