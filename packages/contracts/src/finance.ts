import { z } from 'zod';
import type { OrderState } from './commerce';

/**
 * MARIS Business Intelligence, revenue (spec Part 21, M27), Phase 9. Revenue comes from the
 * orders of the Shopify and POSCake stores MARIS reads. It is worked out by formulas the business
 * can change (each change is a new version), never by AI. Orders in two stores are counted once.
 * Each order is estimated, not yet reconciled, or confirmed. Amounts in different currencies are
 * never added up.
 */

export const FINANCE_LIMITS = {
  /** Days in one report. */
  days: 400,
  /** Orders per page of the order list. */
  orderPage: 50,
  /** Two orders of one buyer in two stores are one sale when placed this close together. */
  duplicateHours: 24,
  formulaLength: 300,
} as const;

/** What a formula can use: each is the order's amount, as the store reports it. */
export const FINANCE_VARIABLES = ['subtotal', 'discount', 'shipping', 'tax', 'refunded', 'total'] as const;
export type FinanceVariable = (typeof FINANCE_VARIABLES)[number];
export const FINANCE_VARIABLE_LABEL: Record<FinanceVariable, string> = {
  subtotal: 'Tiền hàng trước giảm giá',
  discount: 'Giảm giá',
  shipping: 'Phí giao hàng thu của khách',
  tax: 'Thuế',
  refunded: 'Đã hoàn tiền',
  total: 'Tổng đơn hiện tại (sau hoàn, sửa đơn)',
};

export const FINANCE_FORMULA_KEYS = ['gross_revenue', 'net_revenue'] as const;
export type FinanceFormulaKey = (typeof FINANCE_FORMULA_KEYS)[number];
export const FINANCE_FORMULA_LABEL: Record<FinanceFormulaKey, string> = {
  gross_revenue: 'Doanh thu gộp',
  net_revenue: 'Doanh thu thuần',
};
/** MARIS's built-in formulas (version 0), used until the business saves its own. */
export const FINANCE_DEFAULT_FORMULA: Record<FinanceFormulaKey, string> = {
  gross_revenue: 'subtotal',
  net_revenue: 'subtotal - discount - refunded',
};

/**
 * estimated: not paid nor delivered yet, or the store did not send its amounts.
 * unreconciled: paid or delivered, not yet checked by a person.
 * confirmed: in a period a person checked and confirmed.
 */
export const FINANCE_DATA_STATUSES = ['estimated', 'unreconciled', 'confirmed'] as const;
export type FinanceDataStatus = (typeof FINANCE_DATA_STATUSES)[number];
export const FINANCE_DATA_STATUS_LABEL: Record<FinanceDataStatus, string> = {
  estimated: 'Ước tính',
  unreconciled: 'Chưa đối soát',
  confirmed: 'Đã xác nhận',
};

const day = z.iso.date();

export const financeRangeSchema = z
  .object({ from: day, to: day })
  .refine((v) => v.from <= v.to, 'Ngày bắt đầu phải trước ngày kết thúc')
  .refine(
    (v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 < FINANCE_LIMITS.days,
    `Tối đa ${FINANCE_LIMITS.days} ngày`,
  );
export type FinanceRange = z.infer<typeof financeRangeSchema>;

export const financeOrdersQuerySchema = z
  .object({
    from: day,
    to: day,
    status: z.enum([...FINANCE_DATA_STATUSES, 'cancelled', 'duplicate']).optional(),
    storeId: z.uuid().optional(),
    currency: z.string().regex(/^[A-Z]{3}$/).optional(),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
  })
  .refine((v) => v.from <= v.to, 'Ngày bắt đầu phải trước ngày kết thúc')
  .refine(
    (v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 < FINANCE_LIMITS.days,
    `Tối đa ${FINANCE_LIMITS.days} ngày`,
  );
export type FinanceOrdersQuery = z.infer<typeof financeOrdersQuerySchema>;

export const financeSourceSchema = z.object({ counted: z.boolean() });

export const financeFormulaSchema = z.object({
  key: z.enum(FINANCE_FORMULA_KEYS),
  expression: z.string().trim().min(1).max(FINANCE_LIMITS.formulaLength),
  note: z.string().trim().max(500).optional(),
});
export type FinanceFormulaInput = z.infer<typeof financeFormulaSchema>;

export const financeDuplicateSchema = z
  .object({
    orderId: z.uuid(),
    otherId: z.uuid(),
    /** false: they are two sales, count both. true: undo that, count once. */
    duplicate: z.boolean(),
  })
  .refine((v) => v.orderId !== v.otherId, 'Hai đơn phải khác nhau');
export type FinanceDuplicateInput = z.infer<typeof financeDuplicateSchema>;

export const financeCloseSchema = z
  .object({ from: day, to: day, note: z.string().trim().max(500).optional() })
  .refine((v) => v.from <= v.to, 'Ngày bắt đầu phải trước ngày kết thúc')
  .refine(
    (v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 < FINANCE_LIMITS.days,
    `Tối đa ${FINANCE_LIMITS.days} ngày`,
  );
export type FinanceCloseInput = z.infer<typeof financeCloseSchema>;

export const financeReopenSchema = z.object({ reason: z.string().trim().min(3).max(500) });

// ------------------------------------------------------------------------------ responses

export interface FinanceFormulaVersion {
  version: number;
  expression: string;
  note: string | null;
  createdAt: string | null;
  createdBy: string | null;
}

export interface FinanceFormulaResponse {
  key: FinanceFormulaKey;
  label: string;
  current: FinanceFormulaVersion;
  /** Newest first, down to version 0 (MARIS's built-in formula). */
  history: FinanceFormulaVersion[];
}

export interface FinanceStoreSource {
  id: string;
  name: string;
  platform: 'shopify' | 'poscake';
  currency: string;
  status: string;
  counted: boolean;
}

export interface FinanceCloseResponse {
  id: string;
  from: string;
  to: string;
  totals: { currency: string; orders: number; gross: number; net: number }[];
  formulaVersions: Record<FinanceFormulaKey, number>;
  note: string | null;
  confirmedBy: string;
  confirmedAt: string;
  reopenedAt: string | null;
  reopenedBy: string | null;
  reopenReason: string | null;
  /** Active closes only: today's totals for the period differ from the confirmed ones. */
  changed: boolean;
}

export interface FinanceSettingsResponse {
  stores: FinanceStoreSource[];
  formulas: FinanceFormulaResponse[];
  closes: FinanceCloseResponse[];
  timezone: string;
  canManage: boolean;
}

export interface FinanceStatusFigures {
  orders: number;
  net: number;
}

export interface FinanceRevenueDay {
  day: string;
  estimated: number;
  unreconciled: number;
  confirmed: number;
}

export interface FinanceStoreFigures {
  storeId: string;
  name: string;
  platform: 'shopify' | 'poscake';
  orders: number;
  gross: number;
  net: number;
  duplicates: number;
}

export interface FinanceCurrencyFigures {
  currency: string;
  /** Orders counted (not cancelled, not duplicates). */
  orders: number;
  gross: number;
  net: number;
  /** Net revenue of estimated orders (not paid nor delivered yet). */
  provisional: number;
  byStatus: Record<FinanceDataStatus, FinanceStatusFigures>;
  refunded: number;
  returnedOrders: number;
  cancelled: { orders: number; value: number };
  discount: number;
  shipping: number;
  tax: number;
  daily: FinanceRevenueDay[];
  stores: FinanceStoreFigures[];
}

export interface FinanceDuplicate {
  orderId: string;
  number: string;
  storeName: string;
  otherId: string;
  otherNumber: string;
  otherStoreName: string;
  currency: string;
  total: number;
  placedAt: string;
  customerName: string | null;
  /** false: MARIS counts it once (the first order). true: a person said both count. */
  bothCounted: boolean;
}

export interface FinanceRevenueResponse {
  from: string;
  to: string;
  timezone: string;
  formulas: Record<FinanceFormulaKey, { version: number; expression: string }>;
  currencies: FinanceCurrencyFigures[];
  duplicates: FinanceDuplicate[];
  /** Stores whose orders are left out of revenue. */
  excludedStores: string[];
  /** Active closes overlapping the period. */
  closes: FinanceCloseResponse[];
  /** Orders the store has not sent amounts for: estimated from their items and total. */
  amountsMissing: number;
  warnings: string[];
}

export interface FinanceOrderRow {
  id: string;
  storeName: string;
  platform: 'shopify' | 'poscake';
  number: string;
  day: string;
  placedAt: string;
  state: OrderState;
  rawStatus: string;
  financialStatus: string | null;
  customerName: string | null;
  currency: string;
  total: number;
  gross: number;
  net: number;
  /** null for cancelled orders and duplicates (not counted). */
  dataStatus: FinanceDataStatus | null;
  amountsKnown: boolean;
  /** The order this one repeats (it is not counted). */
  duplicateOf: string | null;
}

export interface FinanceOrdersResponse {
  items: FinanceOrderRow[];
  total: number;
  page: number;
  pages: number;
}
