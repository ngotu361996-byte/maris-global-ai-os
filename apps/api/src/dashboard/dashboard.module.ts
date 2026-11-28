import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

/** Phase 9 (Sprint 33): the main dashboard with real figures (spec Part 34). */
@Module({
  imports: [FinanceModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
