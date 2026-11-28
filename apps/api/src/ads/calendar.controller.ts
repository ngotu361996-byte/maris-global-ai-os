import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { calendarQuerySchema, type CalendarQuery, type CalendarResponse } from '@maris/contracts';
import { AuthGuard } from '../auth/auth.guard';
import { clientIp, CurrentTenant, CurrentUser, type AuthUser, type TenantContext } from '../common/request-context';
import { ZodPipe } from '../common/zod.pipe';
import { RequirePermission, TenantGuard } from '../tenancy/tenant.guard';
import { CalendarService } from './calendar.service';

/**
 * The shared publishing calendar (M16). Opening it needs content.read; each platform shows only
 * with its own read permission (meta.read, google.read, tiktok.read).
 */
@Controller('calendar')
@UseGuards(AuthGuard, TenantGuard)
export class CalendarController {
  constructor(private readonly calendar: CalendarService) {}

  @Get()
  @RequirePermission('content.read')
  list(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Query(new ZodPipe(calendarQuerySchema)) q: CalendarQuery,
  ): Promise<CalendarResponse> {
    return this.calendar.list({ tenantId: tenant.id, userId: user.id, ip: clientIp(req) }, q, (p) =>
      tenant.permissions.has(`${p}.read`),
    );
  }
}
