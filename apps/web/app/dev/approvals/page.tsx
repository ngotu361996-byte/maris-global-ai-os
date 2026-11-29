'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { DevRelease, DevUpgrade } from '@maris/contracts';
import { LevelBadge, UpgradeStatusBadge, UpgradeView } from '@/components/DevUpgrades';
import { when } from '@/components/finance';
import { Shell } from '@/components/Shell';
import { btnCls, btnGhostCls, Notice, Panel } from '@/components/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';

/**
 * Approval Center (spec Part 28, 30): the upgrades waiting for a decision, with their level, the
 * files they change, their checks, and approve, reject and release.
 */
export default function ApprovalCenterPage() {
  const me = useMe();
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const [list, setList] = useState<DevUpgrade[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [released, setReleased] = useState<DevRelease | null>(null);
  const load = useCallback(
    () =>
      api<DevUpgrade[]>(`/dev/upgrades${filter === 'open' ? '?status=open' : ''}`)
        .then((x) => {
          setList(x);
          setOpenId((o) => o ?? x[0]?.id ?? null);
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi')),
    [filter],
  );
  useEffect(() => {
    if (me) void load();
  }, [me, load]);
  if (!me) return null;
  const open = list?.find((u) => u.id === openId) ?? null;
  return (
    <Shell me={me}>
      <p className="mb-1 text-sm">
        <Link href="/dev" className="text-muted underline">
          AI Development Studio
        </Link>
      </p>
      <h1 className="mb-1 text-xl font-semibold">Approval Center</h1>
      <p className="mb-4 text-sm text-muted">
        Bản nâng cấp trình từ các nhánh làm việc. Cấp 1–2 phát hành được ngay khi kiểm tra không có lỗi (bấm phát hành là duyệt). Cấp 3 (lõi, database, backend, bảo mật, phân quyền)
        phải được duyệt trước và có kiểm thử đạt trên đúng bản đó. Bản có bí mật trong thay đổi không bao giờ phát hành được.{' '}
        <Link href="/dev/releases" className="text-accent underline">
          Release Manager
        </Link>
      </p>
      <div className="mb-3 flex gap-1 text-sm" role="tablist">
        {(
          [
            ['open', 'Đang chờ'],
            ['all', 'Tất cả'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={filter === k}
            className={filter === k ? btnCls : `${btnGhostCls} px-3 py-2 text-sm`}
            onClick={() => {
              setFilter(k);
              setOpenId(null);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {released && (
        <Notice kind="ok">
          Đã phát hành {released.version} ({released.upgradeTitle}) vào nhánh {released.branch}
          {released.pushed ? ' và đẩy lên kho từ xa' : ''}.{' '}
          <Link href="/dev/releases" className="underline">
            Xem ở Release Manager
          </Link>
        </Notice>
      )}
      {!list ? (
        <p className="text-sm text-muted">Đang tải…</p>
      ) : !list.length ? (
        <Panel title="Không có bản nào">
          <p className="text-sm text-muted">
            {filter === 'open' ? 'Không có bản nâng cấp nào chờ duyệt.' : 'Chưa có bản nâng cấp nào.'} Trình duyệt ở tab Trình duyệt của một nhánh làm việc.
          </p>
        </Panel>
      ) : (
        <div className="grid gap-3 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] [&>*]:min-w-0">
          <ul className="grid content-start gap-1 rounded-lg border border-line bg-panel p-2">
            {list.map((u) => (
              <li key={u.id}>
                <button className={`grid w-full gap-1 rounded px-2 py-1.5 text-left text-sm hover:bg-bg ${openId === u.id ? 'bg-bg' : ''}`} onClick={() => setOpenId(u.id)}>
                  <span className="font-medium">{u.title}</span>
                  <span className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    <UpgradeStatusBadge status={u.status} />
                    <LevelBadge level={u.level} />
                    {u.repoName} · {when(u.createdAt)}
                    {u.checks.some((c) => c.status === 'fail') ? ' · có lỗi' : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="rounded-lg border border-line bg-panel p-3">
            {open ? (
              <>
                <h2 className="mb-2 text-lg font-semibold">{open.title}</h2>
                <UpgradeView
                  key={open.id}
                  u={open}
                  onChanged={(u, rel) => {
                    if (u) setList((l) => l?.map((x) => (x.id === u.id ? u : x)) ?? null);
                    else {
                      if (rel) {
                        setReleased(rel);
                        setOpenId(null);
                      }
                      void load();
                    }
                  }}
                />
              </>
            ) : (
              <p className="text-sm text-muted">Chọn một bản để xem.</p>
            )}
          </div>
        </div>
      )}
    </Shell>
  );
}
