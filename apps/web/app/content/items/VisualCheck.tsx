'use client';

import { VISUAL_VERDICT_LABEL, type ItemDetailResponse } from '@maris/contracts';
import { btnGhostCls } from '@/components/ui';

/**
 * An AI compares an image item with the image it was made from (Sprint 76). What it finds shows as
 * warnings in the automatic quality checks; here is the button, its conclusion and when it ran.
 */
export function VisualCheck({
  detail,
  busy,
  onRun,
}: {
  detail: ItemDetailResponse;
  busy: boolean;
  onRun: () => void;
}) {
  const current = detail.versions.find((v) => v.version === detail.currentVersion);
  if (detail.kind !== 'image' || !current || current.sources.length === 0) return null;
  const check = detail.visualCheck;
  return (
    <section
      className="mb-4 rounded-md border border-line p-3 text-sm"
      aria-label="AI so với ảnh gốc"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">AI so với ảnh gốc</h3>
        {check && (
          <span
            className={
              check.verdict === 'same'
                ? 'rounded bg-green-100 px-2 py-0.5 text-xs text-green-800'
                : 'rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800'
            }
          >
            {VISUAL_VERDICT_LABEL[check.verdict]}
          </span>
        )}
      </div>
      {check ? (
        <p className="mt-2">
          {check.summary || 'AI không ghi kết luận.'}{' '}
          <span className="text-xs text-muted">
            ({check.model}, {new Date(check.checkedAt).toLocaleString('vi-VN')}
            {check.findings.length > 0
              ? `; ${check.findings.length} điểm khác biệt nằm trong Kiểm định tự động`
              : ''}
            )
          </span>
        </p>
      ) : (
        <p className="mt-2 text-muted">
          Ảnh này được làm từ một ảnh trong kho. AI có thể xem cả hai ảnh và chỉ ra chỗ sản phẩm,
          chữ, logo hoặc người bị đổi, và lỗi hình do AI vẽ.
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button type="button" className={btnGhostCls} disabled={busy} onClick={onRun}>
          {busy ? 'Đang chờ…' : check ? 'Cho AI so lại' : 'Cho AI so với ảnh gốc'}
        </button>
        <span className="text-xs text-muted">
          Gửi hai ảnh tới AI Provider của công ty, tốn một ít tiền mỗi lần. AI có thể sót hoặc nói
          sai: người duyệt vẫn tự xem ảnh. Muốn AI soi kỹ hơn, vào AI Provider, mục Danh mục model,
          thêm một model mạnh hơn và đánh dấu “Đọc hình ảnh”.
        </span>
      </div>
    </section>
  );
}
