'use client';

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import {
  VIDEO_COVER_MODE_LABEL,
  VIDEO_COVER_MODES,
  VIDEO_COVERS_MAX,
  type AssetResponse,
  type CoverReviewResponse,
  type TextSearchResponse,
  type TextSearchesResponse,
  type VideoCover,
} from '@maris/contracts';
import { btnGhostCls, inputCls } from '@/components/ui';
import { api, fileUrl, uploadTo } from '@/lib/api';
import { coverSheet } from '@/lib/video-frames';
import { clock } from './ScenePicker';

/** inputCls is full width; a class added beside `w-full` does not reliably win, so replace it. */
const narrowCls = inputCls.replace('w-full', 'w-auto');

const round = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number) => Math.min(100, Math.max(0, n));

/**
 * Areas of the source video to hide (Sprint 54), drawn with the mouse on the video itself: old
 * subtitles printed in it, a watermark. Each area is blurred or filled with a colour before the
 * new subtitles and the logo are added. A Worker can find the printed text itself (Sprint 55): its
 * areas are drawn here for the person to check, change or drop.
 */
/**
 * When an area is covered, in the words of the list (Sprint 96): only while the old text shows,
 * as the AI search found; nothing when the area is covered for the whole video.
 */
export function coverWhen(c: Pick<VideoCover, 'fromSec' | 'toSec'>): string {
  if (c.fromSec === undefined && c.toSec === undefined) return '';
  if (c.toSec === undefined) return `, che từ ${clock(c.fromSec ?? 0)} tới hết`;
  return `, che lúc ${clock(c.fromSec ?? 0)}–${clock(c.toSec)}`;
}

/** Where an area is in the picture, by its middle. */
const where = (c: VideoCover) => {
  const mid = c.y + c.h / 2;
  return mid < 33 ? 'phía trên' : mid < 67 ? 'ở giữa' : 'phía dưới';
};

export function CoverPicker({
  asset,
  covers,
  onChange,
  canManage = true,
  onError,
  onFound,
  openAt = 0,
}: {
  asset: AssetResponse;
  covers: VideoCover[];
  onChange: (covers: VideoCover[]) => void;
  canManage?: boolean;
  onError?: (e: unknown) => void;
  /** The AI search found areas and they were put in `covers`. */
  onFound?: () => void;
  /** Changes when the picker should open by itself (a step of the AI plan, Sprint 83). */
  openAt?: number;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (openAt) setOpen(true);
  }, [openAt]);
  const [drawing, setDrawing] = useState(true);
  const [draft, setDraft] = useState<{ x0: number; y0: number; x: number; y: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  // The search this screen started; its areas are taken once, when it is done.
  const [search, setSearch] = useState<TextSearchResponse | null>(null);
  const [searchers, setSearchers] = useState<number | null>(null);
  const [found, setFound] = useState<number | null>(null);
  // What the AI read in each area it found (Sprint 97), to show what it is about to cover.
  const [read, setRead] = useState<string[]>([]);
  const searching = search?.status === 'queued' || search?.status === 'running';
  // The AI that looks at pictures (Sprint 99): its word on each area kept, and the areas it took
  // out because their text belongs to the scene, so they can be put back.
  const [reviewing, setReviewing] = useState(false);
  const [said, setSaid] = useState<{ cover: VideoCover; reason: string }[]>([]);
  const [dropped, setDropped] = useState<{ cover: VideoCover; reason: string }[]>([]);
  /** What the search read in an area, when the area is one it found and was not changed since. */
  const readIn = (c: VideoCover) => {
    const i = (search?.covers ?? []).findIndex(
      (f) => f.x === c.x && f.y === c.y && f.w === c.w && f.h === c.h,
    );
    return i >= 0 ? (search?.texts?.[i] ?? '') : '';
  };
  const reasonFor = (c: VideoCover) => said.find((s) => s.cover === c)?.reason;

  useEffect(() => {
    api<TextSearchesResponse>(`/content/assets/${asset.id}/find-text`)
      .then((r) => setSearchers(r.workers.filter((w) => w.online).length))
      .catch(() => setSearchers(null));
  }, [asset.id]);

  useEffect(() => {
    if (!search || !searching) return;
    const id = search.id;
    const timer = setInterval(() => {
      api<TextSearchesResponse>(`/content/assets/${asset.id}/find-text`)
        .then((r) => {
          if (r.search?.id !== id) return;
          setSearch(r.search);
          if (r.search.status === 'completed' && r.search.covers) {
            setFound(r.search.covers.length);
            setRead((r.search.texts ?? []).filter(Boolean));
            if (r.search.covers.length > 0) {
              onChange(r.search.covers);
              setOpen(true);
              onFound?.();
            }
          }
        })
        .catch(() => undefined);
    }, 2000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- poll the one search until it ends
  }, [search?.id, searching, asset.id]);

  const review = async () => {
    if (covers.length === 0) return;
    setReviewing(true);
    let u = '';
    try {
      u = await fileUrl(`/content/assets/${asset.id}/file?inline=1`);
      const { file, times } = await coverSheet(u, covers);
      const areas = covers.map((c, i) => {
        const text = readIn(c);
        return { x: c.x, y: c.y, w: c.w, h: c.h, at: times[i]!, ...(text ? { text } : {}) };
      });
      const r = await uploadTo<CoverReviewResponse>(
        `/content/assets/${asset.id}/review-covers?areas=${encodeURIComponent(JSON.stringify(areas))}`,
        file,
      );
      const keep = covers.filter((_, i) => r.areas[i]?.cover !== false);
      setSaid(covers.map((c, i) => ({ cover: c, reason: r.areas[i]?.reason ?? '' })));
      setDropped(
        covers.flatMap((c, i) =>
          r.areas[i]?.cover === false ? [{ cover: c, reason: r.areas[i]!.reason }] : [],
        ),
      );
      onChange(keep);
    } catch (e) {
      onError?.(e);
    } finally {
      if (u) URL.revokeObjectURL(u);
      setReviewing(false);
    }
  };

  const findText = async () => {
    setFound(null);
    setRead([]);
    setSaid([]);
    setDropped([]);
    try {
      setSearch(
        await api<TextSearchResponse>(`/content/assets/${asset.id}/find-text`, {
          method: 'POST',
          body: '{}',
        }),
      );
    } catch (e) {
      onError?.(e);
    }
  };

  useEffect(() => {
    if (!open || url) return;
    let u: string | null = null;
    fileUrl(`/content/assets/${asset.id}/file?inline=1`)
      .then((x) => {
        u = x;
        setUrl(x);
      })
      .catch(() => setUrl(null));
    return () => {
      if (u) URL.revokeObjectURL(u);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once when opened
  }, [open, asset.id]);

  const at = (e: PointerEvent<HTMLElement>) => {
    const r = box.current!.getBoundingClientRect();
    return {
      x: clamp(((e.clientX - r.left) / r.width) * 100),
      y: clamp(((e.clientY - r.top) / r.height) * 100),
    };
  };
  const full = covers.length >= VIDEO_COVERS_MAX;
  const add = (c: Omit<VideoCover, 'mode' | 'color'>) =>
    !full &&
    onChange([
      ...covers,
      {
        ...c,
        w: Math.max(1, Math.min(c.w, round(100 - c.x))),
        h: Math.max(1, Math.min(c.h, round(100 - c.y))),
        mode: 'blur',
        color: '#000000',
      },
    ]);
  const set = (i: number, patch: Partial<VideoCover>) =>
    onChange(covers.map((c, k) => (k === i ? { ...c, ...patch } : c)));
  const rect = draft && {
    x: Math.min(draft.x0, draft.x),
    y: Math.min(draft.y0, draft.y),
    w: Math.abs(draft.x - draft.x0),
    h: Math.abs(draft.y - draft.y0),
  };

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span>Che chữ cũ trên video{covers.length ? ` (${covers.length} vùng)` : ''}</span>
        <button type="button" className={btnGhostCls} onClick={() => setOpen(!open)}>
          {open ? 'Đóng' : 'Chọn vùng che'}
        </button>
        <button
          type="button"
          className={btnGhostCls}
          disabled={full}
          onClick={() => add({ x: 0, y: 78, w: 100, h: 16 })}
        >
          Thêm dải phụ đề dưới
        </button>
        {canManage && (
          <button type="button" className={btnGhostCls} disabled={searching} onClick={findText}>
            {searching ? 'AI đang tìm chữ…' : 'AI tự tìm chữ cũ'}
          </button>
        )}
        {canManage && covers.length > 0 && (
          <button
            type="button"
            className={btnGhostCls}
            disabled={reviewing || searching}
            title="AI xem hình từng vùng và bỏ những vùng là chữ của cảnh quay (như chữ in trên sản phẩm). Tốn một lần gọi AI có xem ảnh."
            onClick={review}
          >
            {reviewing ? 'AI đang xem…' : 'AI xem lại vùng che'}
          </button>
        )}
      </div>
      {dropped.length > 0 && (
        <ul className="grid gap-1 text-amber-700">
          {dropped.map((d, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2">
              <span>
                AI bỏ vùng {where(d.cover)} (không cần che){d.reason ? `: ${d.reason}` : ''}
              </span>
              <button
                type="button"
                className={btnGhostCls}
                disabled={full}
                onClick={() => {
                  onChange([...covers, d.cover]);
                  setDropped(dropped.filter((_, k) => k !== i));
                }}
              >
                Che lại
              </button>
            </li>
          ))}
        </ul>
      )}
      {searching && (
        <p className="text-muted">
          {search?.status === 'queued'
            ? searchers === 0
              ? 'Đang chờ. Chưa có máy Worker nào nhận việc tìm chữ: trên máy Worker chạy "pnpm worker media-ai setup" rồi chạy lại Worker.'
              : 'Đang chờ một Worker nhận việc tìm chữ.'
            : (search?.progressNote ?? 'Đang tìm chữ trong video…')}
        </p>
      )}
      {search && !searching && search.status !== 'completed' && (
        <p className="text-danger">Không tìm được chữ: {search.errorMessage ?? 'việc đã dừng'}</p>
      )}
      {found !== null &&
        (found > 0 ? (
          <p className="text-amber-700">
            AI tìm thấy {found} vùng có chữ và đã chọn sẵn bên dưới, mỗi vùng phủ bằng màu nền quanh
            chữ. Hãy xem lại trên hình: bỏ vùng không cần che (ví dụ chữ in trên sản phẩm), đổi màu
            hoặc đổi sang Làm mờ, hoặc vẽ thêm vùng AI bỏ sót.
            {read.length > 0 &&
              ` AI đọc được (gần đúng, có thể thiếu dấu): ${read.map((t) => `«${t}»`).join(', ')}.`}
          </p>
        ) : (
          <p className="text-muted">AI không thấy chữ in sẵn nào trong video này.</p>
        ))}
      {open && (
        <div className="grid gap-1">
          <p className="text-muted">
            Bấm <strong>Xem video</strong> để tua tới chỗ có chữ cũ, rồi bấm{' '}
            <strong>Vẽ vùng</strong> và kéo chuột trên hình (tối đa {VIDEO_COVERS_MAX} vùng).
          </p>
          <div>
            <button type="button" className={btnGhostCls} onClick={() => setDrawing(!drawing)}>
              {drawing ? 'Xem video' : 'Vẽ vùng'}
            </button>
          </div>
          {url ? (
            <div ref={box} className="relative inline-block w-fit select-none">
              <video src={url} controls={!drawing} muted className="block max-h-96 w-auto" />
              {drawing && (
                <div
                  className="absolute inset-0 cursor-crosshair touch-none"
                  onPointerDown={(e) => {
                    if (full) return;
                    const p = at(e);
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setDraft({ x0: p.x, y0: p.y, ...p });
                  }}
                  onPointerMove={(e) => draft && setDraft({ ...draft, ...at(e) })}
                  onPointerUp={() => {
                    if (rect && rect.w >= 1 && rect.h >= 1)
                      add({
                        x: round(rect.x),
                        y: round(rect.y),
                        w: round(rect.w),
                        h: round(rect.h),
                      });
                    setDraft(null);
                  }}
                />
              )}
              {covers.map((c, i) => (
                <div
                  key={i}
                  className="pointer-events-none absolute border-2 border-amber-400"
                  style={{
                    left: `${c.x}%`,
                    top: `${c.y}%`,
                    width: `${c.w}%`,
                    height: `${c.h}%`,
                    background: c.mode === 'color' ? c.color : 'rgba(255,255,255,0.35)',
                    backdropFilter: c.mode === 'blur' ? 'blur(6px)' : undefined,
                  }}
                >
                  <span className="bg-amber-400 px-1 text-xs text-black">{i + 1}</span>
                </div>
              ))}
              {rect && (
                <div
                  className="pointer-events-none absolute border-2 border-dashed border-amber-400"
                  style={{
                    left: `${rect.x}%`,
                    top: `${rect.y}%`,
                    width: `${rect.w}%`,
                    height: `${rect.h}%`,
                  }}
                />
              )}
            </div>
          ) : (
            <p className="text-muted">Đang tải video…</p>
          )}
        </div>
      )}
      {covers.length > 0 && (
        <ul className="grid gap-1">
          {covers.map((c, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2">
              <span className="text-muted">
                Vùng {i + 1}: ngang {c.x}–{round(c.x + c.w)}%, dọc {c.y}–{round(c.y + c.h)}%
                {coverWhen(c)}
                {readIn(c) ? `, chữ “${readIn(c)}”` : ''}
                {reasonFor(c) ? `. AI: nên che, ${reasonFor(c)}` : ''}
              </span>
              <select
                aria-label={`Cách che vùng ${i + 1}`}
                className={narrowCls}
                value={c.mode}
                onChange={(e) => set(i, { mode: e.target.value as VideoCover['mode'] })}
              >
                {VIDEO_COVER_MODES.map((m) => (
                  <option key={m} value={m}>
                    {VIDEO_COVER_MODE_LABEL[m]}
                  </option>
                ))}
              </select>
              {c.mode === 'color' && (
                <input
                  type="color"
                  aria-label={`Màu vùng ${i + 1}`}
                  value={c.color}
                  onChange={(e) => set(i, { color: e.target.value })}
                />
              )}
              {coverWhen(c) && (
                <button
                  type="button"
                  className={btnGhostCls}
                  title="Khi AI đoán sai lúc chữ hiện: che vùng này từ đầu tới cuối video."
                  // The whole area, all along: not line by line either (Sprint 104).
                  onClick={() =>
                    set(i, { fromSec: undefined, toSec: undefined, pieces: undefined })
                  }
                >
                  Che suốt video
                </button>
              )}
              <button
                type="button"
                className={btnGhostCls}
                onClick={() => onChange(covers.filter((_, k) => k !== i))}
              >
                Bỏ
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
