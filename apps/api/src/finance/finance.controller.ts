import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import {
  financeCloseSchema,
  financeCostsQuerySchema,
  financeExpenseSchema,
  financeUnitCostsSchema,
  type FinanceCostsQuery,
  type FinanceExpenseInput,
  type FinanceExpenseRow,
  type FinancePerformanceResponse,
  type FinanceProfitResponse,
  type FinanceUnitCostsInput,
  type FinanceUnitCostsResponse,
  financeDuplicateSchema,
  financeFormulaSchema,
  financeOrdersQuerySchema,
  financeRangeSchema,
  financeReopenSchema,
  financeSourceSchema,
  type FinanceCloseInput,
  type FinanceDuplicateInput,
  type FinanceFormulaInput,
  type FinanceOrdersQuery,
  type FinanceOrdersResponse,
  type FinanceRange,
  type FinanceRevenueResponse,
  type FinanceSettingsResponse,
  type FinanceSourceInput,
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { AuthGuard } from '../auth/auth.guard';
import { clientIp, CurrentTenant, CurrentUser, type AuthUser, type TenantContext } from '../common/request-context';
import { ZodPipe } from '../common/zod.pipe';
import { RequirePermission, TenantGuard } from '../tenancy/tenant.guard';
import { FinanceService } from './finance.service';
import { PerformanceService } from './performance.service';
import { ProfitService } from './profit.service';

const ctxOf = (user: AuthUser, tenant: TenantContext, req: Request): Ctx => ({
  tenantId: tenant.id,
  userId: user.id,
  ip: clientIp(req),
});

/**
 * Revenue, costs and profit in MARIS Business Intelligence (spec Part 21, M27). Reading needs
 * finance.read; formulas, sources and their fees, unit costs, expenses, duplicate decisions and
 * confirming periods need finance.manage.
 */
@Controller('finance')
@UseGuards(AuthGuard, TenantGuard)
export class FinanceController {
  constructor(
    private readonly finance: FinanceService,
    private readonly profits: ProfitService,
    private readonly perf: PerformanceService,
  ) {}

  @Get('performance')
  @RequirePermission('finance.read')
  performance(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Query(new ZodPipe(financeRangeSchema)) q: FinanceRange,
  ): Promise<FinancePerformanceResponse> {
    return this.perf.performance(ctxOf(user, tenant, req), q);
  }

  @Get('profit')
  @RequirePermission('finance.read')
  profit(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Query(new ZodPipe(financeRangeSchema)) q: FinanceRange,
  ): Promise<FinanceProfitResponse> {
    return this.profits.profit(ctxOf(user, tenant, req), q);
  }

  @Get('costs')
  @RequirePermission('finance.read')
  costs(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Query(new ZodPipe(financeCostsQuerySchema)) q: FinanceCostsQuery,
  ): Promise<FinanceUnitCostsResponse> {
    return this.profits.costs(ctxOf(user, tenant, req), q);
  }

  @Put('costs')
  @RequirePermission('finance.manage')
  saveCosts(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Body(new ZodPipe(financeUnitCostsSchema)) body: FinanceUnitCostsInput,
  ): Promise<{ saved: number }> {
    return this.profits.saveCosts(ctxOf(user, tenant, req), body);
  }

  @Delete('costs/:id')
  @HttpCode(204)
  @RequirePermission('finance.manage')
  async deleteCost(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.profits.deleteCost(ctxOf(user, tenant, req), id);
  }

  @Get('expenses')
  @RequirePermission('finance.read')
  expenses(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Query(new ZodPipe(financeRangeSchema)) q: FinanceRange,
  ): Promise<FinanceExpenseRow[]> {
    return this.profits.expenses(ctxOf(user, tenant, req), q);
  }

  @Post('expenses')
  @RequirePermission('finance.manage')
  addExpense(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Body(new ZodPipe(financeExpenseSchema)) body: FinanceExpenseInput,
  ): Promise<{ id: string }> {
    return this.profits.addExpense(ctxOf(user, tenant, req), body);
  }

  @Delete('expenses/:id')
  @HttpCode(204)
  @RequirePermission('finance.manage')
  async deleteExpense(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.profits.deleteExpense(ctxOf(user, tenant, req), id);
  }

  @Get('settings')
  @RequirePermission('finance.read')
  settings(@CurrentUser() user: AuthUser, @CurrentTenant() tenant: TenantContext, @Req() req: Request): Promise<FinanceSettingsResponse> {
    return this.finance.settings(ctxOf(user, tenant, req), tenant.permissions.has('finance.manage'));
  }

  @Get('revenue')
  @RequirePermission('finance.read')
  revenue(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Query(new ZodPipe(financeRangeSchema)) q: FinanceRange,
  ): Promise<FinanceRevenueResponse> {
    return this.finance.revenue(ctxOf(user, tenant, req), q);
  }

  @Get('orders')
  @RequirePermission('finance.read')
  orders(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Query(new ZodPipe(financeOrdersQuerySchema)) q: FinanceOrdersQuery,
  ): Promise<FinanceOrdersResponse> {
    return this.finance.orders(ctxOf(user, tenant, req), q);
  }

  @Patch('sources/:storeId')
  @RequirePermission('finance.manage')
  source(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Body(new ZodPipe(financeSourceSchema)) body: FinanceSourceInput,
  ): Promise<FinanceSettingsResponse> {
    return this.finance.setSource(ctxOf(user, tenant, req), storeId, body);
  }

  @Post('formulas')
  @RequirePermission('finance.manage')
  formula(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Body(new ZodPipe(financeFormulaSchema)) body: FinanceFormulaInput,
  ): Promise<FinanceSettingsResponse> {
    return this.finance.saveFormula(ctxOf(user, tenant, req), body);
  }

  @Post('duplicates')
  @HttpCode(200)
  @RequirePermission('finance.manage')
  duplicate(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Body(new ZodPipe(financeDuplicateSchema)) body: FinanceDuplicateInput,
  ): Promise<{ ok: true }> {
    return this.finance.decideDuplicate(ctxOf(user, tenant, req), body);
  }

  @Post('closes')
  @RequirePermission('finance.manage')
  close(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Body(new ZodPipe(financeCloseSchema)) body: FinanceCloseInput,
  ): Promise<FinanceSettingsResponse> {
    return this.finance.close(ctxOf(user, tenant, req), body);
  }

  @Post('closes/:id/reopen')
  @HttpCode(200)
  @RequirePermission('finance.manage')
  reopen(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(financeReopenSchema)) body: z.infer<typeof financeReopenSchema>,
  ): Promise<FinanceSettingsResponse> {
    return this.finance.reopen(ctxOf(user, tenant, req), id, body.reason);
  }
}
