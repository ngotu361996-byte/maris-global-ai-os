'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  AD_PERIODS,
  ADS_CAMPAIGN_STATUS_LABEL,
  ADS_MULTI_LIMITS,
  ADS_PLATFORM_LABEL,
  ADS_PLATFORMS,
  type AdsAccountResponse,
  type AdsMultiReportResponse,
  type AdsMultiStatusResponse,
  type AdsMultiSyncResponse,
  type AdsPlatformKey,
  type GoogleAdsCustomerResponse,
  type TiktokAdvertiserResponse,
} from '@maris/contracts';
import { Shell } from '@/components/Shell';
import { btnCls, btnGhostCls, inputCls, Notice, Panel } from '@/components/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';

const REFRESH_MS = 60_000;
const num = (n: number, digits = 0) => n.toLocaleString('vi-VN', { maximumFractionDigits: digits });
const money = (n: number | null, cur: string) =>
  n === null ? '—' : `${num(n, cur === 'VND' ? 0 : 2)}${cur === 'VND' ? ' ₫' : ` ${cur}`}`;
const pct = (n: number | null) => (n === null ? '—' : `${num(n, 2)}%`);
const ratio = (n: number | null) => (n === null ? '—' : num(n, 2));
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : 'chưa đọc';

/** One color per platform, the same everywhere on the page. */
const COLOR: Record<AdsPlatformKey, string> = {
  meta: 'var(--series-1)',
  google_ads: 'var(--series-2)',
  tiktok_ads: 'var(--series-3)',
};

function Swatch({ p }: { p: AdsPlatformKey }) {
  return <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: COLOR[p] }} aria-hidden />;
}

/** Spend per day of one currency, stacked by platform, with the day's figures on hover. */
function DailyChart({ r, currency }: { r: AdsMultiReportResponse; currency: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const days = useMemo(() => {
    const out: string[] = [];
    for (let t = Date.parse(`${r.from}T00:00:00Z`); t <= Date.parse(`${r.to}T00:00:00Z`); t += 86_400_000)
      out.push(new Date(t).toISOString().slice(0, 10));
    return out;
  }, [r.from, r.to]);
  const by = new Map<string, number>();
  for (const d of r.daily) if (d.currency === currency) by.set(`${d.day}|${d.platform}`, d.spend);
  const platforms = ADS_PLATFORMS.filter((p) => r.daily.some((d) => d.currency === currency && d.platform === p));
  const totals = days.map((d) => platforms.reduce((s, p) => s + (by.get(`${d}|${p}`) ?? 0), 0));
  const max = Math.max(...totals, 0);
  const h = hover === null ? null : days[hover]!;
  return (
    <figure aria-label={`Chi tiêu theo ngày (${currency})`}>
      <div className="mb-2 flex flex-wrap items-center gap-3 text-xs text-muted">
        {platforms.map((p) => (
          <span key={p} className="flex items-center gap-1">
            <Swatch p={p} /> {ADS_PLATFORM_LABEL[p]}
          </span>
        ))}
        <span className="ml-auto min-h-4 text-ink">
          {h &&
            `${new Date(`${h}T00:00:00`).toLocaleDateString('vi-VN')}: ` +
              platforms.map((p) => `${ADS_PLATFORM_LABEL[p]} ${money(by.get(`${h}|${p}`) ?? 0, currency)}`).join(' · ')}
        </span>
      </div>
      <div className="flex h-36 items-end gap-0.5 border-b border-line" onMouseLeave={() => setHover(null)}>
        {days.map((d, i) => (
          <div
            key={d}
            className={`flex h-full flex-1 flex-col-reverse ${hover === i ? 'opacity-100' : 'opacity-90'}`}
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            tabIndex={0}
            aria-label={`${d}: ${money(totals[i]!, currency)}`}
          >
            {platforms.map((p, j) => {
              const v = by.get(`${d}|${p}`) ?? 0;
              if (!v || !max) return null;
              const top = j === platforms.length - 1 || platforms.slice(j + 1).every((q) => !(by.get(`${d}|${q}`) ?? 0));
              return (
                <div
                  key={p}
                  className={`w-full ${top ? 'rounded-t' : ''}`}
                  style={{ height: `${Math.max((v / max) * 100, 2)}%`, background: COLOR[p], borderTop: '2px solid var(--panel)' }}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted">
        <span>{new Date(`${r.from}T00:00:00`).toLocaleDateString('vi-VN')}</span>
        <span>Cao nhất {money(max, currency)} một ngày</span>
        <span>{new Date(`${r.to}T00:00:00`).toLocaleDateString('vi-VN')}</span>
      </div>
    </figure>
  );
}

/**
 * Multi-platform ads (spec Parts 16, 17 and 19): Meta, Google Ads and TikTok Ads side by side,
 * per currency. Google Ads and TikTok Ads are read only; Meta's figures and changes stay in the
 * Meta Ads Command Center.
 */
export default function AdsAllPage() {
  const me = useMe();
  const [s, setS] = useState<AdsMultiStatusResponse | null>(null);
  const [r, setR] = useState<AdsMultiReportResponse | null>(null);
  const [days, setDays] = useState<number>(7);
  const [platform, setPlatform] = useState<AdsPlatformKey | ''>('');
  const [currency, setCurrency] = useState('');
  const [customers, setCustomers] = useState<{ connectionId: string; list: GoogleAdsCustomerResponse[] } | null>(null);
  const [advertisers, setAdvertisers] = useState<{ authId: string; list: TiktokAdvertiserResponse[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fail = useCallback((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi không xác định'), []);

  const load = useCallback(() => {
    api<AdsMultiStatusResponse>('/ads-multi').then(setS).catch(fail);
    api<AdsMultiReportResponse>(`/ads-multi/report?days=${days}${platform ? `&platform=${platform}` : ''}`)
      .then(setR)
      .catch(fail);
  }, [days, platform, fail]);

  useEffect(() => {
    if (!me) return;
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => clearInterval(t);
  }, [me, load]);

  const currencies = useMemo(() => {
    const spend = new Map<string, number>();
    for (const p of r?.byPlatform ?? []) spend.set(p.currency, (spend.get(p.currency) ?? 0) + p.spend);
    return [...spend].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  }, [r]);
  const cur = currencies.includes(currency) ? currency : (currencies[0] ?? '');

  async function run<T>(fn: () => Promise<T>, msg: (x: T) => string): Promise<T | null> {
    setError(null);
    setOk(null);
    setBusy(true);
    try {
      const x = await fn();
      setOk(msg(x));
      load();
      return x;
    } catch (e) {
      fail(e);
      load();
      return null;
    } finally {
      setBusy(false);
    }
  }

  const synced = (x: AdsMultiSyncResponse) =>
    `Đã đọc ${x.accounts} tài khoản, ${x.campaigns} chiến dịch, ${num(x.days)} dòng số liệu theo ngày.` +
    (x.errors.length ? ` Lưu ý: ${x.errors.join('; ')}` : '');

  async function saveSettings(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (k: string) => String(f.get(k) ?? '').trim() || null;
    await run(
      () =>
        api('/ads-multi/settings', {
          method: 'PATCH',
          body: JSON.stringify({
            googleDevTokenSecret: v('googleDevTokenSecret'),
            tiktokAppId: v('tiktokAppId'),
            tiktokSecretName: v('tiktokSecretName'),
          }),
        }),
      () => 'Đã lưu cài đặt.',
    );
  }

  async function listCustomers(connectionId: string) {
    await run(
      () => api<GoogleAdsCustomerResponse[]>(`/ads-multi/google/customers?connectionId=${connectionId}`),
      (list) => {
        setCustomers({ connectionId, list });
        return list.length ? `Tài khoản Google này xem được ${list.length} tài khoản Google Ads.` : 'Tài khoản Google này chưa có tài khoản Google Ads nào.';
      },
    );
  }

  async function listAdvertisers(authId: string) {
    await run(
      () => api<TiktokAdvertiserResponse[]>(`/ads-multi/tiktok/auths/${authId}/advertisers`),
      (list) => {
        setAdvertisers({ authId, list });
        return `Lần đăng nhập này có ${list.length} nhà quảng cáo.`;
      },
    );
  }

  async function connectTiktok() {
    const x = await run(() => api<{ url: string }>('/ads-multi/tiktok/oauth/start', { method: 'POST' }), () => 'Đang mở TikTok for Business…');
    if (x) window.location.href = x.url;
  }

  if (!me) return null;
  const manage = !!s?.canManage;
  const accounts = s?.accounts ?? [];
  return (
    <Shell me={me}>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Quảng cáo đa nền tảng</h1>
        <Link href="/ads" className="text-sm text-accent underline">
          Meta Ads (chi tiết, đổi ngân sách)
        </Link>
      </div>
      <p className="mb-4 text-sm text-muted">
        Chi tiêu và kết quả của Meta, Google Ads và TikTok Ads trên cùng một trang, tách theo loại tiền (không
        cộng các loại tiền với nhau). Google Ads và TikTok Ads chỉ đọc
        {s?.syncEveryMin ? `, cập nhật mỗi ${s.syncEveryMin} phút` : ''}. Chuyển đổi và giá trị là số nền tảng báo,
        không phải tiền đã thu.
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      {ok && <Notice kind="ok">{ok}</Notice>}

      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <div className="flex gap-1" role="tablist" aria-label="Khoảng thời gian">
          {AD_PERIODS.map((d) => (
            <button
              key={d}
              role="tab"
              aria-selected={days === d}
              className={days === d ? btnCls : `${btnGhostCls} px-3 py-2 text-sm`}
              onClick={() => setDays(d)}
            >
              {d} ngày
            </button>
          ))}
        </div>
        <select
          className={`${inputCls} w-auto`}
          value={platform}
          onChange={(e) => setPlatform(e.target.value as AdsPlatformKey | '')}
          aria-label="Nền tảng"
        >
          <option value="">Mọi nền tảng</option>
          {ADS_PLATFORMS.map((p) => (
            <option key={p} value={p}>
              {ADS_PLATFORM_LABEL[p]}
            </option>
          ))}
        </select>
        {manage && accounts.length > 0 && (
          <button
            className={btnGhostCls}
            disabled={busy}
            onClick={() => void run(() => api<AdsMultiSyncResponse>('/ads-multi/sync', { method: 'POST' }), synced)}
          >
            {busy ? 'Đang đọc…' : 'Đọc Google Ads và TikTok Ads ngay'}
          </button>
        )}
        {r && <span className="text-xs text-muted">Từ {r.from} đến {r.to}</span>}
      </div>

      {r && r.alerts.length > 0 && (
        <Panel title={`Cảnh báo (${r.alerts.length})`}>
          <ul className="space-y-1 text-sm">
            {r.alerts.map((a, i) => (
              <li key={i} className={`rounded border-l-4 px-2 py-1 ${a.level === 'error' ? 'border-danger' : 'border-accent'}`}>
                <span className="font-medium">{a.level === 'error' ? 'Lỗi' : 'Chú ý'}</span> · {ADS_PLATFORM_LABEL[a.platform]} ·{' '}
                {a.accountName}
                {a.campaign ? ` · ${a.campaign}` : ''}: {a.message}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel title="Theo nền tảng">
        {!r?.byPlatform.length ? (
          <p className="text-sm text-muted">
            Chưa có số liệu. Thêm tài khoản Google Ads hoặc TikTok Ads ở dưới, hoặc bật tài khoản quảng cáo Meta ở{' '}
            <Link href="/meta" className="text-accent underline">
              Trung tâm Meta
            </Link>
            .
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
              <thead className="text-left text-xs text-muted">
                <tr>
                  <th className="py-1 pr-3">Nền tảng</th>
                  <th className="pr-3">Tiền</th>
                  <th className="pr-3 text-right" title="Tài khoản / chiến dịch">TK / CD</th>
                  <th className="pr-3 text-right">Chi tiêu</th>
                  <th className="pr-3 text-right">Hiển thị</th>
                  <th className="pr-3 text-right">Nhấp</th>
                  <th className="pr-3 text-right">CTR</th>
                  <th className="pr-3 text-right">CPC</th>
                  <th className="pr-3 text-right">CPM</th>
                  <th className="pr-3 text-right">Chuyển đổi</th>
                  <th className="pr-3 text-right">CPA</th>
                  <th className="pr-3 text-right">Giá trị</th>
                  <th className="text-right">ROAS</th>
                </tr>
              </thead>
              <tbody>
                {r.byPlatform.map((p) => (
                  <tr key={`${p.platform}${p.currency}`} className="border-t border-line">
                    <td className="py-1 pr-3">
                      <span className="flex items-center gap-1.5">
                        <Swatch p={p.platform} /> {ADS_PLATFORM_LABEL[p.platform]}
                      </span>
                    </td>
                    <td className="pr-3">{p.currency}</td>
                    <td className="pr-3 text-right">
                      {p.accounts} / {p.campaigns}
                    </td>
                    <td className="pr-3 text-right font-medium">{money(p.spend, p.currency)}</td>
                    <td className="pr-3 text-right">{num(p.impressions)}</td>
                    <td className="pr-3 text-right">{num(p.clicks)}</td>
                    <td className="pr-3 text-right">{pct(p.ctr)}</td>
                    <td className="pr-3 text-right">{money(p.cpc, p.currency)}</td>
                    <td className="pr-3 text-right">{money(p.cpm, p.currency)}</td>
                    <td className="pr-3 text-right">{num(p.conversions, 2)}</td>
                    <td className="pr-3 text-right">{money(p.cpa, p.currency)}</td>
                    <td className="pr-3 text-right">{money(p.conversionValue, p.currency)}</td>
                    <td className="text-right">{ratio(p.roas)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-muted">
              Meta: chuyển đổi là mua hàng + khách tiềm năng + tin nhắn, giá trị là giá trị mua hàng. TikTok Ads: MARIS chưa
              đọc giá trị chuyển đổi nên ROAS để trống.
            </p>
          </div>
        )}
        {r && cur && (
          <div className="mt-4 rounded-lg border border-line p-3">
            {currencies.length > 1 && (
              <div className="mb-2 flex gap-1" role="tablist" aria-label="Loại tiền">
                {currencies.map((c) => (
                  <button key={c} role="tab" aria-selected={c === cur} className={c === cur ? btnCls : btnGhostCls} onClick={() => setCurrency(c)}>
                    {c}
                  </button>
                ))}
              </div>
            )}
            <DailyChart r={r} currency={cur} />
          </div>
        )}
      </Panel>

      <Panel title={`Chiến dịch (${r?.campaigns.length ?? 0})`}>
        {r?.campaigns.length ? (
          <div className="max-h-[32rem] overflow-auto">
            <table className="w-full text-sm [&_td.text-right]:whitespace-nowrap [&_th.text-right]:whitespace-nowrap">
              <thead className="sticky top-0 bg-panel text-left text-xs text-muted">
                <tr>
                  <th className="py-1 pr-3">Chiến dịch</th>
                  <th className="pr-3">Trạng thái</th>
                  <th className="pr-3 text-right">Ngân sách ngày</th>
                  <th className="pr-3 text-right">Chi tiêu</th>
                  <th className="pr-3 text-right">Nhấp</th>
                  <th className="pr-3 text-right">CTR</th>
                  <th className="pr-3 text-right">Chuyển đổi</th>
                  <th className="pr-3 text-right">CPA</th>
                  <th className="text-right">ROAS</th>
                </tr>
              </thead>
              <tbody>
                {r.campaigns.map((c) => (
                  <tr key={c.id} className="border-t border-line align-top">
                    <td className="py-1 pr-3">
                      <div className="flex items-center gap-1.5">
                        <Swatch p={c.platform} />
                        <span className="font-medium">{c.name}</span>
                      </div>
                      <div className="text-xs text-muted">
                        {ADS_PLATFORM_LABEL[c.platform]} · {c.accountName}
                        {c.channel ? ` · ${c.channel}` : ''}
                      </div>
                    </td>
                    <td className="pr-3 text-xs">{ADS_CAMPAIGN_STATUS_LABEL[c.status] ?? c.status}</td>
                    <td className="pr-3 text-right">{money(c.dailyBudget, c.currency)}</td>
                    <td className="pr-3 text-right font-medium">{money(c.spend, c.currency)}</td>
                    <td className="pr-3 text-right">{num(c.clicks)}</td>
                    <td className="pr-3 text-right">{pct(c.ctr)}</td>
                    <td className="pr-3 text-right">{num(c.conversions, 2)}</td>
                    <td className="pr-3 text-right">{money(c.cpa, c.currency)}</td>
                    <td className="text-right">{ratio(c.roas)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted">Chưa có chiến dịch nào trong khoảng này.</p>
        )}
      </Panel>

      <Panel
        title={`Tài khoản Google Ads và TikTok Ads (${accounts.filter((a) => a.platform === 'google_ads').length} + ${accounts.filter((a) => a.platform === 'tiktok_ads').length}, tối đa ${ADS_MULTI_LIMITS.accountsPerPlatform} mỗi nền tảng)`}
      >
        {!accounts.length && <p className="mb-2 text-sm text-muted">Chưa có tài khoản nào.</p>}
        <div className="space-y-2">
          {accounts.map((a) => (
            <AccountRow
              key={a.id}
              a={a}
              manage={manage}
              busy={busy}
              onSync={() => void run(() => api<AdsMultiSyncResponse>(`/ads-multi/accounts/${a.id}/sync`, { method: 'POST' }), synced)}
              onToggle={() =>
                void run(
                  () => api(`/ads-multi/accounts/${a.id}`, { method: 'PATCH', body: JSON.stringify({ enabled: !a.enabled }) }),
                  () => (a.enabled ? `Đã tắt ${a.name}.` : `Đã bật ${a.name}.`),
                )
              }
              onRemove={() => {
                if (!window.confirm(`Bỏ ${a.name} khỏi MARIS? Trên ${ADS_PLATFORM_LABEL[a.platform]} không có gì thay đổi.`)) return;
                void run(() => api(`/ads-multi/accounts/${a.id}`, { method: 'DELETE' }), () => `Đã bỏ ${a.name}.`);
              }}
            />
          ))}
        </div>
      </Panel>

      {manage && s && (
        <>
          <Panel title="Thêm tài khoản Google Ads">
            {!s.settings.googleDevTokenFound && (
              <Notice kind="info">
                Cần developer token Google Ads: lấy ở Trung tâm API của một tài khoản người quản lý (MCC), lưu vào{' '}
                <Link href="/secrets" className="text-accent underline">
                  Secret Vault
                </Link>{' '}
                rồi điền tên secret ở phần Cài đặt bên dưới.
              </Notice>
            )}
            {!s.googleAccounts.length ? (
              <p className="text-sm text-muted">
                Chưa có tài khoản Google nào. Kết nối ở{' '}
                <Link href="/google" className="text-accent underline">
                  Trung tâm Google
                </Link>{' '}
                và đánh dấu Google Ads.
              </p>
            ) : (
              <ul className="space-y-1 text-sm">
                {s.googleAccounts.map((g) => (
                  <li key={g.id} className="flex flex-wrap items-center gap-2">
                    <span>{g.email}</span>
                    {g.googleAds ? (
                      <button className={btnGhostCls} disabled={busy || !s.settings.googleDevTokenFound} onClick={() => void listCustomers(g.id)}>
                        Xem tài khoản Google Ads
                      </button>
                    ) : (
                      <span className="text-xs text-muted">
                        chưa cấp quyền Google Ads (kết nối lại ở{' '}
                        <Link href="/google" className="text-accent underline">
                          Trung tâm Google
                        </Link>
                        )
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {customers && (
              <ul className="mt-3 space-y-1 text-sm">
                {customers.list.map((c) => (
                  <li key={c.customerId} className="flex flex-wrap items-center justify-between gap-2 rounded border border-line px-2 py-1">
                    <span>
                      {c.name} <span className="text-xs text-muted">{c.customerId.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3')}</span>
                      {c.currency && <span className="text-xs text-muted"> · {c.currency}</span>}
                      {c.loginCustomerId && <span className="text-xs text-muted"> · qua MCC {c.loginCustomerId}</span>}
                    </span>
                    {c.manager ? (
                      <span className="text-xs text-muted">Tài khoản người quản lý</span>
                    ) : c.added ? (
                      <span className="text-xs text-muted">Đã thêm</span>
                    ) : (
                      <button
                        className={btnGhostCls}
                        disabled={busy}
                        onClick={() =>
                          void run(
                            () =>
                              api<AdsAccountResponse>('/ads-multi/google/accounts', {
                                method: 'POST',
                                body: JSON.stringify({ connectionId: customers.connectionId, customerId: c.customerId, loginCustomerId: c.loginCustomerId }),
                              }),
                            (x) => {
                              setCustomers({ ...customers, list: customers.list.map((y) => (y.customerId === c.customerId ? { ...y, added: true } : y)) });
                              return x.syncError ? `Đã thêm ${x.name}, nhưng chưa đọc được: ${x.syncError}` : `Đã thêm ${x.name} và đọc ${x.campaigns} chiến dịch.`;
                            },
                          )
                        }
                      >
                        Thêm
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Thêm tài khoản TikTok Ads">
            {!(s.settings.tiktokAppId && s.settings.tiktokSecretFound) ? (
              <Notice kind="info">
                Cần một ứng dụng TikTok for Business (Marketing API) của doanh nghiệp: điền App ID và tên secret ở phần
                Cài đặt bên dưới. Địa chỉ chuyển hướng của ứng dụng: <code className="text-xs">{s.tiktokRedirectUri}</code>
              </Notice>
            ) : (
              <button className={btnCls} disabled={busy} onClick={() => void connectTiktok()}>
                Kết nối TikTok for Business
              </button>
            )}
            {s.tiktokAuths.length > 0 && (
              <ul className="mt-3 space-y-1 text-sm">
                {s.tiktokAuths.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-2">
                    <span>
                      Đăng nhập {when(t.connectedAt)} · {t.advertiserIds.length} nhà quảng cáo
                    </span>
                    {t.status === 'active' ? (
                      <button className={btnGhostCls} disabled={busy} onClick={() => void listAdvertisers(t.id)}>
                        Xem nhà quảng cáo
                      </button>
                    ) : (
                      <span className="text-xs text-danger">Hết hiệu lực{t.error ? `: ${t.error}` : ''}; bấm Kết nối lại</span>
                    )}
                    <button
                      className={btnGhostCls}
                      disabled={busy}
                      onClick={() => {
                        if (!window.confirm('Ngắt lần đăng nhập này? Các tài khoản TikTok Ads của nó cũng bị bỏ khỏi MARIS.')) return;
                        void run(() => api(`/ads-multi/tiktok/auths/${t.id}`, { method: 'DELETE' }), () => 'Đã ngắt kết nối TikTok Ads.');
                      }}
                    >
                      Ngắt
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {advertisers && (
              <ul className="mt-3 space-y-1 text-sm">
                {advertisers.list.map((a) => (
                  <li key={a.advertiserId} className="flex items-center justify-between gap-2 rounded border border-line px-2 py-1">
                    <span>
                      {a.name} <span className="text-xs text-muted">{a.advertiserId}</span>
                    </span>
                    {a.added ? (
                      <span className="text-xs text-muted">Đã thêm</span>
                    ) : (
                      <button
                        className={btnGhostCls}
                        disabled={busy}
                        onClick={() =>
                          void run(
                            () =>
                              api<AdsAccountResponse>('/ads-multi/tiktok/accounts', {
                                method: 'POST',
                                body: JSON.stringify({ authId: advertisers.authId, advertiserId: a.advertiserId }),
                              }),
                            (x) => {
                              setAdvertisers({ ...advertisers, list: advertisers.list.map((y) => (y.advertiserId === a.advertiserId ? { ...y, added: true } : y)) });
                              return x.syncError ? `Đã thêm ${x.name}, nhưng chưa đọc được: ${x.syncError}` : `Đã thêm ${x.name} và đọc ${x.campaigns} chiến dịch.`;
                            },
                          )
                        }
                      >
                        Thêm
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Cài đặt">
            <form onSubmit={(e) => void saveSettings(e)} className="grid gap-3 text-sm md:grid-cols-3">
              <label className="block">
                <span className="mb-1 block text-xs text-muted">
                  Tên secret của developer token Google Ads{' '}
                  {s.settings.googleDevTokenSecret && (s.settings.googleDevTokenFound ? '(đã có trong Vault)' : '(chưa có trong Vault)')}
                </span>
                <input name="googleDevTokenSecret" className={inputCls} defaultValue={s.settings.googleDevTokenSecret ?? ''} placeholder="google.ads_dev_token" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-muted">App ID của ứng dụng TikTok for Business</span>
                <input name="tiktokAppId" className={inputCls} defaultValue={s.settings.tiktokAppId ?? ''} inputMode="numeric" placeholder="7300000000000" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-muted">
                  Tên secret của ứng dụng TikTok{' '}
                  {s.settings.tiktokSecretName && (s.settings.tiktokSecretFound ? '(đã có trong Vault)' : '(chưa có trong Vault)')}
                </span>
                <input name="tiktokSecretName" className={inputCls} defaultValue={s.settings.tiktokSecretName ?? ''} placeholder="tiktok.ads_secret" />
              </label>
              <div className="md:col-span-3">
                <button className={btnCls} disabled={busy}>
                  Lưu cài đặt
                </button>
                <span className="ml-3 text-xs text-muted">Chỉ lưu tên; giá trị bí mật nằm trong Secret Vault.</span>
              </div>
            </form>
          </Panel>
        </>
      )}
    </Shell>
  );
}

function AccountRow({
  a,
  manage,
  busy,
  onSync,
  onToggle,
  onRemove,
}: {
  a: AdsAccountResponse;
  manage: boolean;
  busy: boolean;
  onSync: () => void;
  onToggle: () => void;
  onRemove: () => void;
}) {
  return (
    <div className={`rounded-md border border-line p-2 text-sm ${a.enabled ? '' : 'opacity-60'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Swatch p={a.platform} />
          <span className="font-medium">{a.name}</span>
          <span className="text-xs text-muted">
            {ADS_PLATFORM_LABEL[a.platform]} · {a.externalId}
            {a.currency ? ` · ${a.currency}` : ''}
            {a.timeZone ? ` · ${a.timeZone}` : ''}
          </span>
        </div>
        {manage && (
          <div className="flex gap-1">
            <button className={btnGhostCls} disabled={busy || !a.enabled} onClick={onSync}>
              Đọc ngay
            </button>
            <button className={btnGhostCls} disabled={busy} onClick={onToggle}>
              {a.enabled ? 'Tắt' : 'Bật'}
            </button>
            <button className={btnGhostCls} disabled={busy} onClick={onRemove}>
              Bỏ
            </button>
          </div>
        )}
      </div>
      <div className="mt-1 text-xs text-muted">
        {a.campaigns} chiến dịch · đọc lần cuối {when(a.syncedAt)}
        {a.connectionEmail ? ` · qua ${a.connectionEmail}` : ''}
        {a.loginCustomerId ? ` · MCC ${a.loginCustomerId}` : ''}
        {a.platformStatus ? ` · ${a.platformStatus}` : ''}
      </div>
      {a.syncError && <p className="mt-1 text-xs text-danger">{a.syncError}</p>}
    </div>
  );
}
