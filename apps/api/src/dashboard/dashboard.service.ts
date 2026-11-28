import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import {
  OFFLINE_AFTER_SEC,
  type DashboardResponse,
  type DashboardTile,
  type DashboardTileKey,
  type FinanceProfitFigures,
  type PermissionKey,
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { APP_CONFIG, type AppConfig } from '../config';
import { DbService, type Tx } from '../db/db.service';
import { ProfitService } from '../finance/profit.service';
import { dayIn } from '../meta/ads-analysis';

const shiftDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Who may see each tile. */
const NEEDS: Record<DashboardTileKey, PermissionKey[]> = {
  revenue: ['finance.read'],
  profit: ['finance.read'],
  ad_spend: ['finance.read'],
  orders: ['commerce.read'],
  content_made: ['content.read'],
  content_published: ['content.read'],
  customers_waiting: ['inbox.read'],
  ai_running: ['ai.chat'],
  tasks_running: ['ai.chat'],
  approvals: ['ai.approve', 'content.approve'],
  api_quota: ['infra.read'],
  ai_cost: ['ai.manage'],
  vps: ['infra.read'],
  gpu: ['infra.read'],
  alerts: ['infra.read'],
  channels: ['tenant.read'],
};

type Rows<T> = Iterable<T>;
const first = <T>(r: Rows<T>): T => [...r][0]!;
const n = (v: unknown) => Number(v ?? 0);

/**
 * The main dashboard (spec Part 34): this month's money from MARIS Business Intelligence, and live
 * counts from content, inbox, AI, workflows, devices and connections. Every figure is read from
 * the tenant's data under its row-level security; a figure without a source says so, never a
 * sample number. Tiles the person may not see are left out.
 */
@Injectable()
export class DashboardService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DbService,
    private readonly profit: ProfitService,
  ) {}

  async dashboard(ctx: Ctx, perms: Set<PermissionKey>): Promise<DashboardResponse> {
    const tz = this.config.META_TIMEZONE;
    const today = dayIn(tz, new Date());
    const from = `${today.slice(0, 8)}01`;
    const may = (k: DashboardTileKey) => NEEDS[k].some((p) => perms.has(p));
    const keys = (Object.keys(NEEDS) as DashboardTileKey[]).filter(may);
    const tiles: DashboardTile[] = [];
    const tile = (t: Omit<DashboardTile, 'currency' | 'hint' | 'tone'> & Partial<DashboardTile>) =>
      tiles.push({ currency: null, hint: null, tone: null, ...t });

    if (keys.includes('revenue')) {
      // Month to date, against the same days of last month.
      const lastFrom = shiftDay(from, -1).slice(0, 8) + '01';
      const lastTo = [shiftDay(lastFrom, Number(today.slice(8)) - 1), shiftDay(from, -1)].sort()[0]!;
      const [now, before] = await Promise.all([
        this.profit.profit(ctx, { from, to: today }),
        this.profit.profit(ctx, { from: lastFrom, to: lastTo }),
      ]);
      const main: FinanceProfitFigures | undefined = [...now.currencies].sort((a, b) => b.orders - a.orders || b.adSpend - a.adSpend)[0];
      const prev = main ? before.currencies.find((c) => c.currency === main.currency) : undefined;
      const others = now.currencies.length - 1;
      const more = others > 0 ? ` · thêm ${others} loại tiền khác` : '';
      if (!main) {
        for (const [key, label] of [['revenue', 'Doanh thu'], ['profit', 'Lợi nhuận'], ['ad_spend', 'Chi phí quảng cáo']] as const)
          tile({ key, label, href: key === 'revenue' ? '/finance' : '/finance/profit', value: null, unit: 'money', hint: 'Chưa có đơn hàng hay chi phí trong tháng này' });
      } else {
        const change = prev && prev.netRevenue > 0 ? Math.round(((main.netRevenue - prev.netRevenue) / prev.netRevenue) * 1000) / 10 : null;
        tile({
          key: 'revenue',
          label: 'Doanh thu thuần tháng này',
          href: '/finance',
          value: main.netRevenue,
          unit: 'money',
          currency: main.currency,
          hint: `${main.orders} đơn${change === null ? '' : ` · ${change >= 0 ? '+' : ''}${change}% so với cùng kỳ tháng trước`}${more}`,
          tone: change === null ? null : change >= 0 ? 'good' : 'warn',
        });
        tile({
          key: 'profit',
          label: 'Lợi nhuận tạm tính tháng này',
          href: '/finance/profit',
          value: main.provisionalProfit,
          unit: 'money',
          currency: main.currency,
          hint: main.margin === null ? 'Chưa có doanh thu' : `Biên lợi nhuận ${main.margin}%${main.unitsWithoutCost ? ' · còn sản phẩm chưa có giá vốn' : ''}`,
          tone: main.provisionalProfit < 0 ? 'bad' : main.unitsWithoutCost ? 'warn' : 'good',
        });
        tile({
          key: 'ad_spend',
          label: 'Chi phí quảng cáo tháng này',
          href: '/ads/all',
          value: main.adSpend,
          unit: 'money',
          currency: main.currency,
          hint: main.netRevenue && main.adSpend ? `${Math.round((main.adSpend / main.netRevenue) * 1000) / 10}% doanh thu thuần` : main.adSpend ? 'Chưa có doanh thu' : 'Chưa có chi tiêu quảng cáo',
        });
      }
    }

    const t = ctx.tenantId;
    await this.db.withContext(ctx, async (tx) => {
      const start = sql`(${from}::date)::timestamp AT TIME ZONE ${tz}`;
      if (keys.includes('orders')) await this.orders(tx, t, start, tz, today, tile);
      if (keys.includes('content_made')) {
        const r = first(
          await tx.execute<{ made: number; published: number; review: number; meta: number; yt: number; tt: number }>(sql`
            SELECT
              (SELECT count(*) FROM content.items WHERE tenant_id = ${t} AND created_at >= ${start} AND variant_of IS NULL)::int AS made,
              (SELECT count(*) FROM content.items WHERE tenant_id = ${t} AND status = 'in_review')::int AS review,
              (SELECT count(*) FROM meta.posts WHERE tenant_id = ${t} AND status = 'published' AND published_at >= ${start})::int AS meta,
              (SELECT count(*) FROM google.youtube_uploads WHERE tenant_id = ${t} AND status = 'published' AND updated_at >= ${start})::int AS yt,
              (SELECT count(*) FROM tiktok.posts WHERE tenant_id = ${t} AND status IN ('published', 'in_inbox') AND updated_at >= ${start})::int AS tt,
              0 AS published`),
        );
        tile({ key: 'content_made', label: 'Nội dung đã sản xuất tháng này', href: '/content/items', value: n(r.made), unit: 'count', hint: r.review ? `${r.review} nội dung chờ duyệt` : null, tone: r.review ? 'warn' : null });
        const pub = n(r.meta) + n(r.yt) + n(r.tt);
        tile({ key: 'content_published', label: 'Nội dung đã xuất bản tháng này', href: '/calendar', value: pub, unit: 'count', hint: `Facebook, Instagram ${n(r.meta)} · YouTube ${n(r.yt)} · TikTok ${n(r.tt)}` });
      }
      if (keys.includes('customers_waiting')) {
        const r = first(
          await tx.execute<{ waiting: number; old: number; threads: number }>(sql`
            SELECT count(*) FILTER (WHERE status = 'open' AND unread > 0)::int AS waiting,
                   count(*) FILTER (WHERE status = 'open' AND unread > 0 AND last_inbound_at < now() - interval '1 hour')::int AS old,
                   count(*)::int AS threads
            FROM meta.threads WHERE tenant_id = ${t}`),
        );
        tile({
          key: 'customers_waiting',
          label: 'Khách đang chờ trả lời',
          href: '/inbox',
          value: r.threads ? n(r.waiting) : null,
          unit: 'count',
          hint: r.threads ? (r.old ? `${r.old} khách chờ hơn 1 giờ` : 'Không ai chờ quá 1 giờ') : 'Chưa kết nối hộp thư Facebook, Instagram',
          tone: r.old ? 'bad' : r.waiting ? 'warn' : r.threads ? 'good' : null,
        });
      }
      if (keys.includes('ai_running')) {
        const r = first(
          await tx.execute<{ running: number; queued: number; providers: number; wf: number }>(sql`
            SELECT (SELECT count(*) FROM ai.tasks WHERE tenant_id = ${t} AND status = 'running')::int AS running,
                   (SELECT count(*) FROM ai.tasks WHERE tenant_id = ${t} AND status = 'queued')::int AS queued,
                   (SELECT count(*) FROM ai.providers WHERE tenant_id = ${t})::int AS providers,
                   (SELECT count(*) FROM work.workflow_runs WHERE tenant_id = ${t} AND status IN ('running', 'paused'))::int AS wf`),
        );
        tile({ key: 'ai_running', label: 'AI đang chạy', href: '/tasks', value: r.providers ? n(r.running) : null, unit: 'count', hint: r.providers ? `${n(r.queued)} việc chờ chạy` : 'Chưa thêm AI Provider' });
        tile({ key: 'tasks_running', label: 'Workflow đang chạy', href: '/workflows', value: n(r.wf), unit: 'count' });
      }
      if (keys.includes('approvals')) {
        const r = first(
          await tx.execute<{ tasks: number; runs: number; content: number }>(sql`
            SELECT (SELECT count(*) FROM ai.tasks WHERE tenant_id = ${t} AND status = 'pending')::int AS tasks,
                   (SELECT count(*) FROM work.workflow_runs WHERE tenant_id = ${t} AND status = 'waiting_approval')::int AS runs,
                   (SELECT count(*) FROM content.items WHERE tenant_id = ${t} AND status = 'in_review')::int AS content`),
        );
        const parts: string[] = [];
        if (perms.has('ai.approve')) parts.push(`Việc AI ${n(r.tasks)}`, `Workflow ${n(r.runs)}`);
        if (perms.has('content.approve')) parts.push(`Nội dung ${n(r.content)}`);
        const total = (perms.has('ai.approve') ? n(r.tasks) + n(r.runs) : 0) + (perms.has('content.approve') ? n(r.content) : 0);
        tile({ key: 'approvals', label: 'Việc chờ duyệt', href: '/tasks', value: total, unit: 'count', hint: parts.join(' · '), tone: total ? 'warn' : 'good' });
      }
      if (keys.includes('api_quota')) {
        const r = first(
          await tx.execute<{ calls: number; refused: number; failed: number }>(sql`
            SELECT count(*)::int AS calls,
                   count(*) FILTER (WHERE outcome = 'refused')::int AS refused,
                   count(*) FILTER (WHERE outcome = 'failed')::int AS failed
            FROM integration.api_calls WHERE tenant_id = ${t} AND created_at > now() - interval '24 hours'`),
        );
        tile({
          key: 'api_quota',
          label: 'Gọi API nền tảng 24 giờ',
          href: '/meta',
          value: n(r.calls),
          unit: 'count',
          hint: r.calls ? `${n(r.refused)} lần MARIS tự dừng để giữ hạn mức · ${n(r.failed)} lỗi` : 'Chưa gọi API nền tảng nào',
          tone: r.refused || r.failed ? 'warn' : r.calls ? 'good' : null,
        });
      }
      if (keys.includes('ai_cost')) {
        const r = first(
          await tx.execute<{ cost: string | null; calls: number }>(sql`
            SELECT sum(cost_usd) AS cost, count(*)::int AS calls FROM ai.provider_calls WHERE tenant_id = ${t} AND created_at >= ${start}`),
        );
        tile({ key: 'ai_cost', label: 'Chi phí AI tháng này', href: '/ai', value: Math.round(n(r.cost) * 100) / 100, unit: 'usd', hint: `${n(r.calls)} lần gọi AI` });
      }
      if (keys.includes('vps')) {
        const rows = [
          ...(await tx.execute<{ kind: string; online: boolean }>(sql`
            SELECT kind, (status <> 'revoked' AND last_seen_at > now() - make_interval(secs => ${OFFLINE_AFTER_SEC})) AS online
            FROM infra.devices WHERE tenant_id = ${t} AND deleted_at IS NULL AND status <> 'revoked'`)),
        ];
        const group = (kinds: string[]) => rows.filter((d) => kinds.includes(d.kind));
        for (const [key, label, kinds, none] of [
          ['vps', 'VPS và máy chủ', ['server'], 'Chưa thêm máy chủ nào'],
          ['gpu', 'GPU Worker', ['gpu_worker', 'local_ai_worker', 'media_worker'], 'Chưa thêm GPU Worker nào'],
        ] as const) {
          const g = group([...kinds]);
          const on = g.filter((d) => d.online).length;
          tile({
            key,
            label,
            href: '/infra',
            value: g.length ? on : null,
            unit: 'count',
            hint: g.length ? `${on}/${g.length} đang trực tuyến` : none,
            tone: !g.length ? null : on === g.length ? 'good' : on ? 'warn' : 'bad',
          });
        }
      }
      if (keys.includes('alerts')) {
        const r = first(
          await tx.execute<{ posts: number; stores: number; sites: number; ads: number; tasks: number; runs: number; jobs: number }>(sql`
            SELECT
              ((SELECT count(*) FROM meta.posts WHERE tenant_id = ${t} AND status = 'failed' AND updated_at > now() - interval '24 hours')
               + (SELECT count(*) FROM google.youtube_uploads WHERE tenant_id = ${t} AND status = 'failed' AND updated_at > now() - interval '24 hours')
               + (SELECT count(*) FROM tiktok.posts WHERE tenant_id = ${t} AND status = 'failed' AND updated_at > now() - interval '24 hours'))::int AS posts,
              (SELECT count(*) FROM commerce.stores WHERE tenant_id = ${t} AND removed_at IS NULL AND enabled AND sync_error IS NOT NULL)::int AS stores,
              (SELECT count(*) FROM web.sites WHERE tenant_id = ${t} AND removed_at IS NULL AND enabled AND sync_error IS NOT NULL)::int AS sites,
              (SELECT count(*) FROM ads.accounts WHERE tenant_id = ${t} AND removed_at IS NULL AND enabled AND sync_error IS NOT NULL)::int AS ads,
              (SELECT count(*) FROM ai.tasks WHERE tenant_id = ${t} AND status = 'failed' AND updated_at > now() - interval '24 hours')::int AS tasks,
              (SELECT count(*) FROM work.workflow_runs WHERE tenant_id = ${t} AND status = 'failed' AND updated_at > now() - interval '24 hours')::int AS runs,
              (SELECT count(*) FROM infra.worker_jobs WHERE tenant_id = ${t} AND status = 'failed' AND updated_at > now() - interval '24 hours')::int AS jobs`),
        );
        const parts: [string, number][] = [
          ['bài đăng lỗi', n(r.posts)],
          ['nguồn dữ liệu không đọc được', n(r.stores) + n(r.sites) + n(r.ads)],
          ['việc AI lỗi', n(r.tasks)],
          ['workflow lỗi', n(r.runs)],
          ['việc của Worker lỗi', n(r.jobs)],
        ];
        const total = parts.reduce((a, [, v]) => a + v, 0);
        tile({
          key: 'alerts',
          label: 'Cảnh báo',
          href: '/system',
          value: total,
          unit: 'count',
          hint: total ? parts.filter(([, v]) => v).map(([k, v]) => `${v} ${k}`).join(' · ') : 'Không có lỗi trong 24 giờ',
          tone: total ? 'bad' : 'good',
        });
      }
      if (keys.includes('channels')) {
        const r = first(
          await tx.execute<{ pages: number; ig: number; ad: number; yt: number; tt: number; stores: number; sites: number; ads: number }>(sql`
            SELECT
              (SELECT count(*) FROM meta.assets WHERE tenant_id = ${t} AND removed_at IS NULL AND enabled AND kind = 'page')::int AS pages,
              (SELECT count(*) FROM meta.assets WHERE tenant_id = ${t} AND removed_at IS NULL AND enabled AND kind = 'instagram')::int AS ig,
              (SELECT count(*) FROM meta.assets WHERE tenant_id = ${t} AND removed_at IS NULL AND enabled AND kind = 'ad_account')::int AS ad,
              (SELECT count(*) FROM google.channels WHERE tenant_id = ${t} AND removed_at IS NULL AND enabled)::int AS yt,
              (SELECT count(*) FROM tiktok.accounts WHERE tenant_id = ${t} AND removed_at IS NULL AND enabled AND status = 'active')::int AS tt,
              (SELECT count(*) FROM commerce.stores WHERE tenant_id = ${t} AND removed_at IS NULL AND enabled)::int AS stores,
              (SELECT count(*) FROM web.sites WHERE tenant_id = ${t} AND removed_at IS NULL AND enabled)::int AS sites,
              (SELECT count(*) FROM ads.accounts WHERE tenant_id = ${t} AND removed_at IS NULL AND enabled)::int AS ads`),
        );
        const list: [string, number][] = [
          ['Trang Facebook', n(r.pages)],
          ['Instagram', n(r.ig)],
          ['YouTube', n(r.yt)],
          ['TikTok', n(r.tt)],
          ['cửa hàng', n(r.stores)],
          ['website', n(r.sites)],
          ['tài khoản quảng cáo', n(r.ad) + n(r.ads)],
        ];
        const total = list.reduce((a, [, v]) => a + v, 0);
        tile({
          key: 'channels',
          label: 'Kênh đã kết nối',
          href: '/meta',
          value: total,
          unit: 'count',
          hint: total ? list.filter(([, v]) => v).map(([k, v]) => `${v} ${k}`).join(' · ') : 'Chưa kết nối kênh nào',
        });
      }
    });

    const order = new Map(Object.keys(NEEDS).map((k, i) => [k, i]));
    tiles.sort((a, b) => order.get(a.key)! - order.get(b.key)!);
    return {
      month: from.slice(0, 7),
      timezone: tz,
      tiles,
      hidden: Object.keys(NEEDS).length - keys.length,
      checkedAt: new Date().toISOString(),
    };
  }

  private async orders(tx: Tx, t: string, start: ReturnType<typeof sql>, tz: string, today: string, tile: (t: DashboardTile) => void): Promise<void> {
    const dayStart = sql`(${today}::date)::timestamp AT TIME ZONE ${tz}`;
    const r = first(
      await tx.execute<{ month: number; today: number; cancelled: number; stores: number }>(sql`
        SELECT count(*) FILTER (WHERE o.placed_at >= ${start} AND o.state <> 'cancelled')::int AS month,
               count(*) FILTER (WHERE o.placed_at >= ${dayStart} AND o.state <> 'cancelled')::int AS today,
               count(*) FILTER (WHERE o.placed_at >= ${start} AND o.state = 'cancelled')::int AS cancelled,
               (SELECT count(*) FROM commerce.stores WHERE tenant_id = ${t} AND removed_at IS NULL)::int AS stores
        FROM commerce.orders o WHERE o.tenant_id = ${t} AND o.placed_at >= ${start}`),
    );
    tile({
      key: 'orders',
      label: 'Đơn hàng tháng này',
      href: '/shopify',
      value: r.stores ? n(r.month) : null,
      unit: 'count',
      currency: null,
      hint: r.stores ? `Hôm nay ${n(r.today)} · đã hủy ${n(r.cancelled)}` : 'Chưa kết nối Shopify hay POSCake',
      tone: null,
    });
  }
}
