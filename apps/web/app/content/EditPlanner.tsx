'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  BACKDROP_LIMITS,
  EDIT_PLAN_STATUS_LABEL,
  EDIT_RECIPE_INFO,
  EDIT_RECIPES,
  EDIT_VARIANT_LIMITS,
  IMAGE_PRESETS,
  IMAGE_PRESET_INFO,
  IMAGE_SKILL_INFO,
  LAYOUT_LIMITS,
  LAYOUT_TEMPLATE_LABEL,
  LAYOUT_TEMPLATES,
  MEDIA_LIMITS,
  SCENE_POSITION_LABEL,
  SCENE_POSITIONS,
  type AssetResponse,
  type EditPlanJob,
  type EditPlanResponse,
  type EditPlansResponse,
  type EditRecipe,
  type ImagePreset,
  type LayoutTemplate,
  type ScenePosition,
} from '@maris/contracts';
import { btnCls, inputCls } from '@/components/ui';
import { api, fileUrl } from '@/lib/api';
import { HintNote, hintRing, useToolHint, type ToolHint } from './tool-hint';

const jobText = (j: EditPlanJob | null) =>
  !j
    ? ''
    : j.status === 'queued'
      ? 'Đang chờ máy Worker có Media AI nhận việc'
      : j.status === 'running'
        ? `${j.deviceName ?? 'Worker'} đang làm (${j.progress}%)${j.progressNote ? `: ${j.progressNote}` : ''}`
        : j.status === 'failed'
          ? `Lỗi: ${j.errorMessage ?? 'không rõ'}`
          : j.status === 'cancelled'
            ? 'Đã dừng'
            : '';

/** The preview image of a plan, loaded with the session (revoked when it changes). */
function Preview({ plan }: { plan: EditPlanResponse }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!plan.preview) return;
    let u: string | null = null;
    fileUrl(`/content/edit-plans/${plan.id}/preview`)
      .then((x) => {
        u = x;
        setUrl(x);
      })
      .catch(() => setUrl(null));
    return () => {
      if (u) URL.revokeObjectURL(u);
    };
  }, [plan.id, plan.preview]);
  if (!plan.preview) return null;
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={`Bản xem trước: ${plan.title}`}
      className="max-h-64 rounded border border-line bg-[repeating-conic-gradient(#ddd_0_25%,#fff_0_50%)] bg-[length:16px_16px]"
    />
  ) : (
    <p className="text-muted">Đang tải bản xem trước…</p>
  );
}

/**
 * Image editing with AI (Media AI): pick a ready-made plan, a worker makes a small preview, then
 * someone with the right to approve content looks at it and approves (or rejects) the full edit.
 * The edited image becomes a new item in draft.
 */
export function EditPlanner({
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
  const [data, setData] = useState<EditPlansResponse | null>(null);
  const [recipe, setRecipe] = useState<EditRecipe | 'scene' | 'layout'>('marketplace_standard');
  // Placing the subject on a background picture of the library (Sprint 69).
  const [backdrops, setBackdrops] = useState<AssetResponse[] | null>(null);
  const [backdrop, setBackdrop] = useState('');
  const [sizePct, setSizePct] = useState<number>(BACKDROP_LIMITS.sizeDefaultPct);
  const [position, setPosition] = useState<ScenePosition>('bottom');
  const [shadow, setShadow] = useState(true);
  // The texts of an advert, drawn from a template (Sprint 70).
  const [template, setTemplate] = useState<LayoutTemplate>('band_bottom');
  const [headline, setHeadline] = useState('');
  const [sub, setSub] = useState('');
  const [price, setPrice] = useState('');
  const [cta, setCta] = useState('');
  const [bandColor, setBandColor] = useState('#111827');
  const [accent, setAccent] = useState('#f59e0b');
  const [logo, setLogo] = useState('');
  const [adSizes, setAdSizes] = useState<ImagePreset[]>([]);
  const [busy, setBusy] = useState(false);
  const plan = useToolHint<HTMLElement>(hint, ['img.remove_bg', 'img.marketplace', 'img.layout'], (h) =>
    setRecipe(h.tool === 'img.remove_bg' ? 'transparent_png' : h.tool === 'img.layout' ? 'layout' : 'marketplace_standard'),
  );
  const [notes, setNotes] = useState<Record<string, string>>({});

  const load = useCallback(
    () =>
      api<EditPlansResponse>(`/content/assets/${asset.id}/edit-plans`)
        .then(setData)
        .catch(() => {}),
    [asset.id],
  );
  useEffect(() => void load(), [load]);
  useEffect(() => {
    if ((recipe !== 'scene' && recipe !== 'layout') || backdrops) return;
    api<AssetResponse[]>('/content/assets?kind=image&limit=200')
      .then((a) =>
        setBackdrops(a.filter((x) => !!x.file && !x.archivedAt && x.rightsStatus !== 'restricted')),
      )
      .catch(() => setBackdrops([]));
  }, [recipe, backdrops]);
  const choices = (backdrops ?? []).filter((b) => b.id !== asset.id);
  const active = data?.plans.some(
    (p) =>
      ['queued', 'running'].includes(p.previewJob?.status ?? '') || ['queued', 'running'].includes(p.job?.status ?? ''),
  );
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => void load(), 2000);
    return () => clearInterval(t);
  }, [active, load]);

  const blocked =
    asset.rightsStatus === 'restricted'
      ? 'Ảnh này được đánh dấu “Không được dùng” nên không sửa được.'
      : (asset.file?.sizeBytes ?? 0) > MEDIA_LIMITS.imageMaxMb * 1024 * 1024
        ? `Ảnh lớn hơn ${MEDIA_LIMITS.imageMaxMb} MB.`
        : asset.archivedAt
          ? 'Ảnh đã được lưu trữ.'
          : null;

  async function act(fn: () => Promise<unknown>, msg: string) {
    setBusy(true);
    try {
      await fn();
      await load();
      onDone(msg);
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  }
  const post = (path: string, body: unknown) => api(path, { method: 'POST', body: JSON.stringify(body) });
  const online = data?.workers.filter((w) => w.online) ?? [];

  return (
    <section ref={plan.ref} className={`mb-4 rounded-md border border-line p-3 text-sm ${plan.mine ? hintRing : ''}`}>
      <h3 className="mb-2 font-semibold">Sửa ảnh bằng AI</h3>
      {plan.mine && <HintNote hint={plan.mine} filled="Đã chọn sẵn công thức." />}
      {blocked ? (
        <p className="text-muted">{blocked}</p>
      ) : (
        <div className="grid gap-2">
          {data && online.length === 0 && (
            <p className="text-amber-700">
              Chưa có máy Worker nào có Media AI đang chạy. Trên máy Worker, chạy <code>maris-worker media-ai setup</code>{' '}
              (cần Docker) rồi chạy lại Worker. Kế hoạch vẫn được lưu và chờ máy nhận.
            </p>
          )}
          <label className="grid gap-1">
            Công thức
            <select
              className={inputCls}
              value={recipe}
              onChange={(e) => setRecipe(e.target.value as EditRecipe | 'scene' | 'layout')}
            >
              {EDIT_RECIPES.map((r) => (
                <option key={r} value={r}>
                  {EDIT_RECIPE_INFO[r].label}
                </option>
              ))}
              <option value="scene">Đặt sản phẩm lên ảnh nền có sẵn</option>
              <option value="layout">Thêm chữ quảng cáo (tiêu đề, giá, lời kêu gọi)</option>
            </select>
          </label>
          {recipe === 'scene' ? (
            <>
              <p className="text-muted">
                Tách nền, rồi đặt sản phẩm lên một ảnh nền trong kho (mặt bàn, kệ, phông…), thêm bóng đổ mềm. Sản phẩm
                được giữ nguyên, AI không vẽ lại. Kết quả có cỡ của ảnh nền, JPEG.
              </p>
              <label className="grid gap-1">
                Ảnh nền (ảnh trong kho nội dung gốc)
                <select className={inputCls} value={backdrop} onChange={(e) => setBackdrop(e.target.value)}>
                  <option value="">{backdrops ? 'Chọn ảnh nền…' : 'Đang tải danh sách ảnh…'}</option>
                  {choices.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title}
                    </option>
                  ))}
                </select>
              </label>
              {backdrops && choices.length === 0 && (
                <p className="text-amber-700">Chưa có ảnh nào khác trong kho: tải ảnh nền lên kho nội dung gốc trước.</p>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2">
                  Cỡ sản phẩm: {sizePct}%
                  <input
                    type="range"
                    min={BACKDROP_LIMITS.sizeMinPct}
                    max={BACKDROP_LIMITS.sizeMaxPct}
                    step={5}
                    value={sizePct}
                    onChange={(e) => setSizePct(Number(e.target.value))}
                  />
                </label>
                <label className="flex items-center gap-2">
                  Vị trí
                  <select
                    className={`${inputCls} !w-auto`}
                    value={position}
                    onChange={(e) => setPosition(e.target.value as ScenePosition)}
                  >
                    {SCENE_POSITIONS.map((x) => (
                      <option key={x} value={x}>
                        {SCENE_POSITION_LABEL[x]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={shadow} onChange={(e) => setShadow(e.target.checked)} /> Bóng đổ
                </label>
              </div>
            </>
          ) : recipe === 'layout' ? (
            <>
              <p className="text-muted">
                Đặt tiêu đề, giá, lời kêu gọi và logo lên ảnh theo mẫu. Chữ được in đúng như bạn gõ (có dấu tiếng Việt), AI
                không vẽ chữ và không sửa ảnh. Kết quả là JPEG.
              </p>
              <label className="grid gap-1">
                Tiêu đề (bắt buộc)
                <input
                  className={inputCls}
                  maxLength={LAYOUT_LIMITS.headlineMax}
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  placeholder="Ví dụ: Nước mắm truyền thống Phú Quốc"
                />
              </label>
              <label className="grid gap-1">
                Dòng phụ
                <input
                  className={inputCls}
                  maxLength={LAYOUT_LIMITS.subMax}
                  value={sub}
                  onChange={(e) => setSub(e.target.value)}
                  placeholder="Ví dụ: Ủ chượp 12 tháng, không chất bảo quản"
                />
              </label>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="grid gap-1">
                  Giá
                  <input
                    className={inputCls}
                    maxLength={LAYOUT_LIMITS.priceMax}
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    placeholder="Ví dụ: 189.000đ"
                  />
                </label>
                <label className="grid gap-1">
                  Lời kêu gọi (nút)
                  <input
                    className={inputCls}
                    maxLength={LAYOUT_LIMITS.ctaMax}
                    value={cta}
                    onChange={(e) => setCta(e.target.value)}
                    placeholder="Ví dụ: Mua ngay"
                  />
                </label>
                <label className="grid gap-1">
                  Mẫu
                  <select
                    className={inputCls}
                    value={template}
                    onChange={(e) => setTemplate(e.target.value as LayoutTemplate)}
                  >
                    {LAYOUT_TEMPLATES.map((x) => (
                      <option key={x} value={x}>
                        {LAYOUT_TEMPLATE_LABEL[x]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1">
                  Logo (ảnh trong kho, không bắt buộc)
                  <select className={inputCls} value={logo} onChange={(e) => setLogo(e.target.value)}>
                    <option value="">{backdrops ? 'Không gắn logo' : 'Đang tải danh sách ảnh…'}</option>
                    {choices.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex flex-wrap items-end gap-3">
                  {template !== 'shade_bottom' && (
                    <label className="flex items-center gap-2">
                      Màu dải
                      <input type="color" value={bandColor} onChange={(e) => setBandColor(e.target.value)} />
                    </label>
                  )}
                  <label className="flex items-center gap-2">
                    Màu giá và nút
                    <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} />
                  </label>
                </div>
              </div>
              <fieldset className="grid gap-1">
                <legend>Cỡ ảnh (không chọn: giữ cỡ gốc; chọn từ 2 cỡ: mỗi cỡ một ảnh, tối đa {EDIT_VARIANT_LIMITS.max})</legend>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {IMAGE_PRESETS.filter((x) => x !== 'original').map((x) => (
                    <label key={x} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={adSizes.includes(x)}
                        disabled={!adSizes.includes(x) && adSizes.length >= EDIT_VARIANT_LIMITS.max}
                        onChange={(e) =>
                          setAdSizes(e.target.checked ? [...adSizes, x] : adSizes.filter((y) => y !== x))
                        }
                      />
                      {IMAGE_PRESET_INFO[x].label} ({IMAGE_PRESET_INFO[x].width}×{IMAGE_PRESET_INFO[x].height})
                    </label>
                  ))}
                </div>
              </fieldset>
            </>
          ) : (
            <p className="text-muted">{EDIT_RECIPE_INFO[recipe].description}</p>
          )}
          <div>
            <button
              type="button"
              className={btnCls}
              disabled={busy || (recipe === 'scene' && !backdrop) || (recipe === 'layout' && !headline.trim())}
              onClick={() => {
                const layout = {
                  skill: 'img.layout',
                  params: { template, headline, sub, price, cta, color: bandColor, accent, logoAssetId: logo || null },
                };
                const adTitle = `Chữ quảng cáo: ${headline.trim()}`;
                const many = recipe === 'layout' && adSizes.length >= EDIT_VARIANT_LIMITS.min;
                return act(
                  () =>
                    many
                      ? post(`/content/assets/${asset.id}/edit-plans/variants`, {
                          title: adTitle.slice(0, 90),
                          format: 'jpeg',
                          steps: [layout],
                          presets: adSizes,
                          fit: 'cover',
                        })
                      : post(
                          `/content/assets/${asset.id}/edit-plans`,
                          recipe === 'scene'
                            ? {
                                title: `Đặt lên ảnh nền: ${choices.find((b) => b.id === backdrop)?.title ?? ''}`.slice(0, 120),
                                format: 'jpeg',
                                steps: [
                                  { skill: 'img.remove_bg' },
                                  { skill: 'img.scene', params: { assetId: backdrop, sizePct, position, shadow } },
                                ],
                              }
                            : recipe === 'layout'
                              ? {
                                  title: adTitle.slice(0, 120),
                                  format: 'jpeg',
                                  steps: [
                                    ...adSizes.map((preset) => ({
                                      skill: 'img.resize_platform',
                                      params: { preset, fit: 'cover' },
                                    })),
                                    layout,
                                  ],
                                }
                              : { recipe },
                        ),
                  many
                    ? `Đã lập ${adSizes.length} kế hoạch, mỗi cỡ một ảnh. Máy Worker sẽ làm bản xem trước nhỏ cho từng cái để bạn duyệt.`
                    : 'Đã lập kế hoạch. Máy Worker sẽ làm bản xem trước nhỏ để bạn duyệt trước khi sửa ảnh thật.',
                );
              }}
            >
              Lập kế hoạch và xem trước
            </button>
          </div>
        </div>
      )}

      {data && data.plans.length > 0 && (
        <ul className="mt-3 grid gap-3">
          {data.plans.map((p) => (
            <li key={p.id} className="rounded border border-line p-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <strong>{p.title}</strong>
                <span className="text-muted">{EDIT_PLAN_STATUS_LABEL[p.status]}</span>
              </div>
              <p className="text-muted">
                {p.steps.map((s) => IMAGE_SKILL_INFO[s.skill].label).join(' → ')} · {p.format.toUpperCase()} · lập bởi{' '}
                {p.createdByName}
              </p>
              {p.status === 'previewing' && <p>{jobText(p.previewJob)}</p>}
              {p.status === 'approved' && <p>{jobText(p.job)}</p>}
              <Preview plan={p} />
              {p.preview && (
                <p className="text-muted">Bản xem trước nhỏ ({p.preview.width}×{p.preview.height}), chưa phóng to.</p>
              )}
              {p.decidedByName && (
                <p className="text-muted">
                  {p.status === 'rejected' ? 'Từ chối' : 'Duyệt'} bởi {p.decidedByName}
                  {p.decisionNote ? `: ${p.decisionNote}` : ''}
                </p>
              )}
              {p.item && (
                <p>
                  Ảnh đã sửa là thành phẩm “{p.item.title}” (bản nháp) trong Kho thành phẩm, chờ duyệt như mọi nội dung.
                </p>
              )}
              {(p.status === 'previewing' || p.status === 'ready') && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input
                    className={`${inputCls} min-w-48 flex-1`}
                    placeholder="Ghi chú (bắt buộc khi từ chối)"
                    value={notes[p.id] ?? ''}
                    onChange={(e) => setNotes({ ...notes, [p.id]: e.target.value })}
                  />
                  {p.status === 'ready' && (
                    <button
                      type="button"
                      className={btnCls}
                      disabled={busy}
                      onClick={() =>
                        act(
                          () => post(`/content/edit-plans/${p.id}/approve`, { note: notes[p.id] ?? '' }),
                          'Đã duyệt. Máy Worker sẽ sửa ảnh gốc theo kế hoạch.',
                        )
                      }
                    >
                      Duyệt và sửa ảnh thật
                    </button>
                  )}
                  <button
                    type="button"
                    className={btnCls}
                    disabled={busy}
                    onClick={() =>
                      act(() => post(`/content/edit-plans/${p.id}/reject`, { note: notes[p.id] ?? '' }), 'Đã từ chối kế hoạch.')
                    }
                  >
                    Từ chối
                  </button>
                  {p.status === 'previewing' && ['failed', 'cancelled'].includes(p.previewJob?.status ?? '') && (
                    <button
                      type="button"
                      className={btnCls}
                      disabled={busy}
                      onClick={() => act(() => post(`/content/edit-plans/${p.id}/preview`, {}), 'Đã giao lại việc xem trước.')}
                    >
                      Làm lại bản xem trước
                    </button>
                  )}
                </div>
              )}
              {p.status === 'approved' && !p.item && ['failed', 'cancelled'].includes(p.job?.status ?? '') && (
                <button
                  type="button"
                  className={`${btnCls} mt-2`}
                  disabled={busy}
                  onClick={() => act(() => post(`/content/edit-plans/${p.id}/approve`, {}), 'Đã giao lại việc sửa ảnh.')}
                >
                  Chạy lại
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
