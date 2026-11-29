import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { SecretsModule } from '../secrets/secrets.module';
import { CodingController } from './coding.controller';
import { CodingService } from './coding.service';
import { DevController } from './dev.controller';
import { DevService } from './dev.service';

/**
 * Phase 10: AI Development Studio. Sprint 35: repositories and the Git Manager (spec Part 28, 31,
 * M36). Sprint 36: the Universal Coding Engine (spec Part 29).
 */
@Module({
  imports: [SecretsModule, AiModule],
  controllers: [DevController, CodingController],
  providers: [DevService, CodingService],
  exports: [DevService],
})
export class DevModule {}
