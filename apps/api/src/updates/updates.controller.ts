import { BadRequestException, Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Readable } from 'node:stream';
import { z } from 'zod';
import {
  desktopUpdateQuerySchema,
  updateFeedRequestSchema,
  updatePackageCreateSchema,
  updateRolloutSchema,
  updateSettingsSchema,
  updateWithdrawSchema,
  type DesktopUpdateOffer,
  type DesktopUpdateQuery,
  type MarisAbout,
  type UpdateDownload,
  type UpdateFeedRequest,
  type UpdateInstallation,
  type UpdatePackage,
  type UpdatePackageCreateInput,
  type UpdateRolloutInput,
  type UpdateSettingsInput,
  type UpdateStatus,
  type UpdateWithdrawInput,
} from '@maris/contracts';
import { AuthGuard } from '../auth/auth.guard';
import { clientIp, CurrentTenant, CurrentUser, type AuthUser, type TenantContext } from '../common/request-context';
import { ZodPipe } from '../common/zod.pipe';
import { RateLimit } from '../ratelimit/rate-limit.guard';
import { RequirePermission, TenantGuard } from '../tenancy/tenant.guard';
import { DesktopUpdatesService } from './desktop-updates.service';
import { UpdatesService } from './updates.service';

const ctxOf = (user: AuthUser, tenant: TenantContext, req: Request) => ({ tenantId: tenant.id, userId: user.id, ip: clientIp(req) });

function sendFile(res: Response, f: { stream: Readable; size: number; fileName: string; sha256?: string }): void {
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Length', String(f.size));
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(f.fileName)}`);
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cache-Control', 'private, no-store');
  if (f.sha256) res.setHeader('X-Maris-Sha256', f.sha256);
  f.stream.on('error', () => res.destroy());
  f.stream.pipe(res);
}

/**
 * Updates of this install (spec Part 37): what it runs, what its Release Server offers, the
 * downloads it checked. Reading needs updates.read; checking, downloading and getting a package
 * ready need updates.manage.
 */
@Controller('updates')
@UseGuards(AuthGuard, TenantGuard)
export class UpdatesController {
  constructor(private readonly updates: UpdatesService) {}

  @Get()
  @RequirePermission('updates.read')
  status(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request): Promise<UpdateStatus> {
    return this.updates.status(ctxOf(u, t, req));
  }

  @Put('settings')
  @RequirePermission('updates.manage')
  settings(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Body(new ZodPipe(updateSettingsSchema)) body: UpdateSettingsInput): Promise<UpdateStatus> {
    return this.updates.settings(ctxOf(u, t, req), body);
  }

  @Post('check')
  @HttpCode(200)
  @RequirePermission('updates.manage')
  check(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request): Promise<UpdateStatus> {
    return this.updates.check(ctxOf(u, t, req));
  }

  @Post('offers/:packageId/download')
  @RequirePermission('updates.manage')
  download(
    @CurrentUser() u: AuthUser,
    @CurrentTenant() t: TenantContext,
    @Req() req: Request,
    @Param('packageId', new ParseUUIDPipe()) packageId: string,
  ): Promise<UpdateDownload> {
    return this.updates.download(ctxOf(u, t, req), packageId);
  }

  @Post('downloads/:id/ready')
  @HttpCode(200)
  @RequirePermission('updates.manage')
  ready(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', new ParseUUIDPipe()) id: string): Promise<UpdateDownload> {
    return this.updates.ready(ctxOf(u, t, req), id);
  }

  @Post('downloads/:id/installed')
  @HttpCode(200)
  @RequirePermission('updates.manage')
  installed(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', new ParseUUIDPipe()) id: string): Promise<UpdateDownload> {
    return this.updates.markInstalled(ctxOf(u, t, req), id);
  }

  @Get('downloads/:id/file')
  @RequirePermission('updates.manage')
  async file(
    @CurrentUser() u: AuthUser,
    @CurrentTenant() t: TenantContext,
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Res() res: Response,
  ): Promise<void> {
    sendFile(res, await this.updates.file(ctxOf(u, t, req), id));
  }

  // Release Server: only the system owner's install, with updates.publish (owner only).

  @Get('packages')
  @RequirePermission('updates.publish')
  packages(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request): Promise<UpdatePackage[]> {
    return this.updates.list(ctxOf(u, t, req));
  }

  @Get('packages/:id')
  @RequirePermission('updates.publish')
  package(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', new ParseUUIDPipe()) id: string): Promise<UpdatePackage> {
    return this.updates.one(ctxOf(u, t, req), id);
  }

  @Post('packages')
  @RequirePermission('updates.publish')
  create(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Body(new ZodPipe(updatePackageCreateSchema)) body: UpdatePackageCreateInput): Promise<UpdatePackage> {
    return this.updates.create(ctxOf(u, t, req), body);
  }

  /** The package file as the raw body (application/octet-stream), its name in X-File-Name. */
  @Post('packages/:id/file')
  @HttpCode(200)
  @RequirePermission('updates.publish')
  upload(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', new ParseUUIDPipe()) id: string): Promise<UpdatePackage> {
    if (!String(req.headers['content-type'] ?? '').startsWith('application/octet-stream'))
      throw new BadRequestException({ code: 'FILE_BAD_REQUEST', message: 'Gửi tệp với Content-Type application/octet-stream' });
    let name = '';
    try {
      name = decodeURIComponent(String(req.headers['x-file-name'] ?? ''));
    } catch {
      /* empty name is refused below */
    }
    return this.updates.upload(ctxOf(u, t, req), id, name, req);
  }

  @Delete('packages/:id')
  @HttpCode(204)
  @RequirePermission('updates.publish')
  remove(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', new ParseUUIDPipe()) id: string): Promise<void> {
    return this.updates.remove(ctxOf(u, t, req), id);
  }

  @Post('packages/:id/publish')
  @HttpCode(200)
  @RequirePermission('updates.publish')
  publish(
    @CurrentUser() u: AuthUser,
    @CurrentTenant() t: TenantContext,
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(updateRolloutSchema)) body: UpdateRolloutInput,
  ): Promise<UpdatePackage> {
    return this.updates.publish(ctxOf(u, t, req), id, body);
  }

  @Post('packages/:id/rollout')
  @HttpCode(200)
  @RequirePermission('updates.publish')
  rollout(
    @CurrentUser() u: AuthUser,
    @CurrentTenant() t: TenantContext,
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(updateRolloutSchema)) body: UpdateRolloutInput,
  ): Promise<UpdatePackage> {
    return this.updates.rollout(ctxOf(u, t, req), id, body);
  }

  @Post('packages/:id/withdraw')
  @HttpCode(200)
  @RequirePermission('updates.publish')
  withdraw(
    @CurrentUser() u: AuthUser,
    @CurrentTenant() t: TenantContext,
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(updateWithdrawSchema)) body: UpdateWithdrawInput,
  ): Promise<UpdatePackage> {
    return this.updates.withdraw(ctxOf(u, t, req), id, body);
  }

  @Get('installations')
  @RequirePermission('updates.publish')
  installations(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request): Promise<UpdateInstallation[]> {
    return this.updates.installations(ctxOf(u, t, req));
  }
}

const downloadQuery = z.object({ issuer: z.string().uuid(), licenseId: z.string().uuid(), installationId: z.string().uuid() }).strict();

/** Where licensed installs ask for updates (no session: the license is the credential, answers are signed). */
@Controller('updates')
export class UpdatesFeedController {
  constructor(private readonly updates: UpdatesService) {}

  @Post('feed')
  @HttpCode(200)
  @RateLimit({ name: 'update-feed', limit: 60, windowSec: 600, by: 'ip' })
  feed(@Body(new ZodPipe(updateFeedRequestSchema)) body: UpdateFeedRequest) {
    return this.updates.feed(body);
  }

  @Get('download/:packageId')
  @RateLimit({ name: 'update-download', limit: 20, windowSec: 600, by: 'ip' })
  async download(
    @Param('packageId', new ParseUUIDPipe()) packageId: string,
    @Query(new ZodPipe(downloadQuery)) q: z.infer<typeof downloadQuery>,
    @Res() res: Response,
  ): Promise<void> {
    sendFile(res, await this.updates.downloadFor({ ...q, packageId }));
  }
}

/** Public: lets MARIS Desktop Pro check that an address is a MARIS server and read the keys it trusts. */
@Controller('about')
export class AboutController {
  constructor(private readonly desktop: DesktopUpdatesService) {}

  @Get()
  @RateLimit({ name: 'about', limit: 60, windowSec: 60, by: 'ip' })
  about(): MarisAbout {
    return this.desktop.about();
  }
}

/** MARIS Desktop Pro asks for its updates with its device key (X-Maris-Device), like the Worker. */
@Controller('agent/desktop')
export class DesktopUpdatesController {
  constructor(private readonly desktop: DesktopUpdatesService) {}

  @Get('update')
  @RateLimit({ name: 'desktop-update', limit: 30, windowSec: 600, by: 'ip' })
  offer(@Headers('x-maris-device') key: string | undefined, @Query(new ZodPipe(desktopUpdateQuerySchema)) q: DesktopUpdateQuery): Promise<{ offer: DesktopUpdateOffer | null }> {
    return this.desktop.offer(key, q.version);
  }

  @Get('update/:id/file')
  @RateLimit({ name: 'desktop-update-file', limit: 10, windowSec: 600, by: 'ip' })
  async file(@Headers('x-maris-device') key: string | undefined, @Param('id', new ParseUUIDPipe()) id: string, @Res() res: Response): Promise<void> {
    sendFile(res, await this.desktop.file(key, id));
  }
}
