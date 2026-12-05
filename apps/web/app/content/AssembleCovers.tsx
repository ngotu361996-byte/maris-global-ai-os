'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  VIDEO_COVERS_MAX,
  type CoverReviewResponse,
  type TextSearchResponse,
  type TextSearchesResponse,
  type VideoCover,
} from '@maris/contracts';
import { btnGhostCls, inputCls } from '@/components/ui';
import { api, fileUrl, uploadTo } from '@/lib/api';
import { coverSheet } from '@/lib/video-frames';
import { coverWhen } from './CoverPicker';
import { shortTitle } from './AssembleSubtitles';

/** The areas to cover in each video of an assembly, by the id of the video. */
export type CoversByAsset = Record<string, VideoCover[]>;

const moving = (s: TextSearchResponse | null | undefined) =>
  s?.status === 'queued' || s?.status === 'running';

/**
 * How the old text is hidden in every video (Sprint 94, Sprint 102): `null` as the AI found
 * cleanest for each area (erased on a plain surround, a band of the surrounding colour
 * otherwise), 'band' a band of the colour the AI read beside each text, 'erase' every text erased
 * and filled in, or one colour (#rrggbb) for every band.
 */
export type CoverLook = null | 'band' | 'erase' | string;
export function bandCovers(covers: CoversByAsset, band: CoverLook): CoversByAsset {
  if (!band) return covers;
  const look = (c: VideoCover): VideoCover =>
    band === 'erase'
      ? { ...c, mode: 'erase' }
      : band === 'band'
        ? { ...c, mode: c.mode === 'blur' ? 'blur' : 'color' }
        : { ...c, mode: 'color', color: band };
  return Object.fromEntries(Object.entries(covers).map(([id, list]) => [id, list.map(look)]));
}

/** Where an area is in the picture, in the words of the list (Sprint 95). */
export function bandPlace(c: VideoCover): string {
  const mid = c.y + c.h / 2;
  const where = mid < 33 ? 'phía trên' : mid < 67 ? 'ở giữa' : 'phía dưới';
  // Sprint 104: an erased area with pieces is erased line by line, just where each line is.
  const lines = c.pieces?.length ? ` gọn theo từng dòng (${c.pieces.length} lần)` : '';
  const how =
    c.mode === 'erase'
      ? `, AI chọn xóa chữ, vá nền${lines}`
      : c.mode === 'color'
        ? ', AI chọn dải màu'
        : '';
  return `Dải ${where} (rộng ${Math.round(c.w)}%, cao ${Math.round(c.h)}% khung hình${coverWhen(c)}${how})`;
}

/** The unsure areas the user ticked to cover (Sprint 114), by their place in the list. */
export function tickedMaybes(maybes: readonly VideoCover[], on: readonly number[] = []) {
  return maybes.filter((_, i) => on.includes(i));
}

/** The found areas without those the user turned off, by their place in the list. */
export function keptCovers(covers: readonly VideoCover[], off: readonly number[] = []) {
  return covers.filter((_, i) => !off.includes(i));
}

/**
 * A search from before Sprint 111: its lines carry no colour of their own, and their boxes stop at
 * the area's, so a band over a big title misses its top and bottom. Searching again mends both.
 */
export function oldSearch(s: TextSearchResponse | null | undefined): boolean {
  return (
    s?.status === 'completed' &&
    (s.covers ?? []).some((c) => (c.pieces ?? []).some((p) => p.color === undefined))
  );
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
  /** How the old text is hidden: see `CoverLook`. */
  band: CoverLook;
  onBand: (band: CoverLook) => void;
  onError?: (e: unknown) => void;
}) {
  const [searches, setSearches] = useState<Record<string, TextSearchResponse | null>>({});
  const [workers, setWorkers] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  /** The areas of each video the user does not want covered, by their place in the found list. */
  const [off, setOff] = useState<Record<string, number[]>>({});
  /**
   * Text read unsurely that the user ticked to cover too (Sprint 114), by its place in the list of
   * `maybeCovers`.
   */
  const [maybeOn, setMaybeOn] = useState<Record<string, number[]>>({});
  /** What the AI that looks at pictures said of each area of a video (Sprint 98). */
  const [reviews, setReviews] = useState<Record<string, CoverReviewResponse['areas']>>({});
  const [reviewing, setReviewing] = useState<string | null>(null);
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
      if (s?.status === 'completed' && s.covers)
        out[v.id] = [
          ...keptCovers(s.covers, off[v.id]),
          ...tickedMaybes(s.maybeCovers ?? [], maybeOn[v.id]),
        ].slice(0, VIDEO_COVERS_MAX);
    }
    onCovers(out);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tell when a search or the list changes
  }, [searches, ids, off, maybeOn]);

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
        setMaybeOn((cur) => ({ ...cur, [v.id]: [] }));
        setReviews((cur) => ({ ...cur, [v.id]: [] }));
      }
    } catch (e) {
      onError?.(e);
    } finally {
      setBusy(false);
    }
  };

  /**
   * Shows the AI one frame for each area found in a video, and turns off the areas it says are
   * text of the scene (a label on a product) rather than old text laid over the video.
   */
  const review = async (id: string) => {
    const s = searches[id];
    if (!s?.covers?.length) return;
    setReviewing(id);
    let url = '';
    try {
      url = await fileUrl(`/content/assets/${id}/file?inline=1`);
      const { file, times } = await coverSheet(url, s.covers);
      const areas = s.covers.map((c, i) => ({
        x: c.x,
        y: c.y,
        w: c.w,
        h: c.h,
        at: times[i]!,
        ...(s.texts?.[i] ? { text: s.texts[i] } : {}),
      }));
      const r = await uploadTo<CoverReviewResponse>(
        `/content/assets/${id}/review-covers?areas=${encodeURIComponent(JSON.stringify(areas))}`,
        file,
      );
      setReviews((cur) => ({ ...cur, [id]: r.areas }));
      setOff((cur) => ({
        ...cur,
        [id]: r.areas.flatMap((a, i) => (a.cover ? [] : [i])),
      }));
    } catch (e) {
      onError?.(e);
    } finally {
      if (url) URL.revokeObjectURL(url);
      setReviewing(null);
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
            {band === 'band'
              ? 'Chữ cũ được phủ bằng dải cùng màu nền, gọn theo từng dòng và chỉ lúc chữ hiện. Lời mới của từng đoạn in lên dải đó.'
              : 'Chữ cũ được che ở những chỗ AI tìm thấy trong từng video.'}
          </p>
          {videos.length === 0 ? (
            <p className="mt-1 text-muted">Chưa có đoạn nào.</p>
          ) : (
            <ul className="mt-1 list-none space-y-0.5">
              {videos.map((v) => (
                <li key={v.id}>
                  {shortTitle(v.title)}:{' '}
                  {v.id in searches ? searchNote(searches[v.id]) : 'đang xem…'}
                  {oldSearch(searches[v.id]) && (
                    <span className="text-amber-700">
                      {' '}
                      (tìm bằng bản cũ, nên bấm “Tìm lại chữ cũ” bên dưới để dải che trùm hết chữ)
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {videos.some((v) => (searches[v.id]?.maybeCovers ?? []).length > 0) && (
            <div className="mt-2 rounded border border-amber-600/40 p-2">
              <p className="text-amber-700">
                Có thể còn chữ AI đọc chưa chắc. Xem video, chỗ nào đúng là chữ chèn thêm thì tích
                để che. Chữ in trên sản phẩm hay hộp thì để trống.
              </p>
              <ul className="mt-1 list-none space-y-0.5">
                {videos.map((v) => {
                  const s = searches[v.id];
                  const maybes = s?.maybeCovers ?? [];
                  if (maybes.length === 0) return null;
                  return (
                    <li key={v.id}>
                      {shortTitle(v.title)}
                      <ul className="ml-4 mt-0.5 list-none space-y-0.5">
                        {maybes.map((c, i) => (
                          <li key={i}>
                            <label className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={(maybeOn[v.id] ?? []).includes(i)}
                                onChange={(e) =>
                                  setMaybeOn((cur) => {
                                    const was = (cur[v.id] ?? []).filter((x) => x !== i);
                                    return {
                                      ...cur,
                                      [v.id]: e.target.checked ? [...was, i] : was,
                                    };
                                  })
                                }
                              />
                              Có thể là chữ: {bandPlace(c)}
                              {s?.maybeTexts?.[i] ? `, AI đọc được “${s.maybeTexts[i]}”` : ''}
                            </label>
                          </li>
                        ))}
                      </ul>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <details className="mt-2">
            <summary className="cursor-pointer text-muted">
              Chỉnh tay vùng che (không bắt buộc)
            </summary>
            <p className="mt-1 text-muted">
              Bỏ dấu vùng nào AI tìm sai, hoặc bấm “AI xem lại vùng che” để AI xem hình và bỏ dấu
              những vùng là chữ của cảnh quay. Lời mới và chữ “Trên vùng che” nằm ở dải rộng nhất
              còn lại của mỗi đoạn.
            </p>
            {videos.length > 0 && (
              <ul className="mt-1 list-none space-y-0.5">
                {videos.map((v) => (
                  <li key={v.id}>
                    {shortTitle(v.title)}
                    {(() => {
                      const s = searches[v.id];
                      const found = s?.status === 'completed' ? (s.covers ?? []) : [];
                      const said = reviews[v.id] ?? [];
                      if (found.length === 0) return null;
                      return (
                        <>
                          {' '}
                          <button
                            type="button"
                            className={`${btnGhostCls} !px-1.5 !py-0.5 text-xs`}
                            disabled={reviewing !== null}
                            title="AI xem hình từng vùng và bỏ dấu vùng là chữ của cảnh quay (như chữ in trên sản phẩm). Tốn một lần gọi AI có xem ảnh."
                            onClick={() => review(v.id)}
                          >
                            {reviewing === v.id ? 'AI đang xem…' : 'AI xem lại vùng che'}
                          </button>
                          {(found.length > 1 || said.length > 0) && (
                            <ul className="ml-4 mt-0.5 list-none space-y-0.5">
                              {found.map((c, i) => (
                                <li key={i}>
                                  <label className="flex items-center gap-2">
                                    <input
                                      type="checkbox"
                                      checked={!(off[v.id] ?? []).includes(i)}
                                      onChange={(e) =>
                                        setOff((cur) => {
                                          const was = (cur[v.id] ?? []).filter((x) => x !== i);
                                          return {
                                            ...cur,
                                            [v.id]: e.target.checked ? was : [...was, i],
                                          };
                                        })
                                      }
                                    />
                                    {bandPlace(c)}
                                    {s?.texts?.[i] ? `, chữ “${s.texts[i]}”` : ''}
                                  </label>
                                  {said[i] && (
                                    <span
                                      className={`ml-6 block ${said[i]!.cover ? 'text-muted' : 'text-amber-700'}`}
                                    >
                                      AI: {said[i]!.cover ? 'nên che' : 'không cần che'}
                                      {said[i]!.reason ? `. ${said[i]!.reason}` : ''}
                                    </span>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </>
                      );
                    })()}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2">
                Cách che
                <select
                  className={`${inputCls} !w-auto`}
                  value={
                    band === null || band === 'band' || band === 'erase' ? (band ?? 'ai') : 'own'
                  }
                  onChange={(e) => {
                    const v = e.target.value;
                    onBand(v === 'ai' ? null : v === 'own' ? '#000000' : v);
                  }}
                >
                  <option value="erase">
                    Xóa chữ, vá nền, lời mới đặt đúng chỗ đã xóa (nên dùng)
                  </option>
                  <option value="band">Dải màu giống nền quanh chữ cũ</option>
                  <option value="ai">Theo AI (xóa chữ nơi nền trơn, dải ở nơi khác)</option>
                  <option value="own">Dải một màu tự chọn</option>
                </select>
              </label>
              {band !== null && band !== 'band' && band !== 'erase' && (
                <input
                  type="color"
                  aria-label="Màu dải che tự chọn"
                  value={band}
                  onChange={(e) => onBand(e.target.value)}
                />
              )}
            </div>
          </details>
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
