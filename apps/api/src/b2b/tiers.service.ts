import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { asc, count, eq } from 'drizzle-orm';
import { schema, uuidv7 } from '@maris/db';
import {
  DEFAULT_B2B_TIERS,
  tierRulesSchema,
  type B2bTierResponse,
  type CreateTier,
  type UpdateTier,
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { AuditService } from '../audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../config';
import { DbService, type Tx } from '../db/db.service';
import { disabled } from './partner.guard';

const { b2bTiers, b2bCompanies } = schema;
type TierRow = typeof b2bTiers.$inferSelect;

/**
 * Dealer tiers (B2B Sprint B2, module M07). A tier is a name and a rank with the conditions staff
 * use to move a partner up or down. Tiers carry no prices: price lists come in PHASE 07 and are
 * never LIVE until the owner says so. Tiers are archived, never deleted.
 */
@Injectable()
export class TiersService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private on(): void {
    if (!this.config.B2B_ENABLED) throw disabled();
  }

  async list(ctx: Ctx): Promise<B2bTierResponse[]> {
    this.on();
    return this.db.withContext(ctx, (tx) => this.listIn(tx));
  }

  private async listIn(tx: Tx): Promise<B2bTierResponse[]> {
    const rows = await tx
      .select({ t: b2bTiers, companies: count(b2bCompanies.id) })
      .from(b2bTiers)
      .leftJoin(b2bCompanies, eq(b2bCompanies.tierId, b2bTiers.id))
      .groupBy(b2bTiers.id)
      .orderBy(asc(b2bTiers.rank), asc(b2bTiers.key));
    return rows.map((r) => tierOut(r.t, r.companies));
  }

  /** Adds the standard tiers (silver … oem) that the tenant does not have yet. */
  async addDefaults(ctx: Ctx): Promise<B2bTierResponse[]> {
    this.on();
    return this.db.withContext(ctx, async (tx) => {
      const added = await tx
        .insert(b2bTiers)
        .values(
          DEFAULT_B2B_TIERS.map((t) => ({
            id: uuidv7(),
            tenantId: ctx.tenantId,
            key: t.key,
            name: t.name,
            rank: t.rank,
            createdBy: ctx.userId,
          })),
        )
        .onConflictDoNothing({ target: [b2bTiers.tenantId, b2bTiers.key] })
        .returning({ key: b2bTiers.key });
      if (added.length)
        await this.audit.append(tx, {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          action: 'b2b.tiers_defaults_added',
          targetType: 'b2b_tier',
          targetId: ctx.tenantId,
          metadata: { keys: added.map((a) => a.key) },
          ip: ctx.ip,
        });
      return this.listIn(tx);
    });
  }

  async create(ctx: Ctx, input: CreateTier): Promise<B2bTierResponse[]> {
    this.on();
    return this.db.withContext(ctx, async (tx) => {
      const id = uuidv7();
      const added = await tx
        .insert(b2bTiers)
        .values({
          id,
          tenantId: ctx.tenantId,
          key: input.key,
          name: input.name,
          rank: input.rank,
          description: input.description,
          rules: input.rules,
          createdBy: ctx.userId,
        })
        .onConflictDoNothing({ target: [b2bTiers.tenantId, b2bTiers.key] })
        .returning({ id: b2bTiers.id });
      if (!added.length)
        throw new ConflictException({ code: 'B2B_TIER_TAKEN', message: 'Mã hạng này đã có' });
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'b2b.tier_created',
        targetType: 'b2b_tier',
        targetId: id,
        metadata: { key: input.key, rank: input.rank },
        ip: ctx.ip,
      });
      return this.listIn(tx);
    });
  }

  async update(ctx: Ctx, id: string, input: UpdateTier): Promise<B2bTierResponse[]> {
    this.on();
    return this.db.withContext(ctx, async (tx) => {
      const [t] = await tx.select().from(b2bTiers).where(eq(b2bTiers.id, id)).for('update');
      if (!t)
        throw new NotFoundException({
          code: 'B2B_TIER_NOT_FOUND',
          message: 'Không tìm thấy hạng đại lý',
        });
      const archive = input.archived;
      if (archive === true && !t.archivedAt) {
        const [used] = await tx
          .select({ n: count() })
          .from(b2bCompanies)
          .where(eq(b2bCompanies.tierId, id));
        if ((used?.n ?? 0) > 0)
          throw new ConflictException({
            code: 'B2B_TIER_IN_USE',
            message: 'Còn đối tác ở hạng này. Chuyển họ sang hạng khác trước khi ngừng dùng.',
          });
      }
      await tx
        .update(b2bTiers)
        .set({
          name: input.name ?? t.name,
          rank: input.rank ?? t.rank,
          description: input.description ?? t.description,
          rules: input.rules ?? t.rules,
          archivedAt:
            archive === undefined ? t.archivedAt : archive ? (t.archivedAt ?? new Date()) : null,
          updatedAt: new Date(),
        })
        .where(eq(b2bTiers.id, id));
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: archive === true ? 'b2b.tier_archived' : 'b2b.tier_updated',
        targetType: 'b2b_tier',
        targetId: id,
        metadata: { key: t.key, fields: Object.keys(input) },
        ip: ctx.ip,
      });
      return this.listIn(tx);
    });
  }
}

function tierOut(t: TierRow, companies: number): B2bTierResponse {
  const rules = tierRulesSchema.safeParse(t.rules);
  return {
    id: t.id,
    key: t.key,
    name: t.name,
    rank: t.rank,
    description: t.description,
    rules: rules.success ? rules.data : {},
    archived: t.archivedAt !== null,
    companies,
  };
}
