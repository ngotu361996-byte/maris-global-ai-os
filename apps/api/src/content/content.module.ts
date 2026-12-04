import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { DevicesModule } from '../devices/devices.module';
import { ContentAiService } from './content-ai.service';
import { ContentAssembleService } from './content-assemble.service';
import { ContentLocalizeService } from './content-localize.service';
import { ContentMediaService } from './content-media.service';
import { ContentCreativeService } from './content-creative.service';
import { ContentScenesService } from './content-scenes.service';
import { ContentVideoGenService } from './content-video-gen.service';
import { ContentVisualCheckService } from './content-visual-check.service';
import { ContentCaptionService } from './content-caption.service';
import { ContentAgentController, ContentController } from './content.controller';
import { EditPlansService } from './edit-plans.service';
import { SubtitlesService } from './subtitles.service';
import { ContentService } from './content.service';
import { ContentImageEditService } from './content-image-edit.service';
import { ContentVoiceService } from './content-voice.service';
import { SecretsModule } from '../secrets/secrets.module';

/** Phase 6: content libraries (spec Part 11), AI content writing and image and video processing on
 * Media Workers (Part 13) and AI voice-over (Part 12); Media AI edit plans and subtitles (Phase 15). */
@Module({
  imports: [AiModule, DevicesModule, SecretsModule],
  controllers: [ContentController, ContentAgentController],
  providers: [ContentService, ContentCaptionService, ContentAiService, ContentImageEditService, ContentAssembleService, ContentCreativeService, ContentLocalizeService, ContentMediaService, ContentScenesService, ContentVideoGenService, ContentVisualCheckService, ContentVoiceService, EditPlansService, SubtitlesService],
  exports: [ContentService],
})
export class ContentModule {}
