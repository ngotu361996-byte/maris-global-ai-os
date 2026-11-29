import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { DevicesModule } from '../devices/devices.module';
import { SecretsModule } from '../secrets/secrets.module';
import { CodingController } from './coding.controller';
import { CodingService } from './coding.service';
import { DevController } from './dev.controller';
import { DevService } from './dev.service';
import { TestsAgentController, TestsController } from './tests.controller';
import { TestsService } from './tests.service';

/**
 * Phase 10: AI Development Studio. Sprint 35: repositories and the Git Manager (spec Part 28, 31,
 * M36). Sprint 36: the Universal Coding Engine (spec Part 29). Sprint 37: Test Center and Error
 * Center (tests run on Code Runner workers).
 */
@Module({
  imports: [SecretsModule, AiModule, DevicesModule],
  controllers: [DevController, CodingController, TestsController, TestsAgentController],
  providers: [DevService, CodingService, TestsService],
  exports: [DevService],
})
export class DevModule {}
