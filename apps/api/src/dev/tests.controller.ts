import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { DEV_TEST_LIMITS, devTestProfileSaveSchema, type DevErrorEntry, type DevTestProfileSave, type DevTestProfile, type DevTestRun } from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { AuthGuard } from '../auth/auth.guard';
import { clientIp, CurrentTenant, CurrentUser, type AuthUser, type TenantContext } from '../common/request-context';
import { RateLimit } from '../ratelimit/rate-limit.guard';
import { ZodPipe } from '../common/zod.pipe';
import { RequirePermission, TenantGuard } from '../tenancy/tenant.guard';
import { TestsService } from './tests.service';

const ctxOf = (user: AuthUser, tenant: TenantContext, req: Request): Ctx => ({ tenantId: tenant.id, userId: user.id, ip: clientIp(req) });

/**
 * Test Center and Error Center (spec Part 28). Reading needs dev.read; the test set-up of a
 * repository needs dev.manage; starting a run needs dev.write and infra.code (it runs the
 * repository's code on a Code Runner).
 */
@Controller('dev')
@UseGuards(AuthGuard, TenantGuard)
export class TestsController {
  constructor(private readonly tests: TestsService) {}

  @Get('repos/:id/test-profile')
  @RequirePermission('dev.read')
  profile(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.tests.profile(ctxOf(u, t, req), id);
  }

  @Put('repos/:id/test-profile')
  @RequirePermission('dev.manage')
  setProfile(
    @CurrentUser() u: AuthUser,
    @CurrentTenant() t: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(devTestProfileSaveSchema)) body: DevTestProfileSave,
  ): Promise<DevTestProfile | null> {
    return this.tests.setProfile(ctxOf(u, t, req), id, body.profile);
  }

  @Get('workspaces/:id/test-runs')
  @RequirePermission('dev.read')
  list(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<DevTestRun[]> {
    return this.tests.list(ctxOf(u, t, req), id);
  }

  @Post('workspaces/:id/test-runs')
  @RequirePermission('dev.write')
  start(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<DevTestRun> {
    return this.tests.start(ctxOf(u, t, req), id, t.permissions.has('infra.code'));
  }

  @Get('test-runs/:id')
  @RequirePermission('dev.read')
  get(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<DevTestRun> {
    return this.tests.get(ctxOf(u, t, req), id);
  }

  @Post('test-runs/:id/cancel')
  @HttpCode(200)
  @RequirePermission('dev.write')
  cancel(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<DevTestRun> {
    return this.tests.cancel(ctxOf(u, t, req), id);
  }

  @Get('errors')
  @RequirePermission('dev.read')
  errors(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request): Promise<DevErrorEntry[]> {
    return this.tests.errorCenter(ctxOf(u, t, req));
  }
}

/** The workspace snapshot of a dev.test job, for the Code Runner running it (device key, no session). */
@Controller('agent/jobs')
export class TestsAgentController {
  constructor(private readonly tests: TestsService) {}

  @Get(':id/workspace')
  @RateLimit({ name: 'agent-file', limit: 120, windowSec: 60, by: 'ip' })
  async workspace(@Headers('x-maris-device') key: string | undefined, @Param('id', new ParseUUIDPipe()) id: string, @Res() res: Response): Promise<void> {
    const stream = await this.tests.agentArchive(key, id);
    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Cache-Control', 'no-store');
    let size = 0;
    stream.on('data', (c: Buffer) => {
      size += c.length;
      if (size > DEV_TEST_LIMITS.snapshotMaxBytes) {
        stream.destroy();
        res.destroy();
      }
    });
    stream.pipe(res);
  }
}
