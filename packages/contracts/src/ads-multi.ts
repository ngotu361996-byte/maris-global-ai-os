import { z } from 'zod';
import { AD_PERIODS } from './ads';

/**
 * Google Ads and TikTok Ads in the Ads Command Center (spec Parts 16, 17 and 19), Phase 8. MARIS
 * reads ad accounts, campaigns and daily figures; it does not change anything on Google Ads or
 * TikTok Ads yet. Conversions and their value are what each platform reports, not revenue
 * received. Meta's figures come from the Meta Ads Command Center (Sprint 25).
 */
export const ADS_PLATFORMS = ['meta', 'google_ads', 'tiktok_ads'] as const;
export type AdsPlatformKey = (typeof ADS_PLATFORMS)[number];

export const ADS_PLATFORM_LABEL: Record<AdsPlatformKey, string> = {
  meta: 'Meta Ads',
  google_ads: 'Google Ads',
  tiktok_ads: 'TikTok Ads',
};

export const ADS_MULTI_LIMITS = {
  /** Google Ads accounts per tenant, and TikTok Ads accounts per tenant, each counted on its own. */
  accountsPerPlatform: 100,
  /** Days of daily figures read each time. */
  days: 30,
} as const;

/** Campaign statuses of Google Ads and TikTok Ads, in Vietnamese. */
export const ADS_CAMPAIGN_STATUS_LABEL: Record<string, string> = {
  ENABLED: 'Đang bật',
  ACTIVE: 'Đang bật',
  PAUSED: 'Tạm dừng',
  REMOVED: 'Đã xóa',
  ENABLE: 'Đang bật',
  DISABLE: 'Tạm dừng',
  DELETE: 'Đã xóa',
};

const secretName = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9._-]{1,100}$/, 'Tên secret chỉ gồm chữ, số, dấu chấm, gạch');

export const adsSettingsSchema = z
  .object({
    googleDevTokenSecret: secretName.nullable().optional(),
    tiktokAppId: z
      .string()
      .trim()
      .regex(/^[0-9]{5,30}$/, 'App ID của TikTok for Business là một dãy số')
      .nullable()
      .optional(),
    tiktokSecretName: secretName.nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Không có gì để đổi');
export type AdsSettingsInput = z.infer<typeof adsSettingsSchema>;

/** Google Ads customer id, with or without dashes (123-456-7890). */
export const googleCustomerId = z
  .string()
  .trim()
  .transform((v) => v.replace(/-/g, ''))
  .pipe(z.string().regex(/^[0-9]{10}$/, 'Mã tài khoản Google Ads gồm 10 chữ số'));

export const googleAdsListSchema = z.object({ connectionId: z.uuid() });

export const addGoogleAdsAccountSchema = z.object({
  connectionId: z.uuid(),
  customerId: googleCustomerId,
  /** The manager account the access goes through, when there is one. */
  loginCustomerId: googleCustomerId.nullable().default(null),
});
export type AddGoogleAdsAccount = z.infer<typeof addGoogleAdsAccountSchema>;

export const tiktokAdsCallbackSchema = z.object({
  authCode: z.string().min(1).max(500),
  state: z.string().min(20).max(200),
});
export type TiktokAdsCallback = z.infer<typeof tiktokAdsCallbackSchema>;

export const addTiktokAdsAccountSchema = z.object({
  authId: z.uuid(),
  advertiserId: z.string().regex(/^[0-9]{1,30}$/),
});
export type AddTiktokAdsAccount = z.infer<typeof addTiktokAdsAccountSchema>;

export const updateAdsAccountSchema = z.object({ enabled: z.boolean() });

export const adsMultiReportSchema = z.object({
  days: z.coerce
    .number()
    .int()
    .refine((d) => (AD_PERIODS as readonly number[]).includes(d), 'Chọn 7, 14 hoặc 30 ngày')
    .default(7),
  platform: z.enum(ADS_PLATFORMS).optional(),
});
export type AdsMultiReportQuery = z.infer<typeof adsMultiReportSchema>;

export interface AdsAccountResponse {
  id: string;
  platform: 'google_ads' | 'tiktok_ads';
  externalId: string;
  name: string;
  currency: string | null;
  timeZone: string | null;
  platformStatus: string | null;
  loginCustomerId: string | null;
  connectionEmail: string | null;
  enabled: boolean;
  syncedAt: string | null;
  syncError: string | null;
  campaigns: number;
}

export interface AdsMultiStatusResponse {
  settings: {
    googleDevTokenSecret: string | null;
    googleDevTokenFound: boolean;
    tiktokAppId: string | null;
    tiktokSecretName: string | null;
    tiktokSecretFound: boolean;
  };
  /** Google accounts on the Google Center and whether they granted the Google Ads scope. */
  googleAccounts: { id: string; email: string; googleAds: boolean }[];
  tiktokAuths: { id: string; status: string; advertiserIds: string[]; connectedAt: string; error: string | null }[];
  accounts: AdsAccountResponse[];
  tiktokRedirectUri: string;
  syncEveryMin: number;
  /** The person may change settings and accounts (ads.manage). */
  canManage: boolean;
}

/** An ad account Google says the signed-in person can reach. */
export interface GoogleAdsCustomerResponse {
  customerId: string;
  name: string;
  currency: string | null;
  manager: boolean;
  loginCustomerId: string | null;
  added: boolean;
}

export interface TiktokAdvertiserResponse {
  advertiserId: string;
  name: string;
  added: boolean;
}

export interface AdsMultiTotals {
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  conversionValue: number;
  ctr: number | null;
  cpc: number | null;
  cpm: number | null;
  cpa: number | null;
  roas: number | null;
}

export interface AdsMultiCampaignRow extends AdsMultiTotals {
  platform: AdsPlatformKey;
  id: string;
  accountId: string;
  accountName: string;
  currency: string;
  name: string;
  status: string;
  channel: string | null;
  dailyBudget: number | null;
}

export interface AdsMultiAlert {
  level: 'warning' | 'error';
  platform: AdsPlatformKey;
  accountName: string;
  campaign: string | null;
  message: string;
}

export interface AdsMultiReportResponse {
  days: number;
  from: string;
  to: string;
  /** One row per platform and currency (spend in different currencies is never added up). */
  byPlatform: ({ platform: AdsPlatformKey; currency: string; accounts: number; campaigns: number } & AdsMultiTotals)[];
  /** Spend per day, per platform and currency. */
  daily: { day: string; platform: AdsPlatformKey; currency: string; spend: number }[];
  campaigns: AdsMultiCampaignRow[];
  alerts: AdsMultiAlert[];
}

export interface AdsMultiSyncResponse {
  accounts: number;
  campaigns: number;
  days: number;
  errors: string[];
}

// ------------------------------------------------------------------------------------- calendar

/** The shared publishing calendar (M16): scheduled and published posts of every platform. */
export const CALENDAR_PLATFORMS = ['facebook', 'instagram', 'youtube', 'tiktok'] as const;
export type CalendarPlatform = (typeof CALENDAR_PLATFORMS)[number];

export const CALENDAR_PLATFORM_LABEL: Record<CalendarPlatform, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  youtube: 'YouTube',
  tiktok: 'TikTok',
};

export const CALENDAR_MAX_DAYS = 62;

export const calendarQuerySchema = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
  })
  .refine((v) => v.from <= v.to, 'Ngày bắt đầu phải trước ngày kết thúc')
  .refine(
    (v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 < CALENDAR_MAX_DAYS,
    `Tối đa ${CALENDAR_MAX_DAYS} ngày`,
  );
export type CalendarQuery = z.infer<typeof calendarQuerySchema>;

export interface CalendarEntry {
  id: string;
  platform: CalendarPlatform;
  /** Page, Instagram account, YouTube channel or TikTok account. */
  target: string;
  title: string;
  format: string;
  /** scheduled, publishing (uploading, processing), published, in_inbox, failed. */
  status: string;
  /** When it goes out (scheduled) or went out (published). */
  at: string;
  /** Day in the market's time zone. */
  day: string;
  itemId: string;
  link: string | null;
  error: string | null;
}

export interface CalendarResponse {
  from: string;
  to: string;
  timezone: string;
  entries: CalendarEntry[];
  /** Platforms the person cannot see (no read permission). */
  hidden: CalendarPlatform[];
}
