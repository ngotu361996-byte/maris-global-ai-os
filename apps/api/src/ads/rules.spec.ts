import {
  alertsFor,
  bigNumbersAsText,
  customerIdOf,
  dayOf,
  fromMicros,
  statusOf,
  tiktokAdsErrorKind,
  tiktokAdsErrorMessage,
  totalsOf,
  ZERO_DAY,
  type AdsDay,
} from './rules';
import { googleAdsFailure, googleErrorKind, googleErrorMessage, googleErrorReason } from '../google/quota';

const d = (spend: number, clicks = 0, conversions = 0, impressions = 0, conversionValue = 0): AdsDay => ({
  spend,
  clicks,
  conversions,
  impressions,
  conversionValue,
});

describe('ads rules', () => {
  it('computes totals and ratios, null when there is nothing to divide by', () => {
    expect(totalsOf(d(200, 40, 4, 10_000, 1000))).toEqual({
      spend: 200,
      impressions: 10_000,
      clicks: 40,
      conversions: 4,
      conversionValue: 1000,
      ctr: 0.4,
      cpc: 5,
      cpm: 20,
      cpa: 50,
      roas: 5,
    });
    expect(totalsOf(ZERO_DAY)).toMatchObject({ ctr: null, cpc: null, cpm: null, cpa: null, roas: null });
  });

  it('reads Google micros, customers and dates', () => {
    expect(fromMicros('12345678')).toBe(12.35);
    expect(fromMicros(undefined)).toBe(0);
    expect(customerIdOf('customers/1234567890')).toBe('1234567890');
    expect(customerIdOf('customers/12')).toBeNull();
    expect(dayOf('2026-11-28')).toBe('2026-11-28');
    expect(dayOf('2026-11-28 00:00:00')).toBe('2026-11-28');
    expect(dayOf('20261128')).toBe('2026-11-28');
    expect(dayOf('x')).toBeNull();
    expect(statusOf('enabled')).toBe('ENABLED');
    expect(statusOf('')).toBe('UNKNOWN');
  });

  it('keeps TikTok ids of 19 digits as text', () => {
    const parsed = JSON.parse(bigNumbersAsText('{"advertiser_ids":[7012345678901234567, 12],"campaign_id": 1781234567890123456,"spend":12.5}'));
    expect(parsed).toEqual({ advertiser_ids: ['7012345678901234567', 12], campaign_id: '1781234567890123456', spend: 12.5 });
  });

  it('sorts TikTok Marketing API errors', () => {
    expect(tiktokAdsErrorKind(200, { code: 40100, message: 'Too many requests' })).toBe('rate');
    expect(tiktokAdsErrorKind(200, { code: 40105, message: 'Access token is invalid' })).toBe('token');
    expect(tiktokAdsErrorKind(200, { code: 40001, message: 'No permission' })).toBe('permission');
    expect(tiktokAdsErrorKind(200, { code: 51000, message: 'System error' })).toBe('transient');
    expect(tiktokAdsErrorKind(200, { code: 40002, message: 'x' })).toBe('permission');
    expect(tiktokAdsErrorKind(200, { code: 40006, message: 'bad param' })).toBe('invalid');
    expect(tiktokAdsErrorMessage(200, { code: 40105, message: 'Access token is invalid\nmore' })).toBe(
      'Access token is invalid (mã 40105)',
    );
  });

  it('reads Google Ads failures', () => {
    const body = {
      error: {
        code: 403,
        message: 'The caller does not have permission',
        status: 'PERMISSION_DENIED',
        details: [
          {
            '@type': 'type.googleapis.com/google.ads.googleads.v26.errors.GoogleAdsFailure',
            errors: [{ errorCode: { authorizationError: 'DEVELOPER_TOKEN_NOT_APPROVED' }, message: 'The developer token is only approved for test accounts.' }],
          },
        ],
      },
    };
    expect(googleAdsFailure(body)).toEqual({
      code: 'authorizationError: DEVELOPER_TOKEN_NOT_APPROVED',
      message: 'The developer token is only approved for test accounts.',
    });
    expect(googleErrorKind(403, body)).toBe('permission');
    expect(googleErrorReason(body)).toBe('DEVELOPER_TOKEN_NOT_APPROVED');
    expect(googleErrorMessage(403, body)).toContain('(authorizationError: DEVELOPER_TOKEN_NOT_APPROVED)');
    const quota = { error: { code: 429, details: [{ '@type': 'x.GoogleAdsFailure', errors: [{ errorCode: { quotaError: 'RESOURCE_EXHAUSTED' } }] }] } };
    expect(googleErrorKind(429, quota)).toBe('rate');
    const expired = { error: { code: 401, details: [{ '@type': 'x.GoogleAdsFailure', errors: [{ errorCode: { authenticationError: 'OAUTH_TOKEN_EXPIRED' } }] }] } };
    expect(googleErrorKind(401, expired)).toBe('token');
    // An account the person cannot use answers 401 too; that is not a bad token.
    const denied = { error: { code: 401, details: [{ '@type': 'x.GoogleAdsFailure', errors: [{ errorCode: { authenticationError: 'NOT_ADS_USER' } }] }] } };
    expect(googleErrorKind(401, denied)).toBe('permission');
  });

  it('warns about accounts and campaigns that need a look', () => {
    const now = new Date('2026-11-28T10:00:00Z');
    const account = { platform: 'google_ads' as const, name: 'Shop', syncError: null, syncedAt: now, platformStatus: 'ENABLED' };
    const base = { platform: 'google_ads' as const, accountName: 'Shop', currency: 'VND', dailyBudget: null };
    const alerts = alertsFor(
      [account, { ...account, name: 'Lỗi', syncError: 'Thiếu quyền' }, { ...account, name: 'Cũ', syncedAt: new Date('2026-11-25T00:00:00Z') }, { ...account, name: 'Khóa', platformStatus: 'SUSPENDED' }],
      [
        { ...base, name: 'Không chuyển đổi', status: 'ENABLED', days: [d(10, 10), d(10, 20), d(10, 30), d(0)] },
        { ...base, name: 'Hết ngân sách', status: 'ENABLED', dailyBudget: 100, days: [d(50), d(99), d(0)] },
        { ...base, name: 'Ngừng chi', status: 'ENABLE', days: [d(5, 0, 1), d(5, 0, 1), d(5, 0, 1), d(0), d(0)] },
        { ...base, name: 'Tạm dừng', status: 'PAUSED', days: [d(10, 100), d(10, 100), d(0)] },
      ],
      now,
      60,
    );
    const msgs = alerts.map((a) => `${a.accountName}|${a.campaign ?? ''}|${a.level}`);
    expect(msgs).toEqual([
      'Lỗi||error',
      'Cũ||warning',
      'Khóa||error',
      'Shop|Không chuyển đổi|warning',
      'Shop|Hết ngân sách|warning',
      'Shop|Ngừng chi|warning',
    ]);
  });
});
