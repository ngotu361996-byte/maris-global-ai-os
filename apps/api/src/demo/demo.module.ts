import { Module } from '@nestjs/common';
import { AcceptanceController } from './acceptance.controller';
import { AcceptanceService } from './acceptance.service';

/** Phase 13 (Sprint 49): the DEMO and the owner's acceptance of the 40 centers. */
@Module({
  controllers: [AcceptanceController],
  providers: [AcceptanceService],
})
export class DemoModule {}
