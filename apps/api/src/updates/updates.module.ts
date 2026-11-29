import { Module } from '@nestjs/common';
import { DevModule } from '../dev/dev.module';
import { UpdatesController, UpdatesFeedController } from './updates.controller';
import { UpdatesService } from './updates.service';

/** Phase 11, Sprint 40: Release Server and updates (spec Part 37). */
@Module({ imports: [DevModule], controllers: [UpdatesController, UpdatesFeedController], providers: [UpdatesService] })
export class UpdatesModule {}
