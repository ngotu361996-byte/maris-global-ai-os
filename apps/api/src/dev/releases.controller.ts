import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import {
  devReleaseCreateSchema,
  devRollbackSchema,
  devUpgradeCreateSchema,
  devUpgradeDecisionSchema,
  type DevRelease,
  type DevReleaseCreateInput,
  type DevRollbackInput,
  type DevSigningKey,
  type DevUpgrade,
  type DevUpgradeCreateInput,
  type DevUpgradeDecisionInput,
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { AuthGuard } from '../auth/auth.guard';
import { clientIp, CurrentTenant, CurrentUser, type AuthUser, type TenantContext } from '../common/request-context';
import { ZodPipe } from '../common/zod.pipe';
import { RequirePermission, TenantGuard } from '../tenancy/tenant.guard';
import { ReleasesService } from './releases.service';

const ctxOf = (user: AuthUser, tenant: TenantContext, req: Request): Ctx => ({ tenantId: tenant.id, userId: user.id, ip: clientIp(req) });
const uuidOrNull = (v: unknown) => (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined);

/**
 * Approval Center and Release Manager (spec Part 28, 30). Submitting needs dev.write; approving,
 * rejecting, releasing and rolling back need dev.approve, which the coding AI never has: it acts
 * through its own actions, none of which reach these endpoints.
 */
@Controller('dev')
@UseGuards(AuthGuard, TenantGuard)
export class ReleasesController {
  constructor(private readonly releases: ReleasesService) {}

  @Get('upgrades')
  @RequirePermission('dev.read')
  list(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Query('status') status?: string): Promise<DevUpgrade[]> {
    return this.releases.list(ctxOf(u, t, req), status);
  }

  @Get('upgrades/:id')
  @RequirePermission('dev.read')
  one(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<DevUpgrade> {
    return this.releases.one(ctxOf(u, t, req), id);
  }

  @Get('workspaces/:id/upgrades')
  @RequirePermission('dev.read')
  forWorkspace(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<DevUpgrade[]> {
    return this.releases.forWorkspace(ctxOf(u, t, req), id);
  }

  @Post('workspaces/:id/upgrades')
  @RequirePermission('dev.write')
  submit(
    @CurrentUser() u: AuthUser,
    @CurrentTenant() t: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(devUpgradeCreateSchema)) body: DevUpgradeCreateInput,
  ): Promise<DevUpgrade> {
    return this.releases.submit(ctxOf(u, t, req), id, body);
  }

  @Post('upgrades/:id/recheck')
  @HttpCode(200)
  @RequirePermission('dev.write')
  recheck(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<DevUpgrade> {
    return this.releases.recheck(ctxOf(u, t, req), id);
  }

  @Post('upgrades/:id/withdraw')
  @HttpCode(200)
  @RequirePermission('dev.write')
  withdraw(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<DevUpgrade> {
    return this.releases.withdraw(ctxOf(u, t, req), id, t.permissions.has('dev.approve'));
  }

  @Post('upgrades/:id/decision')
  @HttpCode(200)
  @RequirePermission('dev.approve')
  decide(
    @CurrentUser() u: AuthUser,
    @CurrentTenant() t: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(devUpgradeDecisionSchema)) body: DevUpgradeDecisionInput,
  ): Promise<DevUpgrade> {
    return this.releases.decide(ctxOf(u, t, req), id, body);
  }

  @Post('upgrades/:id/release')
  @RequirePermission('dev.approve')
  release(
    @CurrentUser() u: AuthUser,
    @CurrentTenant() t: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(devReleaseCreateSchema)) body: DevReleaseCreateInput,
  ): Promise<DevRelease> {
    return this.releases.release(ctxOf(u, t, req), id, body);
  }

  @Get('releases')
  @RequirePermission('dev.read')
  listReleases(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Query('repoId') repoId?: string): Promise<DevRelease[]> {
    return this.releases.releases(ctxOf(u, t, req), uuidOrNull(repoId));
  }

  @Post('releases/:id/rollback')
  @HttpCode(200)
  @RequirePermission('dev.approve')
  rollback(
    @CurrentUser() u: AuthUser,
    @CurrentTenant() t: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(devRollbackSchema)) body: DevRollbackInput,
  ): Promise<DevRelease> {
    return this.releases.rollback(ctxOf(u, t, req), id, body);
  }

  @Get('signing-key')
  @RequirePermission('dev.read')
  signingKey(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request): Promise<DevSigningKey | null> {
    return this.releases.signingKey(ctxOf(u, t, req));
  }
}
