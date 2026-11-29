import { FINANCE_LIMITS, FINANCE_VARIABLES, type FinanceDataStatus, type FinanceVariable } from '@maris/contracts';

/**
 * Pure rules of MARIS Business Intelligence (spec Part 21): formulas, data status and duplicate
 * orders. No I/O here, so each rule is tested on its own. Sums are worked out exactly from the
 * orders' amounts; no AI takes part.
 */

// ---------------------------------------------------------------------------------- formulas

type Node =
  | { t: 'num'; v: number }
  | { t: 'var'; v: string }
  | { t: 'neg'; a: Node }
  | { t: 'op'; op: '+' | '-' | '*' | '/'; a: Node; b: Node };

export class FormulaError extends Error {}


function tokens(src: string): string[] {
  const out: string[] = [];
  const re = /\s*(?:(\d+(?:\.\d+)?)|([a-z_]+)|([-+*/()]))/gy;
  let m: RegExpExecArray | null;
  let at = 0;
  while (at < src.length) {
    re.lastIndex = at;
    m = re.exec(src);
    if (!m) {
      if (!src.slice(at).trim()) break;
      throw new FormulaError(`Ký tự không hợp lệ ở vị trí ${at + 1}: "${src.slice(at).trim().slice(0, 10)}"`);
    }
    out.push(m[1] ?? m[2] ?? m[3]!);
    at = re.lastIndex;
  }
  return out;
}

/**
 * Reads a formula: numbers, the order's amounts (subtotal, discount, shipping, tax, refunded,
 * total), + - * / and brackets. Nothing else, so a formula cannot run code.
 */
export function parseFormula(src: string, names: readonly string[] = FINANCE_VARIABLES): Node {
  const VARS = new Set<string>(names);
  if (src.length > FINANCE_LIMITS.formulaLength)
    throw new FormulaError(`Công thức dài quá ${FINANCE_LIMITS.formulaLength} ký tự`);
  const tk = tokens(src);
  if (!tk.length) throw new FormulaError('Công thức trống');
  let i = 0;
  let depth = 0;
  const peek = () => tk[i];
  const expr = (): Node => {
    let a = term();
    while (peek() === '+' || peek() === '-') {
      const op = tk[i++] as '+' | '-';
      a = { t: 'op', op, a, b: term() };
    }
    return a;
  };
  const term = (): Node => {
    let a = factor();
    while (peek() === '*' || peek() === '/') {
      const op = tk[i++] as '*' | '/';
      a = { t: 'op', op, a, b: factor() };
    }
    return a;
  };
  const factor = (): Node => {
    const x = tk[i++];
    if (x === undefined) throw new FormulaError('Công thức kết thúc giữa chừng');
    if (x === '-') return { t: 'neg', a: factor() };
    if (x === '(') {
      if (++depth > 20) throw new FormulaError('Quá nhiều ngoặc lồng nhau');
      const a = expr();
      if (tk[i++] !== ')') throw new FormulaError('Thiếu dấu đóng ngoặc');
      depth--;
      return a;
    }
    if (/^\d/.test(x)) return { t: 'num', v: Number(x) };
    if (/^[a-z_]+$/.test(x)) {
      if (!VARS.has(x))
        throw new FormulaError(`Không có biến "${x}". Dùng được: ${names.join(', ')}`);
      return { t: 'var', v: x };
    }
    throw new FormulaError(`Không mong đợi "${x}"`);
  };
  const node = expr();
  if (i < tk.length) throw new FormulaError(`Không mong đợi "${tk[i]}"`);
  return node;
}

export type OrderVars = Record<FinanceVariable, number>;

/** The formula's value for one order, rounded to the cent. Dividing by zero gives 0. */
export function evalFormula(n: Node, v: Readonly<Record<string, number>>): number {
  const run = (x: Node): number => {
    switch (x.t) {
      case 'num':
        return x.v;
      case 'var':
        return v[x.v] ?? 0;
      case 'neg':
        return -run(x.a);
      case 'op': {
        const a = run(x.a);
        const b = run(x.b);
        if (x.op === '+') return a + b;
        if (x.op === '-') return a - b;
        if (x.op === '*') return a * b;
        return b === 0 ? 0 : a / b;
      }
    }
  };
  const r = run(n);
  return Number.isFinite(r) ? Math.round(r * 100) / 100 : 0;
}

/** The formula as MARIS stores it: one space around + and -, none inside brackets. */
export function normalizeFormula(src: string): string {
  return tokens(src)
    .join(' ')
    .replace(/\( /g, '(')
    .replace(/ \)/g, ')')
    .replace(/ ([*/]) /g, ' $1 ');
}

/** Sum that stays exact to the cent. */
export const addMoney = (a: number, b: number) => Math.round((a + b) * 100) / 100;

// ---------------------------------------------------------------------------------- orders

export interface OrderMoneyRow {
  state: string;
  financialStatus: string | null;
  total: number;
  subtotal: number | null;
  discount: number | null;
  shipping: number | null;
  tax: number | null;
  refunded: number | null;
  items: { quantity: number; price: number }[];
}

/**
 * The order's amounts for formulas. When the store did not send them, MARIS estimates: goods
 * from the items (or the total), the discount as what the total is short of the goods, and a
 * returned order as refunded in full.
 */
export function varsOf(o: OrderMoneyRow): { vars: OrderVars; known: boolean } {
  if (o.subtotal !== null)
    return {
      known: true,
      vars: {
        subtotal: o.subtotal,
        discount: o.discount ?? 0,
        shipping: o.shipping ?? 0,
        tax: o.tax ?? 0,
        refunded: o.refunded ?? 0,
        total: o.total,
      },
    };
  const goods = Math.round(o.items.reduce((a, i) => a + i.quantity * i.price, 0) * 100) / 100;
  const subtotal = goods > 0 ? goods : o.total;
  const discount = Math.max(0, Math.round((subtotal - o.total) * 100) / 100);
  return {
    known: false,
    vars: {
      subtotal,
      discount,
      shipping: 0,
      tax: 0,
      refunded: o.state === 'returned' ? Math.max(0, subtotal - discount) : 0,
      total: o.total,
    },
  };
}

const PAID = new Set(['paid', 'partially_refunded', 'refunded']);

/** Which of the three kinds of data an order counted as revenue is. */
export function dataStatusOf(
  o: { state: string; financialStatus: string | null },
  known: boolean,
  inClose: boolean,
): FinanceDataStatus {
  if (inClose) return 'confirmed';
  if (!known) return 'estimated';
  if (o.state === 'completed' || o.state === 'returned' || PAID.has(o.financialStatus ?? ''))
    return 'unreconciled';
  return 'estimated';
}

/** Whether a day falls in one of the closes. */
export function inCloses(day: string, closes: { from: string; to: string }[]): boolean {
  return closes.some((c) => c.from <= day && day <= c.to);
}

// ---------------------------------------------------------------------------------- duplicates

export interface DupCandidate {
  id: string;
  storeId: string;
  contactId: string | null;
  currency: string;
  total: number;
  placedAt: Date;
  /** When the store was connected: the earlier store's order is the one kept. */
  storeSince: Date;
}

/**
 * Orders that repeat a sale already counted in another store: same buyer (CRM contact), same
 * currency, totals within 1% (at least one unit) and placed within duplicateHours. Each repeat
 * points to the order kept, which is the one in the store connected first (then the earlier
 * order). An order repeats at most one other; pairs a person marked as two sales are skipped.
 */
export function findDuplicates(rows: DupCandidate[], notDup: Set<string>): Map<string, string> {
  const out = new Map<string, string>();
  const byContact = new Map<string, DupCandidate[]>();
  for (const r of rows) {
    if (!r.contactId) continue;
    const k = `${r.contactId}|${r.currency}`;
    byContact.set(k, [...(byContact.get(k) ?? []), r]);
  }
  const win = FINANCE_LIMITS.duplicateHours * 3_600_000;
  const first = (a: DupCandidate, b: DupCandidate) =>
    a.storeSince.getTime() - b.storeSince.getTime() || a.placedAt.getTime() - b.placedAt.getTime() || (a.id < b.id ? -1 : 1);
  for (const list of byContact.values()) {
    if (list.length < 2) continue;
    list.sort(first);
    // The stores whose repeat each kept order already absorbed (one sale per other store).
    const absorbed = new Map<string, Set<string>>();
    for (const o of list) {
      const match = list.find(
        (k) =>
          k !== o &&
          k.storeId !== o.storeId &&
          !out.has(k.id) &&
          first(k, o) < 0 &&
          Math.abs(k.placedAt.getTime() - o.placedAt.getTime()) <= win &&
          Math.abs(k.total - o.total) <= Math.max(1, Math.abs(k.total) * 0.01) &&
          !notDup.has(pairKey(k.id, o.id)) &&
          !absorbed.get(k.id)?.has(o.storeId),
      );
      if (match) {
        out.set(o.id, match.id);
        absorbed.set(match.id, new Set([...(absorbed.get(match.id) ?? []), o.storeId]));
      }
    }
  }
  return out;
}

/** The two orders of a pair, in a fixed order. */
export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

// ---------------------------------------------------------------------------------- costs

/** A unit cost of a SKU from a day on. */
export interface UnitCost {
  skuNorm: string;
  currency: string;
  from: string;
  cost: number;
}

/** Looks up the cost of a SKU on a day: the newest cost that starts on or before it. */
export function costBook(rows: UnitCost[]): (skuNorm: string | null, currency: string, day: string) => number | null {
  const by = new Map<string, UnitCost[]>();
  for (const r of rows) {
    const k = `${r.skuNorm}|${r.currency}`;
    by.set(k, [...(by.get(k) ?? []), r]);
  }
  for (const list of by.values()) list.sort((a, b) => b.from.localeCompare(a.from));
  return (sku, currency, day) => {
    if (!sku) return null;
    const hit = by.get(`${sku}|${currency}`)?.find((r) => r.from <= day);
    return hit ? hit.cost : null;
  };
}

/**
 * Cost of goods of one order: units times the SKU's cost on the order's day. A returned order
 * keeps only the share of goods not refunded (the rest came back). Units without a cost count 0
 * and are reported.
 */
export function cogsOf(
  items: { sku: string | null; quantity: number }[],
  keptShare: number,
  cost: (sku: string | null) => number | null,
  norm: (sku: string | null) => string | null,
): { cogs: number; missing: { sku: string; units: number }[] } {
  let cogs = 0;
  const missing: { sku: string; units: number }[] = [];
  for (const i of items) {
    if (i.quantity <= 0) continue;
    const c = cost(norm(i.sku));
    if (c === null) missing.push({ sku: norm(i.sku) ?? '(không có SKU)', units: i.quantity });
    else cogs += c * i.quantity;
  }
  return { cogs: Math.round(cogs * keptShare * 100) / 100, missing };
}

/** The share of an order's goods the buyer kept: 1 unless part of it was refunded. */
export function keptShareOf(v: { subtotal: number; discount: number; refunded: number }): number {
  const paid = v.subtotal - v.discount;
  if (v.refunded <= 0 || paid <= 0) return 1;
  return Math.max(0, Math.min(1, 1 - v.refunded / paid));
}

/** An expense's amount on each of the given days: spread evenly over the days it covers. */
export function expensePerDay(e: { amount: number; from: string; to: string }, days: string[]): Map<string, number> {
  const n = Math.round((Date.parse(`${e.to}T00:00:00Z`) - Date.parse(`${e.from}T00:00:00Z`)) / 86_400_000) + 1;
  const out = new Map<string, number>();
  for (const d of days) if (d >= e.from && d <= e.to) out.set(d, e.amount / n);
  return out;
}

// -------------------------------------------------------------------------- performance (Sprint 33)

/**
 * Splits an amount of an order over its lines by the value of each line (price × quantity), or by
 * quantity when no line has a price. Rounded to cents; the last line takes the rounding, so the
 * parts always add up to the amount.
 */
export function splitByLines(amount: number, items: { price: number; quantity: number }[]): number[] {
  if (!items.length) return [];
  const value = items.map((i) => Math.max(0, i.price) * Math.max(0, i.quantity));
  let weights = value;
  if (!value.some((v) => v > 0)) weights = items.map((i) => Math.max(0, i.quantity));
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return items.map((_, i) => (i === 0 ? amount : 0));
  const out = weights.map((w) => Math.round(((amount * w) / total) * 100) / 100);
  const drift = Math.round((amount - out.reduce((a, b) => a + b, 0)) * 100) / 100;
  out[out.length - 1] = Math.round((out[out.length - 1]! + drift) * 100) / 100;
  return out;
}

/** Names Shopify gives its own sales channels; other stores' names are shown as they are. */
const SOURCE_LABEL: Record<string, string> = {
  web: 'Cửa hàng trực tuyến',
  pos: 'Shopify POS',
  shopify_draft_order: 'Đơn tạo tay',
  iphone: 'Ứng dụng di động',
  android: 'Ứng dụng di động',
  mobile_app: 'Ứng dụng di động',
  checkout_one: 'Cửa hàng trực tuyến',
};
export function sourceLabel(source: string | null): string {
  if (!source) return 'Không rõ nguồn';
  return SOURCE_LABEL[source.toLowerCase()] ?? source;
}
