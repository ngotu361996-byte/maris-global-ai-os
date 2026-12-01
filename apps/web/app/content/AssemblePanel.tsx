'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ASSEMBLE_LIMITS,
  IMAGE_FIT_LABEL,
  IMAGE_FITS,
  IMAGE_PRESET_INFO,
  ITEM_STATUS_LABEL,
  VIDEO_PRESETS,
  VIDEO_QUALITIES,
  VIDEO_QUALITY_LABEL,
  WORKER_JOB_STATUS_LABEL,
  type AssembleVideo,
  type AssembliesResponse,
  type AssemblyResponse,
  type AssetResponse,
  type VideoPreset,
} from '@maris/contracts';
import { btnCls, btnGhostCls, inputCls, Panel } from '@/components/ui';
import { api } from '@/lib/api';
import { clock } from './ScenePicker';
import { parseClock } from './VideoProcessor';

/** One row of the form: a video and the part of it to keep, as the person typed it. */
export interface PartRow {
  key: number;
  assetId: string;
  start: string;
  end: string;
}

/**
 * The rows as the parts of a request, or the reason (for the person) they cannot be sent. An empty
 * start is the beginning of the video and an empty end is its end.
 */
export function partsOf(rows: PartRow[]): AssembleVideo['clips'] | string {
  if (rows.length === 0) return 'Thêm ít nhất một đoạn.';
  const clips: AssembleVideo['clips'] = [];
  for (const [i, r] of rows.entries()) {
    const n = i + 1;
    if (!r.assetId) return `Đoạn ${n}: chưa chọn video.`;
    const startSec = parseClock(r.start) ?? 0;
    const endSec = parseClock(r.end);
    if (Number.isNaN(startSec) || Number.isNaN(endSec))
      return `Đoạn ${n}: thời điểm viết dạng phút:giây, ví dụ 0:05 hoặc 1:20.`;
    if (endSec !== null && endSec - startSec < ASSEMBLE_LIMITS.clipMinSec)
      return `Đoạn ${n}: điểm kết thúc phải sau điểm bắt đầu ít nhất ${ASSEMBLE_LIMITS.clipMinSec} giây.`;
    clips.push({ assetId: r.assetId, startSec, endSec });
  }
  return clips;
}

const usable = (a: AssetResponse) => !!a.file && !a.archivedAt && a.rightsStatus !== 'restricted';
const STATUS_CLS: Record<AssemblyResponse['status'], string> = {
  queued: 'border-line text-muted',
  running: 'border-accent text-accent',
  completed: 'border-green-600 text-green-500',
  failed: 'border-danger text-danger',
  cancelled: 'border-line text-muted',
};
const MOVING: AssemblyResponse['status'][] = ['queued', 'running'];
const span = (c: AssemblyResponse['clips'][number]) =>
  c.startSec === 0 && c.endSec === null
    ? 'cả video'
    : `${clock(c.startSec)} đến ${c.endSec === null ? 'hết' : clock(c.endSec)}`;

/**
 * Assembling one video from parts of several videos of the library (Sprint 61): the parts in
 * order, the frame, and music under them. A Media Worker with FFmpeg makes one video item in
 * draft.
 */
export function AssemblePanel({
  selected,
  onDone,
  onError,
}: {
  /** The content open on the page; a video can be added as a part with one click. */
  selected: AssetResponse | null;
  onDone: (msg: string) => void;
  onError: (e: unknown) => void;
}) {
  const [open, setOpen] = useState(false);
  const [videos, setVideos] = useState<AssetResponse[]>([]);
  const [audios, setAudios] = useState<AssetResponse[]>([]);
  const [data, setData] = useState<AssembliesResponse | null>(null);
  const [rows, setRows] = useState<PartRow[]>([]);
  const [next, setNext] = useState(1);
  const [preset, setPreset] = useState<VideoPreset>('story');
  const [fit, setFit] = useState<(typeof IMAGE_FITS)[number]>('cover');
  const [quality, setQuality] = useState<(typeof VIDEO_QUALITIES)[number]>('standard');
  const [music, setMusic] = useState('');
  const [musicPct, setMusicPct] = useState(20);
  const [clipPct, setClipPct] = useState(100);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const refresh = useCallback(
    () =>
      api<AssembliesResponse>('/content/assemble')
        .then(setData)
        .catch(() => undefined),
    [],
  );
  useEffect(() => {
    if (!open) return;
    void refresh();
    api<AssetResponse[]>('/content/assets?kind=video&limit=200')
      .then((a) => setVideos(a.filter(usable)))
      .catch(onError);
    api<AssetResponse[]>('/content/assets?kind=audio&limit=200')
      .then((a) => setAudios(a.filter(usable)))
      .catch(onError);
    // onError is a new function on every render of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, refresh]);

  const moving = !!data?.assemblies.some((a) => MOVING.includes(a.status));
  useEffect(() => {
    if (!open || !moving) return;
    const timer = setInterval(refresh, 3000);
    return () => clearInterval(timer);
  }, [open, moving, refresh]);

  const add = (assetId: string) => {
    if (rows.length >= ASSEMBLE_LIMITS.clipsMax) return;
    setRows((cur) => [...cur, { key: next, assetId, start: '', end: '' }]);
    setNext((n) => n + 1);
  };
  const change = (key: number, patch: Partial<PartRow>) => {
    setProblem(null);
    setRows((cur) => cur.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };
  const move = (i: number, by: -1 | 1) =>
    setRows((cur) => {
      const j = i + by;
      if (j < 0 || j >= cur.length) return cur;
      const out = [...cur];
      [out[i], out[j]] = [out[j]!, out[i]!];
      return out;
    });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const clips = partsOf(rows);
    if (typeof clips === 'string') return setProblem(clips);
    setProblem(null);
    setBusy(true);
    try {
      await api<AssemblyResponse>('/content/assemble', {
        method: 'POST',
        body: JSON.stringify({
          clips,
          preset,
          fit,
          quality,
          clipVolume: clipPct / 100,
          musicAssetId: music || null,
          musicVolume: musicPct / 100,
          title: title.trim() || null,
        } satisfies AssembleVideo),
      });
      onDone('Đã gửi việc dựng video. Video mới sẽ nằm ở kho thành phẩm, trạng thái Nháp.');
      await refresh();
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  }

  const cancel = (id: string) =>
    api(`/content/assemble/${id}/cancel`, { method: 'POST' }).then(refresh).catch(onError);

  const online = data?.workers.filter((w) => w.online) ?? [];
  const canAddSelected = !!selected && selected.kind === 'video' && usable(selected);

  return (
    <Panel title="Dựng video từ nhiều đoạn">
      {!open ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <p className="text-muted">
            Ghép các đoạn của một hay nhiều video thành một video mới, có thể thêm nhạc nền.
          </p>
          <button type="button" className={btnGhostCls} onClick={() => setOpen(true)}>
            Mở phần dựng video
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="grid gap-3 text-sm">
          {data && online.length === 0 && (
            <p className="rounded border border-yellow-600 p-2 text-xs text-yellow-500">
              Chưa có Worker nào đang bật nhận việc dựng video. Việc sẽ chờ tới khi có: cập nhật
              MARIS (git pull, pnpm install, pnpm build) rồi chạy lại Worker trên máy có FFmpeg.
            </p>
          )}
          <p className="text-xs text-muted">
            Các đoạn được nối theo thứ tự từ trên xuống. Để trống “Từ” là lấy từ đầu video, để trống
            “Đến” là lấy tới hết. Tối đa {ASSEMBLE_LIMITS.clipsMax} đoạn, tổng dài không quá{' '}
            {ASSEMBLE_LIMITS.totalMaxSec / 60} phút. Bản này nối thẳng các đoạn, chưa có hiệu ứng
            chuyển cảnh và chữ trên video.
          </p>
          {rows.length > 0 && (
            <ol className="grid gap-2">
              {rows.map((r, i) => (
                <li
                  key={r.key}
                  className="flex flex-wrap items-center gap-2 rounded border border-line p-2"
                >
                  <span className="w-14 text-xs text-muted">Đoạn {i + 1}</span>
                  <select
                    aria-label={`Video của đoạn ${i + 1}`}
                    className={`${inputCls} !w-auto min-w-40 max-w-xs flex-1`}
                    value={r.assetId}
                    onChange={(e) => change(r.key, { assetId: e.target.value })}
                  >
                    <option value="">Chọn video…</option>
                    {videos.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.title}
                      </option>
                    ))}
                  </select>
                  <label className="flex items-center gap-1">
                    Từ
                    <input
                      className={`${inputCls} !w-20`}
                      placeholder="0:00"
                      value={r.start}
                      onChange={(e) => change(r.key, { start: e.target.value })}
                    />
                  </label>
                  <label className="flex items-center gap-1">
                    Đến
                    <input
                      className={`${inputCls} !w-20`}
                      placeholder="hết"
                      value={r.end}
                      onChange={(e) => change(r.key, { end: e.target.value })}
                    />
                  </label>
                  <button
                    type="button"
                    className={`${btnGhostCls} px-2 py-0.5 text-xs`}
                    onClick={() => move(i, -1)}
                    disabled={i === 0}
                    aria-label={`Đưa đoạn ${i + 1} lên`}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className={`${btnGhostCls} px-2 py-0.5 text-xs`}
                    onClick={() => move(i, 1)}
                    disabled={i === rows.length - 1}
                    aria-label={`Đưa đoạn ${i + 1} xuống`}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className={`${btnGhostCls} px-2 py-0.5 text-xs`}
                    onClick={() => setRows((cur) => cur.filter((x) => x.key !== r.key))}
                  >
                    Bỏ
                  </button>
                </li>
              ))}
            </ol>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={btnGhostCls}
              onClick={() => add('')}
              disabled={rows.length >= ASSEMBLE_LIMITS.clipsMax}
            >
              + Thêm đoạn
            </button>
            {canAddSelected && (
              <button
                type="button"
                className={btnGhostCls}
                onClick={() => add(selected.id)}
                disabled={rows.length >= ASSEMBLE_LIMITS.clipsMax}
              >
                + Thêm video đang mở: {selected.title}
              </button>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              Khung hình
              <select
                className={`${inputCls} mt-1`}
                value={preset}
                onChange={(e) => setPreset(e.target.value as VideoPreset)}
              >
                {VIDEO_PRESETS.map((p) => (
                  <option key={p} value={p}>
                    {p === 'original'
                      ? 'Theo khung của đoạn đầu tiên'
                      : `${IMAGE_PRESET_INFO[p].label} (${IMAGE_PRESET_INFO[p].hint})`}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Khi đoạn khác khung
              <select
                className={`${inputCls} mt-1`}
                value={fit}
                onChange={(e) => setFit(e.target.value as (typeof IMAGE_FITS)[number])}
              >
                {IMAGE_FITS.map((f) => (
                  <option key={f} value={f}>
                    {IMAGE_FIT_LABEL[f].replace(/ảnh/g, 'hình')}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Nhạc nền (tệp âm thanh hoặc video trong kho này)
              <select
                className={`${inputCls} mt-1`}
                value={music}
                onChange={(e) => setMusic(e.target.value)}
              >
                <option value="">Không dùng nhạc nền</option>
                {audios.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title}
                  </option>
                ))}
                {videos.length > 0 && (
                  <optgroup label="Lấy tiếng của một video">
                    {videos.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.title}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </label>
            <label>
              Chất lượng
              <select
                className={`${inputCls} mt-1`}
                value={quality}
                onChange={(e) => setQuality(e.target.value as (typeof VIDEO_QUALITIES)[number])}
              >
                {VIDEO_QUALITIES.map((q) => (
                  <option key={q} value={q}>
                    {VIDEO_QUALITY_LABEL[q]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Tiếng gốc của các đoạn: {clipPct === 0 ? 'tắt' : `${clipPct}%`}
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                className="mt-1 w-full"
                value={clipPct}
                onChange={(e) => setClipPct(Number(e.target.value))}
              />
            </label>
            {music && (
              <label>
                Âm lượng nhạc nền: {musicPct}%
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  className="mt-1 w-full"
                  value={musicPct}
                  onChange={(e) => setMusicPct(Number(e.target.value))}
                />
              </label>
            )}
            <label className="sm:col-span-2">
              Tên video mới (để trống thì đặt theo đoạn đầu tiên)
              <input
                className={`${inputCls} mt-1`}
                maxLength={160}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
          </div>
          {music && (
            <p className="text-xs text-muted">
              Nhạc ngắn hơn video thì tự lặp lại và nhỏ dần ở cuối. Chỉ dùng nhạc anh/chị có quyền
              sử dụng.
            </p>
          )}
          {problem && <p className="text-xs text-danger">{problem}</p>}
          <div>
            <button type="submit" className={btnCls} disabled={busy || rows.length === 0}>
              {busy ? 'Đang gửi…' : 'Dựng video'}
            </button>
          </div>
          {data && data.assemblies.length > 0 && (
            <ul className="mt-2 grid gap-2">
              {data.assemblies.map((a) => (
                <li key={a.id} className="rounded border border-line p-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`rounded border px-1.5 py-0.5 ${STATUS_CLS[a.status]}`}>
                      {WORKER_JOB_STATUS_LABEL[a.status]}
                      {a.status === 'running' ? ` ${a.progress}%` : ''}
                    </span>
                    <span>{a.title}</span>
                    <span className="text-muted">
                      {new Date(a.createdAt).toLocaleString('vi-VN')}
                      {a.deviceName ? ` · ${a.deviceName}` : ''}
                      {a.musicAssetId ? ' · có nhạc nền' : ''}
                    </span>
                    {MOVING.includes(a.status) && !a.cancelRequested && (
                      <button
                        type="button"
                        className={`${btnGhostCls} px-2 py-0.5 text-xs`}
                        onClick={() => cancel(a.id)}
                      >
                        Hủy
                      </button>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {a.clips
                      .map((c, i) => `${i + 1}. ${c.title ?? 'Video đã xóa'} (${span(c)})`)
                      .join(' · ')}
                  </p>
                  {a.status === 'running' && a.progressNote && (
                    <p className="mt-1 text-xs text-muted">{a.progressNote}</p>
                  )}
                  {a.status === 'queued' && (
                    <p className="mt-1 text-xs text-muted">Đang chờ một Worker nhận việc.</p>
                  )}
                  {a.errorMessage && <p className="mt-1 text-xs text-danger">{a.errorMessage}</p>}
                  {a.output && (
                    <p className="mt-1 text-xs">
                      <Link
                        className="text-accent underline"
                        href={`/content/items?open=${a.output.itemId}`}
                      >
                        Mở video “{a.output.title}” để xem và duyệt
                      </Link>{' '}
                      <span className="text-muted">({ITEM_STATUS_LABEL[a.output.status]})</span>
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </form>
      )}
    </Panel>
  );
}
