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

/** What a profit formula can use: each is the period's total (per currency). */
export const FINANCE_PROFIT_VARIABLES = [
  'gross_revenue',
  'net_revenue',
  'cogs',
  'platform_fees',
  'shipping_cost',
  'ad_spend',
  'operating_cost',
  'shipping',
  'tax',
] as const;
export type FinanceProfitVariable = (typeof FINANCE_PROFIT_VARIABLES)[number];
export const FINANCE_PROFIT_VARIABLE_LABEL: Record<FinanceProfitVariable, string> = {
  gross_revenue: 'Doanh thu gộp',
  net_revenue: 'Doanh thu thuần',
  cogs: 'Giá vốn hàng bán',
  platform_fees: 'Phí nền tảng',
  shipping_cost: 'Chi phí vận chuyển',
  ad_spend: 'Chi phí quảng cáo',
  operating_cost: 'Chi phí vận hành',
  shipping: 'Phí giao thu của khách',
  tax: 'Thuế',
};

export const FINANCE_REVENUE_KEYS = ['gross_revenue', 'net_revenue'] as const;
export type FinanceRevenueKey = (typeof FINANCE_REVENUE_KEYS)[number];
export const FINANCE_PROFIT_KEYS = ['gross_profit', 'profit'] as const;
export type FinanceProfitKey = (typeof FINANCE_PROFIT_KEYS)[number];
export const FINANCE_FORMULA_KEYS = [...FINANCE_REVENUE_KEYS, ...FINANCE_PROFIT_KEYS] as const;
export type FinanceFormulaKey = (typeof FINANCE_FORMULA_KEYS)[number];
export const FINANCE_FORMULA_LABEL: Record<FinanceFormulaKey, string> = {
  gross_revenue: 'Doanh thu gộp',
  net_revenue: 'Doanh thu thuần',
  gross_profit: 'Lợi nhuận gộp',
  profit: 'Lợi nhuận',
};
/** The names each formula can use: an order's amounts for revenue, the period's totals for profit. */
export const FINANCE_FORMULA_VARIABLES: Record<FinanceFormulaKey, readonly string[]> = {
  gross_revenue: FINANCE_VARIABLES,
  net_revenue: FINANCE_VARIABLES,
  gross_profit: FINANCE_PROFIT_VARIABLES,
  profit: FINANCE_PROFIT_VARIABLES,
};
/** MARIS's built-in formulas (version 0), used until the business saves its own. */
export const FINANCE_DEFAULT_FORMULA: Record<FinanceFormulaKey, string> = {
  gross_revenue: 'subtotal',
  net_revenue: 'subtotal - discount - refunded',
  gross_profit: 'net_revenue - cogs',
  profit: 'net_revenue - cogs - platform_fees - shipping_cost - ad_spend - operating_cost',
};

export const FINANCE_EXPENSE_CATEGORIES = ['rent', 'salary', 'utilities', 'software', 'logistics', 'marketing', 'other'] as const;
export type FinanceExpenseCategory = (typeof FINANCE_EXPENSE_CATEGORIES)[number];
export const FINANCE_EXPENSE_LABEL: Record<FinanceExpenseCategory, string> = {
  rent: 'Mặt bằng',
  salary: 'Lương',
  utilities: 'Điện, nước, internet',
  software: 'Phần mềm, dịch vụ',
  logistics: 'Kho bãi, đóng gói',
  marketing: 'Marketing khác (ngoài quảng cáo đã kết nối)',
  other: 'Khác',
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

export const FINANCE_COST_LIMITS = {
  /** Unit costs saved in one request. */
  batch: 500,
  /** Rows per page of the unit cost list. */
  page: 100,
} as const;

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

const amount = z.number().min(0).max(1e13);
const currency = z.string().regex(/^[A-Z]{3}$/, 'Mã tiền 3 chữ in hoa, ví dụ VND');

export const financeSourceSchema = z
  .object({
    counted: z.boolean().optional(),
    /** Platform fee: percent of the order's net revenue, and an amount per order. */
    feePercent: z.number().min(0).max(100).optional(),
    feePerOrder: amount.optional(),
    /** What the business pays to ship one order. */
    shippingCostPerOrder: amount.optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Không có gì để đổi');
export type FinanceSourceInput = z.infer<typeof financeSourceSchema>;

export const financeUnitCostsSchema = z.object({
  items: z
    .array(
      z.object({
        sku: z.string().trim().min(1).max(200),
        cost: amount,
        currency,
        from: day,
      }),
    )
    .min(1)
    .max(FINANCE_COST_LIMITS.batch),
});
export type FinanceUnitCostsInput = z.infer<typeof financeUnitCostsSchema>;

export const financeCostsQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type FinanceCostsQuery = z.infer<typeof financeCostsQuerySchema>;

export const financeExpenseSchema = z
  .object({
    category: z.enum(FINANCE_EXPENSE_CATEGORIES),
    description: z.string().trim().min(1).max(300),
    amount: z.number().positive().max(1e13),
    currency,
    from: day,
    to: day,
  })
  .refine((v) => v.from <= v.to, 'Ngày bắt đầu phải trước ngày kết thúc')
  .refine((v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 < FINANCE_LIMITS.days, `Tối đa ${FINANCE_LIMITS.days} ngày`);
export type FinanceExpenseInput = z.infer<typeof financeExpenseSchema>;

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
  feePercent: number;
  feePerOrder: number;
  shippingCostPerOrder: number;
}

export interface FinanceCloseResponse {
  id: string;
  from: string;
  to: string;
  totals: { currency: string; orders: number; gross: number; net: number }[];
  formulaVersions: Partial<Record<FinanceFormulaKey, number>>;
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
  formulas: Record<FinanceRevenueKey, { version: number; expression: string }>;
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

// ------------------------------------------------------------------------------ profit

export interface FinanceProfitDay {
  day: string;
  netRevenue: number;
  costs: number;
  profit: number;
}

export interface FinanceProfitFigures {
  currency: string;
  orders: number;
  /** Orders not estimated (paid, delivered or confirmed): the base of actual profit. */
  realizedOrders: number;
  grossRevenue: number;
  netRevenue: number;
  realizedNetRevenue: number;
  cogs: number;
  realizedCogs: number;
  platformFees: number;
  shippingCost: number;
  adSpend: number;
  adSpendByPlatform: { platform: 'meta' | 'google_ads' | 'tiktok_ads'; spend: number }[];
  operatingCost: number;
  operatingByCategory: { category: FinanceExpenseCategory; amount: number }[];
  grossProfit: number;
  /** Profit of every counted order, estimated ones included. */
  provisionalProfit: number;
  /** Profit of orders paid, delivered or confirmed only; ad spend and operating costs in full. */
  actualProfit: number;
  /** Provisional profit over net revenue, in percent; null without revenue. */
  margin: number | null;
  /** Units sold whose SKU has no cost for that day: their cost of goods counts as 0. */
  unitsWithoutCost: number;
  daily: FinanceProfitDay[];
}

export interface FinanceProfitResponse {
  from: string;
  to: string;
  timezone: string;
  formulas: Record<FinanceProfitKey, { version: number; expression: string }>;
  currencies: FinanceProfitFigures[];
  /** SKUs sold in the period without a cost, most units first. */
  missingCosts: { sku: string; currency: string; units: number }[];
  warnings: string[];
}

export interface FinanceUnitCostRow {
  id: string;
  sku: string;
  cost: number;
  currency: string;
  from: string;
  setBy: string | null;
  setAt: string;
}

export interface FinanceUnitCostsResponse {
  items: FinanceUnitCostRow[];
  total: number;
  page: number;
  pages: number;
}

export interface FinanceExpenseRow {
  id: string;
  category: FinanceExpenseCategory;
  description: string;
  amount: number;
  currency: string;
  from: string;
  to: string;
  createdBy: string | null;
  createdAt: string;
}

// ------------------------------------------------------------------------- performance

/** One line of a performance table: a product, a sales channel, a market or a staff member. */
export interface FinancePerformanceRow {
  key: string;
  label: string;
  /** A second line: the store and platform, the country, or how the staff member was found. */
  sub: string | null;
  orders: number;
  units: number;
  netRevenue: number;
  cogs: number;
  /** Net revenue less cost of goods. */
  grossProfit: number;
  /** Platform fees and shipping costs. */
  fees: number;
  /** Gross profit less fees: what the line leaves before ads and operating costs. */
  contribution: number;
  /** Contribution over net revenue, in percent; null without revenue. */
  margin: number | null;
  /** Share of the period's net revenue, in percent. */
  share: number;
  /** Net revenue per order; null without orders. */
  aov: number | null;
  cancelled: number;
  /** Orders with money refunded, in part or in full. */
  refundedOrders: number;
  unitsWithoutCost: number;
}

export const FINANCE_STAFF_BASIS_LABEL = {
  crm: 'Phụ trách khách trên CRM',
  store: 'Người bán do cửa hàng ghi',
  none: 'Chưa gán người phụ trách',
} as const;
export type FinanceStaffBasis = keyof typeof FINANCE_STAFF_BASIS_LABEL;

export interface FinancePerformanceFigures {
  currency: string;
  totals: FinancePerformanceRow;
  products: FinancePerformanceRow[];
  channels: FinancePerformanceRow[];
  markets: FinancePerformanceRow[];
  staff: (FinancePerformanceRow & { basis: FinanceStaffBasis })[];
  /** Ad spend of each platform against the period's net revenue (not attributed per order). */
  ads: { platform: 'meta' | 'google_ads' | 'tiktok_ads'; spend: number; roas: number | null }[];
}

export interface FinancePerformanceResponse {
  from: string;
  to: string;
  timezone: string;
  currencies: FinancePerformanceFigures[];
  /** Products beyond this many are left out of the product table (the totals keep them). */
  productLimit: number;
  notes: string[];
}

// ------------------------------------------------------------- reports, reconciliation (Sprint 34)

export const FINANCE_EXPORT_KINDS = ['statement', 'orders', 'products', 'channels', 'markets', 'staff', 'reconciliation'] as const;
export type FinanceExportKind = (typeof FINANCE_EXPORT_KINDS)[number];
export const FINANCE_EXPORT_LABEL: Record<FinanceExportKind, string> = {
  statement: 'Báo cáo kết quả kinh doanh',
  orders: 'Đơn hàng',
  products: 'Hiệu suất sản phẩm',
  channels: 'Hiệu suất kênh bán hàng',
  markets: 'Hiệu suất thị trường',
  staff: 'Hiệu suất nhân viên',
  reconciliation: 'Đối chiếu với nền tảng quảng cáo',
};

export const financeExportSchema = z
  .object({ kind: z.enum(FINANCE_EXPORT_KINDS), from: day, to: day })
  .refine((v) => v.from <= v.to, 'Ngày bắt đầu phải trước ngày kết thúc')
  .refine((v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 < FINANCE_LIMITS.days, `Tối đa ${FINANCE_LIMITS.days} ngày`);
export type FinanceExportQuery = z.infer<typeof financeExportSchema>;

/** One column of the income statement: a calendar month (cut to the period) or the whole period. */
export interface FinanceStatementColumn {
  label: string;
  from: string;
  to: string;
  orders: number;
  grossRevenue: number;
  netRevenue: number;
  cogs: number;
  grossProfit: number;
  platformFees: number;
  shippingCost: number;
  adSpend: number;
  operatingCost: number;
  provisionalProfit: number;
  actualProfit: number;
  margin: number | null;
}

export interface FinanceStatementCurrency {
  currency: string;
  months: FinanceStatementColumn[];
  total: FinanceStatementColumn;
  /** The same number of days just before the period. */
  previous: FinanceStatementColumn | null;
}

export interface FinanceStatementResponse {
  from: string;
  to: string;
  timezone: string;
  formulas: Record<FinanceProfitKey, { version: number; expression: string }>;
  currencies: FinanceStatementCurrency[];
  /** Share of the period's net revenue already confirmed, in percent, per currency. */
  confirmedShare: Record<string, number>;
  warnings: string[];
}

export interface FinanceReconcilePlatform {
  platform: 'meta' | 'google_ads' | 'tiktok_ads';
  spend: number;
  /** What the platform says its ads brought: purchases or conversions, and their value. */
  conversions: number;
  value: number;
  /** False when the platform does not send a value (TikTok Ads). */
  hasValue: boolean;
  /** The platform's own ROAS: its value over its spend. */
  reportedRoas: number | null;
  /** The platform's value over the business's real net revenue, in percent. */
  claimShare: number | null;
}

export interface FinanceReconcileDay {
  day: string;
  orders: number;
  netRevenue: number;
  spend: number;
  conversions: number;
  value: number;
}

export interface FinanceReconcileCurrency {
  currency: string;
  orders: number;
  netRevenue: number;
  spend: number;
  conversions: number;
  value: number;
  platforms: FinanceReconcilePlatform[];
  /** Real net revenue over all ad spend (marketing efficiency ratio); null without spend. */
  realRoas: number | null;
  /** Value the platforms report over real net revenue, in percent; above 100 the platforms count the same sale more than once. */
  claimShare: number | null;
  /** Conversions the platforms report over real orders, in percent. */
  conversionShare: number | null;
  daily: FinanceReconcileDay[];
}

export interface FinanceReconcileResponse {
  from: string;
  to: string;
  timezone: string;
  currencies: FinanceReconcileCurrency[];
  findings: string[];
}
