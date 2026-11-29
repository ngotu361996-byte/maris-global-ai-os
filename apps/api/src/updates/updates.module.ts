import { Module } from '@nestjs/common';
import { DevModule } from '../dev/dev.module';
import { DevicesModule } from '../devices/devices.module';
import { DesktopUpdatesService } from './desktop-updates.service';
import { AboutController, DesktopUpdatesController, UpdatesController, UpdatesFeedController } from './updates.controller';
import { UpdatesService } from './updates.service';

/** Phase 11, Sprint 40: Release Server and updates (spec Part 37). */
@Module({
  imports: [DevModule, DevicesModule],
  controllers: [UpdatesController, UpdatesFeedController, AboutController, DesktopUpdatesController],
  providers: [UpdatesService, DesktopUpdatesService],
})
export class UpdatesModule {}
