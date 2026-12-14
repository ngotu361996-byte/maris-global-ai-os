import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  B2B_DOCUMENT_KINDS,
  PARTNER_DOCUMENT_KIND_HEADER,
  partnerInviteAcceptSchema,
  partnerInviteSchema,
  partnerInviteTokenSchema,
  partnerRegisterSchema,
  type B2bDocumentKind,
  type B2bDocumentResponse,
  type B2bInviteCreated,
  type PartnerCompanyResponse,
  type PartnerInvite,
  type PartnerInviteAccept,
  type PartnerInvitePreview,
  type PartnerInviteToken,
  type PartnerMembershipResponse,
  type PartnerRegister,
  type PartnerRegisterResponse,
} from '@maris/contracts';
import { AuthGuard } from '../auth/auth.guard';
import { AuthService } from '../auth/auth.service';
import {
  secureCookies,
  sessionTokenFrom,
  setSessionCookie,
  wantsCookie,
} from '../auth/session-cookie';
import { clientIp, CurrentUser, type AuthUser } from '../common/request-context';
import { ZodPipe } from '../common/zod.pipe';
import { APP_CONFIG, type AppConfig } from '../config';
import { RateLimit } from '../ratelimit/rate-limit.guard';
import { B2bService } from './b2b.service';
import { CurrentPartner, PartnerGuard, type PartnerContext } from './partner.guard';
import { PartnerSelfService } from './partner-self.service';
import { PartnerService } from './partner.service';

/**
 * The partner portal. Registration and accepting an invitation are public (the person may have
 * no account yet); the rest needs a session, and the company routes need PartnerGuard
 * (membership of that company). Sprint B1: register, memberships, company. Sprint B2: papers,
 * invitations, removing a colleague.
 */
@Controller('partner')
export class PartnerController {
  constructor(
    private readonly b2b: B2bService,
    private readonly partners: PartnerService,
    private readonly self: PartnerSelfService,
    private readonly auth: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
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

  /**
   * A paper, sent as the raw body (Content-Type application/octet-stream) with the file name in
   * X-File-Name (URI-encoded) and its kind in X-Document-Kind. The type is read from the content.
   */
  @Post('documents')
  @UseGuards(AuthGuard, PartnerGuard)
  @RateLimit({ name: 'partner-document', limit: 30, windowSec: 3600, by: 'ip' })
  async upload(
    @CurrentPartner() partner: PartnerContext,
    @Req() req: Request,
  ): Promise<B2bDocumentResponse> {
    if (!String(req.headers['content-type'] ?? '').startsWith('application/octet-stream'))
      throw new BadRequestException({
        code: 'FILE_BAD_REQUEST',
        message: 'Gửi tệp với Content-Type application/octet-stream',
      });
    const kind = String(req.headers[PARTNER_DOCUMENT_KIND_HEADER] ?? '');
    if (!(B2B_DOCUMENT_KINDS as readonly string[]).includes(kind))
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Chọn loại giấy tờ (X-Document-Kind)',
      });
    let name: string;
    try {
      name = decodeURIComponent(String(req.headers['x-file-name'] ?? ''));
    } catch {
      throw new BadRequestException({ code: 'FILE_BAD_REQUEST', message: 'Tên tệp không hợp lệ' });
    }
    if (!name)
      throw new BadRequestException({
        code: 'FILE_BAD_REQUEST',
        message: 'Thiếu tên tệp (X-File-Name)',
      });
    const data = await this.self.readBody(req);
    return this.self.upload(partner, kind as B2bDocumentKind, name, data, clientIp(req));
  }

  @Post('invites')
  @UseGuards(AuthGuard, PartnerGuard)
  invite(
    @CurrentPartner() partner: PartnerContext,
    @Req() req: Request,
    @Body(new ZodPipe(partnerInviteSchema)) body: PartnerInvite,
  ): Promise<B2bInviteCreated> {
    return this.self.invite(partner, body, clientIp(req));
  }

  @Post('invites/:id/revoke')
  @HttpCode(204)
  @UseGuards(AuthGuard, PartnerGuard)
  revoke(
    @CurrentPartner() partner: PartnerContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.self.revokeInvite(partner, id, clientIp(req));
  }

  @Post('members/:userId/remove')
  @HttpCode(204)
  @UseGuards(AuthGuard, PartnerGuard)
  removeMember(
    @CurrentPartner() partner: PartnerContext,
    @Req() req: Request,
    @Param('userId', ParseUUIDPipe) userId: string,
  ): Promise<void> {
    return this.self.removeMember(partner, userId, clientIp(req));
  }

  /** Public: what an invitation is for, before accepting it. */
  @Post('invites/preview')
  @HttpCode(200)
  @RateLimit({ name: 'partner-invite', limit: 20, windowSec: 900, by: 'ip' })
  preview(
    @Body(new ZodPipe(partnerInviteTokenSchema)) body: PartnerInviteToken,
  ): Promise<PartnerInvitePreview> {
    return this.self.preview(body.token);
  }

  /** Public: the invitee may not have an account yet. A session, if present, identifies an existing account. */
  @Post('invites/accept')
  @HttpCode(200)
  @RateLimit({ name: 'partner-invite', limit: 20, windowSec: 900, by: 'ip' })
  async accept(
    @Body(new ZodPipe(partnerInviteAcceptSchema)) body: PartnerInviteAccept,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const token = sessionTokenFrom(req);
    const sessionUser = token ? await this.auth.resolveSession(token) : null;
    const result = await this.self.accept(body, sessionUser?.id ?? null, {
      ip: clientIp(req),
      userAgent: req.headers['user-agent'] ?? null,
    });
    if ('token' in result && wantsCookie(req)) {
      setSessionCookie(res, result.token, new Date(result.expiresAt), secureCookies(this.config));
      return { expiresAt: result.expiresAt };
    }
    return result;
  }
}
