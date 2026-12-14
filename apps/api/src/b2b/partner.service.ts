import { Inject, Injectable } from '@nestjs/common';
import { asc, desc } from 'drizzle-orm';
import { schema } from '@maris/db';
import {
  B2B_UPLOAD_ROLES,
  B2B_UPLOAD_STATUSES,
  type PartnerCompanyResponse,
  type PartnerMembershipResponse,
} from '@maris/contracts';
import { APP_CONFIG, type AppConfig } from '../config';
import { DbService } from '../db/db.service';
import { disabled, type PartnerContext } from './partner.guard';

import { inviteStatus } from './rules';

const {
  b2bPortalMyCompanies,
  b2bPortalCompany,
  b2bPortalLocations,
  b2bPortalMembers,
  b2bPortalDocuments,
  b2bPortalInvites,
} = schema;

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
        const documents = await tx
          .select()
          .from(b2bPortalDocuments)
          .orderBy(desc(b2bPortalDocuments.createdAt));
        const invites =
          p.role === 'owner'
            ? await tx
                .select()
                .from(b2bPortalInvites)
                .orderBy(desc(b2bPortalInvites.createdAt))
                .limit(100)
            : null;
        const now = new Date();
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
          tierName: c!.tierName,
          locations: locations.map((l) => ({ ...l })),
          members:
            members?.map((m) => ({
              userId: m.userId,
              displayName: m.displayName,
              email: m.email,
              role: m.role,
              locationIds: m.locationIds,
            })) ?? null,
          documents: documents.map((d) => ({
            id: d.id,
            kind: d.kind,
            name: d.name,
            mime: d.mime,
            sizeBytes: d.sizeBytes,
            createdAt: d.createdAt.toISOString(),
            uploadedByName: d.uploadedByName,
          })),
          invites:
            invites?.map((i) => ({
              id: i.id,
              email: i.email,
              role: i.role,
              status: inviteStatus(i, now),
              createdAt: i.createdAt.toISOString(),
              expiresAt: i.expiresAt.toISOString(),
            })) ?? null,
          canUpload: B2B_UPLOAD_ROLES.includes(p.role) && B2B_UPLOAD_STATUSES.includes(c!.status),
        };
      },
    );
  }
}
