'use client';

import { useState } from 'react';
import {
  IMAGE_EDIT_LIMITS,
  IMAGE_EDIT_MODEL_LABEL,
  IMAGE_EDIT_MODELS,
  IMAGE_EDIT_QUALITIES,
  IMAGE_EDIT_QUALITY_LABEL,
  IMAGE_EDIT_SIZE_LABEL,
  IMAGE_EDIT_SIZES,
  type AssetResponse,
  type ImageEditModel,
  type ImageEditQuality,
  type ImageEditResponse,
  type ImageEditSize,
} from '@maris/contracts';
import { btnCls, inputCls } from '@/components/ui';
import { api } from '@/lib/api';

/**
 * A cloud AI redraws the image from a description (Sprint 72). Each run is paid to the AI provider,
 * so the form says so and shows what the last run cost. The result is a new item in draft.
 */
export function AiImageEdit({
  asset,
  onDone,
  onError,
}: {
  asset: AssetResponse;
  onDone: (msg: string) => void;
  onError: (e: unknown) => void;
}) {
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState<ImageEditModel>('gpt-image-2.6-flare');
  const [quality, setQuality] = useState<ImageEditQuality>('medium');
  const [size, setSize] = useState<ImageEditSize>('auto');
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<ImageEditResponse | null>(null);

  const blocked =
    asset.rightsStatus === 'restricted'
      ? 'Ảnh này được đánh dấu “Không được dùng” nên không sửa được.'
      : (asset.file?.sizeBytes ?? 0) > IMAGE_EDIT_LIMITS.maxInputMb * 1024 * 1024
        ? `Ảnh lớn hơn ${IMAGE_EDIT_LIMITS.maxInputMb} MB: hãy thu nhỏ trước.`
        : asset.archivedAt
          ? 'Ảnh đã được lưu trữ.'
          : null;

  async function run() {
    setBusy(true);
    try {
      const r = await api<ImageEditResponse>(`/content/assets/${asset.id}/ai-edit`, {
        method: 'POST',
        body: JSON.stringify({ prompt, model, quality, size }),
      });
      setLast(r);
      onDone(`AI đã vẽ xong. Ảnh mới là thành phẩm “${r.title}” (bản nháp) trong Kho thành phẩm.`);
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mb-4 rounded-md border border-line p-3 text-sm">
      <h3 className="mb-2 font-semibold">AI sửa ảnh theo lời mô tả (trả tiền theo lần)</h3>
      {blocked ? (
        <p className="text-muted">{blocked}</p>
      ) : (
        <div className="grid gap-2">
          <p className="text-muted">
            Ảnh và lời mô tả được gửi tới OpenAI (AI Provider của công ty), AI vẽ lại thành một ảnh
            mới. Mỗi lần bấm đều tốn tiền, kể cả khi kết quả chưa ưng. AI có thể vẽ sai chi tiết sản
            phẩm, chữ và logo: hãy xem kỹ trước khi duyệt. Ảnh gốc không bị thay đổi.
          </p>
          <label className="grid gap-1">
            Cần sửa gì
            <textarea
              className={inputCls}
              rows={3}
              maxLength={IMAGE_EDIT_LIMITS.promptMax}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ví dụ: Đổi nền thành mặt bàn gỗ sáng, giữ nguyên sản phẩm"
            />
          </label>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="grid gap-1">
              Kiểu AI
              <select
                className={inputCls}
                value={model}
                onChange={(e) => setModel(e.target.value as ImageEditModel)}
              >
                {IMAGE_EDIT_MODELS.map((x) => (
                  <option key={x} value={x}>
                    {IMAGE_EDIT_MODEL_LABEL[x]}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              Chất lượng
              <select
                className={inputCls}
                value={quality}
                onChange={(e) => setQuality(e.target.value as ImageEditQuality)}
              >
                {IMAGE_EDIT_QUALITIES.map((x) => (
                  <option key={x} value={x}>
                    {IMAGE_EDIT_QUALITY_LABEL[x]}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              Cỡ ảnh mới
              <select
                className={inputCls}
                value={size}
                onChange={(e) => setSize(e.target.value as ImageEditSize)}
              >
                {IMAGE_EDIT_SIZES.map((x) => (
                  <option key={x} value={x}>
                    {IMAGE_EDIT_SIZE_LABEL[x]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className={btnCls}
              disabled={busy || prompt.trim().length < 3}
              onClick={run}
            >
              {busy ? 'AI đang vẽ, có thể mất một đến hai phút…' : 'Cho AI vẽ lại (tốn tiền)'}
            </button>
            {last && (
              <span className="text-muted">
                Lần vừa rồi: “{last.title}”
                {last.width && last.height ? `, ${last.width}×${last.height}` : ''}
                {last.costUsd === null
                  ? ', không rõ chi phí'
                  : `, khoảng ${last.costUsd.toFixed(3)} USD`}
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
