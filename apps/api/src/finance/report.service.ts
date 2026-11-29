import { Injectable } from '@nestjs/common';
import { and, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import { schema } from '@maris/db';
import {
  FINANCE_DATA_STATUS_LABEL,
  FINANCE_EXPORT_LABEL,
  FINANCE_STAFF_BASIS_LABEL,
  ORDER_STATE_LABEL,
  type FinanceExportQuery,
  type FinancePerformanceRow,
  type FinanceProfitFigures,
  type FinanceRange,
  type FinanceReconcileCurrency,
  type FinanceReconcileResponse,
  type FinanceStatementColumn,
  type FinanceStatementResponse,
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { FinanceService } from './finance.service';
import { PerformanceService } from './performance.service';
import { ProfitService, type AdPlatform } from './profit.service';
import { addMoney, monthsOf, previousPeriod, reconcileFindings, toCsv } from './rules';

const { financeCloses, metaAdInsights, metaAdObjects, metaAssets, adsCampaignDaily, adsAccounts } = schema;

const AD_LABEL: Record<AdPlatform, string> = { meta: 'Meta', google_ads: 'Google Ads', tiktok_ads: 'TikTok Ads' };
/** TikTok Ads sends conversions but no conversion value (Sprint 30). */
const HAS_VALUE: Record<AdPlatform, boolean> = { meta: true, google_ads: true, tiktok_ads: false };
const round = (n: number) => Math.round(n * 100) / 100;
const ratio = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) / 100 : null);
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
const shiftDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function columnOf(label: string, from: string, to: string, f: FinanceProfitFigures | undefined): FinanceStatementColumn {
  return {
    label,
    from,
    to,
    orders: f?.orders ?? 0,
    grossRevenue: f?.grossRevenue ?? 0,
    netRevenue: f?.netRevenue ?? 0,
    cogs: f?.cogs ?? 0,
    grossProfit: f?.grossProfit ?? 0,
    platformFees: f?.platformFees ?? 0,
    shippingCost: f?.shippingCost ?? 0,
    adSpend: f?.adSpend ?? 0,
    operatingCost: f?.operatingCost ?? 0,
    provisionalProfit: f?.provisionalProfit ?? 0,
    actualProfit: f?.actualProfit ?? 0,
    margin: f?.margin ?? null,
  };
}

/**
 * Reports in MARIS Business Intelligence (spec Part 21, M27): the income statement by month, the
 * check of what the ad platforms say they sold against what the stores really sold, and CSV files
 * of each report. Everything is worked out by the same formulas as revenue and profit; no AI.
 */
@Injectable()
export class ReportService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly finance: FinanceService,
    private readonly profit: ProfitService,
    private readonly perf: PerformanceService,
  ) {}

  // ------------------------------------------------------------------------- income statement

  async statement(ctx: Ctx, q: FinanceRange): Promise<FinanceStatementResponse> {
    const months = monthsOf(q.from, q.to);
    const prev = previousPeriod(q.from, q.to);
    const [total, before, revenue, ...parts] = await Promise.all([
      this.profit.profit(ctx, q),
      this.profit.profit(ctx, prev),
      this.finance.revenue(ctx, q),
      ...months.map((m) => this.profit.profit(ctx, { from: m.from, to: m.to })),
    ]);
    const currencies = total.currencies.map((t) => {
      const c = t.currency;
      const p = before.currencies.find((x) => x.currency === c);
      return {
        currency: c,
        months: months.map((m, i) => columnOf(m.label, m.from, m.to, parts[i]!.currencies.find((x) => x.currency === c))),
        total: columnOf('Cả kỳ', q.from, q.to, t),
        // No sales in the period before is a zero column, so the change can still be read.
        previous: columnOf('Kỳ trước', prev.from, prev.to, p),
      };
    });
    const confirmedShare: Record<string, number> = {};
    for (const r of revenue.currencies) confirmedShare[r.currency] = r.net > 0 ? Math.round((r.byStatus.confirmed.net / r.net) * 1000) / 10 : 0;
    const warnings = [...total.warnings];
    if (Object.values(confirmedShare).some((s) => s < 100))
      warnings.push('Một phần doanh thu của kỳ chưa được xác nhận: số liệu có thể còn đổi sau khi đối soát (xác nhận kỳ ở trang Doanh thu)');
    return { from: q.from, to: q.to, timezone: total.timezone, formulas: total.formulas, currencies, confirmedShare, warnings };
  }

  // ------------------------------------------------------------------ ad platforms vs real sales

  async reconcile(ctx: Ctx, q: FinanceRange): Promise<FinanceReconcileResponse> {
    return this.db.withContext(ctx, async (tx) => {
      const active = await tx
        .select()
        .from(financeCloses)
        .where(and(eq(financeCloses.tenantId, ctx.tenantId), isNull(financeCloses.reopenedAt)));
      const c = await this.finance.compute(tx, ctx.tenantId, q.from, q.to, active);
      const rows = c.rows.filter((r) => r.day >= q.from && r.day <= q.to && r.status !== null);
      const days: string[] = [];
      for (let d = q.from; d <= q.to; d = shiftDay(d, 1)) days.push(d);

      // What each platform reports: Meta at campaign level only, Google Ads and TikTok Ads per campaign.
      const meta = await tx
        .select({
          day: metaAdInsights.day,
          currency: metaAssets.currency,
          spend: sql<string>`sum(${metaAdInsights.spend})`,
          conversions: sql<string>`sum(${metaAdInsights.purchases})`,
          value: sql<string>`sum(${metaAdInsights.purchaseValue})`,
        })
        .from(metaAdInsights)
        .innerJoin(metaAdObjects, and(eq(metaAdObjects.id, metaAdInsights.objectId), eq(metaAdObjects.level, 'campaign')))
        .innerJoin(metaAssets, eq(metaAssets.id, metaAdInsights.assetId))
        .where(and(eq(metaAdInsights.tenantId, ctx.tenantId), gte(metaAdInsights.day, q.from), lte(metaAdInsights.day, q.to)))
        .groupBy(metaAdInsights.day, metaAssets.currency);
      const other = await tx
        .select({
          day: adsCampaignDaily.day,
          currency: adsAccounts.currency,
          platform: adsAccounts.platform,
          spend: sql<string>`sum(${adsCampaignDaily.spend})`,
          conversions: sql<string>`sum(${adsCampaignDaily.conversions})`,
          value: sql<string>`sum(coalesce(${adsCampaignDaily.conversionValue}, 0))`,
        })
        .from(adsCampaignDaily)
        .innerJoin(adsAccounts, eq(adsAccounts.id, adsCampaignDaily.accountId))
        .where(and(eq(adsCampaignDaily.tenantId, ctx.tenantId), gte(adsCampaignDaily.day, q.from), lte(adsCampaignDaily.day, q.to)))
        .groupBy(adsCampaignDaily.day, adsAccounts.currency, adsAccounts.platform);
      const reports = [
        ...meta.map((m) => ({ ...m, platform: 'meta' as AdPlatform })),
        ...other.map((o) => ({ ...o, platform: o.platform as AdPlatform })),
      ];

      type Acc = FinanceReconcileCurrency & { byPlatform: Map<AdPlatform, { spend: number; conversions: number; value: number }>; byDay: Map<string, FinanceReconcileCurrency['daily'][number]> };
      const accs = new Map<string, Acc>();
      const acc = (cur: string): Acc => {
        let a = accs.get(cur);
        if (!a) {
          a = {
            currency: cur,
            orders: 0,
            netRevenue: 0,
            spend: 0,
            conversions: 0,
            value: 0,
            platforms: [],
            realRoas: null,
            claimShare: null,
            conversionShare: null,
            daily: [],
            byPlatform: new Map(),
            byDay: new Map(days.map((d) => [d, { day: d, orders: 0, netRevenue: 0, spend: 0, conversions: 0, value: 0 }])),
          };
          accs.set(cur, a);
        }
        return a;
      };
      for (const r of rows) {
        const a = acc(r.currency);
        const d = a.byDay.get(r.day)!;
        a.orders++;
        d.orders++;
        a.netRevenue = addMoney(a.netRevenue, r.net);
        d.netRevenue = addMoney(d.netRevenue, r.net);
      }
      for (const x of reports) {
        if (!x.currency) continue;
        const spend = Number(x.spend ?? 0);
        const conversions = Number(x.conversions ?? 0);
        const value = HAS_VALUE[x.platform] ? Number(x.value ?? 0) : 0;
        if (!spend && !conversions && !value) continue;
        const a = acc(x.currency);
        const d = a.byDay.get(x.day)!;
        const p = a.byPlatform.get(x.platform) ?? { spend: 0, conversions: 0, value: 0 };
        p.spend = addMoney(p.spend, spend);
        p.conversions += conversions;
        p.value = addMoney(p.value, value);
        a.byPlatform.set(x.platform, p);
        a.spend = addMoney(a.spend, spend);
        a.conversions += conversions;
        a.value = addMoney(a.value, value);
        d.spend = addMoney(d.spend, spend);
        d.conversions += conversions;
        d.value = addMoney(d.value, value);
      }

      const findings: string[] = [];
      const currencies: FinanceReconcileCurrency[] = [...accs.values()]
        .sort((a, b) => b.orders - a.orders || a.currency.localeCompare(b.currency))
        .map(({ byPlatform, byDay, ...a }) => {
          const platforms = [...byPlatform.entries()]
            .map(([platform, p]) => ({
              platform,
              spend: round(p.spend),
              conversions: p.conversions,
              value: round(p.value),
              hasValue: HAS_VALUE[platform],
              reportedRoas: HAS_VALUE[platform] ? ratio(p.value, p.spend) : null,
              claimShare: HAS_VALUE[platform] ? pct(p.value, a.netRevenue) : null,
            }))
            .sort((x, y) => y.spend - x.spend);
          findings.push(
            ...reconcileFindings({ ...a, platforms: platforms.map((p) => ({ label: AD_LABEL[p.platform], value: p.value, hasValue: p.hasValue })) }),
          );
          return {
            ...a,
            netRevenue: round(a.netRevenue),
            spend: round(a.spend),
            value: round(a.value),
            platforms,
            realRoas: ratio(a.netRevenue, a.spend),
            claimShare: pct(a.value, a.netRevenue),
            conversionShare: pct(a.conversions, a.orders),
            daily: [...byDay.values()],
          };
        });
      if (!currencies.some((x) => x.platforms.length)) findings.push('Chưa có số liệu quảng cáo trong kỳ: kết nối Meta, Google Ads hoặc TikTok Ads để đối chiếu');
      return { from: q.from, to: q.to, timezone: this.finance.timezone, currencies, findings };
    });
  }

  // ------------------------------------------------------------------------------- CSV files

  /** A report as a CSV file. Each download is recorded in the audit log. */
  async export(ctx: Ctx, q: FinanceExportQuery): Promise<{ filename: string; body: string }> {
    const range = { from: q.from, to: q.to };
    let rows: (string | number | null)[][];
    if (q.kind === 'statement') {
      const s = await this.statement(ctx, range);
      rows = [['Loại tiền', 'Cột', 'Từ ngày', 'Đến ngày', 'Số đơn', 'Doanh thu gộp', 'Doanh thu thuần', 'Giá vốn', 'Lợi nhuận gộp', 'Phí nền tảng', 'Phí vận chuyển', 'Quảng cáo', 'Chi phí vận hành', 'Lợi nhuận tạm tính', 'Lợi nhuận thực', 'Biên lợi nhuận (%)']];
      for (const c of s.currencies)
        for (const col of [...c.months, c.total, ...(c.previous ? [c.previous] : [])])
          rows.push([c.currency, col.label, col.from, col.to, col.orders, col.grossRevenue, col.netRevenue, col.cogs, col.grossProfit, col.platformFees, col.shippingCost, col.adSpend, col.operatingCost, col.provisionalProfit, col.actualProfit, col.margin]);
    } else if (q.kind === 'orders') {
      rows = await this.db.withContext(ctx, async (tx) => {
        const active = await tx
          .select()
          .from(financeCloses)
          .where(and(eq(financeCloses.tenantId, ctx.tenantId), isNull(financeCloses.reopenedAt)));
        const c = await this.finance.compute(tx, ctx.tenantId, q.from, q.to, active);
        const out: (string | number | null)[][] = [
          ['Ngày', 'Đơn', 'Cửa hàng', 'Nguồn bán', 'Khách', 'Tỉnh', 'Quốc gia', 'Trạng thái', 'Loại tiền', 'Doanh thu gộp', 'Doanh thu thuần', 'Hoàn tiền', 'Mức dữ liệu'],
        ];
        for (const r of c.rows.filter((x) => x.day >= q.from && x.day <= q.to).sort((a, b) => a.placedAt.getTime() - b.placedAt.getTime()))
          out.push([
            r.day,
            r.number,
            r.storeName,
            r.source,
            r.customerName,
            r.region,
            r.country,
            ORDER_STATE_LABEL[r.state],
            r.currency,
            r.gross,
            r.net,
            r.refunded,
            r.duplicateOf ? `Trùng ${r.duplicateOf}, không tính` : r.status ? FINANCE_DATA_STATUS_LABEL[r.status] : 'Không tính',
          ]);
        return out;
      });
    } else if (q.kind === 'reconciliation') {
      const r = await this.reconcile(ctx, range);
      rows = [['Loại tiền', 'Ngày', 'Đơn thật', 'Doanh thu thuần thật', 'Chi tiêu quảng cáo', 'Chuyển đổi nền tảng báo', 'Giá trị nền tảng báo']];
      for (const c of r.currencies) for (const d of c.daily) rows.push([c.currency, d.day, d.orders, d.netRevenue, d.spend, d.conversions, d.value]);
    } else {
      const p = await this.perf.performance(ctx, range);
      const kind = q.kind;
      rows = [['Loại tiền', 'Tên', 'Chi tiết', 'Số đơn', 'Số sản phẩm', 'Doanh thu thuần', 'Tỷ trọng (%)', 'Giá vốn', 'Lợi nhuận gộp', 'Phí', 'Lợi nhuận sau phí', 'Biên (%)', 'Đơn hủy', 'Đơn hoàn tiền', 'Sản phẩm chưa có giá vốn']];
      for (const c of p.currencies)
        for (const r of c[kind] as (FinancePerformanceRow & { basis?: keyof typeof FINANCE_STAFF_BASIS_LABEL })[])
          rows.push([c.currency, r.label, r.sub, r.orders, r.units, r.netRevenue, r.share, r.cogs, r.grossProfit, r.fees, r.contribution, r.margin, r.cancelled, r.refundedOrders, r.unitsWithoutCost]);
    }
    await this.db.withContext(ctx, (tx) =>
      this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'finance.exported',
        targetType: 'finance_report',
        targetId: null,
        metadata: { kind: q.kind, from: q.from, to: q.to, rows: rows.length - 1 },
        ip: ctx.ip,
      }),
    );
    const name = FINANCE_EXPORT_LABEL[q.kind]
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    return { filename: `maris-${name}-${q.from}-${q.to}.csv`, body: toCsv(rows) };
  }
}
