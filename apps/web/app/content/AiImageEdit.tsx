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
  SUBTITLE_LANGUAGE_LABEL,
  SUBTITLE_LANGUAGES,
  type AssetResponse,
  type ImageEditModel,
  type ImageEditQuality,
  type ImageEditResponse,
  type ImageEditSize,
  type ImageRegion,
  type SubtitleLanguage,
} from '@maris/contracts';
import { btnCls, inputCls } from '@/components/ui';
import { api } from '@/lib/api';
import { RegionPicker } from './RegionPicker';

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
  // Editing by a description, or translating the text in the image (Sprint 73).
  const [mode, setMode] = useState<'edit' | 'translate' | 'erase'>('edit');
  // Rectangles marked on the image, and what is in them (Sprint 74).
  const [regions, setRegions] = useState<ImageRegion[]>([]);
  const [what, setWhat] = useState('');
  const [language, setLanguage] = useState<SubtitleLanguage>('en');
  const [keep, setKeep] = useState('');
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
      const r = await api<ImageEditResponse>(
        `/content/assets/${asset.id}/${mode === 'translate' ? 'ai-translate' : mode === 'erase' ? 'ai-erase' : 'ai-edit'}`,
        {
          method: 'POST',
          body: JSON.stringify(
            mode === 'translate'
              ? { language, keep, model, quality, size }
              : mode === 'erase'
                ? { regions, what, model, quality }
                : { prompt, model, quality, size },
          ),
        },
      );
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
      <h3 className="mb-2 font-semibold">AI sửa ảnh, dịch chữ, xóa vật thừa (trả tiền theo lần)</h3>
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
            Việc cần làm
            <select
              className={inputCls}
              value={mode}
              onChange={(e) => {
                const m = e.target.value as 'edit' | 'translate' | 'erase';
                setMode(m);
                // Translating keeps small text sharp only with the careful model.
                if (m !== 'edit') setModel('gpt-image-2.6-sunburst');
              }}
            >
              <option value="edit">Sửa theo lời mô tả</option>
              <option value="translate">Dịch chữ trong ảnh sang ngôn ngữ khác</option>
              <option value="erase">Xóa vật thừa trong vùng khoanh</option>
            </select>
          </label>
          {mode === 'erase' ? (
            <>
              <RegionPicker asset={asset} regions={regions} onChange={setRegions} />
              <label className="grid gap-1">
                Vật cần xóa (không bắt buộc, giúp AI hiểu đúng)
                <input
                  className={inputCls}
                  maxLength={200}
                  value={what}
                  onChange={(e) => setWhat(e.target.value)}
                  placeholder="Ví dụ: dây điện, nhãn giá cũ"
                />
              </label>
            </>
          ) : mode === 'translate' ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="grid gap-1">
                Dịch sang
                <select
                  className={inputCls}
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as SubtitleLanguage)}
                >
                  {SUBTITLE_LANGUAGES.map((x) => (
                    <option key={x} value={x}>
                      {SUBTITLE_LANGUAGE_LABEL[x]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1">
                Giữ nguyên các chữ (tên thương hiệu, mã hàng)
                <input
                  className={inputCls}
                  maxLength={300}
                  value={keep}
                  onChange={(e) => setKeep(e.target.value)}
                  placeholder="Ví dụ: MARIS, X5 Pro"
                />
              </label>
            </div>
          ) : (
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
          )}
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
                disabled={mode === 'erase'}
                value={mode === 'erase' ? 'auto' : size}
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
              disabled={
                busy ||
                (mode === 'edit' && prompt.trim().length < 3) ||
                (mode === 'erase' && regions.length === 0)
              }
              onClick={run}
            >
              {busy
                ? 'AI đang vẽ, có thể mất một đến hai phút…'
                : mode === 'erase'
                  ? 'Cho AI xóa vật thừa (tốn tiền)'
                  : mode === 'translate'
                    ? 'Cho AI dịch chữ (tốn tiền)'
                    : 'Cho AI vẽ lại (tốn tiền)'}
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
