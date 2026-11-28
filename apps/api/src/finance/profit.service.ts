import { Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lte, sql } from 'drizzle-orm';
import { schema, uuidv7 } from '@maris/db';
import {
  FINANCE_COST_LIMITS,
  FINANCE_EXPENSE_CATEGORIES,
  FINANCE_PROFIT_KEYS,
  type FinanceCostsQuery,
  type FinanceExpenseCategory,
  type FinanceExpenseInput,
  type FinanceExpenseRow,
  type FinanceProfitFigures,
  type FinanceProfitResponse,
  type FinanceProfitVariable,
  type FinanceRange,
  type FinanceUnitCostRow,
  type FinanceUnitCostsInput,
  type FinanceUnitCostsResponse,
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { AuditService } from '../audit/audit.service';
import { skuNorm } from '../commerce/rules';
import { DbService, type Tx } from '../db/db.service';
import { FinanceService, type Worked } from './finance.service';
import { addMoney, cogsOf, costBook, evalFormula, expensePerDay, keptShareOf } from './rules';

const {
  financeUnitCosts,
  financeExpenses,
  financeCloses,
  metaAdInsights,
  metaAdObjects,
  metaAssets,
  adsCampaignDaily,
  adsAccounts,
  users,
} = schema;

export type AdPlatform = 'meta' | 'google_ads' | 'tiktok_ads';
type Vars = Record<FinanceProfitVariable, number>;
const ZERO: Vars = {
  gross_revenue: 0,
  net_revenue: 0,
  cogs: 0,
  platform_fees: 0,
  shipping_cost: 0,
  ad_spend: 0,
  operating_cost: 0,
  shipping: 0,
  tax: 0,
};
const shiftDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const round = (n: number) => Math.round(n * 100) / 100;
/** SKUs without a cost listed in one report, at most. */
const MAX_MISSING = 50;

interface Acc {
  orders: number;
  realizedOrders: number;
  all: Vars;
  realized: Vars;
  adByPlatform: Map<AdPlatform, number>;
  opexByCategory: Map<FinanceExpenseCategory, number>;
  unitsWithoutCost: number;
  daily: Map<string, Vars>;
}

/**
 * Costs and profit in MARIS Business Intelligence (spec Part 21, M27). Cost of goods comes from
 * the unit cost of each SKU sold, on the order's day; platform fees and shipping costs from each
 * store's settings; ad spend from the Meta, Google Ads and TikTok Ads figures MARIS keeps;
 * operating costs from expenses spread over their days. Profit is worked out by the versioned
 * profit formulas, per currency (never added across currencies), with no AI.
 */
@Injectable()
export class ProfitService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly finance: FinanceService,
  ) {}

  /** The cost of each SKU sold in these orders, on any day. */
  async costBookOf(tx: Tx, tenantId: string, rows: Worked[]): Promise<ReturnType<typeof costBook>> {
    const skus = [...new Set(rows.flatMap((r) => r.items.map((i) => skuNorm(i.sku)).filter((x): x is string => !!x)))];
    const costs = skus.length
      ? await tx
          .select()
          .from(financeUnitCosts)
          .where(and(eq(financeUnitCosts.tenantId, tenantId), inArray(financeUnitCosts.skuNorm, skus)))
      : [];
    return costBook(costs.map((x) => ({ skuNorm: x.skuNorm, currency: x.currency, from: x.effectiveFrom, cost: Number(x.cost) })));
  }

  /**
   * Ad spend per day, currency and platform: Meta at campaign level only (ad sets and ads repeat
   * their campaign's spend), Google Ads and TikTok Ads per campaign.
   */
  async adSpend(tx: Tx, tenantId: string, from: string, to: string): Promise<{ day: string; currency: string | null; platform: AdPlatform; spend: string }[]> {
    const meta = await tx
      .select({
        day: metaAdInsights.day,
        currency: metaAssets.currency,
        spend: sql<string>`sum(${metaAdInsights.spend})`,
      })
      .from(metaAdInsights)
      .innerJoin(metaAdObjects, and(eq(metaAdObjects.id, metaAdInsights.objectId), eq(metaAdObjects.level, 'campaign')))
      .innerJoin(metaAssets, eq(metaAssets.id, metaAdInsights.assetId))
      .where(and(eq(metaAdInsights.tenantId, tenantId), gte(metaAdInsights.day, from), lte(metaAdInsights.day, to)))
      .groupBy(metaAdInsights.day, metaAssets.currency);
    const other = await tx
      .select({
        day: adsCampaignDaily.day,
        currency: adsAccounts.currency,
        platform: adsAccounts.platform,
        spend: sql<string>`sum(${adsCampaignDaily.spend})`,
      })
      .from(adsCampaignDaily)
      .innerJoin(adsAccounts, eq(adsAccounts.id, adsCampaignDaily.accountId))
      .where(and(eq(adsCampaignDaily.tenantId, tenantId), gte(adsCampaignDaily.day, from), lte(adsCampaignDaily.day, to)))
      .groupBy(adsCampaignDaily.day, adsAccounts.currency, adsAccounts.platform);
    return [
      ...meta.map((m) => ({ ...m, platform: 'meta' as AdPlatform })),
      ...other.map((o) => ({ ...o, platform: o.platform as AdPlatform })),
    ];
  }

  // ---------------------------------------------------------------------------------- report

  async profit(ctx: Ctx, q: FinanceRange): Promise<FinanceProfitResponse> {
    return this.db.withContext(ctx, async (tx) => {
      const active = await tx
        .select()
        .from(financeCloses)
        .where(and(eq(financeCloses.tenantId, ctx.tenantId), isNull(financeCloses.reopenedAt)));
      const c = await this.finance.compute(tx, ctx.tenantId, q.from, q.to, active);
      const days: string[] = [];
      for (let d = q.from; d <= q.to; d = shiftDay(d, 1)) days.push(d);
      const rows = c.rows.filter((r) => r.day >= q.from && r.day <= q.to && r.status !== null);
      const stores = new Map(c.stores.map((s) => [s.id, s]));

      const book = await this.costBookOf(tx, ctx.tenantId, rows);

      const accs = new Map<string, Acc>();
      const acc = (cur: string): Acc => {
        let a = accs.get(cur);
        if (!a) {
          a = {
            orders: 0,
            realizedOrders: 0,
            all: { ...ZERO },
            realized: { ...ZERO },
            adByPlatform: new Map(),
            opexByCategory: new Map(),
            unitsWithoutCost: 0,
            daily: new Map(days.map((d) => [d, { ...ZERO }])),
          };
          accs.set(cur, a);
        }
        return a;
      };
      const add = (v: Vars, k: FinanceProfitVariable, n: number) => {
        v[k] = addMoney(v[k], n);
      };
      const missing = new Map<string, { sku: string; currency: string; units: number }>();

      for (const r of rows) {
        const a = acc(r.currency);
        const s = stores.get(r.storeId)!;
        const g = cogsOf(
          r.items,
          keptShareOf({ subtotal: r.subtotal, discount: r.discount, refunded: r.refunded }),
          (sku) => book(sku, r.currency, r.day),
          skuNorm,
        );
        for (const m of g.missing) {
          a.unitsWithoutCost += m.units;
          const k = `${m.sku}|${r.currency}`;
          const x = missing.get(k) ?? { sku: m.sku, currency: r.currency, units: 0 };
          x.units += m.units;
          missing.set(k, x);
        }
        const fee = round((Math.max(0, r.net) * s.feePercent) / 100 + s.feePerOrder);
        const part: Partial<Vars> = {
          gross_revenue: r.gross,
          net_revenue: r.net,
          cogs: g.cogs,
          platform_fees: fee,
          shipping_cost: s.shippingCostPerOrder,
          shipping: r.shipping,
          tax: r.tax,
        };
        const realized = r.status === 'unreconciled' || r.status === 'confirmed';
        a.orders++;
        if (realized) a.realizedOrders++;
        const day = a.daily.get(r.day)!;
        for (const [k, n] of Object.entries(part) as [FinanceProfitVariable, number][]) {
          add(a.all, k, n);
          add(day, k, n);
          if (realized) add(a.realized, k, n);
        }
      }

      // Ad spend, on the days each ad account reports.
      const spends = await this.adSpend(tx, ctx.tenantId, q.from, q.to);
      for (const x of spends) {
        const n = Number(x.spend);
        if (!x.currency || !n) continue;
        const a = acc(x.currency);
        add(a.all, 'ad_spend', n);
        add(a.realized, 'ad_spend', n);
        add(a.daily.get(x.day)!, 'ad_spend', n);
        a.adByPlatform.set(x.platform, addMoney(a.adByPlatform.get(x.platform) ?? 0, n));
      }

      // Operating costs, spread over their days.
      const expenses = await tx
        .select()
        .from(financeExpenses)
        .where(
          and(
            eq(financeExpenses.tenantId, ctx.tenantId),
            isNull(financeExpenses.deletedAt),
            lte(financeExpenses.dayFrom, q.to),
            gte(financeExpenses.dayTo, q.from),
          ),
        );
      for (const e of expenses) {
        const a = acc(e.currency);
        const per = expensePerDay({ amount: Number(e.amount), from: e.dayFrom, to: e.dayTo }, days);
        let sum = 0;
        for (const [d, n] of per) {
          sum += n;
          const v = a.daily.get(d)!;
          v.operating_cost += n;
        }
        add(a.all, 'operating_cost', sum);
        add(a.realized, 'operating_cost', sum);
        a.opexByCategory.set(e.category, addMoney(a.opexByCategory.get(e.category) ?? 0, sum));
      }

      const f = c.formulas;
      const currencies: FinanceProfitFigures[] = [...accs.entries()].map(([currency, a]) => {
        const provisional = evalFormula(f.profit.node, a.all);
        return {
          currency,
          orders: a.orders,
          realizedOrders: a.realizedOrders,
          grossRevenue: a.all.gross_revenue,
          netRevenue: a.all.net_revenue,
          realizedNetRevenue: a.realized.net_revenue,
          cogs: a.all.cogs,
          realizedCogs: a.realized.cogs,
          platformFees: a.all.platform_fees,
          shippingCost: a.all.shipping_cost,
          adSpend: a.all.ad_spend,
          adSpendByPlatform: [...a.adByPlatform].map(([platform, spend]) => ({ platform, spend })),
          operatingCost: a.all.operating_cost,
          operatingByCategory: FINANCE_EXPENSE_CATEGORIES.filter((k) => a.opexByCategory.has(k)).map((category) => ({
            category,
            amount: a.opexByCategory.get(category)!,
          })),
          grossProfit: evalFormula(f.gross_profit.node, a.all),
          provisionalProfit: provisional,
          actualProfit: evalFormula(f.profit.node, a.realized),
          margin: a.all.net_revenue > 0 ? round((provisional / a.all.net_revenue) * 100) : null,
          unitsWithoutCost: a.unitsWithoutCost,
          daily: days.map((d) => {
            const v = a.daily.get(d)!;
            const r = { ...v, operating_cost: round(v.operating_cost) };
            const profit = evalFormula(f.profit.node, r);
            return { day: d, netRevenue: r.net_revenue, costs: round(r.net_revenue - profit), profit };
          }),
        };
      });
      currencies.sort((x, y) => y.orders - x.orders || y.adSpend - x.adSpend || x.currency.localeCompare(y.currency));

      const missingCosts = [...missing.values()].sort((x, y) => y.units - x.units).slice(0, MAX_MISSING);
      const warnings: string[] = [];
      const noCost = currencies.reduce((n, x) => n + x.unitsWithoutCost, 0);
      if (noCost)
        warnings.push(`${noCost} sản phẩm đã bán chưa có giá vốn nên giá vốn đang tính là 0: nhập giá vốn ở mục Giá vốn theo SKU`);
      if (rows.length && c.stores.every((s) => !s.feePercent && !s.feePerOrder && !s.shippingCostPerOrder))
        warnings.push('Chưa đặt phí nền tảng và chi phí vận chuyển cho cửa hàng nào: các khoản này đang tính là 0');
      return {
        from: q.from,
        to: q.to,
        timezone: this.finance.timezone,
        formulas: Object.fromEntries(
          FINANCE_PROFIT_KEYS.map((k) => [k, { version: f[k].version, expression: f[k].expression }]),
        ) as FinanceProfitResponse['formulas'],
        currencies,
        missingCosts,
        warnings,
      };
    });
  }

  // ---------------------------------------------------------------------------------- unit costs

  async costs(ctx: Ctx, q: FinanceCostsQuery): Promise<FinanceUnitCostsResponse> {
    return this.db.withContext(ctx, async (tx) => {
      const where = and(
        eq(financeUnitCosts.tenantId, ctx.tenantId),
        q.q ? ilike(financeUnitCosts.sku, `%${q.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`) : undefined,
      );
      const [{ n }] = (await tx.select({ n: count() }).from(financeUnitCosts).where(where)) as [{ n: number }];
      const size = FINANCE_COST_LIMITS.page;
      const rows = await tx
        .select({ c: financeUnitCosts, by: users.displayName })
        .from(financeUnitCosts)
        .leftJoin(users, eq(users.id, financeUnitCosts.setBy))
        .where(where)
        .orderBy(asc(financeUnitCosts.skuNorm), desc(financeUnitCosts.effectiveFrom))
        .limit(size)
        .offset((q.page - 1) * size);
      const items: FinanceUnitCostRow[] = rows.map((r) => ({
        id: r.c.id,
        sku: r.c.sku,
        cost: Number(r.c.cost),
        currency: r.c.currency,
        from: r.c.effectiveFrom,
        setBy: r.by ?? null,
        setAt: r.c.setAt.toISOString(),
      }));
      return { items, total: n, page: q.page, pages: Math.max(1, Math.ceil(n / size)) };
    });
  }

  async saveCosts(ctx: Ctx, input: FinanceUnitCostsInput): Promise<{ saved: number }> {
    await this.db.withContext(ctx, async (tx) => {
      for (const i of input.items) {
        const norm = skuNorm(i.sku)!;
        await tx
          .insert(financeUnitCosts)
          .values({
            id: uuidv7(),
            tenantId: ctx.tenantId,
            skuNorm: norm,
            sku: i.sku.trim(),
            cost: i.cost.toFixed(2),
            currency: i.currency,
            effectiveFrom: i.from,
            setBy: ctx.userId,
          })
          .onConflictDoUpdate({
            target: [financeUnitCosts.tenantId, financeUnitCosts.skuNorm, financeUnitCosts.currency, financeUnitCosts.effectiveFrom],
            set: { cost: i.cost.toFixed(2), sku: i.sku.trim(), setBy: ctx.userId, setAt: new Date() },
          });
      }
      await this.log(tx, ctx, 'finance.unit_costs_saved', 'finance_unit_cost', ctx.tenantId, {
        count: input.items.length,
        items: input.items.slice(0, 20).map((i) => ({ sku: i.sku, cost: i.cost, currency: i.currency, from: i.from })),
      });
    });
    return { saved: input.items.length };
  }

  async deleteCost(ctx: Ctx, id: string): Promise<void> {
    await this.db.withContext(ctx, async (tx) => {
      const [c] = await tx
        .delete(financeUnitCosts)
        .where(and(eq(financeUnitCosts.tenantId, ctx.tenantId), eq(financeUnitCosts.id, id)))
        .returning();
      if (!c) throw new NotFoundException({ code: 'FINANCE_COST_NOT_FOUND', message: 'Không có giá vốn này' });
      await this.log(tx, ctx, 'finance.unit_cost_removed', 'finance_unit_cost', id, {
        sku: c.sku,
        cost: Number(c.cost),
        currency: c.currency,
        from: c.effectiveFrom,
      });
    });
  }

  // ---------------------------------------------------------------------------------- expenses

  async expenses(ctx: Ctx, q: FinanceRange): Promise<FinanceExpenseRow[]> {
    return this.db.withContext(ctx, async (tx) => {
      const rows = await tx
        .select({ e: financeExpenses, by: users.displayName })
        .from(financeExpenses)
        .leftJoin(users, eq(users.id, financeExpenses.createdBy))
        .where(
          and(
            eq(financeExpenses.tenantId, ctx.tenantId),
            isNull(financeExpenses.deletedAt),
            lte(financeExpenses.dayFrom, q.to),
            gte(financeExpenses.dayTo, q.from),
          ),
        )
        .orderBy(desc(financeExpenses.dayFrom), desc(financeExpenses.createdAt))
        .limit(500);
      return rows.map((r) => ({
        id: r.e.id,
        category: r.e.category,
        description: r.e.description,
        amount: Number(r.e.amount),
        currency: r.e.currency,
        from: r.e.dayFrom,
        to: r.e.dayTo,
        createdBy: r.by ?? null,
        createdAt: r.e.createdAt.toISOString(),
      }));
    });
  }

  async addExpense(ctx: Ctx, input: FinanceExpenseInput): Promise<{ id: string }> {
    const id = uuidv7();
    await this.db.withContext(ctx, async (tx) => {
      await tx.insert(financeExpenses).values({
        id,
        tenantId: ctx.tenantId,
        category: input.category,
        description: input.description,
        amount: input.amount.toFixed(2),
        currency: input.currency,
        dayFrom: input.from,
        dayTo: input.to,
        createdBy: ctx.userId,
      });
      await this.log(tx, ctx, 'finance.expense_added', 'finance_expense', id, { ...input });
    });
    return { id };
  }

  async deleteExpense(ctx: Ctx, id: string): Promise<void> {
    await this.db.withContext(ctx, async (tx) => {
      const [e] = await tx
        .update(financeExpenses)
        .set({ deletedAt: new Date(), deletedBy: ctx.userId })
        .where(and(eq(financeExpenses.tenantId, ctx.tenantId), eq(financeExpenses.id, id), isNull(financeExpenses.deletedAt)))
        .returning();
      if (!e) throw new NotFoundException({ code: 'FINANCE_EXPENSE_NOT_FOUND', message: 'Không có khoản chi này' });
      await this.log(tx, ctx, 'finance.expense_removed', 'finance_expense', id, {
        description: e.description,
        amount: Number(e.amount),
        currency: e.currency,
        from: e.dayFrom,
        to: e.dayTo,
      });
    });
  }

  private log(tx: Tx, ctx: Ctx, action: string, targetType: string, targetId: string, metadata: Record<string, unknown>) {
    return this.audit.append(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action,
      targetType,
      targetId,
      metadata,
      ip: ctx.ip,
    });
  }
}
