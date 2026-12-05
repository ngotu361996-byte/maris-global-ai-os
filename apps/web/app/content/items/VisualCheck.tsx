'use client';

import {
  ASSEMBLED_CHECK,
  VIDEO_CHECK_LIMITS,
  VISUAL_VERDICT_LABEL,
  type ItemDetailResponse,
} from '@maris/contracts';
import { btnGhostCls } from '@/components/ui';

/**
 * An AI compares an image item with the image it was made from (Sprint 76). What it finds shows as
 * warnings in the automatic quality checks; here is the button, its conclusion and when it ran.
 * A video item (Sprint 78) is compared by a few of its frames, which this browser takes. A video
 * made from other videos (Sprint 116) is checked on its own: old text left over, covers, the new
 * lines and the logo.
 */
export const assembledVideo = (detail: ItemDetailResponse) =>
  detail.kind === 'video' &&
  !!detail.versions
    .find((v) => v.version === detail.currentVersion)
    ?.sources.some((s) => s.kind === 'video');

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
  const video = detail.kind === 'video';
  if ((detail.kind !== 'image' && !video) || !current || current.sources.length === 0) return null;
  const check = detail.visualCheck;
  const own = assembledVideo(detail);
  const title = own ? 'AI tự kiểm tra video dựng' : 'AI so với ảnh gốc';
  return (
    <section className="mb-4 rounded-md border border-line p-3 text-sm" aria-label={title}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">{title}</h3>
        {check && (
          <span
            className={
              check.verdict === 'same'
                ? 'rounded bg-green-100 px-2 py-0.5 text-xs text-green-800'
                : 'rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800'
            }
          >
            {own && check.verdict === 'same'
              ? 'Không thấy lỗi'
              : VISUAL_VERDICT_LABEL[check.verdict]}
          </span>
        )}
      </div>
      {check ? (
        <p className="mt-2">
          {check.summary || 'AI không ghi kết luận.'}{' '}
          <span className="text-xs text-muted">
            ({check.model}, {new Date(check.checkedAt).toLocaleString('vi-VN')}
            {check.findings.length > 0
              ? `; ${check.findings.length} ${own ? 'lỗi' : 'điểm khác biệt'} nằm trong Kiểm định tự động`
              : ''}
            )
          </span>
        </p>
      ) : (
        <p className="mt-2 text-muted">
          {own
            ? `Video này được dựng từ video có sẵn. AI có thể xem ${ASSEMBLED_CHECK.frames} khung hình lấy đều trong video và chỉ ra chữ cũ hay logo cũ còn sót, dải che xấu hoặc che mất sản phẩm, lời mới bị cắt hay khó đọc, và logo mới có vấn đề.`
            : video
              ? `Video này được làm từ một ảnh trong kho. AI có thể xem ảnh gốc cùng ${VIDEO_CHECK_LIMITS.frames} khung hình lấy đều trong video và chỉ ra chỗ sản phẩm, chữ, logo hoặc người bị đổi, và lỗi hình do AI vẽ.`
              : 'Ảnh này được làm từ một ảnh trong kho. AI có thể xem cả hai ảnh và chỉ ra chỗ sản phẩm, chữ, logo hoặc người bị đổi, và lỗi hình do AI vẽ.'}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button type="button" className={btnGhostCls} disabled={busy} onClick={onRun}>
          {busy
            ? 'Đang chờ…'
            : own
              ? check
                ? 'Cho AI kiểm tra lại'
                : 'Cho AI kiểm tra video'
              : check
                ? 'Cho AI so lại'
                : 'Cho AI so với ảnh gốc'}
        </button>
        <span className="text-xs text-muted">
          {own
            ? 'Gửi một bảng khung hình tới AI Provider của công ty, tốn một ít tiền mỗi lần. AI chỉ thấy vài khung hình, không thấy cả video và không nghe tiếng: người duyệt vẫn tự xem hết video.'
            : video
              ? 'Gửi ảnh gốc và một bảng khung hình tới AI Provider của công ty, tốn một ít tiền mỗi lần. AI chỉ thấy vài khung hình, không thấy cả video và không nghe tiếng: người duyệt vẫn tự xem hết video.'
              : 'Gửi hai ảnh tới AI Provider của công ty, tốn một ít tiền mỗi lần. AI có thể sót hoặc nói sai: người duyệt vẫn tự xem ảnh.'}{' '}
          Muốn AI soi kỹ hơn, vào AI Provider, mục Danh mục model, thêm một model mạnh hơn và đánh
          dấu “Đọc hình ảnh”.
        </span>
      </div>
    </section>
  );
}
