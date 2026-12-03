'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  KLING_SECRET_NAME,
  VIDEO_GEN_END_FRAME_MODELS,
  VIDEO_GEN_LIMITS,
  VIDEO_GEN_MODEL_LABEL,
  VIDEO_GEN_MODELS,
  VIDEO_GEN_RESOLUTIONS,
  VIDEO_GEN_STATUS_LABEL,
  VIDEO_GEN_USD_PER_SEC,
  videoGenCostUsd,
  type AssetResponse,
  type VideoGenModel,
  type VideoGenResolution,
  type VideoGenResponse,
  type VideoGensResponse,
} from '@maris/contracts';
import { btnCls, inputCls, Notice } from '@/components/ui';
import { api } from '@/lib/api';
import { HintNote, hintRing, useToolHint, type ToolHint } from './tool-hint';

const running = (r: VideoGenResponse) => r.status === 'submitted' || r.status === 'processing';
const usd = (n: number | null) => (n === null ? 'không rõ chi phí' : `khoảng ${n.toFixed(2)} USD`);

/**
 * A cloud AI (Kling) makes a short video from this image (Sprint 77). Each run is paid to Kling by
 * the second, so the form shows the estimate before the button. Kling needs a few minutes; the page
 * asks again by itself, and the video arrives as a draft item. With Kling 4.0 a second image of the
 * library can be given for the video to end on (Sprint 81).
 */
export function AiVideo({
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
  const [data, setData] = useState<VideoGensResponse | null>(null);
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState<VideoGenModel>('kling-4.0-flash');
  const [resolution, setResolution] = useState<VideoGenResolution>('720p');
  const [durationSec, setDurationSec] = useState<number>(VIDEO_GEN_LIMITS.defaultSec);
  const [endAssetId, setEndAssetId] = useState('');
  const [images, setImages] = useState<AssetResponse[]>([]);
  const [busy, setBusy] = useState(false);
  const plan = useToolHint<HTMLElement>(hint, ['vid.image_to_video'], (h) => {
    setPrompt(h.note);
    if (h.seconds) setDurationSec(h.seconds);
  });
  // Said here too: the page's own notices are at its top, out of sight from this form.
  const [note, setNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const say = (text: string) => {
    setNote({ kind: 'ok', text });
    onDone(text);
  };
  const failed = (e: unknown) => {
    setNote({ kind: 'error', text: e instanceof Error ? e.message : 'Lỗi không xác định' });
    onError(e);
  };

  const load = useCallback(() => {
    api<VideoGensResponse>(`/content/assets/${asset.id}/ai-video`).then(setData).catch(onError);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onError is a new function each render
  }, [asset.id]);
  useEffect(() => void load(), [load]);
  useEffect(() => {
    // The images the video could end on: any other image Kling takes.
    api<AssetResponse[]>('/content/assets?kind=image&limit=200')
      .then((all) =>
        setImages(
          all.filter(
            (a) =>
              a.id !== asset.id &&
              !a.archivedAt &&
              a.rightsStatus !== 'restricted' &&
              (a.file?.mime === 'image/png' || a.file?.mime === 'image/jpeg') &&
              (a.file?.sizeBytes ?? 0) <= VIDEO_GEN_LIMITS.maxInputMb * 1024 * 1024,
          ),
        ),
      )
      .catch(() => setImages([]));
  }, [asset.id]);
  const endOk = VIDEO_GEN_END_FRAME_MODELS.includes(model);

  const put = (r: VideoGenResponse) =>
    setData((d) => (d ? { ...d, runs: d.runs.map((x) => (x.id === r.id ? r : x)) } : d));
  const check = useCallback(
    async (r: VideoGenResponse, byHand: boolean) => {
      try {
        const next = await api<VideoGenResponse>(`/content/ai-videos/${r.id}/refresh`, {
          method: 'POST',
        });
        put(next);
        if (next.status === 'succeeded' && r.status !== 'succeeded')
          say('AI đã làm xong video. Video là một thành phẩm (bản nháp) trong Kho thành phẩm.');
      } catch (e) {
        // A check the page made by itself tries again later without an error box each time.
        if (byHand) failed(e);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- callbacks are new each render
    [],
  );
  const pending = data?.runs.filter(running) ?? [];
  const pendingKey = pending.map((r) => `${r.id}:${r.status}`).join(',');
  useEffect(() => {
    if (!pending.length) return;
    const t = setInterval(
      () => pending.forEach((r) => void check(r, false)),
      VIDEO_GEN_LIMITS.pollSec * 1000,
    );
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pendingKey stands for the list
  }, [pendingKey, check]);

  const blocked =
    asset.rightsStatus === 'restricted'
      ? 'Ảnh này được đánh dấu “Không được dùng” nên không làm video được.'
      : asset.archivedAt
        ? 'Ảnh đã được lưu trữ.'
        : asset.file?.mime !== 'image/png' && asset.file?.mime !== 'image/jpeg'
          ? 'Kling chỉ nhận ảnh PNG hoặc JPEG.'
          : (asset.file?.sizeBytes ?? 0) > VIDEO_GEN_LIMITS.maxInputMb * 1024 * 1024
            ? `Ảnh lớn hơn ${VIDEO_GEN_LIMITS.maxInputMb} MB: hãy thu nhỏ trước.`
            : null;
  const estimate = videoGenCostUsd(model, resolution, durationSec);

  async function run() {
    setBusy(true);
    setNote(null);
    try {
      const r = await api<VideoGenResponse>(`/content/assets/${asset.id}/ai-video`, {
        method: 'POST',
        body: JSON.stringify({
          prompt,
          model,
          resolution,
          durationSec,
          ...(endOk && endAssetId ? { endAssetId } : {}),
        }),
      });
      setData((d) => (d ? { ...d, runs: [r, ...d.runs] } : d));
      say('Đã gửi cho Kling. Video thường xong sau vài phút, trang này tự kiểm tra.');
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      ref={plan.ref}
      className={`mb-4 rounded-md border border-line p-3 text-sm ${plan.mine ? hintRing : ''}`}
      aria-label="AI làm video"
    >
      {plan.mine && (
        <HintNote
          hint={plan.mine}
          filled="Đã điền sẵn lời mô tả và số giây: mỗi lần bấm làm một video."
        />
      )}
      <h3 className="mb-2 font-semibold">AI làm video từ ảnh này (Kling, trả tiền theo giây)</h3>
      {blocked ? (
        <p className="text-muted">{blocked}</p>
      ) : !data ? (
        <p className="text-muted">Đang tải…</p>
      ) : (
        <div className="grid gap-2">
          <p className="text-muted">
            Ảnh và lời mô tả được gửi tới Kling, AI làm ra một video ngắn bắt đầu từ ảnh này. Tiền
            được trừ vào tài khoản Kling của công ty theo số giây, kể cả khi kết quả chưa ưng. AI có
            thể làm sai chi tiết sản phẩm và chữ khi chuyển động: hãy xem kỹ trước khi duyệt.
          </p>
          {!data.ready && (
            <p className="rounded-md border border-line p-2">
              Chưa có API key của Kling. Vào <Link href="/secrets">Secret Vault</Link>, thêm một
              secret tên <code>{KLING_SECRET_NAME}</code> và dán API key lấy từ trang Kling, rồi
              quay lại đây.
            </p>
          )}
          <label className="grid gap-1">
            Video cần diễn ra thế nào
            <textarea
              className={inputCls}
              rows={3}
              maxLength={VIDEO_GEN_LIMITS.promptMax}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ví dụ: Phao nổi nhẹ trên mặt nước, nước gợn sóng, máy quay đứng yên"
            />
          </label>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="grid gap-1">
              Kiểu AI
              <select
                className={inputCls}
                value={model}
                onChange={(e) => {
                  const m = e.target.value as VideoGenModel;
                  setModel(m);
                  if (VIDEO_GEN_USD_PER_SEC[m][resolution] === undefined) setResolution('720p');
                }}
              >
                {VIDEO_GEN_MODELS.map((x) => (
                  <option key={x} value={x}>
                    {VIDEO_GEN_MODEL_LABEL[x]}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              Độ nét
              <select
                className={inputCls}
                value={resolution}
                onChange={(e) => setResolution(e.target.value as VideoGenResolution)}
              >
                {VIDEO_GEN_RESOLUTIONS.filter(
                  (x) => VIDEO_GEN_USD_PER_SEC[model][x] !== undefined,
                ).map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              Độ dài (giây)
              <input
                className={inputCls}
                type="number"
                min={VIDEO_GEN_LIMITS.minSec}
                max={VIDEO_GEN_LIMITS.maxSec}
                value={durationSec}
                onChange={(e) => setDurationSec(Number(e.target.value))}
              />
            </label>
          </div>
          <label className="grid gap-1">
            Ảnh kết thúc (không bắt buộc)
            <select
              className={inputCls}
              value={endOk ? endAssetId : ''}
              disabled={!endOk}
              onChange={(e) => setEndAssetId(e.target.value)}
            >
              <option value="">Không có: AI tự quyết định cảnh cuối</option>
              {images.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
            </select>
            <span className="text-muted">
              {endOk
                ? 'Video sẽ bắt đầu từ ảnh này và kết thúc ở ảnh được chọn. Nên chọn ảnh cùng tỉ lệ khung với ảnh này. Giá mỗi giây không đổi.'
                : 'Chỉ Kling 4.0 nhận ảnh kết thúc: hãy đổi “Kiểu AI” nếu cần.'}
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className={btnCls}
              disabled={
                busy ||
                !data.ready ||
                prompt.trim().length < 3 ||
                !Number.isInteger(durationSec) ||
                durationSec < VIDEO_GEN_LIMITS.minSec ||
                durationSec > VIDEO_GEN_LIMITS.maxSec
              }
              onClick={run}
            >
              {busy ? 'Đang gửi cho Kling…' : 'Cho AI làm video (tốn tiền)'}
            </button>
            <span className="text-muted">
              Ước tính lần này: {usd(estimate)} (theo bảng giá Kling ngày 02/12/2026).
            </span>
          </div>
          {note && <Notice kind={note.kind}>{note.text}</Notice>}
          {data.runs.length > 0 && (
            <ul className="grid gap-1">
              {data.runs.map((r) => (
                <li key={r.id} className="rounded-md border border-line p-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>{VIDEO_GEN_STATUS_LABEL[r.status]}</strong>
                    <span className="text-muted">
                      {new Date(r.createdAt).toLocaleString('vi-VN')} · {r.resolution} ·{' '}
                      {r.durationSec} giây · {usd(r.costUsd)}
                    </span>
                    {running(r) && (
                      <button type="button" className="underline" onClick={() => check(r, true)}>
                        Kiểm tra ngay
                      </button>
                    )}
                    {r.itemId && (
                      <Link className="underline" href={`/content/items?open=${r.itemId}`}>
                        Mở trong Kho thành phẩm
                      </Link>
                    )}
                  </div>
                  <p className="text-muted">
                    {r.prompt}
                    {r.endAssetId &&
                      ` · Kết thúc ở ảnh “${images.find((a) => a.id === r.endAssetId)?.title ?? 'đã chọn'}”`}
                  </p>
                  {r.message && <p>Lý do: {r.message}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
