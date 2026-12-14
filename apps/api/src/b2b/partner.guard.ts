import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { schema } from '@maris/db';
import {
  PARTNER_COMPANY_HEADER,
  type B2bCompanyStatus,
  type B2bPartnerRole,
} from '@maris/contracts';
import type { MarisRequest } from '../common/request-context';
import { APP_CONFIG, type AppConfig } from '../config';
import { DbService } from '../db/db.service';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PartnerContext {
  userId: string;
  tenantId: string;
  companyId: string;
  role: B2bPartnerRole;
  status: B2bCompanyStatus;
  locationIds: string[];
}

export interface PartnerRequest extends MarisRequest {
  partner?: PartnerContext;
}

export const disabled = () =>
  new NotFoundException({
    code: 'B2B_DISABLED',
    message: 'Chức năng B2B chưa bật trên bản cài này',
  });

/**
 * Portal requests of a partner company's people (B2B). X-Partner-Company-Id only chooses among the
 * companies the signed-in person belongs to, read through the portal view under maris_partner; it
 * is never trusted alone. People of a partner are not tenant members, so TenantGuard never applies.
 * Must run after AuthGuard.
 */
@Injectable()
export class PartnerGuard implements CanActivate {
  constructor(
    private readonly db: DbService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.config.B2B_ENABLED) throw disabled();
    const req = context.switchToHttp().getRequest<PartnerRequest>();
    const user = req.user;
    if (!user)
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Thiếu phiên đăng nhập' });
    const companyId = req.headers[PARTNER_COMPANY_HEADER];
    if (typeof companyId !== 'string' || !UUID_RE.test(companyId)) {
      throw new ForbiddenException({
        code: 'PARTNER_REQUIRED',
        message: 'Thiếu hoặc sai X-Partner-Company-Id',
      });
    }
    const v = schema.b2bPortalMyCompanies;
    const [m] = await this.db.withPartner(
      { userId: user.id, tenantId: null, companyId: null },
      (tx) => tx.select().from(v).where(eq(v.companyId, companyId)).limit(1),
    );
    if (!m)
      throw new ForbiddenException({
        code: 'B2B_NOT_PARTNER',
        message: 'Bạn không thuộc doanh nghiệp đối tác này',
      });
    req.partner = {
      userId: user.id,
      tenantId: m.tenantId,
      companyId: m.companyId,
      role: m.role,
      status: m.status,
      locationIds: m.locationIds,
    };
    return true;
  }
}

export const CurrentPartner = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): PartnerContext => {
    const partner = ctx.switchToHttp().getRequest<PartnerRequest>().partner;
    if (!partner) throw new Error('CurrentPartner used without PartnerGuard');
    return partner;
  },
);
