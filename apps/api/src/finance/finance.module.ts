import { Module } from '@nestjs/common';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';
import { PerformanceService } from './performance.service';
import { ProfitService } from './profit.service';
import { ReportService } from './report.service';

/** Phase 9: revenue (Sprint 31), costs and profit (Sprint 32), performance (Sprint 33), reports (Sprint 34) in MARIS Business Intelligence (spec Part 21, M27). */
@Module({
  controllers: [FinanceController],
  providers: [FinanceService, ProfitService, PerformanceService, ReportService],
  exports: [ProfitService],
})
export class FinanceModule {}
