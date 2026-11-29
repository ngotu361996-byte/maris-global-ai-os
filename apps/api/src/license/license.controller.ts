import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import {
  licenseActivateSchema,
  licenseCheckSchema,
  licenseIssueSchema,
  licenseRevokeSchema,
  type IssuedLicense,
  type LicenseActivateInput,
  type LicenseCheckInput,
  type LicenseIssueInput,
  type LicenseIssuer,
  type LicenseRevokeInput,
  type LicenseStatus,
} from '@maris/contracts';
import { AuthGuard } from '../auth/auth.guard';
import { clientIp, CurrentTenant, CurrentUser, type AuthUser, type TenantContext } from '../common/request-context';
import { ZodPipe } from '../common/zod.pipe';
import { RateLimit } from '../ratelimit/rate-limit.guard';
import { RequirePermission, TenantGuard } from '../tenancy/tenant.guard';
import { LicenseService } from './license.service';

const ctxOf = (user: AuthUser, tenant: TenantContext, req: Request) => ({ tenantId: tenant.id, userId: user.id, ip: clientIp(req) });

/**
 * License Engine (spec Part 35). Everyone in a tenant sees its license; activating and removing
 * need license.manage. Issuing and revoking licenses for other installs need license.issue, which
 * only the owner role has.
 */
@Controller('license')
@UseGuards(AuthGuard, TenantGuard)
export class LicenseController {
  constructor(private readonly license: LicenseService) {}

  @Get()
  @RequirePermission('tenant.read')
  status(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request): Promise<LicenseStatus> {
    return this.license.status(ctxOf(u, t, req));
  }

  @Post('activate')
  @HttpCode(200)
  @RequirePermission('license.manage')
  activate(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Body(new ZodPipe(licenseActivateSchema)) body: LicenseActivateInput): Promise<LicenseStatus> {
    return this.license.activate(ctxOf(u, t, req), body);
  }

  @Delete()
  @RequirePermission('license.manage')
  remove(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request): Promise<LicenseStatus> {
    return this.license.remove(ctxOf(u, t, req));
  }

  @Post('refresh')
  @HttpCode(200)
  @RequirePermission('license.manage')
  refresh(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request): Promise<LicenseStatus> {
    return this.license.refresh(ctxOf(u, t, req));
  }

  @Get('issuer')
  @RequirePermission('license.issue')
  issuer(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request): Promise<LicenseIssuer> {
    return this.license.issuer(ctxOf(u, t, req));
  }

  @Get('issued')
  @RequirePermission('license.issue')
  issued(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request): Promise<IssuedLicense[]> {
    return this.license.issued(ctxOf(u, t, req));
  }

  @Post('issued')
  @RequirePermission('license.issue')
  issue(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Body(new ZodPipe(licenseIssueSchema)) body: LicenseIssueInput): Promise<IssuedLicense> {
    return this.license.issue(ctxOf(u, t, req), body);
  }

  @Post('issued/:id/revoke')
  @HttpCode(200)
  @RequirePermission('license.issue')
  revoke(
    @CurrentUser() u: AuthUser,
    @CurrentTenant() t: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(licenseRevokeSchema)) body: LicenseRevokeInput,
  ): Promise<IssuedLicense> {
    return this.license.revoke(ctxOf(u, t, req), id, body);
  }
}

/** Where installs check in (no session; the answer is signed). */
@Controller('license')
export class LicenseCheckController {
  constructor(private readonly license: LicenseService) {}

  @Post('check')
  @HttpCode(200)
  @RateLimit({ name: 'license-check', limit: 30, windowSec: 600, by: 'ip' })
  check(@Body(new ZodPipe(licenseCheckSchema)) body: LicenseCheckInput) {
    return this.license.check(body);
  }
}
