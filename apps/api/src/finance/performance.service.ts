import { Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { schema } from '@maris/db';
import {
  FINANCE_STAFF_BASIS_LABEL,
  type FinancePerformanceFigures,
  type FinancePerformanceResponse,
  type FinancePerformanceRow,
  type FinanceRange,
  type FinanceStaffBasis,
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { skuNorm } from '../commerce/rules';
import { DbService } from '../db/db.service';
import { FinanceService, type Worked } from './finance.service';
import { ProfitService, type AdPlatform } from './profit.service';
import { addMoney, keptShareOf, sourceLabel, splitByLines } from './rules';

const { financeCloses, crmContacts, users } = schema;

/** Products listed in one report, at most (by net revenue); the totals keep the rest. */
const PRODUCT_LIMIT = 200;
const round = (n: number) => Math.round(n * 100) / 100;
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
const PLATFORM_LABEL = { shopify: 'Shopify', poscake: 'POSCake' } as const;

interface Acc {
  key: string;
  label: string;
  sub: string | null;
  orders: Set<string>;
  units: number;
  netRevenue: number;
  cogs: number;
  fees: number;
  cancelled: Set<string>;
  refunded: Set<string>;
  unitsWithoutCost: number;
}

class Table {
  private readonly rows = new Map<string, Acc>();
  get(key: string, label: string, sub: string | null): Acc {
    let a = this.rows.get(key);
    if (!a) {
      a = { key, label, sub, orders: new Set(), units: 0, netRevenue: 0, cogs: 0, fees: 0, cancelled: new Set(), refunded: new Set(), unitsWithoutCost: 0 };
      this.rows.set(key, a);
    }
    return a;
  }
  list(totalNet: number): FinancePerformanceRow[] {
    return [...this.rows.values()].map((a) => rowOf(a, totalNet)).sort((x, y) => y.netRevenue - x.netRevenue || x.label.localeCompare(y.label));
  }
}

function rowOf(a: Acc, totalNet: number): FinancePerformanceRow {
  const net = round(a.netRevenue);
  const cogs = round(a.cogs);
  const fees = round(a.fees);
  const grossProfit = round(net - cogs);
  const contribution = round(grossProfit - fees);
  return {
    key: a.key,
    label: a.label,
    sub: a.sub,
    orders: a.orders.size,
    units: a.units,
    netRevenue: net,
    cogs,
    grossProfit,
    fees,
    contribution,
    margin: net ? pct(contribution, net) : null,
    share: totalNet > 0 ? Math.round((net / totalNet) * 1000) / 10 : 0,
    aov: a.orders.size ? round(net / a.orders.size) : null,
    cancelled: a.cancelled.size,
    refundedOrders: a.refunded.size,
    unitsWithoutCost: a.unitsWithoutCost,
  };
}

/**
 * Performance in MARIS Business Intelligence (spec Part 21, M27): products, sales channels,
 * markets and staff, from the same orders, duplicates and costs as revenue and profit. Money of an
 * order is split over its lines by their value; per currency, never added across currencies; no AI.
 */
@Injectable()
export class PerformanceService {
  constructor(
    private readonly db: DbService,
    private readonly finance: FinanceService,
    private readonly profit: ProfitService,
  ) {}

  async performance(ctx: Ctx, q: FinanceRange): Promise<FinancePerformanceResponse> {
    return this.db.withContext(ctx, async (tx) => {
      const active = await tx
        .select()
        .from(financeCloses)
        .where(and(eq(financeCloses.tenantId, ctx.tenantId), isNull(financeCloses.reopenedAt)));
      const c = await this.finance.compute(tx, ctx.tenantId, q.from, q.to, active);
      const stores = new Map(c.stores.map((s) => [s.id, s]));
      const inRange = c.rows.filter((r) => r.day >= q.from && r.day <= q.to);
      const counted = inRange.filter((r) => r.status !== null);
      // Cancelled orders of counted stores, not copies of another order: shown, never revenue.
      const cancelled = inRange.filter((r) => r.status === null && r.state === 'cancelled' && r.counted && !r.duplicateOf);
      const book = await this.profit.costBookOf(tx, ctx.tenantId, counted);

      // Who looks after each buyer on CRM.
      const contactIds = [...new Set([...counted, ...cancelled].map((r) => r.contactId).filter((x): x is string => !!x))];
      const owners = contactIds.length
        ? await tx
            .select({ id: crmContacts.id, ownerId: crmContacts.ownerId, name: users.displayName })
            .from(crmContacts)
            .innerJoin(users, eq(users.id, crmContacts.ownerId))
            .where(and(eq(crmContacts.tenantId, ctx.tenantId), inArray(crmContacts.id, contactIds)))
        : [];
      const ownerOf = new Map(owners.map((o) => [o.id, { id: o.ownerId!, name: o.name }]));
      const staffOf = (r: Worked): { key: string; label: string; basis: FinanceStaffBasis } => {
        const o = r.contactId ? ownerOf.get(r.contactId) : undefined;
        if (o) return { key: `crm:${o.id}`, label: o.name, basis: 'crm' };
        if (r.seller) return { key: `store:${r.seller.toLowerCase()}`, label: r.seller, basis: 'store' };
        return { key: 'none', label: 'Chưa gán', basis: 'none' };
      };
      const regionNames = new Intl.DisplayNames(['vi'], { type: 'region' });
      const countryName = (cc: string) => {
        try {
          return regionNames.of(cc) ?? cc;
        } catch {
          return cc;
        }
      };
      const marketOf = (r: Worked) =>
        r.country || r.region
          ? { key: `${r.country ?? ''}|${(r.region ?? '').toLowerCase()}`, label: r.region ?? (r.country ? countryName(r.country) : ''), sub: r.region && r.country ? countryName(r.country) : null }
          : { key: 'unknown', label: 'Không rõ địa chỉ', sub: null };
      const channelOf = (r: Worked) => {
        const label = sourceLabel(r.source);
        return { key: `${r.storeId}|${label.toLowerCase()}`, label, sub: `${r.storeName} · ${PLATFORM_LABEL[r.platform]}` };
      };

      interface Cur {
        totals: Acc;
        products: Table;
        channels: Table;
        markets: Table;
        staff: Table;
        basis: Map<string, FinanceStaffBasis>;
      }
      const curs = new Map<string, Cur>();
      const cur = (currency: string): Cur => {
        let x = curs.get(currency);
        if (!x) {
          x = {
            totals: new Table().get('total', 'Tổng', null),
            products: new Table(),
            channels: new Table(),
            markets: new Table(),
            staff: new Table(),
            basis: new Map(),
          };
          curs.set(currency, x);
        }
        return x;
      };

      for (const r of counted) {
        const x = cur(r.currency);
        const s = stores.get(r.storeId)!;
        const kept = keptShareOf({ subtotal: r.subtotal, discount: r.discount, refunded: r.refunded });
        const fee = round((Math.max(0, r.net) * s.feePercent) / 100 + s.feePerOrder + s.shippingCostPerOrder);
        let cogs = 0;
        let noCost = 0;
        const lines = r.items.filter((i) => i.quantity > 0);
        const lineNet = splitByLines(r.net, lines);
        const lineFee = splitByLines(fee, lines);
        lines.forEach((i, n) => {
          const norm = skuNorm(i.sku);
          const unit = book(norm, r.currency, r.day);
          const lineCogs = unit === null ? 0 : round(unit * i.quantity * kept);
          if (unit === null) noCost += i.quantity;
          cogs += lineCogs;
          const p = x.products.get(norm ?? `title:${i.title.toLowerCase()}`, norm ? i.sku!.trim() : i.title || '(không tên)', norm ? i.title || null : 'Không có SKU');
          p.orders.add(r.id);
          p.units += i.quantity;
          p.netRevenue = addMoney(p.netRevenue, lineNet[n]!);
          p.cogs = addMoney(p.cogs, lineCogs);
          p.fees = addMoney(p.fees, lineFee[n]!);
          if (unit === null) p.unitsWithoutCost += i.quantity;
          if (r.refunded > 0) p.refunded.add(r.id);
        });
        const units = lines.reduce((a, i) => a + i.quantity, 0);
        // An order without lines still counts its money in every table but products.
        const st = staffOf(r);
        x.basis.set(st.key, st.basis);
        const ch = channelOf(r);
        const mk = marketOf(r);
        for (const a of [x.totals, x.channels.get(ch.key, ch.label, ch.sub), x.markets.get(mk.key, mk.label, mk.sub), x.staff.get(st.key, st.label, FINANCE_STAFF_BASIS_LABEL[st.basis])]) {
          a.orders.add(r.id);
          a.units += units;
          a.netRevenue = addMoney(a.netRevenue, r.net);
          a.cogs = addMoney(a.cogs, cogs);
          a.fees = addMoney(a.fees, fee);
          a.unitsWithoutCost += noCost;
          if (r.refunded > 0) a.refunded.add(r.id);
        }
      }
      for (const r of cancelled) {
        const x = cur(r.currency);
        const st = staffOf(r);
        x.basis.set(st.key, st.basis);
        const ch = channelOf(r);
        const mk = marketOf(r);
        for (const a of [x.totals, x.channels.get(ch.key, ch.label, ch.sub), x.markets.get(mk.key, mk.label, mk.sub), x.staff.get(st.key, st.label, FINANCE_STAFF_BASIS_LABEL[st.basis])]) {
          a.cancelled.add(r.id);
        }
      }

      const spend = new Map<string, Map<AdPlatform, number>>();
      for (const s of await this.profit.adSpend(tx, ctx.tenantId, q.from, q.to)) {
        const n = Number(s.spend);
        if (!s.currency || !n) continue;
        const m = spend.get(s.currency) ?? new Map<AdPlatform, number>();
        m.set(s.platform, addMoney(m.get(s.platform) ?? 0, n));
        spend.set(s.currency, m);
        cur(s.currency);
      }

      const currencies: FinancePerformanceFigures[] = [...curs.entries()].map(([currency, x]) => {
        const totals = rowOf(x.totals, x.totals.netRevenue);
        const net = totals.netRevenue;
        return {
          currency,
          totals,
          products: x.products.list(net).slice(0, PRODUCT_LIMIT),
          channels: x.channels.list(net),
          markets: x.markets.list(net),
          staff: x.staff.list(net).map((r) => ({ ...r, basis: x.basis.get(r.key) ?? 'none' })),
          ads: [...(spend.get(currency) ?? new Map<AdPlatform, number>()).entries()]
            .map(([platform, n]) => ({ platform, spend: round(n), roas: n > 0 ? Math.round((net / n) * 100) / 100 : null }))
            .sort((a, b) => b.spend - a.spend),
        };
      });
      currencies.sort((a, b) => b.totals.orders - a.totals.orders || a.currency.localeCompare(b.currency));

      const notes: string[] = [];
      const noOrigin = counted.filter((r) => !r.source && !r.country && !r.region).length;
      if (noOrigin)
        notes.push(`${noOrigin} đơn chưa có nguồn bán và địa chỉ giao: cửa hàng sẽ gửi khi MARIS đọc lại đơn (tự động trong lần đồng bộ tới)`);
      if (counted.some((r) => staffOf(r).basis === 'none'))
        notes.push('Đơn của khách chưa có người phụ trách trên CRM và cửa hàng không ghi người bán được xếp vào “Chưa gán”');
      if (currencies.some((c) => c.ads.length))
        notes.push('ROAS ở đây là doanh thu thuần của cả kỳ chia chi phí quảng cáo của từng nền tảng, không phải doanh thu nền tảng tự ghi nhận');
      return { from: q.from, to: q.to, timezone: this.finance.timezone, currencies, productLimit: PRODUCT_LIMIT, notes };
    });
  }
}
