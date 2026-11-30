import { Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { schema } from '@maris/db';
import {
  DEMO_READINESS_KEYS,
  MARIS_CENTERS,
  type AcceptanceCenter,
  type AcceptanceResponse,
  type AcceptanceVerdict,
  type DemoReadinessKey,
  type RecordAcceptance,
} from '@maris/contracts';
import { AuditService } from '../audit/audit.service';
import { DbService, type Tx } from '../db/db.service';

const {
  tenants,
  users,
  demoAcceptance,
  aiProviders,
  metaConnections,
  metaAssets,
  googleConnections,
  googleChannels,
  tiktokAccounts,
  webSites,
  commerceStores,
  devices,
  devRepositories,
} = schema;

export interface AcceptanceCtx {
  tenantId: string;
  userId: string;
  ip: string | null;
}

const WORKER_KINDS = ['gpu_worker', 'media_worker', 'local_ai_worker'] as const;

/**
 * The Acceptance Center (Phase 13, Sprint 49). Readiness is read from the tenant's own
 * connections under its row-level security, so a center whose account or machine is missing is
 * shown "chưa kích hoạt" rather than with sample figures. Each verdict is one row per center,
 * replaced when the owner decides again, and every decision is in the audit log.
 */
@Injectable()
export class AcceptanceService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  async get(ctx: AcceptanceCtx): Promise<AcceptanceResponse> {
    return this.db.withContext({ userId: ctx.userId, tenantId: ctx.tenantId }, async (tx) => {
      const [t] = await tx.select({ name: tenants.name, isDemo: tenants.isDemo }).from(tenants).where(eq(tenants.id, ctx.tenantId));
      if (!t) throw new NotFoundException();
      const readiness = await this.readiness(tx);
      const rows = await tx
        .select({
          center: demoAcceptance.center,
          status: demoAcceptance.status,
          note: demoAcceptance.note,
          decidedBy: demoAcceptance.decidedBy,
          decidedByName: users.displayName,
          decidedAt: demoAcceptance.decidedAt,
        })
        .from(demoAcceptance)
        .leftJoin(users, eq(users.id, demoAcceptance.decidedBy))
        .where(eq(demoAcceptance.tenantId, ctx.tenantId));
      const verdicts = new Map<string, AcceptanceVerdict>(
        rows.map((r) => [
          r.center,
          { status: r.status, note: r.note, decidedBy: r.decidedBy, decidedByName: r.decidedByName ?? '', decidedAt: r.decidedAt.toISOString() },
        ]),
      );
      const centers: AcceptanceCenter[] = MARIS_CENTERS.map((c) => ({
        ...c,
        needs: [...c.needs],
        missing: c.needs.filter((k) => !readiness[k]),
        verdict: verdicts.get(c.code) ?? null,
      }));
      const count = (s: string) => centers.filter((c) => c.verdict?.status === s).length;
      return {
        tenantName: t.name,
        isDemo: t.isDemo,
        readiness,
        centers,
        summary: {
          total: centers.length,
          pass: count('pass'),
          fail: count('fail'),
          skip: count('skip'),
          open: centers.filter((c) => !c.verdict).length,
          notActivated: centers.filter((c) => c.missing.length > 0).length,
        },
      };
    });
  }

  async record(ctx: AcceptanceCtx, center: string, body: Required<RecordAcceptance>): Promise<AcceptanceResponse> {
    const known = MARIS_CENTERS.find((c) => c.code === center);
    if (!known) throw new NotFoundException({ code: 'CENTER_NOT_FOUND', message: 'Không có trung tâm này' });
    await this.db.withContext({ userId: ctx.userId, tenantId: ctx.tenantId }, async (tx) => {
      const [before] = await tx
        .select({ status: demoAcceptance.status })
        .from(demoAcceptance)
        .where(and(eq(demoAcceptance.tenantId, ctx.tenantId), eq(demoAcceptance.center, center)));
      const now = new Date();
      await tx
        .insert(demoAcceptance)
        .values({ tenantId: ctx.tenantId, center, status: body.status, note: body.note, decidedBy: ctx.userId, decidedAt: now })
        .onConflictDoUpdate({
          target: [demoAcceptance.tenantId, demoAcceptance.center],
          set: { status: body.status, note: body.note, decidedBy: ctx.userId, decidedAt: now },
        });
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'demo.acceptance_recorded',
        targetType: 'center',
        targetId: null,
        metadata: { center, name: known.name, status: body.status, previous: before?.status ?? null, note: body.note.slice(0, 200) },
        ip: ctx.ip,
      });
    });
    return this.get(ctx);
  }

  /** Whether each need of a center is met in this tenant. */
  private async readiness(tx: Tx): Promise<Record<DemoReadinessKey, boolean>> {
    const has = (q: PromiseLike<unknown[]>) => async () => (await q).length > 0;
    const one = { x: sql<number>`1` };
    const checks: Record<DemoReadinessKey, () => Promise<boolean>> = {
      ai: has(tx.select(one).from(aiProviders).where(and(eq(aiProviders.enabled, true), isNull(aiProviders.deletedAt))).limit(1)),
      meta: has(tx.select(one).from(metaConnections).where(eq(metaConnections.status, 'active')).limit(1)),
      google: has(tx.select(one).from(googleConnections).where(eq(googleConnections.status, 'active')).limit(1)),
      youtube: has(tx.select(one).from(googleChannels).where(and(eq(googleChannels.enabled, true), isNull(googleChannels.removedAt))).limit(1)),
      tiktok: has(
        tx
          .select(one)
          .from(tiktokAccounts)
          .where(and(eq(tiktokAccounts.status, 'active'), eq(tiktokAccounts.enabled, true)))
          .limit(1),
      ),
      website: has(tx.select(one).from(webSites).where(and(eq(webSites.enabled, true), isNull(webSites.removedAt))).limit(1)),
      shop: has(
        tx
          .select(one)
          .from(commerceStores)
          .where(and(eq(commerceStores.status, 'active'), eq(commerceStores.enabled, true)))
          .limit(1),
      ),
      ads: has(
        tx
          .select(one)
          .from(metaAssets)
          .where(and(eq(metaAssets.kind, 'ad_account'), eq(metaAssets.enabled, true), isNull(metaAssets.removedAt)))
          .limit(1),
      ),
      worker: has(
        tx
          .select(one)
          .from(devices)
          .where(and(eq(devices.status, 'active'), inArray(devices.kind, [...WORKER_KINDS]), isNull(devices.deletedAt)))
          .limit(1),
      ),
      code_runner: has(
        tx
          .select(one)
          .from(devices)
          .where(and(eq(devices.status, 'active'), eq(devices.kind, 'code_runner'), isNull(devices.deletedAt)))
          .limit(1),
      ),
      repo: has(tx.select(one).from(devRepositories).where(and(eq(devRepositories.status, 'ready'), isNull(devRepositories.removedAt))).limit(1)),
    };
    // One transaction runs one query at a time; await them in order.
    const out = {} as Record<DemoReadinessKey, boolean>;
    for (const k of DEMO_READINESS_KEYS) out[k] = await checks[k]();
    return out;
  }
}
