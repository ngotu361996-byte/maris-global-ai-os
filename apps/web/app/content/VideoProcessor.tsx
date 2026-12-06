'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  IMAGE_FIT_LABEL,
  IMAGE_FITS,
  IMAGE_PRESET_INFO,
  ITEM_STATUS_LABEL,
  LOGO_POSITION_LABEL,
  LOGO_POSITIONS,
  MEDIA_LIMITS,
  SUBTITLE_LANGUAGE_LABEL,
  SUBTITLE_POSITION_LABEL,
  SUBTITLE_POSITIONS,
  SUBTITLE_SIZE_LABEL,
  SUBTITLE_SIZES,
  SUBTITLE_SOURCE_LABEL,
  VIDEO_COLOR_LABEL,
  VIDEO_COLORS,
  VIDEO_PRESETS,
  VIDEO_QUALITIES,
  VIDEO_QUALITY_LABEL,
  VOICE_MIX_LABEL,
  VOICE_MIXES,
  type AssetResponse,
  type FolderResponse,
  type ItemResponse,
  type MediaJobResponse,
  type MediaJobsResponse,
  type SubtitlesResponse,
  type SubtitleStyle,
  type VideoCover,
  type VideoPreset,
} from '@maris/contracts';
import { btnCls, inputCls } from '@/components/ui';
import { HintNote, HintSpot, hintRing, useToolHint, type ToolHint } from './tool-hint';
import { api } from '@/lib/api';
import { CoverPicker } from './CoverPicker';
import { LocalizeBox } from './LocalizeBox';
import { clock, ScenePicker } from './ScenePicker';
import { MediaJobList } from './MediaJobList';

/** The steps of the Creative Director's plan that are done in this frame. */
export const VIDEO_HINT_TOOLS = [
  'vid.cover_text',
  'vid.reframe',
  'vid.stabilize_color',
  'vid.localize',
] as const;

/** "1:05", "65" or "1:02:03" in seconds; empty is null; anything else is NaN. */
export function parseClock(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(s)) return NaN;
  return s.split(':').reduce((acc, part) => acc * 60 + Number(part), 0);
}

/**
 * Video processing for one source video (spec Part 12): keep a part of it, make it in the chosen
 * aspect ratios, clean it up, add the logo and a voice-over, and take a cover picture. A Media
 * Worker with FFmpeg makes one new video item (draft) per ratio.
 */
export function VideoProcessor({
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
  const [data, setData] = useState<MediaJobsResponse | null>(null);
  const [folders, setFolders] = useState<FolderResponse[]>([]);
  const [logos, setLogos] = useState<AssetResponse[]>([]);
  const [voices, setVoices] = useState<ItemResponse[]>([]);
  const [presets, setPresets] = useState<VideoPreset[]>(['story']);
  const [logoId, setLogoId] = useState('');
  const [voiceId, setVoiceId] = useState('');
  const [musics, setMusics] = useState<AssetResponse[]>([]);
  const [musicId, setMusicId] = useState('');
  const [musicPct, setMusicPct] = useState(35);
  const [duck, setDuck] = useState(true);
  const [cover, setCover] = useState(true);
  const [subtitles, setSubtitles] = useState<SubtitlesResponse['subtitles']>([]);
  const [subtitleId, setSubtitleId] = useState('');
  const [covers, setCovers] = useState<VideoCover[]>([]);
  const [subPos, setSubPos] = useState<SubtitleStyle['position']>('bottom');
  const [cutFrom, setCutFrom] = useState('');
  const [cutTo, setCutTo] = useState('');
  const [busy, setBusy] = useState(false);
  // A one-run localization may send this form itself when it ends (Sprint 90).
  const formRef = useRef<HTMLFormElement>(null);
  const [autoRender, setAutoRender] = useState(false);
  const autoRef = useRef(false);
  autoRef.current = autoRender;
  const [pendingAuto, setPendingAuto] = useState<{
    subtitleId: string | null;
    voiceItemId: string | null;
  } | null>(null);
  // The plan's step ticks its box in the form, or opens the picker of areas to cover.
  const [openCovers, setOpenCovers] = useState(0);
  const [ticked, setTicked] = useState<'stabilize' | 'reframe' | null>(null);
  const plan = useToolHint<HTMLElement>(
    hint,
    VIDEO_HINT_TOOLS,
    (h) => {
      if (h.tool === 'vid.cover_text') setOpenCovers(h.at);
      else if (h.tool !== 'vid.localize')
        setTicked(h.tool === 'vid.reframe' ? 'reframe' : 'stabilize');
    },
    // Done far below the top of this long frame. Not the reframe: its ratios are at the top.
    VIDEO_HINT_TOOLS.filter((t) => t !== 'vid.reframe'),
  );

  const load = useCallback(
    () =>
      api<MediaJobsResponse>(`/content/assets/${asset.id}/media-jobs`)
        .then(setData)
        .catch(() => {}),
    [asset.id],
  );
  useEffect(() => {
    void load();
    api<FolderResponse[]>('/content/folders?library=output')
      .then(setFolders)
      .catch(() => {});
    api<AssetResponse[]>('/content/assets?kind=image&limit=200')
      .then(setLogos)
      .catch(() => {});
  }, [load]);
  // Music uploaded while this frame is open appears without a reload. A video of the library
  // may be the music too, for its sound (music is often kept as an .mp4).
  const loadMusics = useCallback(
    () =>
      Promise.all([
        api<AssetResponse[]>('/content/assets?kind=audio&limit=200'),
        api<AssetResponse[]>('/content/assets?kind=video&limit=200'),
      ])
        .then(([a, v]) => setMusics([...a, ...v]))
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    void loadMusics();
    const t = setInterval(() => void loadMusics(), 10_000);
    return () => clearInterval(t);
  }, [loadMusics]);
  // A voice track made from a subtitle below (“Lồng tiếng”) appears here without a reload.
  const loadVoices = useCallback(
    () =>
      api<ItemResponse[]>('/content/items?kind=audio&limit=200')
        .then(setVoices)
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    void loadVoices();
    const t = setInterval(() => void loadVoices(), 10_000);
    return () => clearInterval(t);
  }, [loadVoices]);

  // Subtitles become ready while this page is open (speech, AI translation): read them again
  // now and then, and whenever the list is opened.
  const loadSubtitles = useCallback(
    () =>
      api<SubtitlesResponse>(`/content/assets/${asset.id}/subtitles`)
        .then((r) => setSubtitles(r.subtitles.filter((x) => x.status === 'ready')))
        .catch(() => {}),
    [asset.id],
  );
  useEffect(() => {
    void loadSubtitles();
    const t = setInterval(() => void loadSubtitles(), 10_000);
    return () => clearInterval(t);
  }, [loadSubtitles]);

  const active = data?.jobs.some((j) => j.status === 'queued' || j.status === 'running');
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => void load(), 2000);
    return () => clearInterval(t);
  }, [active, load]);

  const tooBig = (asset.file?.sizeBytes ?? 0) > MEDIA_LIMITS.videoMaxMb * 1024 * 1024;
  const blocked =
    asset.rightsStatus === 'restricted'
      ? 'Video này được đánh dấu “Không được dùng” nên không xử lý được.'
      : tooBig
        ? `Video lớn hơn ${MEDIA_LIMITS.videoMaxMb} MB.`
        : asset.archivedAt
          ? 'Video đã được lưu trữ.'
          : null;
  const usableLogos = logos.filter(
    (l) => l.kind === 'image' && l.file && !l.archivedAt && l.rightsStatus !== 'restricted',
  );
  const usableMusics = musics.filter(
    (m) => m.id !== asset.id && m.file && !m.archivedAt && m.rightsStatus !== 'restricted',
  );
  const musicFiles = usableMusics.filter((m) => m.kind === 'audio');
  const musicVideos = usableMusics.filter((m) => m.kind === 'video');
  const usableVoices = voices.filter(
    (v) => v.currentVersion > 0 && v.status !== 'rejected' && v.status !== 'archived',
  );

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const start = parseClock(String(f.get('start') ?? ''));
    const end = parseClock(String(f.get('end') ?? ''));
    const at = parseClock(String(f.get('coverAt') ?? ''));
    if ([start, end, at].some((n) => Number.isNaN(n)))
      return onError(new Error('Thời điểm ghi dạng giây (65) hoặc phút:giây (1:05)'));
    setBusy(true);
    try {
      await api<MediaJobResponse>(`/content/assets/${asset.id}/process-video`, {
        method: 'POST',
        body: JSON.stringify({
          presets,
          fit: f.get('fit'),
          background: f.get('background'),
          startSec: start ?? 0,
          endSec: end,
          logoAssetId: logoId || null,
          logo: {
            position: f.get('position') ?? 'bottom-right',
            sizePct: Number(f.get('sizePct') ?? 15),
            opacity: Number(f.get('opacity') ?? 100) / 100,
            marginPct: Number(f.get('marginPct') ?? 3),
          },
          voiceItemId: voiceId || null,
          voiceMix: f.get('voiceMix') ?? 'mix',
          originalVolume: Number(f.get('originalVolume') ?? 25) / 100,
          musicAssetId: musicId || null,
          musicVolume: musicPct / 100,
          duckMusic: duck,
          denoise: f.get('denoise') === 'on',
          sharpen: f.get('sharpen') === 'on',
          stabilize: f.get('stabilize') === 'on',
          reframe: f.get('reframe') === 'on',
          color: f.get('color') ?? 'none',
          cutSilence: f.get('cutSilence') === 'on',
          quality: f.get('quality'),
          coverAtSec: cover ? (at ?? 1) : null,
          folderId: String(f.get('folderId') ?? '') || null,
          targetDeviceId: String(f.get('device') ?? '') || null,
          subtitleId: subtitleId || null,
          covers,
          subtitleStyle: {
            size: f.get('subtitleSize') ?? 'medium',
            // On the covered area only while there is one.
            position: subPos === 'cover' && covers.length === 0 ? 'bottom' : subPos,
          },
        }),
      });
      await load();
      onDone(
        'Đã giao việc cho Media Worker. Mỗi tỉ lệ khung hình sẽ thành một video (bản nháp) để bạn xem và duyệt. Video dài có thể mất vài phút.',
      );
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  }

  // The run's subtitle and voice are in the form now: send it, once.
  useEffect(() => {
    if (!pendingAuto || busy) return;
    if (pendingAuto.subtitleId && subtitleId !== pendingAuto.subtitleId) return;
    if (pendingAuto.voiceItemId && voiceId !== pendingAuto.voiceItemId) return;
    setPendingAuto(null);
    formRef.current?.requestSubmit();
  }, [pendingAuto, subtitleId, voiceId, busy]);

  async function cancel(id: string) {
    try {
      await api(`/content/media-jobs/${id}/cancel`, { method: 'POST', body: '{}' });
      await load();
    } catch (err) {
      onError(err);
    }
  }

  const online = data?.workers.filter((w) => w.online) ?? [];
  const voice = usableVoices.find((v) => v.id === voiceId);
  return (
    <section
      ref={plan.ref}
      className={`mb-4 rounded-md border border-line p-3 ${plan.mine ? hintRing : ''}`}
    >
      <h3 className="mb-2 font-semibold">Xử lý video</h3>
      {plan.mine && (
        <HintNote
          hint={plan.mine}
          filled={
            plan.mine.tool === 'vid.cover_text'
              ? 'Đã mở phần “Che chữ cũ trên video”: bấm “AI tự tìm chữ cũ” hoặc tự khoanh vùng.'
              : plan.mine.tool === 'vid.localize'
                ? 'Ở phần “Làm bản theo ngôn ngữ (tự động)”: chọn ngôn ngữ rồi bấm nút của phần đó.'
                : plan.mine.tool === 'vid.reframe'
                  ? 'Chọn tỉ lệ khung hình ngay dưới đây; ô “Khung hình bám theo chủ thể” ở phía dưới đã được đánh dấu sẵn.'
                  : 'Đã đánh dấu sẵn ô tương ứng ở dưới.'
          }
        />
      )}
      {blocked ? (
        <p className="text-sm text-muted">{blocked}</p>
      ) : (
        <form ref={formRef} onSubmit={submit} className="grid gap-3 text-sm">
          {data && online.length === 0 && (
            <p className="rounded border border-yellow-600 p-2 text-xs text-yellow-500">
              Chưa có Worker nào đang bật nhận việc xử lý video. Việc sẽ chờ tới khi có: cài FFmpeg
              trên một máy (winget install --id Gyan.FFmpeg -e), cập nhật MARIS Worker bản 0.19 trở
              lên rồi chạy lại nó.
            </p>
          )}
          <fieldset>
            <legend className="mb-1">Tỉ lệ khung hình cần làm</legend>
            <div className="grid gap-1 sm:grid-cols-2">
              {VIDEO_PRESETS.map((p) => (
                <label key={p} className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={presets.includes(p)}
                    onChange={(e) =>
                      setPresets((cur) =>
                        e.target.checked ? [...cur, p] : cur.filter((x) => x !== p),
                      )
                    }
                  />
                  <span>
                    {IMAGE_PRESET_INFO[p].label}
                    {IMAGE_PRESET_INFO[p].width
                      ? ` (${IMAGE_PRESET_INFO[p].width}×${IMAGE_PRESET_INFO[p].height})`
                      : ''}
                    <span className="block text-xs text-muted">
                      {p === 'original' ? 'Giữ khung hình gốc' : IMAGE_PRESET_INFO[p].hint}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <ScenePicker
            asset={asset}
            onError={onError}
            onPick={(cut) => {
              setCutFrom(cut && cut.start > 0 ? clock(cut.start) : '');
              setCutTo(cut && cut.end !== null ? clock(cut.end) : '');
            }}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              Cắt từ (giây hoặc phút:giây)
              <input
                name="start"
                placeholder="0:00"
                className={inputCls}
                value={cutFrom}
                onChange={(e) => setCutFrom(e.target.value)}
              />
            </label>
            <label>
              Đến (để trống là tới hết)
              <input
                name="end"
                placeholder="hết video"
                className={inputCls}
                value={cutTo}
                onChange={(e) => setCutTo(e.target.value)}
              />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              Cách đưa vào khung
              <select name="fit" className={inputCls} defaultValue="cover">
                {IMAGE_FITS.map((f) => (
                  <option key={f} value={f}>
                    {IMAGE_FIT_LABEL[f].replace('ảnh', 'hình')}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Màu nền
              <input
                name="background"
                type="color"
                defaultValue="#000000"
                aria-label="Màu nền"
                className="mt-1 block h-9 w-16 cursor-pointer rounded border border-line bg-transparent p-1"
              />
            </label>
          </div>
          <label>
            Logo thương hiệu
            <select className={inputCls} value={logoId} onChange={(e) => setLogoId(e.target.value)}>
              <option value="">Không gắn logo</option>
              {usableLogos.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title}
                </option>
              ))}
            </select>
          </label>
          {logoId && (
            <div className="grid gap-3 sm:grid-cols-4">
              <label>
                Vị trí
                <select name="position" className={inputCls} defaultValue="bottom-right">
                  {LOGO_POSITIONS.map((p) => (
                    <option key={p} value={p}>
                      {LOGO_POSITION_LABEL[p]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Rộng (% khung)
                <input
                  name="sizePct"
                  type="number"
                  min={5}
                  max={40}
                  defaultValue={15}
                  className={inputCls}
                />
              </label>
              <label>
                Độ đậm (%)
                <input
                  name="opacity"
                  type="number"
                  min={10}
                  max={100}
                  defaultValue={100}
                  className={inputCls}
                />
              </label>
              <label>
                Cách mép (%)
                <input
                  name="marginPct"
                  type="number"
                  min={0}
                  max={10}
                  defaultValue={3}
                  className={inputCls}
                />
              </label>
            </div>
          )}
          <HintSpot hint={plan.mine} tools={['vid.localize']}>
            <LocalizeBox
              asset={asset}
              onError={onError}
              autoRender={autoRender}
              onAutoRender={setAutoRender}
              onReady={(made) => {
                if (made.ended && autoRef.current)
                  setPendingAuto({ subtitleId: made.subtitleId, voiceItemId: made.voiceItemId });
                // The lists are read again first, so the new subtitle and voice track are in them.
                const pick = (now: string, id: string | null) =>
                  id && (made.fresh || !now) ? id : now;
                void loadSubtitles().then(() => setSubtitleId((now) => pick(now, made.subtitleId)));
                void loadVoices().then(() => setVoiceId((now) => pick(now, made.voiceItemId)));
              }}
            />
          </HintSpot>
          <label>
            Giọng đọc lồng vào
            <select
              className={inputCls}
              value={voiceId}
              onFocus={() => void loadVoices()}
              onChange={(e) => setVoiceId(e.target.value)}
            >
              <option value="">Không lồng giọng đọc</option>
              {usableVoices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.title} ({ITEM_STATUS_LABEL[v.status]})
                </option>
              ))}
            </select>
            <span className="text-xs text-muted">
              Để lồng tiếng theo phụ đề: bấm “Lồng tiếng” ở một bản phụ đề trong khung Phụ đề ở
              trên, rồi chọn bản giọng đọc đó ở đây và chọn “Thay hẳn tiếng gốc”. Hoặc tạo giọng đọc
              AI từ một kịch bản ở Kho thành phẩm (nút “Giọng đọc AI”).
            </span>
          </label>
          {voice && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                Tiếng gốc của video
                <select name="voiceMix" className={inputCls} defaultValue="mix">
                  {VOICE_MIXES.map((m) => (
                    <option key={m} value={m}>
                      {VOICE_MIX_LABEL[m]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Âm lượng tiếng gốc khi trộn (%)
                <input
                  name="originalVolume"
                  type="number"
                  min={0}
                  max={100}
                  defaultValue={25}
                  className={inputCls}
                />
              </label>
            </div>
          )}
          <label className="block">
            Nhạc nền (tệp âm thanh hoặc video trong kho này)
            <select
              className={inputCls}
              value={musicId}
              onFocus={() => void loadMusics()}
              onChange={(e) => setMusicId(e.target.value)}
            >
              <option value="">Không dùng nhạc nền</option>
              {musicFiles.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))}
              {musicVideos.length > 0 && (
                <optgroup label="Lấy tiếng của một video">
                  {musicVideos.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            <span className="text-xs text-muted">
              {musicFiles.length === 0
                ? 'Kho chưa có tệp nhạc nào: tải một tệp nhạc (mp3, wav, m4a) lên kho này, nó sẽ tự hiện ở đây. '
                : ''}
              Nhạc ngắn hơn video thì tự lặp lại và nhỏ dần ở cuối. Bài nhạc to hay nhỏ đều được đưa
              về cùng một độ to trước khi trộn. Chỉ dùng nhạc anh/chị có quyền dùng.
            </span>
          </label>
          {musicId && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                Âm lượng nhạc nền: {musicPct}%
                <input
                  type="range"
                  min={5}
                  max={100}
                  step={5}
                  className="mt-1 w-full"
                  value={musicPct}
                  onChange={(e) => setMusicPct(Number(e.target.value))}
                />
              </label>
              {voice && (
                <label className="flex items-center gap-2 self-end">
                  <input
                    type="checkbox"
                    checked={duck}
                    onChange={(e) => setDuck(e.target.checked)}
                  />
                  Nhạc nền tự nhỏ lại khi có giọng đọc
                </label>
              )}
            </div>
          )}
          <HintSpot hint={plan.mine} tools={['vid.cover_text']}>
            <CoverPicker
              asset={asset}
              covers={covers}
              onChange={setCovers}
              onError={onError}
              openAt={openCovers}
              // Old text the AI found is covered, so the new subtitles take its place.
              onFound={() => setSubPos('cover')}
            />
          </HintSpot>
          <div className="grid gap-3 sm:grid-cols-3">
            <label>
              In phụ đề lên video
              <select
                className={inputCls}
                value={subtitleId}
                onFocus={() => void loadSubtitles()}
                onChange={(e) => setSubtitleId(e.target.value)}
              >
                <option value="">Không in phụ đề</option>
                {subtitles.map((x) => (
                  <option key={x.id} value={x.id}>
                    {/* The language first: titles of one video's subtitles look alike. */}
                    {x.language ? SUBTITLE_LANGUAGE_LABEL[x.language] : 'Chưa rõ ngôn ngữ'} ·{' '}
                    {SUBTITLE_SOURCE_LABEL[x.source]} · {x.cueCount} dòng
                  </option>
                ))}
              </select>
            </label>
            {subtitleId && (
              <>
                <label>
                  Cỡ chữ
                  <select name="subtitleSize" className={inputCls} defaultValue="medium">
                    {SUBTITLE_SIZES.map((x) => (
                      <option key={x} value={x}>
                        {SUBTITLE_SIZE_LABEL[x]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Vị trí
                  <select
                    className={inputCls}
                    value={subPos === 'cover' && covers.length === 0 ? 'bottom' : subPos}
                    onChange={(e) => setSubPos(e.target.value as SubtitleStyle['position'])}
                  >
                    {SUBTITLE_POSITIONS.map((x) => (
                      <option key={x} value={x} disabled={x === 'cover' && covers.length === 0}>
                        {SUBTITLE_POSITION_LABEL[x]}
                        {x === 'cover' && covers.length === 0 ? ' (cần có vùng che)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
          </div>
          {/* The box this step ticks is right below. */}
          <HintSpot hint={plan.mine} tools={['vid.stabilize_color']} />
          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2">
              <input type="checkbox" name="denoise" /> Giảm nhiễu
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="sharpen" /> Tăng độ nét
            </label>
            <label
              className="flex items-center gap-2"
              title="Làm hình bớt rung cho video quay cầm tay. Hình được phóng to một chút để giấu mép, và việc chạy lâu hơn vì video được xem hai lượt"
            >
              <input
                type="checkbox"
                name="stabilize"
                key={`stabilize-${ticked}`}
                defaultChecked={ticked === 'stabilize'}
              />{' '}
              Chống rung
            </label>
            <label
              className="flex items-center gap-2"
              title="Khi đổi khung (ví dụ video ngang sang dọc) và cắt cho vừa khung: phần hình được giữ lại đi theo nơi có chuyển động thay vì luôn ở giữa. Không dùng AI nhận dạng người nên có thể chưa đúng với mọi video"
            >
              <input
                type="checkbox"
                name="reframe"
                key={`reframe-${ticked}`}
                defaultChecked={ticked === 'reframe'}
              />{' '}
              Khung hình bám theo chủ thể
            </label>
            <label className="flex items-center gap-2">
              Màu sắc
              <select name="color" defaultValue="none" className={`${inputCls} !w-auto`}>
                {VIDEO_COLORS.map((c) => (
                  <option key={c} value={c}>
                    {VIDEO_COLOR_LABEL[c]}
                  </option>
                ))}
              </select>
            </label>
            <label
              className="flex items-center gap-2"
              title="Bỏ các đoạn không có tiếng dài hơn 0,7 giây; phụ đề in lên video tự dời theo. Khi có giọng đọc: bỏ các quãng trống giữa những câu đọc"
            >
              <input type="checkbox" name="cutSilence" /> Cắt khoảng lặng
              {voiceId ? <span className="text-xs text-muted">(theo giọng đọc)</span> : null}
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={cover} onChange={(e) => setCover(e.target.checked)} />{' '}
              Làm ảnh bìa (thumbnail)
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            {cover && (
              <label>
                Ảnh bìa lấy ở giây
                <input name="coverAt" placeholder="0:01" className={inputCls} />
              </label>
            )}
            <label>
              Chất lượng
              <select name="quality" className={inputCls} defaultValue="standard">
                {VIDEO_QUALITIES.map((q) => (
                  <option key={q} value={q}>
                    {VIDEO_QUALITY_LABEL[q]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Lưu vào thư mục
              <select name="folderId" className={inputCls} defaultValue="">
                <option value="">(Không có thư mục)</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Máy xử lý
              <select name="device" className={inputCls} defaultValue="">
                <option value="">Máy nào rảnh</option>
                {data?.workers.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                    {w.online ? '' : ' (đang tắt)'}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div>
            <button className={btnCls} disabled={busy || presets.length === 0}>
              {busy ? 'Đang giao việc…' : `Xử lý ${presets.length} video`}
            </button>
          </div>
        </form>
      )}
      {data && <MediaJobList jobs={data.jobs} onCancel={cancel} />}
    </section>
  );
}
