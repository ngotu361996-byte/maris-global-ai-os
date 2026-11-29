'use client';

import { UPDATE_COMPONENT_LABEL, type UpdateComponent, type UpdateManifest, type UpdateOffer } from '@maris/contracts';

const MB = 1024 * 1024;
export const size = (n: number) => (n >= MB ? `${(n / MB).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
export const label = (component: string, name: string) =>
  component === 'plugin' || component === 'skill' ? `${UPDATE_COMPONENT_LABEL[component as UpdateComponent]} ${name}` : (UPDATE_COMPONENT_LABEL[component as UpdateComponent] ?? component);

export function Badge({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  const c = ok ? 'var(--series-3)' : 'var(--danger)';
  return (
    <span className="rounded px-1.5 py-0.5 text-xs font-medium" style={{ color: c, border: `1px solid ${c}` }}>
      {children}
    </span>
  );
}

/** What every release carries (spec Part 37), shown before anything is downloaded. */
export function ManifestDetails({ m, sbom }: { m: UpdateManifest; sbom?: UpdateOffer['sbom'] }) {
  return (
    <details className="rounded border border-line">
      <summary className="cursor-pointer px-2 py-1 text-xs">Nhật ký thay đổi, tương thích, migration, hoàn tác, kiểm thử, SBOM</summary>
      <dl className="grid gap-2 border-t border-line p-2 text-xs [overflow-wrap:anywhere]">
        <div>
          <dt className="text-muted">Nhật ký thay đổi</dt>
          <dd className="whitespace-pre-wrap">{m.changelog || '—'}</dd>
        </div>
        <div>
          <dt className="text-muted">Tương thích</dt>
          <dd>
            Máy chủ từ {m.compatibility.minServerVersion ?? 'mọi bản'} · nâng từ {m.compatibility.fromVersion ?? 'mọi bản'}
            {m.compatibility.notes && ` · ${m.compatibility.notes}`}
          </dd>
        </div>
        <div>
          <dt className="text-muted">Phương án migration</dt>
          <dd className="whitespace-pre-wrap">{m.migrationPlan || '—'}</dd>
        </div>
        <div>
          <dt className="text-muted">Phương án hoàn tác</dt>
          <dd className="whitespace-pre-wrap">{m.rollbackPlan || '—'}</dd>
        </div>
        <div>
          <dt className="text-muted">Báo cáo kiểm thử</dt>
          <dd className="whitespace-pre-wrap">{m.testReport || '—'}</dd>
        </div>
        <div>
          <dt className="text-muted">Danh mục thành phần (SBOM)</dt>
          <dd>
            {m.sbomCount} thành phần
            {sbom && sbom.length > 0 && (
              <ul className="mt-1 max-h-40 overflow-auto font-mono">
                {sbom.map((c) => (
                  <li key={`${c.name}@${c.version}`}>
                    {c.name}@{c.version}
                    {c.license ? ` (${c.license})` : ''}
                  </li>
                ))}
              </ul>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-muted">Tệp</dt>
          <dd>
            {m.fileName}, {size(m.size)}, SHA-256 <code>{m.sha256}</code>
          </dd>
        </div>
      </dl>
    </details>
  );
}

