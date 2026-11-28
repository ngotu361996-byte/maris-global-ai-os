import type { AdsMultiAlert, AdsMultiTotals, AdsPlatformKey } from '@maris/contracts';

/** One day of one campaign, in the account currency (major units). */
export interface AdsDay {
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  conversionValue: number;
}

export const ZERO_DAY: AdsDay = { spend: 0, impressions: 0, clicks: 0, conversions: 0, conversionValue: 0 };

export const addDay = (a: AdsDay, b: AdsDay): AdsDay => ({
  spend: a.spend + b.spend,
  impressions: a.impressions + b.impressions,
  clicks: a.clicks + b.clicks,
  conversions: a.conversions + b.conversions,
  conversionValue: a.conversionValue + b.conversionValue,
});

const ratio = (a: number, b: number, scale = 1, digits = 2): number | null =>
  b > 0 ? Math.round((a / b) * scale * 10 ** digits) / 10 ** digits : null;

const round2 = (v: number) => Math.round(v * 100) / 100;

/** The totals and ratios of spec Part 19 (CTR in percent, CPM per 1,000 impressions). */
export function totalsOf(d: AdsDay): AdsMultiTotals {
  return {
    spend: round2(d.spend),
    impressions: d.impressions,
    clicks: d.clicks,
    conversions: round2(d.conversions),
    conversionValue: round2(d.conversionValue),
    ctr: ratio(d.clicks, d.impressions, 100),
    cpc: ratio(d.spend, d.clicks),
    cpm: ratio(d.spend, d.impressions, 1000),
    cpa: ratio(d.spend, d.conversions),
    roas: ratio(d.conversionValue, d.spend),
  };
}

/** A number from an API answer (Google sends int64 values as text); anything else is 0. */
export function num(v: unknown): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/** Google Ads money is in micros of the account currency. */
export const fromMicros = (v: unknown): number => round2(num(v) / 1_000_000);

export const clip = (s: string, max: number) => (s.length > max ? s.slice(0, max) : s);

/** A status for the campaigns table: upper case letters and underscores. */
export function statusOf(v: unknown, fallback = 'UNKNOWN'): string {
  const s = String(v ?? '')
    .toUpperCase()
    .replace(/[^A-Z_]/g, '_')
    .slice(0, 60);
  return /^[A-Z_]{1,60}$/.test(s) ? s : fallback;
}

/** "customers/1234567890" → "1234567890". */
export function customerIdOf(resourceName: unknown): string | null {
  const m = /^customers\/([0-9]{10})$/.exec(String(resourceName ?? ''));
  return m ? m[1]! : null;
}

/** "20261128" or "2026-11-28 00:00:00" → "2026-11-28". */
export function dayOf(v: unknown): string | null {
  const s = String(v ?? '');
  const m = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/**
 * TikTok sends advertiser and campaign ids as numbers of up to 19 digits, which JavaScript would
 * round. Bare integers of 16 digits or more are read as text.
 */
export function bigNumbersAsText(text: string): string {
  return text.replace(/([:[,]\s*)(-?\d{16,})(?=\s*[,\]}])/g, '$1"$2"');
}

export type TiktokAdsErrorKind = 'token' | 'permission' | 'rate' | 'transient' | 'invalid' | 'other';

/** TikTok Marketing API answers {code, message, request_id, data}; code 0 is success. */
export function tiktokAdsCode(body: unknown): number | null {
  const c = (body as { code?: unknown } | null)?.code;
  const n = typeof c === 'number' ? c : typeof c === 'string' && /^\d+$/.test(c) ? Number(c) : null;
  return n;
}

export function tiktokAdsErrorKind(status: number, body: unknown): TiktokAdsErrorKind {
  const code = tiktokAdsCode(body);
  // 40100: too many requests; 40104/40105: the access token is invalid or expired;
  // 40001/40002: no permission for the advertiser or the call; 50000+: TikTok's own problem.
  if (code === 40100 || status === 429) return 'rate';
  if (code === 40104 || code === 40105 || code === 40102 || status === 401) return 'token';
  if (code === 40001 || code === 40002 || code === 40007 || status === 403) return 'permission';
  if ((code !== null && code >= 50000) || status >= 500) return 'transient';
  if (code !== null && code >= 40000 && code < 50000) return 'invalid';
  return 'other';
}

export function tiktokAdsErrorMessage(status: number, body: unknown): string {
  const code = tiktokAdsCode(body);
  const msg = String((body as { message?: unknown } | null)?.message ?? '').split('\n')[0] ?? '';
  const text = msg || `HTTP ${status}`;
  return clip(code !== null ? `${text} (mã ${code})` : text, 300);
}

/** Campaigns that are running: Google ENABLED, TikTok ENABLE. */
export const isOn = (status: string) => status === 'ENABLED' || status === 'ENABLE';

export interface CampaignForAlerts {
  platform: AdsPlatformKey;
  accountName: string;
  name: string;
  status: string;
  currency: string;
  dailyBudget: number | null;
  /** Oldest first; the last entry is today (partial). */
  days: AdsDay[];
}

export interface AccountForAlerts {
  platform: AdsPlatformKey;
  name: string;
  syncError: string | null;
  syncedAt: Date | null;
  platformStatus: string | null;
}

const fmt = (v: number, currency: string) =>
  `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(v)} ${currency}`;

/** Account statuses that mean the account cannot run ads. */
const STOPPED_ACCOUNT = /SUSPENDED|CANCELED|CANCELLED|CLOSED|DISABLE|LIMIT|PUNISH|DELETE/;

/**
 * Alerts for Google Ads and TikTok Ads (spec Part 19): an account MARIS could not read or that
 * the platform stopped, a figure older than a day, and campaigns that are on but spent without a
 * conversion, spent their whole daily budget, or stopped spending.
 */
export function alertsFor(
  accounts: AccountForAlerts[],
  campaigns: CampaignForAlerts[],
  now: Date,
  staleAfterMin: number,
): AdsMultiAlert[] {
  const out: AdsMultiAlert[] = [];
  for (const a of accounts) {
    if (a.syncError)
      out.push({ level: 'error', platform: a.platform, accountName: a.name, campaign: null, message: `MARIS chưa đọc được tài khoản: ${a.syncError}` });
    else if (!a.syncedAt)
      out.push({ level: 'warning', platform: a.platform, accountName: a.name, campaign: null, message: 'Chưa đọc số liệu lần nào; bấm Đọc ngay' });
    else if (now.getTime() - a.syncedAt.getTime() > Math.max(staleAfterMin * 3, 24 * 60) * 60_000)
      out.push({ level: 'warning', platform: a.platform, accountName: a.name, campaign: null, message: 'Số liệu đã cũ hơn một ngày' });
    if (a.platformStatus && STOPPED_ACCOUNT.test(a.platformStatus))
      out.push({ level: 'error', platform: a.platform, accountName: a.name, campaign: null, message: `Nền tảng báo tài khoản ở trạng thái ${a.platformStatus}` });
  }
  for (const c of campaigns) {
    if (!isOn(c.status) || !c.days.length) continue;
    const full = c.days.slice(0, -1); // today is not over yet
    const last7 = full.slice(-7).reduce(addDay, ZERO_DAY);
    const base = { platform: c.platform, accountName: c.accountName, campaign: c.name };
    if (last7.spend > 0 && last7.conversions === 0 && last7.clicks >= 50)
      out.push({ ...base, level: 'warning', message: `7 ngày qua chi ${fmt(last7.spend, c.currency)}, ${last7.clicks} lượt nhấp nhưng không có chuyển đổi` });
    const yesterday = full[full.length - 1];
    if (c.dailyBudget && yesterday && yesterday.spend >= c.dailyBudget * 0.98)
      out.push({ ...base, level: 'warning', message: `Hôm qua đã tiêu hết ngân sách ngày (${fmt(c.dailyBudget, c.currency)}); có thể đang mất lượt hiển thị` });
    const before = full.slice(-4, -1);
    if (yesterday && yesterday.spend === 0 && before.length === 3 && before.every((d) => d.spend > 0))
      out.push({ ...base, level: 'warning', message: 'Chiến dịch đang bật nhưng hôm qua không chi tiêu; kiểm tra quảng cáo bị từ chối, thanh toán hoặc ngân sách' });
  }
  return out;
}
