/**
 * Main dashboard (spec Part 34): one tile per figure, each from real data the person may see.
 * A figure MARIS has no source for says so; it never shows sample numbers.
 */
export const DASHBOARD_TILES = [
  'revenue',
  'profit',
  'ad_spend',
  'orders',
  'content_made',
  'content_published',
  'customers_waiting',
  'ai_running',
  'tasks_running',
  'approvals',
  'api_quota',
  'ai_cost',
  'vps',
  'gpu',
  'alerts',
  'channels',
] as const;
export type DashboardTileKey = (typeof DASHBOARD_TILES)[number];

export interface DashboardTile {
  key: DashboardTileKey;
  label: string;
  href: string;
  /** null: no source connected yet (`hint` says what to connect). */
  value: number | null;
  unit: 'count' | 'money' | 'usd' | 'percent';
  currency: string | null;
  hint: string | null;
  tone: 'good' | 'warn' | 'bad' | null;
}

export interface DashboardResponse {
  /** The month the money and content tiles cover, in the market's time zone (YYYY-MM). */
  month: string;
  timezone: string;
  tiles: DashboardTile[];
  /** Tiles left out because the person may not see them. */
  hidden: number;
  checkedAt: string;
}
