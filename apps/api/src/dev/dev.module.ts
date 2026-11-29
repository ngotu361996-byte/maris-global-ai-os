import { Module } from '@nestjs/common';
import { SecretsModule } from '../secrets/secrets.module';
import { DevController } from './dev.controller';
import { DevService } from './dev.service';

/** Phase 10: AI Development Studio. Sprint 35: repositories and the Git Manager (spec Part 28, 31, M36). */
@Module({
  imports: [SecretsModule],
  controllers: [DevController],
  providers: [DevService],
  exports: [DevService],
})
export class DevModule {}
