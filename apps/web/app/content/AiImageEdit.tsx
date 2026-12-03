'use client';

import { useState } from 'react';
import {
  IMAGE_BACKGROUND_LIMITS,
  IMAGE_EDIT_LIMITS,
  IMAGE_EDIT_MODEL_LABEL,
  IMAGE_EDIT_MODELS,
  IMAGE_EDIT_QUALITIES,
  IMAGE_EDIT_QUALITY_LABEL,
  IMAGE_EDIT_SIZE_LABEL,
  IMAGE_EDIT_SIZES,
  IMAGE_LIGHT_FROM,
  IMAGE_LIGHT_FROM_LABEL,
  IMAGE_LIGHT_LABEL,
  IMAGE_LIGHTS,
  SUBTITLE_LANGUAGE_LABEL,
  SUBTITLE_LANGUAGES,
  type AssetResponse,
  type ImageEditModel,
  type ImageEditQuality,
  type ImageEditResponse,
  type ImageEditSize,
  type ImageLight,
  type ImageLightFrom,
  type ImageRegion,
  type SubtitleLanguage,
} from '@maris/contracts';
import { btnCls, inputCls } from '@/components/ui';
import { api } from '@/lib/api';
import { RegionPicker } from './RegionPicker';
import { HintNote, hintRing, useToolHint, type ToolHint } from './tool-hint';

type Mode = 'edit' | 'translate' | 'erase' | 'relight' | 'background';
const PATH: Record<Mode, string> = {
  edit: 'ai-edit',
  translate: 'ai-translate',
  erase: 'ai-erase',
  relight: 'ai-relight',
  background: 'ai-background',
};

/**
 * A cloud AI redraws the image from a description (Sprint 72). Each run is paid to the AI provider,
 * so the form says so and shows what the last run cost. The result is a new item in draft.
 */
export function AiImageEdit({
  asset,
  onDone,
  onError,
  hint,
}: {
  asset: AssetResponse;
  onDone: (msg: string) => void;
  onError: (e: unknown) => void;
  /** A step of the AI plan to do here (Sprint 83). */
  hint?: ToolHint | null;
}) {
  // Editing by a description, or translating the text in the image (Sprint 73).
  const [mode, setMode] = useState<Mode>('edit');
  // The kind of light and where it comes from (Sprint 75).
  const [light, setLight] = useState<ImageLight>('match_scene');
  const [lightFrom, setLightFrom] = useState<ImageLightFrom>('auto');
  // Rectangles marked on the image, and what is in them (Sprint 74).
  const [regions, setRegions] = useState<ImageRegion[]>([]);
  const [what, setWhat] = useState('');
  // The rectangle around the product, and the scene to draw around it (Sprint 79).
  const [kept, setKept] = useState<ImageRegion[]>([]);
  const [scene, setScene] = useState('');
  const keptShare = kept[0] ? kept[0].w * kept[0].h : 0;
  const keptBad =
    kept.length > 0 &&
    (keptShare < IMAGE_BACKGROUND_LIMITS.minKeep || keptShare > IMAGE_BACKGROUND_LIMITS.maxKeep);
  const [language, setLanguage] = useState<SubtitleLanguage>('en');
  const [keep, setKeep] = useState('');
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState<ImageEditModel>('gpt-image-2.6-flare');
  const [quality, setQuality] = useState<ImageEditQuality>('medium');
  const [size, setSize] = useState<ImageEditSize>('auto');
  const [busy, setBusy] = useState(false);
  const plan = useToolHint<HTMLElement>(
    hint,
    ['img.replace_bg', 'img.relight', 'img.erase_object', 'img.translate_text'],
    (h) => {
      if (h.tool === 'img.replace_bg') {
        setMode('background');
        setScene(h.note);
      } else if (h.tool === 'img.erase_object') {
        setMode('erase');
        setWhat(h.note);
      } else setMode(h.tool === 'img.relight' ? 'relight' : 'translate');
    },
  );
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
      const r = await api<ImageEditResponse>(`/content/assets/${asset.id}/${PATH[mode]}`, {
        method: 'POST',
        body: JSON.stringify(
          mode === 'translate'
            ? { language, keep, model, quality, size }
            : mode === 'erase'
              ? { regions, what, model, quality }
              : mode === 'relight'
                ? { light, from: lightFrom, model, quality, size }
                : mode === 'background'
                  ? { keep: kept[0], scene, model, quality }
                  : { prompt, model, quality, size },
        ),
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
    <section
      ref={plan.ref}
      className={`mb-4 rounded-md border border-line p-3 text-sm ${plan.mine ? hintRing : ''}`}
    >
      {plan.mine && (
        <HintNote
          hint={plan.mine}
          filled="Đã chọn sẵn việc cần làm và điền lời dặn nếu có ô cho nó."
        />
      )}
      <h3 className="mb-2 font-semibold">
        AI sửa ảnh, vẽ nền mới, dịch chữ, xóa vật thừa, chỉnh ánh sáng (trả tiền theo lần)
      </h3>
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
                const m = e.target.value as Mode;
                setMode(m);
                // Translating keeps small text sharp only with the careful model.
                if (m !== 'edit') setModel('gpt-image-2.6-sunburst');
              }}
            >
              <option value="edit">Sửa theo lời mô tả</option>
              <option value="background">Vẽ nền mới quanh sản phẩm</option>
              <option value="translate">Dịch chữ trong ảnh sang ngôn ngữ khác</option>
              <option value="erase">Xóa vật thừa trong vùng khoanh</option>
              <option value="relight">Chỉnh ánh sáng cho sản phẩm</option>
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
          ) : mode === 'background' ? (
            <>
              <RegionPicker
                asset={asset}
                regions={kept}
                onChange={setKept}
                max={1}
                keep
                hint="Kéo chuột trên ảnh để khoanh một khung ôm sát sản phẩm. Bên trong khung được giữ nguyên, AI vẽ nền mới ở phần còn lại của ảnh."
              />
              {keptBad && (
                <p className="text-red-600">
                  Khung giữ lại quá nhỏ hoặc phủ gần hết ảnh: hãy khoanh lại cho ôm sát sản phẩm.
                </p>
              )}
              <label className="grid gap-1">
                Cảnh nền cần vẽ
                <textarea
                  className={inputCls}
                  rows={2}
                  maxLength={IMAGE_BACKGROUND_LIMITS.sceneMax}
                  value={scene}
                  onChange={(e) => setScene(e.target.value)}
                  placeholder="Ví dụ: mặt hồ lúc bình minh, nước phẳng, có sương nhẹ"
                />
              </label>
              <p className="text-muted">
                Phần nền cũ còn sót trong khung vẫn được giữ, nên khoanh càng sát càng đẹp. AI có
                thể vẫn đổi nhẹ mép sản phẩm: hãy bấm “Cho AI so với ảnh gốc” ở thành phẩm.
              </p>
            </>
          ) : mode === 'relight' ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="grid gap-1">
                Kiểu ánh sáng
                <select
                  className={inputCls}
                  value={light}
                  onChange={(e) => setLight(e.target.value as ImageLight)}
                >
                  {IMAGE_LIGHTS.map((x) => (
                    <option key={x} value={x}>
                      {IMAGE_LIGHT_LABEL[x]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1">
                Hướng sáng chính
                <select
                  className={inputCls}
                  value={lightFrom}
                  onChange={(e) => setLightFrom(e.target.value as ImageLightFrom)}
                >
                  {IMAGE_LIGHT_FROM.map((x) => (
                    <option key={x} value={x}>
                      {IMAGE_LIGHT_FROM_LABEL[x]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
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
                disabled={mode === 'erase' || mode === 'background'}
                value={mode === 'erase' || mode === 'background' ? 'auto' : size}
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
                (mode === 'erase' && regions.length === 0) ||
                (mode === 'background' &&
                  (kept.length === 0 ||
                    keptBad ||
                    scene.trim().length < IMAGE_BACKGROUND_LIMITS.sceneMin))
              }
              onClick={run}
            >
              {busy
                ? 'AI đang vẽ, có thể mất một đến hai phút…'
                : mode === 'erase'
                  ? 'Cho AI xóa vật thừa (tốn tiền)'
                  : mode === 'translate'
                    ? 'Cho AI dịch chữ (tốn tiền)'
                    : mode === 'relight'
                      ? 'Cho AI chỉnh ánh sáng (tốn tiền)'
                      : mode === 'background'
                        ? 'Cho AI vẽ nền mới (tốn tiền)'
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
