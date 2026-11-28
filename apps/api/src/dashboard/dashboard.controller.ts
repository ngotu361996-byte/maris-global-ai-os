import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import type { DashboardResponse } from '@maris/contracts';
import { AuthGuard } from '../auth/auth.guard';
import { clientIp, CurrentTenant, CurrentUser, type AuthUser, type TenantContext } from '../common/request-context';
import { RequirePermission, TenantGuard } from '../tenancy/tenant.guard';
import { DashboardService } from './dashboard.service';

/** The main dashboard (spec Part 34). Every member sees it; each tile needs its own permission. */
@Controller('dashboard')
@UseGuards(AuthGuard, TenantGuard)
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  @RequirePermission('tenant.read')
  get(@CurrentUser() user: AuthUser, @CurrentTenant() tenant: TenantContext, @Req() req: Request): Promise<DashboardResponse> {
    return this.dashboard.dashboard({ tenantId: tenant.id, userId: user.id, ip: clientIp(req) }, tenant.permissions);
  }
}
