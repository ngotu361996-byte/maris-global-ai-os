import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  addLocationSchema,
  addVerificationSchema,
  decideCompanySchema,
  listCompaniesSchema,
  portalSettingsSchema,
  reviewCompanySchema,
  type AddLocation,
  type AddVerification,
  type B2bCompanyDetail,
  type B2bCompanyResponse,
  type DecideCompany,
  type ListCompanies,
  type PortalSettingsResponse,
  type PortalSettingsUpdate,
  type ReviewCompany,
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { AuthGuard } from '../auth/auth.guard';
import {
  clientIp,
  CurrentTenant,
  CurrentUser,
  type AuthUser,
  type TenantContext,
} from '../common/request-context';
import { ZodPipe } from '../common/zod.pipe';
import { RequirePermission, TenantGuard } from '../tenancy/tenant.guard';
import { B2bService } from './b2b.service';

const ctxOf = (user: AuthUser, tenant: TenantContext, req: Request): Ctx => ({
  tenantId: tenant.id,
  userId: user.id,
  ip: clientIp(req),
});

/**
 * B2B partners, staff side (Sprint B1, M01–M06). Reading needs b2b.read; the registration link,
 * branches, paper checks and taking a registration into checking need b2b.manage; approving,
 * rejecting, suspending and reinstating need b2b.approve.
 */
@Controller('b2b')
@UseGuards(AuthGuard, TenantGuard)
export class B2bController {
  constructor(private readonly b2b: B2bService) {}

  @Get('portal')
  @RequirePermission('b2b.read')
  portal(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
  ): Promise<PortalSettingsResponse> {
    return this.b2b.portal(ctxOf(user, tenant, req));
  }

  @Put('portal')
  @RequirePermission('b2b.manage')
  setPortal(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Body(new ZodPipe(portalSettingsSchema)) body: PortalSettingsUpdate,
  ): Promise<PortalSettingsResponse> {
    return this.b2b.setPortal(ctxOf(user, tenant, req), body.registrationOpen);
  }

  @Post('portal/rotate-key')
  @HttpCode(200)
  @RequirePermission('b2b.manage')
  rotate(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Body(new ZodPipe(portalSettingsSchema)) body: PortalSettingsUpdate,
  ): Promise<PortalSettingsResponse> {
    return this.b2b.setPortal(ctxOf(user, tenant, req), body.registrationOpen, true);
  }

  @Get('companies')
  @RequirePermission('b2b.read')
  list(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Query(new ZodPipe(listCompaniesSchema)) q: ListCompanies,
  ): Promise<B2bCompanyResponse[]> {
    return this.b2b.list(ctxOf(user, tenant, req), q);
  }

  @Get('companies/:id')
  @RequirePermission('b2b.read')
  detail(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<B2bCompanyDetail> {
    return this.b2b.detail(ctxOf(user, tenant, req), id);
  }

  @Post('companies/:id/locations')
  @RequirePermission('b2b.manage')
  addLocation(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(addLocationSchema)) body: AddLocation,
  ): Promise<B2bCompanyDetail> {
    return this.b2b.addLocation(ctxOf(user, tenant, req), id, body);
  }

  @Post('companies/:id/verifications')
  @RequirePermission('b2b.manage')
  addVerification(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(addVerificationSchema)) body: AddVerification,
  ): Promise<B2bCompanyDetail> {
    return this.b2b.addVerification(ctxOf(user, tenant, req), id, body);
  }

  @Post('companies/:id/review')
  @HttpCode(200)
  @RequirePermission('b2b.manage')
  review(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(reviewCompanySchema)) body: ReviewCompany,
  ): Promise<B2bCompanyDetail> {
    return this.b2b.review(ctxOf(user, tenant, req), id, body);
  }

  @Post('companies/:id/decision')
  @HttpCode(200)
  @RequirePermission('b2b.approve')
  decision(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(decideCompanySchema)) body: DecideCompany,
  ): Promise<B2bCompanyDetail> {
    return this.b2b.decide(ctxOf(user, tenant, req), id, body);
  }
}
