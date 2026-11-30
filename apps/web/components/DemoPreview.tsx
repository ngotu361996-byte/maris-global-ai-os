'use client';

import { useEffect, useState } from 'react';
import type { DevDemoPage } from '@maris/contracts';
import { fileUrl } from '@/lib/api';

/** One screenshot, loaded with the session (the API needs the tenant header, which an <img> cannot send). */
function Shot({ runId, p }: { runId: string; p: DevDemoPage }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!p.hasImage) return;
    let u: string | null = null;
    let live = true;
    fileUrl(`/dev/test-runs/${runId}/previews/${p.index}`)
      .then((x) => {
        u = x;
        if (live) setUrl(x);
        else URL.revokeObjectURL(x);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [runId, p.index, p.hasImage]);
  const tone = p.ok ? 'var(--series-3)' : 'var(--danger)';
  return (
    <figure className="grid min-w-0 gap-1 overflow-hidden rounded border border-line bg-bg">
      <figcaption className="flex flex-wrap items-center gap-2 px-2 pt-1.5 text-xs">
        <code className="min-w-0 break-all font-medium">{p.page}</code>
        <span style={{ color: tone }}>
          {p.status !== null ? `HTTP ${p.status}` : 'không trả lời'}
          {p.error ? ` · ${p.error}` : ''}
        </span>
      </figcaption>
      {url ? (
        <a href={url} target="_blank" rel="noreferrer" title="Mở ảnh cỡ thật">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={`Ảnh chụp trang ${p.page} của bản DEMO`} className="block aspect-[16/10] w-full object-cover object-top" />
        </a>
      ) : (
        <p className="grid aspect-[16/10] place-items-center px-2 text-center text-xs text-muted">
          {!p.hasImage ? 'Không có ảnh chụp' : failed ? 'Không tải được ảnh' : 'Đang tải ảnh…'}
        </p>
      )}
    </figure>
  );
}

/** The DEMO build of a test run (spec Part 30, steps 14 and 15): each page, its status and a screenshot. */
export function DemoPreview({ runId, pages }: { runId: string; pages: DevDemoPage[] }) {
  const bad = pages.filter((p) => !p.ok).length;
  return (
    <section className="grid gap-2">
      <h3 className="text-sm font-semibold">
        Bản DEMO{' '}
        <span className="text-xs font-normal text-muted">
          {pages.length} trang{bad ? `, ${bad} trang lỗi` : ', đều chạy được'}
        </span>
      </h3>
      <div className="grid gap-2 sm:grid-cols-2 [&>*]:min-w-0">
        {pages.map((p) => (
          <Shot key={p.index} runId={runId} p={p} />
        ))}
      </div>
    </section>
  );
}
