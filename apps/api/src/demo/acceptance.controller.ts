import { Body, Controller, Get, Param, Put, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { centerCodeSchema, recordAcceptanceSchema, type AcceptanceResponse } from '@maris/contracts';
import { AuthGuard } from '../auth/auth.guard';
import { clientIp, CurrentTenant, CurrentUser, type AuthUser, type TenantContext } from '../common/request-context';
import { ZodPipe } from '../common/zod.pipe';
import { RequirePermission, TenantGuard } from '../tenancy/tenant.guard';
import { AcceptanceService } from './acceptance.service';

/** The Acceptance Center for the DEMO (Phase 13, Sprint 49). */
@Controller('demo/acceptance')
@UseGuards(AuthGuard, TenantGuard)
export class AcceptanceController {
  constructor(private readonly acceptance: AcceptanceService) {}

  @Get()
  @RequirePermission('tenant.read')
  get(@CurrentUser() user: AuthUser, @CurrentTenant() tenant: TenantContext, @Req() req: Request): Promise<AcceptanceResponse> {
    return this.acceptance.get({ tenantId: tenant.id, userId: user.id, ip: clientIp(req) });
  }

  @Put(':center')
  @RequirePermission('acceptance.manage')
  record(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('center', new ZodPipe(centerCodeSchema)) center: string,
    @Body(new ZodPipe(recordAcceptanceSchema)) body: { status: 'pass' | 'fail' | 'skip'; note: string },
    @Req() req: Request,
  ): Promise<AcceptanceResponse> {
    return this.acceptance.record({ tenantId: tenant.id, userId: user.id, ip: clientIp(req) }, center, body);
  }
}
