import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import {
  partnerRegisterSchema,
  type PartnerCompanyResponse,
  type PartnerMembershipResponse,
  type PartnerRegister,
  type PartnerRegisterResponse,
} from '@maris/contracts';
import { AuthGuard } from '../auth/auth.guard';
import { clientIp, CurrentUser, type AuthUser } from '../common/request-context';
import { ZodPipe } from '../common/zod.pipe';
import { RateLimit } from '../ratelimit/rate-limit.guard';
import { B2bService } from './b2b.service';
import { CurrentPartner, PartnerGuard, type PartnerContext } from './partner.guard';
import { PartnerService } from './partner.service';

/**
 * The partner portal (B2B Sprint B1). Registration is public through a tenant's open link; the
 * rest needs a session, and the company routes need PartnerGuard (membership of that company).
 */
@Controller('partner')
export class PartnerController {
  constructor(
    private readonly b2b: B2bService,
    private readonly partners: PartnerService,
  ) {}

  @Post('register')
  @RateLimit({ name: 'partner-register', limit: 5, windowSec: 3600, by: 'ip' })
  register(
    @Req() req: Request,
    @Body(new ZodPipe(partnerRegisterSchema)) body: PartnerRegister,
  ): Promise<PartnerRegisterResponse> {
    return this.b2b.register(body, clientIp(req));
  }

  @Get('memberships')
  @UseGuards(AuthGuard)
  memberships(@CurrentUser() user: AuthUser): Promise<PartnerMembershipResponse[]> {
    return this.partners.memberships(user.id);
  }

  @Get('company')
  @UseGuards(AuthGuard, PartnerGuard)
  company(@CurrentPartner() partner: PartnerContext): Promise<PartnerCompanyResponse> {
    return this.partners.company(partner);
  }
}
