import { Module } from '@nestjs/common';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';
import { PerformanceService } from './performance.service';
import { ProfitService } from './profit.service';

/** Phase 9: revenue (Sprint 31), costs and profit (Sprint 32), performance (Sprint 33) in MARIS Business Intelligence (spec Part 21, M27). */
@Module({
  controllers: [FinanceController],
  providers: [FinanceService, ProfitService, PerformanceService],
  exports: [ProfitService],
})
export class FinanceModule {}
