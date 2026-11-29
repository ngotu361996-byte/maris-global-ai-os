import { HttpException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm';
import { schema, uuidv7 } from '@maris/db';
import {
  FINANCE_DATA_STATUSES,
  FINANCE_DEFAULT_FORMULA,
  FINANCE_FORMULA_KEYS,
  FINANCE_FORMULA_LABEL,
  FINANCE_FORMULA_VARIABLES,
  FINANCE_REVENUE_KEYS,
  FINANCE_LIMITS,
  type FinanceCloseInput,
  type FinanceCloseResponse,
  type FinanceCurrencyFigures,
  type FinanceDataStatus,
  type FinanceDuplicate,
  type FinanceDuplicateInput,
  type FinanceFormulaInput,
  type FinanceFormulaKey,
  type FinanceFormulaResponse,
  type FinanceFormulaVersion,
  type FinanceOrderRow,
  type FinanceOrdersQuery,
  type FinanceOrdersResponse,
  type FinanceRange,
  type FinanceRevenueResponse,
  type FinanceSettingsResponse,
  type FinanceSourceInput,
  type OrderState,
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { AuditService } from '../audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../config';
import { DbService, type Tx } from '../db/db.service';
import { dayIn } from '../meta/ads-analysis';
import {
  addMoney,
  dataStatusOf,
  evalFormula,
  findDuplicates,
  FormulaError,
  inCloses,
  normalizeFormula,
  pairKey,
  parseFormula,
  varsOf,
} from './rules';

const { commerceStores, commerceOrders, financeStoreSettings, financeFormulas, financeNotDuplicates, financeCloses, users } =
  schema;

type CloseRow = typeof financeCloses.$inferSelect;
export type Formulas = Record<FinanceFormulaKey, { version: number; expression: string; node: ReturnType<typeof parseFormula> }>;

const fail = (status: number, code: string, message: string) => new HttpException({ code, message }, status);
const num = (v: string | null) => (v === null ? null : Number(v));
const shiftDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** Closes compared with today's figures, at most (newest first). */
const MAX_CLOSES = 24;
/** Duplicate pairs listed in one report, at most. */
const MAX_DUPLICATES = 200;

/** One order as worked out for a report. */
export interface Worked {
  id: string;
  storeId: string;
  storeName: string;
  platform: 'shopify' | 'poscake';
  counted: boolean;
  number: string;
  day: string;
  placedAt: Date;
  state: OrderState;
  rawStatus: string;
  financialStatus: string | null;
  customerName: string | null;
  currency: string;
  total: number;
  gross: number;
  net: number;
  refunded: number;
  discount: number;
  shipping: number;
  tax: number;
  subtotal: number;
  items: { sku: string | null; title: string; quantity: number; price: number }[];
  contactId: string | null;
  /** Sprint 33: sales channel, market and seller as the store reported them. */
  source: string | null;
  country: string | null;
  region: string | null;
  seller: string | null;
  known: boolean;
  duplicateOf: string | null;
  /** null: not revenue (cancelled, duplicate, or its store is left out). */
  status: FinanceDataStatus | null;
}

export interface Computed {
  rows: Worked[];
  formulas: Formulas;
  closes: CloseRow[];
  stores: {
    id: string;
    name: string;
    counted: boolean;
    syncError: string | null;
    status: string;
    feePercent: number;
    feePerOrder: number;
    shippingCostPerOrder: number;
  }[];
  notDup: Set<string>;
}

/**
 * MARIS Business Intelligence, revenue (spec Part 21, M27). Revenue is worked out from the orders
 * of the Shopify and POSCake stores by versioned formulas, never by AI. A sale that is in two
 * stores counts once; a store can be left out. Each order counted is estimated, not yet
 * reconciled, or confirmed (a person checked its period). Reading needs finance.read; formulas,
 * sources, duplicates and confirming periods need finance.manage and are audited.
 */
@Injectable()
export class FinanceService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  private get tz(): string {
    return this.config.META_TIMEZONE;
  }

  /** The market's time zone: the days of every report. */
  get timezone(): string {
    return this.config.META_TIMEZONE;
  }

  // ---------------------------------------------------------------------------------- settings

  async settings(ctx: Ctx, canManage: boolean): Promise<FinanceSettingsResponse> {
    return this.db.withContext(ctx, async (tx) => {
      const stores = await this.storesOf(tx, ctx.tenantId);
      return {
        stores: stores.map((s) => ({
          id: s.id,
          name: s.name,
          platform: s.platform,
          currency: s.currency,
          status: s.status,
          counted: s.counted,
          feePercent: s.feePercent,
          feePerOrder: s.feePerOrder,
          shippingCostPerOrder: s.shippingCostPerOrder,
        })),
        formulas: await this.formulaHistory(tx, ctx.tenantId),
        closes: await this.closesOut(tx, ctx.tenantId, await this.closeRows(tx, ctx.tenantId, false)),
        timezone: this.tz,
        canManage,
      };
    });
  }

  async setSource(ctx: Ctx, storeId: string, input: FinanceSourceInput): Promise<FinanceSettingsResponse> {
    await this.db.withContext(ctx, async (tx) => {
      const [s] = await tx
        .select({ id: commerceStores.id, name: commerceStores.name })
        .from(commerceStores)
        .where(and(eq(commerceStores.tenantId, ctx.tenantId), eq(commerceStores.id, storeId)));
      if (!s) throw new NotFoundException({ code: 'FINANCE_STORE_NOT_FOUND', message: 'Không có cửa hàng này' });
      const set = {
        ...(input.counted !== undefined ? { counted: input.counted } : {}),
        ...(input.feePercent !== undefined ? { feePercent: input.feePercent.toFixed(2) } : {}),
        ...(input.feePerOrder !== undefined ? { feePerOrder: input.feePerOrder.toFixed(2) } : {}),
        ...(input.shippingCostPerOrder !== undefined ? { shippingCostPerOrder: input.shippingCostPerOrder.toFixed(2) } : {}),
      };
      await tx
        .insert(financeStoreSettings)
        .values({ storeId, tenantId: ctx.tenantId, ...set, updatedBy: ctx.userId })
        .onConflictDoUpdate({
          target: financeStoreSettings.storeId,
          set: { ...set, updatedBy: ctx.userId, updatedAt: new Date() },
        });
      await this.log(tx, ctx, 'finance.source_changed', 'commerce_store', storeId, { store: s.name, ...input });
    });
    return this.settings(ctx, true);
  }

  async saveFormula(ctx: Ctx, input: FinanceFormulaInput): Promise<FinanceSettingsResponse> {
    let expression: string;
    try {
      const names = FINANCE_FORMULA_VARIABLES[input.key];
      const node = parseFormula(input.expression, names);
      expression = normalizeFormula(input.expression);
      // A quick check that it gives a number.
      evalFormula(node, Object.fromEntries(names.map((n) => [n, 100])));
    } catch (e) {
      if (e instanceof FormulaError) throw fail(400, 'FINANCE_FORMULA_INVALID', e.message);
      throw e;
    }
    await this.db.withContext(ctx, async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`finance-formulas:${ctx.tenantId}`}))`);
      const [last] = await tx
        .select()
        .from(financeFormulas)
        .where(and(eq(financeFormulas.tenantId, ctx.tenantId), eq(financeFormulas.key, input.key)))
        .orderBy(desc(financeFormulas.version))
        .limit(1);
      const current = last?.expression ?? FINANCE_DEFAULT_FORMULA[input.key];
      if (current === expression)
        throw fail(409, 'FINANCE_FORMULA_SAME', 'Công thức giống phiên bản đang dùng');
      const version = (last?.version ?? 0) + 1;
      await tx.insert(financeFormulas).values({
        id: uuidv7(),
        tenantId: ctx.tenantId,
        key: input.key,
        version,
        expression,
        note: input.note || null,
        createdBy: ctx.userId,
      });
      await this.log(tx, ctx, 'finance.formula_saved', 'finance_formula', input.key, {
        key: input.key,
        version,
        from: current,
        to: expression,
      });
    });
    return this.settings(ctx, true);
  }

  async decideDuplicate(ctx: Ctx, input: FinanceDuplicateInput): Promise<{ ok: true }> {
    const [a, b] = input.orderId < input.otherId ? [input.orderId, input.otherId] : [input.otherId, input.orderId];
    await this.db.withContext(ctx, async (tx) => {
      const found = await tx
        .select({ id: commerceOrders.id, number: commerceOrders.number })
        .from(commerceOrders)
        .where(and(eq(commerceOrders.tenantId, ctx.tenantId), inArray(commerceOrders.id, [a, b])));
      if (found.length !== 2) throw new NotFoundException({ code: 'FINANCE_ORDER_NOT_FOUND', message: 'Không có đơn này' });
      if (input.duplicate)
        await tx
          .delete(financeNotDuplicates)
          .where(and(eq(financeNotDuplicates.orderId, a), eq(financeNotDuplicates.otherId, b)));
      else
        await tx
          .insert(financeNotDuplicates)
          .values({ tenantId: ctx.tenantId, orderId: a, otherId: b, decidedBy: ctx.userId })
          .onConflictDoNothing();
      await this.log(tx, ctx, 'finance.duplicate_decided', 'commerce_order', a, {
        orders: found.map((f) => f.number).sort(),
        bothCounted: !input.duplicate,
      });
    });
    return { ok: true };
  }

  // ---------------------------------------------------------------------------------- closes

  async close(ctx: Ctx, input: FinanceCloseInput): Promise<FinanceSettingsResponse> {
    const today = dayIn(this.tz, new Date());
    if (input.to >= today)
      throw fail(400, 'FINANCE_CLOSE_FUTURE', 'Chỉ xác nhận được những ngày đã qua (đến hết hôm qua)');
    await this.db.withContext(ctx, async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`finance-closes:${ctx.tenantId}`}))`);
      const active = await this.closeRows(tx, ctx.tenantId, true);
      const clash = active.find((c) => c.dayFrom <= input.to && input.from <= c.dayTo);
      if (clash)
        throw fail(409, 'FINANCE_CLOSE_OVERLAP', `Trùng với kỳ đã xác nhận ${clash.dayFrom} – ${clash.dayTo}`);
      const c = await this.compute(tx, ctx.tenantId, input.from, input.to, []);
      const id = uuidv7();
      const totals = closeTotals(c.rows.filter((r) => r.day >= input.from && r.day <= input.to));
      const formulaVersions = versionsOf(c.formulas);
      await tx.insert(financeCloses).values({
        id,
        tenantId: ctx.tenantId,
        dayFrom: input.from,
        dayTo: input.to,
        totals,
        formulaVersions,
        note: input.note || null,
        confirmedBy: ctx.userId,
      });
      await this.log(tx, ctx, 'finance.period_confirmed', 'finance_close', id, {
        from: input.from,
        to: input.to,
        totals,
        formulaVersions,
      });
    });
    return this.settings(ctx, true);
  }

  async reopen(ctx: Ctx, id: string, reason: string): Promise<FinanceSettingsResponse> {
    await this.db.withContext(ctx, async (tx) => {
      const [c] = await tx
        .select()
        .from(financeCloses)
        .where(and(eq(financeCloses.tenantId, ctx.tenantId), eq(financeCloses.id, id)));
      if (!c) throw new NotFoundException({ code: 'FINANCE_CLOSE_NOT_FOUND', message: 'Không có kỳ này' });
      if (c.reopenedAt) throw fail(409, 'FINANCE_CLOSE_REOPENED', 'Kỳ này đã được mở lại');
      await tx
        .update(financeCloses)
        .set({ reopenedAt: new Date(), reopenedBy: ctx.userId, reopenReason: reason })
        .where(eq(financeCloses.id, id));
      await this.log(tx, ctx, 'finance.period_reopened', 'finance_close', id, {
        from: c.dayFrom,
        to: c.dayTo,
        reason,
      });
    });
    return this.settings(ctx, true);
  }

  // ---------------------------------------------------------------------------------- reports

  async revenue(ctx: Ctx, q: FinanceRange): Promise<FinanceRevenueResponse> {
    return this.db.withContext(ctx, async (tx) => {
      const active = await this.closeRows(tx, ctx.tenantId, true);
      const c = await this.compute(tx, ctx.tenantId, q.from, q.to, active);
      const inRange = c.rows.filter((r) => r.day >= q.from && r.day <= q.to);
      const byId = new Map(c.rows.map((r) => [r.id, r]));
      const days: string[] = [];
      for (let d = q.from; d <= q.to; d = shiftDay(d, 1)) days.push(d);

      const currencies = new Map<string, FinanceCurrencyFigures>();
      const cur = (code: string) => {
        let f = currencies.get(code);
        if (!f) {
          f = {
            currency: code,
            orders: 0,
            gross: 0,
            net: 0,
            provisional: 0,
            byStatus: Object.fromEntries(FINANCE_DATA_STATUSES.map((s) => [s, { orders: 0, net: 0 }])) as FinanceCurrencyFigures['byStatus'],
            refunded: 0,
            returnedOrders: 0,
            cancelled: { orders: 0, value: 0 },
            discount: 0,
            shipping: 0,
            tax: 0,
            daily: days.map((day) => ({ day, estimated: 0, unreconciled: 0, confirmed: 0 })),
            stores: [],
          };
          currencies.set(code, f);
        }
        return f;
      };
      const dayIx = new Map(days.map((d, i) => [d, i]));
      for (const r of inRange) {
        if (!r.counted) continue;
        const f = cur(r.currency);
        let st = f.stores.find((s) => s.storeId === r.storeId);
        if (!st) {
          st = { storeId: r.storeId, name: r.storeName, platform: r.platform, orders: 0, gross: 0, net: 0, duplicates: 0 };
          f.stores.push(st);
        }
        if (r.duplicateOf) {
          st.duplicates++;
          continue;
        }
        if (r.state === 'cancelled') {
          f.cancelled.orders++;
          f.cancelled.value = addMoney(f.cancelled.value, r.gross);
          continue;
        }
        const s = r.status!;
        f.orders++;
        f.gross = addMoney(f.gross, r.gross);
        f.net = addMoney(f.net, r.net);
        f.byStatus[s].orders++;
        f.byStatus[s].net = addMoney(f.byStatus[s].net, r.net);
        if (s === 'estimated') f.provisional = addMoney(f.provisional, r.net);
        f.refunded = addMoney(f.refunded, r.refunded);
        if (r.state === 'returned') f.returnedOrders++;
        f.discount = addMoney(f.discount, r.discount);
        f.shipping = addMoney(f.shipping, r.shipping);
        f.tax = addMoney(f.tax, r.tax);
        const d = f.daily[dayIx.get(r.day)!]!;
        d[s] = addMoney(d[s], r.net);
        st.orders++;
        st.gross = addMoney(st.gross, r.gross);
        st.net = addMoney(st.net, r.net);
      }

      // Duplicates in the period: the ones MARIS counts once, and the pairs a person kept.
      const duplicates: FinanceDuplicate[] = [];
      const pairOut = (o: Worked, k: Worked, bothCounted: boolean): FinanceDuplicate => ({
        orderId: o.id,
        number: o.number,
        storeName: o.storeName,
        otherId: k.id,
        otherNumber: k.number,
        otherStoreName: k.storeName,
        currency: o.currency,
        total: o.total,
        placedAt: o.placedAt.toISOString(),
        customerName: o.customerName,
        bothCounted,
      });
      for (const r of inRange) {
        const k = r.duplicateOf ? byId.get(r.duplicateOf) : undefined;
        if (k) duplicates.push(pairOut(r, k, false));
      }
      if (c.notDup.size) {
        const seen = new Set<string>();
        for (const key of c.notDup) {
          const [a, b] = key.split('|') as [string, string];
          const x = byId.get(a);
          const y = byId.get(b);
          if (!x || !y || seen.has(key)) continue;
          if (!((x.day >= q.from && x.day <= q.to) || (y.day >= q.from && y.day <= q.to))) continue;
          seen.add(key);
          duplicates.push(pairOut(y, x, true));
        }
      }
      duplicates.sort((a, b) => b.placedAt.localeCompare(a.placedAt));

      const overlapping = active.filter((x) => x.dayFrom <= q.to && q.from <= x.dayTo);
      const closes = await this.closesOut(tx, ctx.tenantId, overlapping);
      const amountsMissing = inRange.filter((r) => r.counted && !r.duplicateOf && r.state !== 'cancelled' && !r.known).length;
      const warnings: string[] = [];
      for (const s of c.stores)
        if (s.counted && s.status !== 'removed' && s.syncError) warnings.push(`${s.name}: lần đọc gần nhất bị lỗi (${s.syncError})`);
      for (const x of closes)
        if (x.changed)
          warnings.push(`Số liệu kỳ đã xác nhận ${x.from} – ${x.to} đã khác lúc xác nhận: kiểm tra lại hoặc mở lại kỳ`);
      if (amountsMissing)
        warnings.push(`${amountsMissing} đơn chưa có số tiền chi tiết từ cửa hàng, MARIS đang ước tính từ sản phẩm và tổng đơn`);

      return {
        from: q.from,
        to: q.to,
        timezone: this.tz,
        formulas: Object.fromEntries(
          FINANCE_REVENUE_KEYS.map((k) => [k, { version: c.formulas[k].version, expression: c.formulas[k].expression }]),
        ) as FinanceRevenueResponse['formulas'],
        currencies: [...currencies.values()]
          .map((f) => ({ ...f, stores: f.stores.sort((a, b) => b.net - a.net) }))
          .sort((a, b) => b.orders - a.orders || a.currency.localeCompare(b.currency)),
        duplicates: duplicates.slice(0, MAX_DUPLICATES),
        excludedStores: c.stores.filter((s) => !s.counted).map((s) => s.name),
        closes,
        amountsMissing,
        warnings,
      };
    });
  }

  async orders(ctx: Ctx, q: FinanceOrdersQuery): Promise<FinanceOrdersResponse> {
    return this.db.withContext(ctx, async (tx) => {
      const active = await this.closeRows(tx, ctx.tenantId, true);
      const c = await this.compute(tx, ctx.tenantId, q.from, q.to, active);
      const list = c.rows
        .filter((r) => r.day >= q.from && r.day <= q.to)
        .filter((r) => !q.storeId || r.storeId === q.storeId)
        .filter((r) => !q.currency || r.currency === q.currency)
        .filter((r) =>
          !q.status
            ? true
            : q.status === 'cancelled'
              ? r.state === 'cancelled'
              : q.status === 'duplicate'
                ? !!r.duplicateOf
                : r.status === q.status,
        )
        .sort((a, b) => b.placedAt.getTime() - a.placedAt.getTime());
      const size = FINANCE_LIMITS.orderPage;
      const pages = Math.max(1, Math.ceil(list.length / size));
      const byId = new Map(c.rows.map((r) => [r.id, r]));
      const items: FinanceOrderRow[] = list.slice((q.page - 1) * size, q.page * size).map((r) => ({
        id: r.id,
        storeName: r.storeName,
        platform: r.platform,
        number: r.number,
        day: r.day,
        placedAt: r.placedAt.toISOString(),
        state: r.state,
        rawStatus: r.rawStatus,
        financialStatus: r.financialStatus,
        customerName: r.customerName,
        currency: r.currency,
        total: r.total,
        gross: r.gross,
        net: r.net,
        dataStatus: r.status,
        amountsKnown: r.known,
        duplicateOf: r.duplicateOf ? (byId.get(r.duplicateOf)?.number ?? null) : null,
      }));
      return { items, total: list.length, page: q.page, pages };
    });
  }

  // ---------------------------------------------------------------------------------- core

  /**
   * Every order placed from a day before `from` to a day after `to` (so a repeat across the edge
   * of the period is still found), worked out with the formulas in use.
   */
  async compute(tx: Tx, tenantId: string, from: string, to: string, active: CloseRow[]): Promise<Computed> {
    const formulas = await this.formulasInUse(tx, tenantId);
    const stores = await this.storesOf(tx, tenantId);
    const storeById = new Map(stores.map((s) => [s.id, s]));
    const tz = this.tz;
    const start = sql`(${shiftDay(from, -1)}::date)::timestamp AT TIME ZONE ${tz}`;
    const end = sql`(${shiftDay(to, 2)}::date)::timestamp AT TIME ZONE ${tz}`;
    const orders = await tx
      .select({
        id: commerceOrders.id,
        storeId: commerceOrders.storeId,
        number: commerceOrders.number,
        state: commerceOrders.state,
        rawStatus: commerceOrders.rawStatus,
        financialStatus: commerceOrders.financialStatus,
        total: commerceOrders.total,
        subtotal: commerceOrders.subtotal,
        discount: commerceOrders.discount,
        shipping: commerceOrders.shipping,
        tax: commerceOrders.tax,
        refunded: commerceOrders.refunded,
        items: commerceOrders.items,
        currency: commerceOrders.currency,
        customerName: commerceOrders.customerName,
        contactId: commerceOrders.contactId,
        source: commerceOrders.source,
        country: commerceOrders.country,
        region: commerceOrders.region,
        seller: commerceOrders.seller,
        placedAt: commerceOrders.placedAt,
      })
      .from(commerceOrders)
      .where(
        and(
          eq(commerceOrders.tenantId, tenantId),
          gte(commerceOrders.placedAt, sql`${start}`),
          lt(commerceOrders.placedAt, sql`${end}`),
        ),
      );
    const ids = orders.map((o) => o.id);
    const nd = ids.length
      ? await tx
          .select({ a: financeNotDuplicates.orderId, b: financeNotDuplicates.otherId })
          .from(financeNotDuplicates)
          .where(and(eq(financeNotDuplicates.tenantId, tenantId), inArray(financeNotDuplicates.orderId, ids)))
      : [];
    const notDup = new Set(nd.map((x) => pairKey(x.a, x.b)));
    const dup = findDuplicates(
      orders
        .filter((o) => o.state !== 'cancelled' && storeById.get(o.storeId)?.counted)
        .map((o) => ({
          id: o.id,
          storeId: o.storeId,
          contactId: o.contactId,
          currency: o.currency,
          total: Number(o.total),
          placedAt: o.placedAt,
          storeSince: storeById.get(o.storeId)!.connectedAt,
        })),
      notDup,
    );
    const closes = active.map((x) => ({ from: x.dayFrom, to: x.dayTo }));
    const rows: Worked[] = orders.map((o) => {
      const s = storeById.get(o.storeId)!;
      const m = varsOf({
        state: o.state,
        financialStatus: o.financialStatus,
        total: Number(o.total),
        subtotal: num(o.subtotal),
        discount: num(o.discount),
        shipping: num(o.shipping),
        tax: num(o.tax),
        refunded: num(o.refunded),
        items: o.items ?? [],
      });
      const day = dayIn(tz, o.placedAt);
      const duplicateOf = dup.get(o.id) ?? null;
      return {
        id: o.id,
        storeId: o.storeId,
        storeName: s.name,
        platform: s.platform,
        counted: s.counted,
        number: o.number,
        day,
        placedAt: o.placedAt,
        state: o.state,
        rawStatus: o.rawStatus,
        financialStatus: o.financialStatus,
        customerName: o.customerName,
        currency: o.currency,
        total: Number(o.total),
        gross: evalFormula(formulas.gross_revenue.node, m.vars),
        net: evalFormula(formulas.net_revenue.node, m.vars),
        refunded: m.vars.refunded,
        subtotal: m.vars.subtotal,
        items: (o.items ?? []).map((i) => ({ sku: i.sku, title: i.title, quantity: i.quantity, price: i.price })),
        contactId: o.contactId,
        source: o.source,
        country: o.country,
        region: o.region,
        seller: o.seller,
        discount: m.vars.discount,
        shipping: m.vars.shipping,
        tax: m.vars.tax,
        known: m.known,
        duplicateOf,
        status:
          !s.counted || duplicateOf || o.state === 'cancelled'
            ? null
            : dataStatusOf(o, m.known, inCloses(day, closes)),
      };
    });
    return {
      rows,
      formulas,
      closes: active,
      stores: stores.map((s) => ({
        id: s.id,
        name: s.name,
        counted: s.counted,
        syncError: s.syncError,
        status: s.status,
        feePercent: s.feePercent,
        feePerOrder: s.feePerOrder,
        shippingCostPerOrder: s.shippingCostPerOrder,
      })),
      notDup,
    };
  }

  private async storesOf(tx: Tx, tenantId: string) {
    const rows = await tx
      .select({ s: commerceStores, f: financeStoreSettings })
      .from(commerceStores)
      .leftJoin(financeStoreSettings, eq(financeStoreSettings.storeId, commerceStores.id))
      .where(eq(commerceStores.tenantId, tenantId))
      .orderBy(commerceStores.connectedAt);
    return rows.map((r) => ({
      ...r.s,
      counted: r.f?.counted ?? true,
      feePercent: Number(r.f?.feePercent ?? 0),
      feePerOrder: Number(r.f?.feePerOrder ?? 0),
      shippingCostPerOrder: Number(r.f?.shippingCostPerOrder ?? 0),
    }));
  }

  private async formulasInUse(tx: Tx, tenantId: string): Promise<Formulas> {
    const rows = await tx
      .selectDistinctOn([financeFormulas.key])
      .from(financeFormulas)
      .where(eq(financeFormulas.tenantId, tenantId))
      .orderBy(financeFormulas.key, desc(financeFormulas.version));
    const out = {} as Formulas;
    for (const k of FINANCE_FORMULA_KEYS) {
      const r = rows.find((x) => x.key === k);
      const expression = r?.expression ?? FINANCE_DEFAULT_FORMULA[k];
      out[k] = { version: r?.version ?? 0, expression, node: parseFormula(expression, FINANCE_FORMULA_VARIABLES[k]) };
    }
    return out;
  }

  private async formulaHistory(tx: Tx, tenantId: string): Promise<FinanceFormulaResponse[]> {
    const rows = await tx
      .select({ f: financeFormulas, by: users.displayName })
      .from(financeFormulas)
      .leftJoin(users, eq(users.id, financeFormulas.createdBy))
      .where(eq(financeFormulas.tenantId, tenantId))
      .orderBy(desc(financeFormulas.version));
    return FINANCE_FORMULA_KEYS.map((key) => {
      const history: FinanceFormulaVersion[] = rows
        .filter((r) => r.f.key === key)
        .map((r) => ({
          version: r.f.version,
          expression: r.f.expression,
          note: r.f.note,
          createdAt: r.f.createdAt.toISOString(),
          createdBy: r.by ?? null,
        }));
      history.push({ version: 0, expression: FINANCE_DEFAULT_FORMULA[key], note: 'Công thức có sẵn của MARIS', createdAt: null, createdBy: null });
      return { key, label: FINANCE_FORMULA_LABEL[key], current: history[0]!, history };
    });
  }

  private closeRows(tx: Tx, tenantId: string, activeOnly: boolean): Promise<CloseRow[]> {
    return tx
      .select()
      .from(financeCloses)
      .where(
        activeOnly
          ? and(eq(financeCloses.tenantId, tenantId), isNull(financeCloses.reopenedAt))
          : eq(financeCloses.tenantId, tenantId),
      )
      .orderBy(desc(financeCloses.dayFrom))
      .limit(activeOnly ? 1000 : 100);
  }

  /** Closes for the screen; an active one is compared with today's figures for its days. */
  private async closesOut(tx: Tx, tenantId: string, list: CloseRow[]): Promise<FinanceCloseResponse[]> {
    const ids = [...new Set(list.flatMap((c) => [c.confirmedBy, c.reopenedBy].filter((x): x is string => !!x)))];
    const names = ids.length
      ? new Map(
          (await tx.select({ id: users.id, name: users.displayName }).from(users).where(inArray(users.id, ids))).map((u) => [
            u.id,
            u.name,
          ]),
        )
      : new Map<string, string>();
    const out: FinanceCloseResponse[] = [];
    let compared = 0;
    for (const c of list) {
      let changed = false;
      if (!c.reopenedAt && compared < MAX_CLOSES) {
        compared++;
        const now = await this.compute(tx, tenantId, c.dayFrom, c.dayTo, []);
        changed = !sameTotals(closeTotals(now.rows.filter((r) => r.day >= c.dayFrom && r.day <= c.dayTo)), c.totals);
      }
      out.push({
        id: c.id,
        from: c.dayFrom,
        to: c.dayTo,
        totals: c.totals,
        formulaVersions: c.formulaVersions,
        note: c.note,
        confirmedBy: names.get(c.confirmedBy) ?? 'Không rõ',
        confirmedAt: c.confirmedAt.toISOString(),
        reopenedAt: c.reopenedAt?.toISOString() ?? null,
        reopenedBy: c.reopenedBy ? (names.get(c.reopenedBy) ?? 'Không rõ') : null,
        reopenReason: c.reopenReason,
        changed,
      });
    }
    return out;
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

/** Totals of a period's revenue per currency, as kept with a confirmed period. */
function closeTotals(rows: Worked[]): { currency: string; orders: number; gross: number; net: number }[] {
  const m = new Map<string, { currency: string; orders: number; gross: number; net: number }>();
  for (const r of rows) {
    if (!r.counted || r.duplicateOf || r.state === 'cancelled') continue;
    const t = m.get(r.currency) ?? { currency: r.currency, orders: 0, gross: 0, net: 0 };
    t.orders++;
    t.gross = addMoney(t.gross, r.gross);
    t.net = addMoney(t.net, r.net);
    m.set(r.currency, t);
  }
  return [...m.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

function versionsOf(f: Formulas): Partial<Record<FinanceFormulaKey, number>> {
  return { gross_revenue: f.gross_revenue.version, net_revenue: f.net_revenue.version };
}

type Totals = { currency: string; orders: number; gross: number; net: number }[];
function sameTotals(a: Totals, b: Totals): boolean {
  const key = (t: Totals) =>
    t
      .map((x) => `${x.currency}:${x.orders}:${Number(x.gross).toFixed(2)}:${Number(x.net).toFixed(2)}`)
      .sort()
      .join('|');
  return key(a) === key(b);
}
