-- Sprint 81 (Media AI, skill vid.image_to_video): a video made by the cloud AI can also be given
-- the image it should end on. The run keeps which image that was.

ALTER TABLE content.video_generations
  ADD COLUMN end_asset_id uuid REFERENCES content.assets(id);
