import {
  FINANCE_LIMITS,
  FINANCE_VARIABLES,
  type FinanceDataStatus,
  type FinanceVariable,
} from '@maris/contracts';

/**
 * Pure rules of MARIS Business Intelligence (spec Part 21): formulas, data status and duplicate
 * orders. No I/O here, so each rule is tested on its own. Sums are worked out exactly from the
 * orders' amounts; no AI takes part.
 */

// ---------------------------------------------------------------------------------- formulas

type Node =
  | { t: 'num'; v: number }
  | { t: 'var'; v: FinanceVariable }
  | { t: 'neg'; a: Node }
  | { t: 'op'; op: '+' | '-' | '*' | '/'; a: Node; b: Node };

export class FormulaError extends Error {}

const VARS = new Set<string>(FINANCE_VARIABLES);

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
export function parseFormula(src: string): Node {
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
        throw new FormulaError(`Không có biến "${x}". Dùng được: ${FINANCE_VARIABLES.join(', ')}`);
      return { t: 'var', v: x as FinanceVariable };
    }
    throw new FormulaError(`Không mong đợi "${x}"`);
  };
  const node = expr();
  if (i < tk.length) throw new FormulaError(`Không mong đợi "${tk[i]}"`);
  return node;
}

export type OrderVars = Record<FinanceVariable, number>;

/** The formula's value for one order, rounded to the cent. Dividing by zero gives 0. */
export function evalFormula(n: Node, v: OrderVars): number {
  const run = (x: Node): number => {
    switch (x.t) {
      case 'num':
        return x.v;
      case 'var':
        return v[x.v];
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
