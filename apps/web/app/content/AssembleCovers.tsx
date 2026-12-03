'use client';

import { useEffect, useMemo, useState } from 'react';
import type { TextSearchResponse, TextSearchesResponse, VideoCover } from '@maris/contracts';
import { btnGhostCls, inputCls } from '@/components/ui';
import { api } from '@/lib/api';
import { coverWhen } from './CoverPicker';

/** The areas to cover in each video of an assembly, by the id of the video. */
export type CoversByAsset = Record<string, VideoCover[]>;

const moving = (s: TextSearchResponse | null | undefined) =>
  s?.status === 'queued' || s?.status === 'running';

/**
 * The areas with one colour for every band (Sprint 94), or as the search found them (`null`:
 * each area keeps the colour the AI read beside the old text).
 */
export function bandCovers(covers: CoversByAsset, band: string | null): CoversByAsset {
  if (!band) return covers;
  return Object.fromEntries(
    Object.entries(covers).map(([id, list]) => [
      id,
      list.map((c) => ({ ...c, mode: 'color' as const, color: band })),
    ]),
  );
}

/** Where an area is in the picture, in the words of the list (Sprint 95). */
export function bandPlace(c: VideoCover): string {
  const mid = c.y + c.h / 2;
  const where = mid < 33 ? 'phía trên' : mid < 67 ? 'ở giữa' : 'phía dưới';
  return `Dải ${where} (rộng ${Math.round(c.w)}%, cao ${Math.round(c.h)}% khung hình${coverWhen(c)})`;
}

/** The found areas without those the user turned off, by their place in the list. */
export function keptCovers(covers: readonly VideoCover[], off: readonly number[] = []) {
  return covers.filter((_, i) => !off.includes(i));
}

/** What the latest search of one video says, in the words of the list. */
export function searchNote(s: TextSearchResponse | null | undefined): string {
  if (!s) return 'chưa tìm chữ cũ';
  if (moving(s)) return `đang tìm… ${s.progress}%`;
  if (s.status !== 'completed' || !s.covers)
    return `lần tìm gần nhất không xong${s.errorMessage ? `: ${s.errorMessage}` : ''}`;
  return s.covers.length > 0
    ? `sẽ che ${s.covers.length} vùng chữ`
    : 'không thấy chữ cũ, không che gì';
}

/**
 * Hiding the old text of the videos an assembly is made from (Sprint 91): the areas are those the
 * AI search of each video found (the search of "Che chữ cũ trên video"). A video not searched yet
 * is searched from here.
 */
export function AssembleCovers({
  videos,
  on,
  onToggle,
  onCovers,
  band,
  onBand,
  onError,
}: {
  /** The videos of the parts, each once. */
  videos: { id: string; title: string }[];
  on: boolean;
  onToggle: (on: boolean) => void;
  /** The areas of every video whose search is done; a video missing here is not ready. */
  onCovers: (covers: CoversByAsset) => void;
  /** One colour for every band, or null to keep what the search found. */
  band: string | null;
  onBand: (band: string | null) => void;
  onError?: (e: unknown) => void;
}) {
  const [searches, setSearches] = useState<Record<string, TextSearchResponse | null>>({});
  const [workers, setWorkers] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  /** The areas of each video the user does not want covered, by their place in the found list. */
  const [off, setOff] = useState<Record<string, number[]>>({});
  const ids = useMemo(() => videos.map((v) => v.id).join(','), [videos]);

  const load = (id: string) =>
    api<TextSearchesResponse>(`/content/assets/${id}/find-text`)
      .then((r) => {
        setWorkers(r.workers.filter((w) => w.online).length);
        setSearches((cur) => ({ ...cur, [id]: r.search }));
      })
      .catch(() => undefined);

  useEffect(() => {
    if (!on) return;
    for (const id of ids ? ids.split(',') : []) if (!(id in searches)) void load(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load each video's search once
  }, [on, ids]);

  const waiting = on && videos.some((v) => moving(searches[v.id]));
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      for (const v of videos) if (moving(searches[v.id])) void load(v.id);
    }, 2500);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- poll the searches that are running
  }, [waiting, ids, searches]);

  useEffect(() => {
    const out: CoversByAsset = {};
    for (const v of videos) {
      const s = searches[v.id];
      if (s?.status === 'completed' && s.covers) out[v.id] = keptCovers(s.covers, off[v.id]);
    }
    onCovers(out);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tell when a search or the list changes
  }, [searches, ids, off]);

  const todo = videos.filter((v) => {
    const s = searches[v.id];
    return v.id in searches && !moving(s) && !(s?.status === 'completed' && s.covers);
  });
  /** Searches the videos not searched yet, or (asked again) every video anew. */
  const find = async (which = todo) => {
    setBusy(true);
    try {
      for (const v of which) {
        const made = await api<TextSearchResponse>(`/content/assets/${v.id}/find-text`, {
          method: 'POST',
          body: '{}',
        });
        setSearches((cur) => ({ ...cur, [v.id]: made }));
        // A new search finds its own areas: what was turned off belonged to the old one.
        setOff((cur) => ({ ...cur, [v.id]: [] }));
      }
    } catch (e) {
      onError?.(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded border border-line p-3 sm:col-span-2">
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={on} onChange={(e) => onToggle(e.target.checked)} />
        Che chữ cũ trong các đoạn (phụ đề, chữ in sẵn trong video gốc)
      </label>
      {on && (
        <div className="mt-2 text-xs">
          <p className="text-muted">
            Mỗi video được che ở các vùng mà “AI tự tìm chữ cũ” đã tìm thấy trong video đó. Vùng che
            áp dụng cho mọi đoạn lấy từ video ấy. Video có từ hai dải trở lên thì bỏ dấu dải nào AI
            tìm sai; phụ đề và chữ “Trên vùng che” nằm ở dải rộng nhất còn lại.
          </p>
          {videos.length === 0 ? (
            <p className="mt-1 text-muted">Chưa có đoạn nào.</p>
          ) : (
            <ul className="mt-1 list-none space-y-0.5">
              {videos.map((v) => (
                <li key={v.id}>
                  {v.title}: {v.id in searches ? searchNote(searches[v.id]) : 'đang xem…'}
                  {(searches[v.id]?.status === 'completed' ? (searches[v.id]?.covers ?? []) : [])
                    .length > 1 && (
                    <ul className="ml-4 mt-0.5 list-none space-y-0.5">
                      {searches[v.id]!.covers!.map((c, i) => (
                        <li key={i}>
                          <label className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={!(off[v.id] ?? []).includes(i)}
                              onChange={(e) =>
                                setOff((cur) => {
                                  const was = (cur[v.id] ?? []).filter((x) => x !== i);
                                  return { ...cur, [v.id]: e.target.checked ? was : [...was, i] };
                                })
                              }
                            />
                            {bandPlace(c)}
                          </label>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2">
              Màu dải che
              <select
                className={`${inputCls} !w-auto`}
                value={band === null ? 'ai' : 'own'}
                onChange={(e) => onBand(e.target.value === 'ai' ? null : '#000000')}
              >
                <option value="ai">Theo AI (giống nền quanh chữ cũ)</option>
                <option value="own">Tự chọn một màu</option>
              </select>
            </label>
            {band !== null && (
              <input
                type="color"
                aria-label="Màu dải che tự chọn"
                value={band}
                onChange={(e) => onBand(e.target.value)}
              />
            )}
          </div>
          {todo.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button type="button" className={btnGhostCls} disabled={busy} onClick={() => find()}>
                AI tìm chữ cũ cho {todo.length} video chưa tìm
              </button>
              {workers === 0 && (
                <span className="text-amber-700">
                  Chưa có Worker nào đang bật nhận việc tìm chữ; việc sẽ chờ tới khi có.
                </span>
              )}
            </div>
          )}
          {todo.length === 0 && videos.length > 0 && !waiting && (
            <button
              type="button"
              className={`${btnGhostCls} mt-2`}
              disabled={busy}
              title="Tìm lại khi vùng che chưa trùm hết chữ, hoặc sau khi cập nhật Media AI."
              onClick={() => find(videos)}
            >
              Tìm lại chữ cũ cho {videos.length} video
            </button>
          )}
        </div>
      )}
    </div>
  );
}
