import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { devTaskCreateSchema, type DevAiOption, type DevTask, type DevTaskCreateInput, type DevTaskDetail } from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { AuthGuard } from '../auth/auth.guard';
import { clientIp, CurrentTenant, CurrentUser, type AuthUser, type TenantContext } from '../common/request-context';
import { ZodPipe } from '../common/zod.pipe';
import { RequirePermission, TenantGuard } from '../tenancy/tenant.guard';
import { CodingService } from './coding.service';

const ctxOf = (user: AuthUser, tenant: TenantContext, req: Request): Ctx => ({ tenantId: tenant.id, userId: user.id, ip: clientIp(req) });

/**
 * Universal Coding Engine (spec Part 29): give an AI a coding task in a workspace. Reading needs
 * dev.read; starting a task needs dev.write; stopping someone else's task needs dev.manage.
 */
@Controller('dev')
@UseGuards(AuthGuard, TenantGuard)
export class CodingController {
  constructor(private readonly coding: CodingService) {}

  @Get('ai')
  @RequirePermission('dev.read')
  ai(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request): Promise<DevAiOption[]> {
    return this.coding.aiOptions(ctxOf(u, t, req));
  }

  @Get('workspaces/:id/tasks')
  @RequirePermission('dev.read')
  list(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<DevTask[]> {
    return this.coding.list(ctxOf(u, t, req), id);
  }

  @Post('workspaces/:id/tasks')
  @RequirePermission('dev.write')
  create(
    @CurrentUser() u: AuthUser,
    @CurrentTenant() t: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(devTaskCreateSchema)) body: DevTaskCreateInput,
  ): Promise<DevTask> {
    return this.coding.create(ctxOf(u, t, req), id, body, t.permissions.has('infra.code'));
  }

  @Get('tasks/:id')
  @RequirePermission('dev.read')
  get(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<DevTaskDetail> {
    return this.coding.get(ctxOf(u, t, req), id);
  }

  @Post('tasks/:id/cancel')
  @HttpCode(200)
  @RequirePermission('dev.write')
  cancel(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<DevTask> {
    return this.coding.cancel(ctxOf(u, t, req), id, t.permissions.has('dev.manage'));
  }
}
