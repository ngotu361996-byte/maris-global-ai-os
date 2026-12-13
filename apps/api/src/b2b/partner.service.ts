import { Inject, Injectable } from '@nestjs/common';
import { asc } from 'drizzle-orm';
import { schema } from '@maris/db';
import type { PartnerCompanyResponse, PartnerMembershipResponse } from '@maris/contracts';
import { APP_CONFIG, type AppConfig } from '../config';
import { DbService } from '../db/db.service';
import { disabled, type PartnerContext } from './partner.guard';

const { b2bPortalMyCompanies, b2bPortalCompany, b2bPortalLocations, b2bPortalMembers } = schema;

/**
 * What a partner company's people read in the portal. Every query runs as maris_partner through
 * the b2b_portal views, so it can only ever see the company in context.
 */
@Injectable()
export class PartnerService {
  constructor(
    private readonly db: DbService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** The companies the signed-in person belongs to (empty for staff and everyone else). */
  async memberships(userId: string): Promise<PartnerMembershipResponse[]> {
    if (!this.config.B2B_ENABLED) throw disabled();
    const v = b2bPortalMyCompanies;
    const rows = await this.db.withPartner({ userId, tenantId: null, companyId: null }, (tx) =>
      tx.select().from(v).orderBy(asc(v.legalName)),
    );
    return rows.map((r) => ({
      companyId: r.companyId,
      tenantName: r.tenantName,
      legalName: r.legalName,
      tradeName: r.tradeName,
      status: r.status,
      role: r.role,
    }));
  }

  async company(p: PartnerContext): Promise<PartnerCompanyResponse> {
    return this.db.withPartner(
      { userId: p.userId, tenantId: p.tenantId, companyId: p.companyId },
      async (tx) => {
        const [c] = await tx.select().from(b2bPortalCompany).limit(1);
        const locations = await tx
          .select()
          .from(b2bPortalLocations)
          .orderBy(asc(b2bPortalLocations.name));
        const members =
          p.role === 'owner'
            ? await tx.select().from(b2bPortalMembers).orderBy(asc(b2bPortalMembers.createdAt))
            : null;
        return {
          id: c!.id,
          legalName: c!.legalName,
          tradeName: c!.tradeName,
          country: c!.country,
          taxId: c!.taxId,
          entityType: c!.entityType,
          website: c!.website,
          phone: c!.phone,
          email: c!.email,
          address: c!.address,
          status: c!.status,
          statusNote: c!.statusNote,
          createdAt: c!.createdAt.toISOString(),
          decidedAt: c!.decidedAt?.toISOString() ?? null,
          role: p.role,
          locations: locations.map((l) => ({ ...l })),
          members:
            members?.map((m) => ({
              userId: m.userId,
              displayName: m.displayName,
              email: m.email,
              role: m.role,
              locationIds: m.locationIds,
            })) ?? null,
        };
      },
    );
  }
}
