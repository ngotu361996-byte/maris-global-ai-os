import { Module } from '@nestjs/common';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';
import { ProfitService } from './profit.service';

/** Phase 9: revenue (Sprint 31), costs and profit (Sprint 32) in MARIS Business Intelligence (spec Part 21, M27). */
@Module({
  controllers: [FinanceController],
  providers: [FinanceService, ProfitService],
})
export class FinanceModule {}
