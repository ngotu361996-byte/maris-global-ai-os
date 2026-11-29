'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { DevErrorEntry } from '@maris/contracts';
import { ErrorList, TestBadge } from '@/components/DevTests';
import { when } from '@/components/finance';
import { Shell } from '@/components/Shell';
import { Notice, Panel } from '@/components/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';

/**
 * Error Center (spec Part 28): for every open workspace whose last test run did not pass, the
 * errors read from that run, with the file and line, and a way to the workspace to fix them.
 */
export default function ErrorCenterPage() {
  const me = useMe();
  const [list, setList] = useState<DevErrorEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!me) return;
    api<DevErrorEntry[]>('/dev/errors')
      .then(setList)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi'));
  }, [me]);
  if (!me) return null;
  return (
    <Shell me={me}>
      <p className="mb-1 text-sm">
        <Link href="/dev" className="text-muted underline">
          AI Development Studio
        </Link>
      </p>
      <h1 className="mb-1 text-xl font-semibold">Error Center</h1>
      <p className="mb-4 text-sm text-muted">
        Lỗi của lần kiểm thử gần nhất ở mỗi nhánh làm việc đang mở, khi lần đó chưa đạt. Mở nhánh để xem toàn bộ phần in ra hoặc giao AI sửa.
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      {!list ? (
        <p className="text-sm text-muted">Đang tải…</p>
      ) : !list.length ? (
        <Panel title="Không có lỗi">
          <p className="text-sm text-muted">Mọi nhánh đang mở đều đạt ở lần kiểm thử gần nhất, hoặc chưa chạy kiểm thử.</p>
        </Panel>
      ) : (
        list.map((e) => (
          <Panel key={e.run.id} title={`${e.repoName} · ${e.workspaceTitle}`}>
            <div className="grid gap-2 text-sm [&>*]:min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <TestBadge status={e.run.status} />
                <code className="text-xs">{e.branch}</code>
                <span className="text-xs text-muted">
                  {when(e.run.finishedAt ?? e.run.createdAt)} · {e.run.errorCount} lỗi
                </span>
                <Link href={`/dev/workspace?id=${e.run.workspaceId}&tab=test`} className="text-accent underline">
                  Mở nhánh
                </Link>
              </div>
              {e.run.note && <p className="text-xs text-muted">{e.run.note}</p>}
              <ErrorList errors={e.run.errors} max={10} />
            </div>
          </Panel>
        ))
      )}
    </Shell>
  );
}
