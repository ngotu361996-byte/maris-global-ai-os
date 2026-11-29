import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { DevicesModule } from '../devices/devices.module';
import { SecretsModule } from '../secrets/secrets.module';
import { CodingController } from './coding.controller';
import { CodingService } from './coding.service';
import { DevController } from './dev.controller';
import { DevService } from './dev.service';
import { ReleasesController } from './releases.controller';
import { ReleasesService } from './releases.service';
import { TestsAgentController, TestsController } from './tests.controller';
import { TestsService } from './tests.service';

/**
 * Phase 10: AI Development Studio. Sprint 35: repositories and the Git Manager (spec Part 28, 31,
 * M36). Sprint 36: the Universal Coding Engine (spec Part 29). Sprint 37: Test Center and Error
 * Center (tests run on Code Runner workers). Sprint 38: self-upgrade
 * with approval levels, Approval Center and Release Manager (Part 30).
 */
@Module({
  imports: [SecretsModule, AiModule, DevicesModule],
  controllers: [DevController, CodingController, TestsController, TestsAgentController, ReleasesController],
  providers: [DevService, CodingService, TestsService, ReleasesService],
  exports: [DevService, ReleasesService],
})
export class DevModule {}
