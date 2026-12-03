import {
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, inArray, isNotNull, isNull, ne } from 'drizzle-orm';
import { schema, uuidv7 } from '@maris/db';
import {
  CREATIVE_BRIEF,
  CREATIVE_BRIEF_RULES,
  CREATIVE_PLANS_MAX,
  CREATIVE_TOOLS,
  creativeBriefPrompt,
  creativeBriefSchema,
  creativePlanStepSchema,
  creativeStepCostUsd,
  parseCreativePlan,
  type CreativeAsset,
  type CreativeBriefInput,
  type CreativeBriefResponse,
  type CreativePlan,
  type CreativePlanStepInput,
} from '@maris/contracts';
import type { ChatTurn } from '../ai/adapters';
import { AiProvidersService } from '../ai/ai-providers.service';
import { AiRouterService, type ProviderRow, type RouteResult } from '../ai/ai-router.service';
import { orderCandidates, type Ctx } from '../ai/chat.service';
import { ControlService, estopKey } from '../ai/control.service';
import { CostGovernorService } from '../ai/cost-governor.service';
import { applyRegistry, ModelsService } from '../ai/models.service';
import { AuditService } from '../audit/audit.service';
import { DbService, type Tx } from '../db/db.service';
import { SecretVaultService } from '../secrets/secret-vault.service';
import { ContentService } from './content.service';

const { aiProviderCalls, contentAssets, contentCreativePlans } = schema;
type PlanRow = typeof contentCreativePlans.$inferSelect;
/** How long the AI may take to plan. */
const PLAN_TIMEOUT_MS = 120_000;

/**
 * The AI Creative Director (Sprint 82): from a request in a person's words and the images and
 * videos of the source library, an AI proposes which of MARIS's tools to use on which file. Only
 * the titles and descriptions of the files are sent, never the files. The call goes through the
 * Emergency Stop, the Cost Governor and the AI Router like any other AI call. The plan is a
 * proposal: nothing is queued or made. The plan itself is kept (Sprint 84), so a person can come
 * back to it and tick the steps they have done.
 */
@Injectable()
export class ContentCreativeService {
  private readonly logger = new Logger('ContentCreative');

  constructor(
    private readonly db: DbService,
    private readonly content: ContentService,
    private readonly providers: AiProvidersService,
    private readonly models: ModelsService,
    private readonly governor: CostGovernorService,
    private readonly router: AiRouterService,
    private readonly control: ControlService,
    private readonly vault: SecretVaultService,
    private readonly audit: AuditService,
  ) {}

  async brief(ctx: Ctx, raw: CreativeBriefInput): Promise<CreativeBriefResponse> {
    const input = creativeBriefSchema.parse(raw);
    const prepared = await this.db.withContext(ctx, async (tx) => {
      await this.control.assertRunning(tx, ctx.tenantId);
      if (input.folderId) await this.content.folderIn(tx, ctx, input.folderId, 'source');
      // Files a person may use for new content: not archived, not marked "must not be used".
      const rows = await tx
        .select({
          id: contentAssets.id,
          title: contentAssets.title,
          kind: contentAssets.kind,
          description: contentAssets.description,
        })
        .from(contentAssets)
        .where(
          and(
            eq(contentAssets.tenantId, ctx.tenantId),
            inArray(contentAssets.kind, ['image', 'video']),
            isNotNull(contentAssets.storageKey),
            isNull(contentAssets.archivedAt),
            ne(contentAssets.rightsStatus, 'restricted'),
            ...(input.folderId ? [eq(contentAssets.folderId, input.folderId)] : []),
          ),
        )
        .orderBy(desc(contentAssets.createdAt), desc(contentAssets.id))
        .limit(CREATIVE_BRIEF.assetsMax);
      if (!rows.length)
        throw new ConflictException({
          code: 'CREATIVE_NO_ASSETS',
          message: input.folderId
            ? 'Thư mục này chưa có ảnh hay video nào dùng được'
            : 'Kho nội dung gốc chưa có ảnh hay video nào dùng được: hãy tải lên trước',
        });
      const candidates = await this.governor.filter(
        tx,
        ctx.tenantId,
        applyRegistry(
          orderCandidates(
            (await this.providers.rows(tx, ctx.tenantId)).filter((p) => p.enabled),
            null,
            null,
          ),
          await this.models.rows(tx, ctx.tenantId),
          undefined,
        ),
      );
      if (!candidates.length)
        throw new ConflictException({
          code: 'NO_PROVIDER',
          message: 'Chưa có AI Provider nào đang bật',
        });
      const assets: CreativeAsset[] = rows.map((r) => ({
        id: r.id,
        title: r.title,
        kind: r.kind as 'image' | 'video',
        description: (r.description ?? '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, CREATIVE_BRIEF.descriptionMax),
      }));
      return { assets, candidates };
    });

    const messages: ChatTurn[] = [
      { role: 'system', content: CREATIVE_BRIEF_RULES },
      { role: 'user', content: creativeBriefPrompt(input.request, prepared.assets) },
    ];
    const abort = new AbortController();
    const unwatch = this.control.watch([estopKey(ctx.tenantId)], abort);
    const timer = setTimeout(() => abort.abort(), PLAN_TIMEOUT_MS);
    let routed: RouteResult;
    try {
      routed = await this.router.route({
        candidates: prepared.candidates,
        messages,
        signal: abort.signal,
        emit: () => undefined,
        resolveKey: (p: ProviderRow) =>
          p.secretRef
            ? this.db.withContext(ctx, (tx) => this.vault.resolve(tx, ctx.tenantId, p.secretRef!))
            : Promise.resolve(null),
      });
    } finally {
      clearTimeout(timer);
      unwatch();
    }

    let plan: CreativePlan | null = null;
    let problem: string | null = null;
    if (routed.status === 'complete')
      try {
        plan = parseCreativePlan(routed.content, prepared.assets);
      } catch (e) {
        problem = (e as Error).message;
      }
    else problem = routed.errorMessage ?? 'AI không trả lời';

    const steps = (plan?.steps ?? []).map((s) => {
      const asset = prepared.assets[s.file]!;
      const tool = CREATIVE_TOOLS[s.tool];
      return {
        tool: s.tool,
        label: tool.label,
        where: tool.where,
        assetId: asset.id,
        assetTitle: asset.title,
        assetKind: asset.kind,
        note: s.note,
        count: s.count,
        seconds: s.seconds,
        costUsd: creativeStepCostUsd(s),
        minutes: tool.minutes * s.count,
        done: false,
      };
    });
    const totalUsd = Math.round(steps.reduce((n, s) => n + (s.costUsd ?? 0), 0) * 1000) / 1000;

    const unpriced = steps.filter((s) => s.costUsd === null).length;
    const totalMinutes = steps.reduce((n, s) => n + s.minutes, 0);
    const saved = await this.db.withContext(ctx, async (tx) => {
      if (routed.calls.length) {
        await tx.insert(aiProviderCalls).values(
          routed.calls.map((c) => ({
            id: uuidv7(),
            tenantId: ctx.tenantId,
            providerId: c.providerId,
            model: c.model,
            outcome: c.outcome,
            errorCode: c.errorCode,
            inputTokens: c.inputTokens,
            outputTokens: c.outputTokens,
            costUsd: c.costUsd == null ? null : String(c.costUsd),
            latencyMs: c.latencyMs,
          })),
        );
        await this.governor.afterSpend(tx, ctx.tenantId);
      }
      if (!plan) return null;
      const now = new Date();
      const values = {
        id: uuidv7(),
        tenantId: ctx.tenantId,
        request: input.request,
        folderId: input.folderId,
        summary: plan.summary,
        steps,
        totalUsd: String(totalUsd),
        unpriced,
        totalMinutes,
        dropped: plan.dropped,
        assets: prepared.assets.length,
        model: (routed.model ?? '').slice(0, 200),
        createdBy: ctx.userId,
        createdAt: now,
        updatedAt: now,
      };
      // A plan without steps has nothing to come back to: it is answered, not kept.
      if (steps.length) await tx.insert(contentCreativePlans).values(values);
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'content.creative_brief.drafted',
        targetType: steps.length ? 'creative_plan' : 'tenant',
        targetId: steps.length ? values.id : ctx.tenantId,
        metadata: {
          request: input.request,
          folderId: input.folderId,
          assets: prepared.assets.length,
          steps: steps.map((s) => ({ tool: s.tool, assetId: s.assetId, count: s.count })),
          dropped: plan.dropped,
          estimateUsd: totalUsd,
          providerId: routed.provider?.id ?? null,
          model: routed.model,
          costUsd: routed.costUsd,
        },
        ip: ctx.ip,
      });
      return { row: values, kept: steps.length > 0 };
    });

    if (!plan || !saved) {
      this.logger.warn(`creative brief failed: ${routed.errorCode ?? 'UNREADABLE'}`);
      throw new HttpException(
        {
          code: routed.status === 'complete' ? 'CREATIVE_AI_UNREADABLE' : 'CREATIVE_AI_FAILED',
          message: `AI chưa lập được kế hoạch: ${problem}`,
        },
        502,
      );
    }
    return { ...this.view(saved.row), id: saved.kept ? saved.row.id : null };
  }

  /** The kept plans of the company, the newest first. */
  list(ctx: Ctx): Promise<CreativeBriefResponse[]> {
    return this.db.withContext(ctx, async (tx) =>
      (
        await tx
          .select()
          .from(contentCreativePlans)
          .where(eq(contentCreativePlans.tenantId, ctx.tenantId))
          .orderBy(desc(contentCreativePlans.createdAt), desc(contentCreativePlans.id))
          .limit(CREATIVE_PLANS_MAX)
      ).map((r) => this.view(r)),
    );
  }

  /** Ticks, or unticks, one step of a kept plan as done. Nothing is run. */
  markStep(ctx: Ctx, id: string, raw: CreativePlanStepInput): Promise<CreativeBriefResponse> {
    const input = creativePlanStepSchema.parse(raw);
    return this.db.withContext(ctx, async (tx) => {
      const row = await this.plan(tx, ctx, id);
      const step = row.steps[input.step];
      if (!step)
        throw new NotFoundException({
          code: 'CREATIVE_STEP_NOT_FOUND',
          message: 'Kế hoạch không có bước này',
        });
      if (step.done === input.done) return this.view(row);
      const steps = row.steps.map((s, i) => (i === input.step ? { ...s, done: input.done } : s));
      const [next] = await tx
        .update(contentCreativePlans)
        .set({ steps, updatedAt: new Date() })
        .where(
          and(eq(contentCreativePlans.tenantId, ctx.tenantId), eq(contentCreativePlans.id, id)),
        )
        .returning();
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: input.done
          ? 'content.creative_plan.step_done'
          : 'content.creative_plan.step_undone',
        targetType: 'creative_plan',
        targetId: id,
        metadata: { step: input.step, tool: step.tool, assetId: step.assetId },
        ip: ctx.ip,
      });
      return this.view(next!);
    });
  }

  /** Removes a kept plan. What was made by running its steps stays. */
  remove(ctx: Ctx, id: string): Promise<void> {
    return this.db.withContext(ctx, async (tx) => {
      const row = await this.plan(tx, ctx, id);
      await tx
        .delete(contentCreativePlans)
        .where(
          and(eq(contentCreativePlans.tenantId, ctx.tenantId), eq(contentCreativePlans.id, id)),
        );
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'content.creative_plan.deleted',
        targetType: 'creative_plan',
        targetId: id,
        metadata: {
          request: row.request,
          steps: row.steps.length,
          done: row.steps.filter((s) => s.done).length,
        },
        ip: ctx.ip,
      });
    });
  }

  private async plan(tx: Tx, ctx: Ctx, id: string): Promise<PlanRow> {
    const [row] = await tx
      .select()
      .from(contentCreativePlans)
      .where(and(eq(contentCreativePlans.tenantId, ctx.tenantId), eq(contentCreativePlans.id, id)))
      .for('update');
    if (!row)
      throw new NotFoundException({
        code: 'CREATIVE_PLAN_NOT_FOUND',
        message: 'Không tìm thấy kế hoạch này',
      });
    return row;
  }

  private view(r: Omit<PlanRow, 'folderId' | 'createdBy' | 'updatedAt' | 'tenantId'>) {
    return {
      id: r.id as string | null,
      request: r.request,
      createdAt: r.createdAt.toISOString(),
      summary: r.summary,
      steps: r.steps as CreativeBriefResponse['steps'],
      totalUsd: Number(r.totalUsd),
      unpriced: r.unpriced,
      totalMinutes: r.totalMinutes,
      dropped: r.dropped,
      assets: r.assets,
      model: r.model,
    } satisfies CreativeBriefResponse;
  }
}
