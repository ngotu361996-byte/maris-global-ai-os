import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import {
  addGoogleAdsAccountSchema,
  addTiktokAdsAccountSchema,
  adsMultiReportSchema,
  adsSettingsSchema,
  googleAdsListSchema,
  tiktokAdsCallbackSchema,
  updateAdsAccountSchema,
  type AddGoogleAdsAccount,
  type AddTiktokAdsAccount,
  type AdsAccountResponse,
  type AdsMultiReportQuery,
  type AdsMultiReportResponse,
  type AdsMultiStatusResponse,
  type AdsMultiSyncResponse,
  type AdsSettingsInput,
  type GoogleAdsCustomerResponse,
  type TiktokAdsCallback,
  type TiktokAdvertiserResponse,
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { AuthGuard } from '../auth/auth.guard';
import { clientIp, CurrentTenant, CurrentUser, type AuthUser, type TenantContext } from '../common/request-context';
import { ZodPipe } from '../common/zod.pipe';
import { RequirePermission, TenantGuard } from '../tenancy/tenant.guard';
import { AdsMultiService } from './ads-multi.service';

const ctxOf = (user: AuthUser, tenant: TenantContext, req: Request): Ctx => ({
  tenantId: tenant.id,
  userId: user.id,
  ip: clientIp(req),
});

/**
 * Google Ads and TikTok Ads in the Ads Command Center (spec Parts 16, 17 and 19). Reading needs
 * ads.read; settings, connecting and removing accounts and reading now need ads.manage.
 */
@Controller('ads-multi')
@UseGuards(AuthGuard, TenantGuard)
export class AdsMultiController {
  constructor(private readonly ads: AdsMultiService) {}

  @Get()
  @RequirePermission('ads.read')
  status(@CurrentUser() user: AuthUser, @CurrentTenant() tenant: TenantContext, @Req() req: Request): Promise<AdsMultiStatusResponse> {
    return this.ads.status(ctxOf(user, tenant, req), tenant.permissions.has('ads.manage'));
  }

  @Get('report')
  @RequirePermission('ads.read')
  report(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Query(new ZodPipe(adsMultiReportSchema)) q: AdsMultiReportQuery,
  ): Promise<AdsMultiReportResponse> {
    return this.ads.report(ctxOf(user, tenant, req), q);
  }

  @Patch('settings')
  @RequirePermission('ads.manage')
  settings(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Body(new ZodPipe(adsSettingsSchema)) body: AdsSettingsInput,
  ): Promise<AdsMultiStatusResponse> {
    return this.ads.updateSettings(ctxOf(user, tenant, req), body);
  }

  @Get('google/customers')
  @RequirePermission('ads.manage')
  googleCustomers(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Query(new ZodPipe(googleAdsListSchema)) q: z.infer<typeof googleAdsListSchema>,
  ): Promise<GoogleAdsCustomerResponse[]> {
    return this.ads.googleCustomers(ctxOf(user, tenant, req), q.connectionId);
  }

  @Post('google/accounts')
  @RequirePermission('ads.manage')
  addGoogle(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Body(new ZodPipe(addGoogleAdsAccountSchema)) body: AddGoogleAdsAccount,
  ): Promise<AdsAccountResponse> {
    return this.ads.addGoogle(ctxOf(user, tenant, req), body);
  }

  @Post('tiktok/oauth/start')
  @HttpCode(200)
  @RequirePermission('ads.manage')
  tiktokStart(@CurrentUser() user: AuthUser, @CurrentTenant() tenant: TenantContext, @Req() req: Request): Promise<{ url: string }> {
    return this.ads.tiktokStart(ctxOf(user, tenant, req));
  }

  @Post('tiktok/oauth/callback')
  @HttpCode(200)
  @RequirePermission('ads.manage')
  tiktokCallback(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Body(new ZodPipe(tiktokAdsCallbackSchema)) body: TiktokAdsCallback,
  ): Promise<AdsMultiStatusResponse> {
    return this.ads.tiktokCallback(ctxOf(user, tenant, req), body);
  }

  @Get('tiktok/auths/:id/advertisers')
  @RequirePermission('ads.manage')
  advertisers(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<TiktokAdvertiserResponse[]> {
    return this.ads.tiktokAdvertisers(ctxOf(user, tenant, req), id);
  }

  @Delete('tiktok/auths/:id')
  @HttpCode(204)
  @RequirePermission('ads.manage')
  async removeAuth(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.ads.removeTiktokAuth(ctxOf(user, tenant, req), id);
  }

  @Post('tiktok/accounts')
  @RequirePermission('ads.manage')
  addTiktok(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Body(new ZodPipe(addTiktokAdsAccountSchema)) body: AddTiktokAdsAccount,
  ): Promise<AdsAccountResponse> {
    return this.ads.addTiktok(ctxOf(user, tenant, req), body);
  }

  @Patch('accounts/:id')
  @RequirePermission('ads.manage')
  update(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateAdsAccountSchema)) body: z.infer<typeof updateAdsAccountSchema>,
  ): Promise<AdsAccountResponse> {
    return this.ads.updateAccount(ctxOf(user, tenant, req), id, body.enabled);
  }

  @Delete('accounts/:id')
  @HttpCode(204)
  @RequirePermission('ads.manage')
  async remove(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.ads.removeAccount(ctxOf(user, tenant, req), id);
  }

  @Post('accounts/:id/sync')
  @HttpCode(200)
  @RequirePermission('ads.manage')
  syncOne(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AdsMultiSyncResponse> {
    return this.ads.syncNow(ctxOf(user, tenant, req), id);
  }

  @Post('sync')
  @HttpCode(200)
  @RequirePermission('ads.manage')
  syncAll(@CurrentUser() user: AuthUser, @CurrentTenant() tenant: TenantContext, @Req() req: Request): Promise<AdsMultiSyncResponse> {
    return this.ads.syncNow(ctxOf(user, tenant, req));
  }
}
