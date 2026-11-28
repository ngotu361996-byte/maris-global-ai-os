import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import {
  financeCloseSchema,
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
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { AuthGuard } from '../auth/auth.guard';
import { clientIp, CurrentTenant, CurrentUser, type AuthUser, type TenantContext } from '../common/request-context';
import { ZodPipe } from '../common/zod.pipe';
import { RequirePermission, TenantGuard } from '../tenancy/tenant.guard';
import { FinanceService } from './finance.service';

const ctxOf = (user: AuthUser, tenant: TenantContext, req: Request): Ctx => ({
  tenantId: tenant.id,
  userId: user.id,
  ip: clientIp(req),
});

/**
 * Revenue in MARIS Business Intelligence (spec Part 21, M27). Reading needs finance.read;
 * formulas, revenue sources, duplicate decisions and confirming periods need finance.manage.
 */
@Controller('finance')
@UseGuards(AuthGuard, TenantGuard)
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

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
    @Body(new ZodPipe(financeSourceSchema)) body: z.infer<typeof financeSourceSchema>,
  ): Promise<FinanceSettingsResponse> {
    return this.finance.setSource(ctxOf(user, tenant, req), storeId, body.counted);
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
