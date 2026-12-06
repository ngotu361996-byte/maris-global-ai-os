'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ASSEMBLED_CHECK,
  AUTO_VIDEO,
  AUTO_VIDEO_STEP_LABEL,
  AUTO_VIDEO_STEPS,
  LOCALIZATION_VOICES,
  STORYBOARD,
  SUBTITLE_LANGUAGE_LABEL,
  SUBTITLE_LANGUAGES,
  VIDEO_COVERS_MAX,
  VOICE_INFO,
  autoVideoAssembly,
  autoVideoLines,
  type AssembliesResponse,
  type AssemblyResponse,
  type AssetResponse,
  type AutoVideoStep,
  type ItemDetailResponse,
  type StoryboardReadResponse,
  type StoryboardScenesResponse,
  type StoryboardScriptResponse,
  type SubtitleLanguage,
  type SubtitlesResponse,
  type TextSearchesResponse,
  type VideoAnalysesResponse,
  type VideoCover,
} from '@maris/contracts';
import { btnCls, btnGhostCls, inputCls } from '@/components/ui';
import { api, fileUrl, uploadTo } from '@/lib/api';
import { frameSheet } from '@/lib/video-frames';
import { oldSearch } from './AssembleCovers';
import { logoCorner } from './AssembleLook';
import { shortTitle } from './AssembleSubtitles';

type Voice = (typeof LOCALIZATION_VOICES)[number];
type State = 'wait' | 'doing' | 'done' | 'failed';
const LENGTHS = [15, 30, 45, 60] as const;
const MOVING = ['queued', 'running'];
const GONE = ['failed', 'cancelled'];
const usable = (a: AssetResponse) => !!a.file && !a.archivedAt && a.rightsStatus !== 'restricted';

/** What a run keeps in the browser, so a run cut off goes on without paying twice. */
interface Kept {
  /** The videos and settings the work below was made for. */
  key: string;
  lines?: string[];
  read?: StoryboardReadResponse;
  board?: StoryboardScenesResponse;
  assemblyId?: string;
}
const keptName = (ids: string[]) => `maris.autovideo.${[...ids].sort().join(',')}`;
function load<T>(name: string): T | null {
  try {
    const raw = window.localStorage.getItem(name);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function store(name: string, value: unknown) {
  try {
    if (value === null) window.localStorage.removeItem(name);
    else window.localStorage.setItem(name, JSON.stringify(value));
  } catch {
    // Storage off or full: the run goes on, it just cannot be picked up again.
  }
}
const PREFS = 'maris.autovideo.prefs';
interface Prefs {
  voice?: Voice;
  music?: string;
  logo?: string;
}

class Stopped extends Error {}

/**
 * Làm video tự động (Sprint 119, chosen by the owner): one button does every step of the assembly
 * form for the videos ticked. AI looks at them, writes and reads the script, picks the scenes,
 * erases the old text and assembles the video, then checks what it made. Each step is an
 * ordinary call of the form, so what it makes can be opened and changed there.
 */
export function AutoVideo({
  asset,
  onDone,
}: {
  asset: AssetResponse;
  onDone: (message: string) => void;
}) {
  const [videos, setVideos] = useState<AssetResponse[]>([]);
  const [audios, setAudios] = useState<AssetResponse[]>([]);
  const [images, setImages] = useState<AssetResponse[]>([]);
  const [everything, setEverything] = useState(false);
  const [picked, setPicked] = useState<string[]>([asset.id]);
  const [goal, setGoal] = useState('');
  const [targetSec, setTargetSec] = useState<number>(STORYBOARD.targetSecDefault);
  const [language, setLanguage] = useState<SubtitleLanguage>('vi');
  const [voice, setVoice] = useState<Voice>(AUTO_VIDEO.voiceDefault as Voice);
  const [music, setMusic] = useState('');
  const [logo, setLogo] = useState('');
  const [running, setRunning] = useState(false);
  const [states, setStates] = useState<Partial<Record<AutoVideoStep, State>>>({});
  const [notes, setNotes] = useState<Partial<Record<AutoVideoStep, string>>>({});
  const [made, setMade] = useState<{ itemId: string; title: string } | null>(null);
  const stop = useRef(false);

  useEffect(() => {
    const prefs = load<Prefs>(PREFS) ?? {};
    if (prefs.voice && LOCALIZATION_VOICES.includes(prefs.voice)) setVoice(prefs.voice);
    if (prefs.music) setMusic(prefs.music);
    if (prefs.logo) setLogo(prefs.logo);
    const list = (kind: string) =>
      api<AssetResponse[]>(`/content/assets?kind=${kind}&limit=200`)
        .then((l) => l.filter(usable))
        .catch(() => []);
    void list('video').then(setVideos);
    void list('audio').then((l) => {
      setAudios(l);
      setMusic((m) => (m && l.some((a) => a.id === m) ? m : ''));
    });
    void list('image').then((l) => {
      setImages(l);
      // The owner's logo by default (asked for on 2026-12-06): the one chosen before, or else an
      // image of the library named as a logo.
      setLogo((g) =>
        g && l.some((a) => a.id === g)
          ? g
          : (l.find((a) => /logo/i.test(`${a.title} ${a.tags.join(' ')}`))?.id ?? ''),
      );
    });
  }, []);
  useEffect(() => {
    store(PREFS, { voice, music, logo } satisfies Prefs);
  }, [voice, music, logo]);

  // The videos of the same folder are those of the same product, most of the time.
  const shown = useMemo(() => {
    const same = videos.filter((v) => v.folderId === asset.folderId);
    const list = everything || !asset.folderId ? videos : same;
    return list.some((v) => v.id === asset.id) ? list : [asset, ...list];
  }, [videos, everything, asset]);
  const titleOf = (id: string) =>
    videos.find((v) => v.id === id)?.title ?? (id === asset.id ? asset.title : 'Video');
  const voices = LOCALIZATION_VOICES.filter(
    (v) => v === 'auto' || language === 'vi' || !VOICE_INFO[v].azure,
  );

  const mark = (step: AutoVideoStep, state: State, note?: string) => {
    setStates((s) => ({ ...s, [step]: state }));
    if (note !== undefined) setNotes((n) => ({ ...n, [step]: note }));
  };
  const pause = (ms: number) =>
    new Promise<void>((resolve, reject) =>
      setTimeout(() => (stop.current ? reject(new Stopped()) : resolve()), ms),
    );

  /**
   * Every video split into scenes and described, searched for old text, and heard where a worker
   * can listen; each sent once when it has not been. The old text found, by video.
   */
  async function look(ids: string[]): Promise<Record<string, VideoCover[]>> {
    const sent = new Set<string>();
    const described = new Set<string>();
    const covers: Record<string, VideoCover[]> = {};
    const lost: string[] = [];
    for (;;) {
      const lines: string[] = [];
      let waiting = false;
      let noWorker = false;
      for (const [n, id] of ids.entries()) {
        const name = `Video ${n + 1}`;
        // Scenes, then their description.
        let a = await api<VideoAnalysesResponse>(`/content/assets/${id}/analyze`);
        if (!a.analysis || GONE.includes(a.analysis.status)) {
          if (sent.has(`a${id}`))
            throw new Error(
              `${name} chưa chia cảnh được${a.analysis?.errorMessage ? `: ${a.analysis.errorMessage}` : ''}.`,
            );
          sent.add(`a${id}`);
          await api(`/content/assets/${id}/analyze`, { method: 'POST', body: '{}' });
          a = await api<VideoAnalysesResponse>(`/content/assets/${id}/analyze`);
        }
        const an = a.analysis!;
        let scenes = 'xong';
        if (MOVING.includes(an.status)) {
          waiting = true;
          scenes = `${an.progress}%`;
          if (!a.workers.some((w) => w.online)) noWorker = true;
        } else if (!an.notes) {
          if (!described.has(id)) {
            described.add(id);
            // One AI call that answers within the request.
            await api(`/content/assets/${id}/analyze/describe`, { method: 'POST', body: '{}' });
          }
          waiting = true;
          scenes = 'đang mô tả';
        }
        // Old text and logos.
        let t = await api<TextSearchesResponse>(`/content/assets/${id}/find-text`);
        const redo = !t.search || GONE.includes(t.search.status) || oldSearch(t.search);
        if (redo && !sent.has(`t${id}`)) {
          sent.add(`t${id}`);
          await api(`/content/assets/${id}/find-text`, { method: 'POST', body: '{}' });
          t = await api<TextSearchesResponse>(`/content/assets/${id}/find-text`);
        }
        const s = t.search;
        let text = 'xong';
        if (s && MOVING.includes(s.status)) {
          waiting = true;
          text = `${s.progress}%`;
          if (!t.workers.some((w) => w.online)) noWorker = true;
        } else if (s?.status === 'completed' && s.covers) {
          covers[id] = s.covers.slice(0, VIDEO_COVERS_MAX);
        } else {
          text = 'không tìm được';
          if (!lost.includes(name)) lost.push(name);
        }
        // What is said, for the script; it holds nothing else up when no worker listens.
        const subs = await api<SubtitlesResponse>(`/content/assets/${id}/subtitles`);
        const heard = subs.subtitles.find((x) => x.source === 'speech');
        let said = '';
        if (subs.workers.some((w) => w.online)) {
          if ((!heard || heard.status === 'failed') && !sent.has(`s${id}`)) {
            sent.add(`s${id}`);
            await api(`/content/assets/${id}/subtitles`, {
              method: 'POST',
              body: JSON.stringify({ mode: 'transcribe' }),
            }).catch(() => undefined);
            waiting = true;
            said = ', đang nghe lời';
          } else if (heard?.status === 'transcribing') {
            waiting = true;
            said = ', đang nghe lời';
          }
        }
        lines.push(`${name}: chia cảnh ${scenes}, tìm chữ cũ ${text}${said}`);
      }
      mark(
        'look',
        'doing',
        `${lines.join('. ')}.${noWorker ? ' Chưa có Worker nào đang bật: mở cửa sổ chạy “pnpm worker run”.' : ''}`,
      );
      if (!waiting) {
        const found = Object.values(covers).reduce((n, l) => n + l.length, 0);
        mark(
          'look',
          'done',
          `Đã xem ${ids.length} video, tìm thấy ${found} vùng chữ cũ sẽ xóa.${
            lost.length ? ` ${lost.join(', ')} chưa tìm được chữ cũ nên giữ nguyên chữ cũ.` : ''
          }`,
        );
        return covers;
      }
      await pause(AUTO_VIDEO.pollMs);
    }
  }

  /** Waits for the assembly to be made; the video made. */
  async function assembled(id: string): Promise<NonNullable<AssemblyResponse['output']>> {
    for (;;) {
      const list = await api<AssembliesResponse>('/content/assemble');
      const a = list.assemblies.find((x) => x.id === id);
      if (!a) throw new Error('Không thấy việc dựng video này nữa.');
      if (a.status === 'completed' && a.output) return a.output;
      if (GONE.includes(a.status))
        throw new Error(`Dựng video không xong${a.errorMessage ? `: ${a.errorMessage}` : ''}.`);
      mark(
        'assemble',
        'doing',
        a.waitingNote ??
          (a.status === 'queued'
            ? list.workers.some((w) => w.online)
              ? 'Đang chờ Worker nhận việc…'
              : 'Đang chờ Worker: mở cửa sổ chạy “pnpm worker run”.'
            : `Đang dựng ${a.progress}%${a.progressNote ? `: ${a.progressNote}` : ''}`),
      );
      await pause(AUTO_VIDEO.pollMs);
    }
  }

  /** The AI looks at frames of the video made, as “AI tự kiểm tra” on the item does. */
  async function check(itemId: string): Promise<string> {
    const base = `/content/items/${itemId}`;
    const item = await api<ItemDetailResponse>(base);
    const url = await fileUrl(`${base}/versions/${item.currentVersion}/file?inline=1`);
    try {
      const { file, times } = await frameSheet(url, ASSEMBLED_CHECK.frames);
      const r = await uploadTo<ItemDetailResponse>(
        `${base}/visual-check-video?times=${times.join(',')}`,
        file,
      );
      const v = r.visualCheck;
      if (!v) return 'AI đã xem video.';
      return v.findings.length
        ? `${v.summary} (${v.findings.length} điều cần xem ở Kho thành phẩm.)`
        : v.summary || 'AI không thấy lỗi nào.';
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function run() {
    const ids = [...picked];
    if (ids.length === 0) return;
    stop.current = false;
    setRunning(true);
    setMade(null);
    setStates({});
    setNotes({});
    const name = keptName(ids);
    const key = JSON.stringify({
      ids: [...ids].sort(),
      goal: goal.trim(),
      targetSec,
      language,
      voice,
    });
    const was = load<Kept>(name);
    const kept: Kept = was?.key === key ? was : { key };
    const save = () => store(name, kept);
    let step: AutoVideoStep = 'look';
    try {
      mark('look', 'doing', 'Đang hỏi tình trạng các video…');
      const covers = await look(ids);

      step = 'write';
      if (!kept.lines) {
        mark('write', 'doing', 'AI đang viết…');
        const r = await api<StoryboardScriptResponse>('/content/assemble/storyboard/script', {
          method: 'POST',
          body: JSON.stringify({ assetIds: ids, goal: goal.trim(), targetSec, language }),
        });
        kept.lines = r.lines;
        save();
      }
      mark('write', 'done', kept.lines.map((l, i) => `${i + 1}. ${l}`).join('\n'));
      if (stop.current) throw new Stopped();

      step = 'read';
      if (!kept.read) {
        mark('read', 'doing', 'Đang đọc từng câu…');
        kept.read = await api<StoryboardReadResponse>('/content/assemble/storyboard/read', {
          method: 'POST',
          body: JSON.stringify({ lines: kept.lines, language, voice, style: null }),
        });
        save();
      }
      mark(
        'read',
        'done',
        `Lời đọc dài khoảng ${Math.round(kept.read.totalSec)} giây, giọng ${VOICE_INFO[kept.read.voice]?.label ?? kept.read.voice}.`,
      );
      if (stop.current) throw new Stopped();

      step = 'pick';
      if (!kept.board) {
        mark('pick', 'doing', 'AI đang chọn cảnh…');
        const read = kept.read;
        kept.board = await api<StoryboardScenesResponse>('/content/assemble/storyboard/scenes', {
          method: 'POST',
          body: JSON.stringify({
            assetIds: ids,
            lines: kept.lines.map((text, i) => {
              const s = read.slots[i]!;
              return { text, seconds: Math.max(0.1, Math.round((s.end - s.start) * 100) / 100) };
            }),
            language,
          }),
        });
        save();
      }
      // Lines the AI left without a scene are given one when the assembly is made.
      const picks = autoVideoLines(kept.board).reduce((n, l) => n + l.scenes.length, 0);
      mark('pick', 'done', `Đã chọn ${picks} cảnh cho ${kept.board.lines.length} câu.`);

      step = 'assemble';
      if (!kept.assemblyId) {
        mark('assemble', 'doing', 'Đang gửi việc dựng…');
        const own = logo ? { assetId: logo, position: logoCorner(covers) } : null;
        const body = autoVideoAssembly({
          board: kept.board,
          read: kept.read,
          covers,
          musicAssetId: music || null,
          logo: own,
          title: `${shortTitle(titleOf(ids[0]!).replace(/\s*\(gốc\)\s*$/i, ''), 100)} · Video tự động`,
        });
        const a = await api<AssemblyResponse>('/content/assemble', {
          method: 'POST',
          body: JSON.stringify(body),
        });
        kept.assemblyId = a.id;
        save();
      }
      let out: NonNullable<AssemblyResponse['output']>;
      try {
        out = await assembled(kept.assemblyId);
      } catch (e) {
        if (!(e instanceof Stopped)) {
          // A failed assembly is sent again on the next run; the script and voice are kept.
          delete kept.assemblyId;
          save();
        }
        throw e;
      }
      mark('assemble', 'done', `Đã dựng xong “${out.title}”.`);
      setMade({ itemId: out.itemId, title: out.title });
      // Made: the next run of the same videos makes a new video.
      store(name, null);

      step = 'check';
      mark('check', 'doing', 'AI đang xem các khung hình của video…');
      try {
        mark('check', 'done', await check(out.itemId));
      } catch (e) {
        mark(
          'check',
          'failed',
          `Video đã xong nhưng AI chưa tự kiểm tra được: ${e instanceof Error ? e.message : 'lỗi'}. Có thể bấm kiểm tra lại ở Kho thành phẩm.`,
        );
      }
      onDone(`Đã làm xong video “${out.title}”. Video nằm ở Kho thành phẩm, trạng thái Nháp.`);
    } catch (e) {
      if (e instanceof Stopped)
        mark(step, 'failed', 'Đã dừng. Bấm lại nút để làm tiếp, các bước đã xong không làm lại.');
      else
        mark(
          step,
          'failed',
          `${e instanceof Error ? e.message : 'Lỗi'} Sửa xong thì bấm lại nút: các bước đã xong không làm lại.`,
        );
    } finally {
      setRunning(false);
    }
  }

  const ICON: Record<State, string> = { wait: '○', doing: '…', done: '✓', failed: '✗' };
  const CLS: Record<State, string> = {
    wait: 'text-muted',
    doing: 'text-accent',
    done: 'text-green-500',
    failed: 'text-danger',
  };
  const started = Object.keys(states).length > 0;

  return (
    <div className="grid gap-3 rounded border border-line p-3 text-sm">
      <div>
        <h3 className="font-medium">Làm video tự động</h3>
        <p className="text-xs text-muted">
          Bấm một nút, AI làm hết: xem video, viết lời, đọc lời, chọn cảnh sạch chữ, xóa chữ cũ và
          in lời mới, thêm nhạc, dựng video rồi tự kiểm tra. Giữ trang này mở tới khi xong (thường
          vài phút). Video làm ra nằm ở Kho thành phẩm, trạng thái Nháp.
        </p>
      </div>
      <fieldset className="grid gap-1" disabled={running}>
        <legend className="text-xs text-muted">
          Video dùng để làm ({picked.length} video). Tích thêm video khác của cùng sản phẩm để AI có
          nhiều cảnh hơn.
        </legend>
        <div className="grid max-h-36 gap-1 overflow-y-auto rounded border border-line p-2 sm:grid-cols-2">
          {shown.map((v) => (
            <label key={v.id} className="flex min-w-0 items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={picked.includes(v.id)}
                disabled={!picked.includes(v.id) && picked.length >= STORYBOARD.videosMax}
                onChange={(e) =>
                  setPicked((cur) =>
                    e.target.checked ? [...cur, v.id] : cur.filter((id) => id !== v.id),
                  )
                }
              />
              <span className="truncate">{shortTitle(v.title)}</span>
            </label>
          ))}
        </div>
        {asset.folderId && (
          <button
            type="button"
            className="justify-self-start text-xs underline"
            onClick={() => setEverything((x) => !x)}
          >
            {everything ? 'Chỉ hiện video cùng thư mục' : 'Hiện mọi video trong kho'}
          </button>
        )}
      </fieldset>
      <fieldset className="grid gap-2 sm:grid-cols-2" disabled={running}>
        <input
          className={`${inputCls} sm:col-span-2`}
          placeholder="Mục tiêu (không bắt buộc), ví dụ: bán máy câu cho người mới, nhấn mạnh êm và bền"
          maxLength={STORYBOARD.goalMax}
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
        />
        <label className="grid gap-1 text-xs text-muted">
          Độ dài
          <select
            className={inputCls}
            value={targetSec}
            onChange={(e) => setTargetSec(Number(e.target.value))}
          >
            {LENGTHS.map((n) => (
              <option key={n} value={n}>
                Khoảng {n} giây
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted">
          Ngôn ngữ lời đọc
          <select
            className={inputCls}
            value={language}
            onChange={(e) => {
              const l = e.target.value as SubtitleLanguage;
              setLanguage(l);
              if (l !== 'vi' && voice !== 'auto' && VOICE_INFO[voice].azure) setVoice('auto');
            }}
          >
            {SUBTITLE_LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {SUBTITLE_LANGUAGE_LABEL[l]}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted">
          Giọng đọc
          <select
            className={inputCls}
            value={voice}
            onChange={(e) => setVoice(e.target.value as Voice)}
          >
            {voices.map((v) => (
              <option key={v} value={v}>
                {v === 'auto' ? 'Giọng tự chọn' : VOICE_INFO[v].label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted">
          Nhạc nền
          <select className={inputCls} value={music} onChange={(e) => setMusic(e.target.value)}>
            <option value="">Không có nhạc</option>
            {audios.map((a) => (
              <option key={a.id} value={a.id}>
                {shortTitle(a.title)}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted sm:col-span-2">
          Logo của anh/chị: xóa logo cũ, đặt logo này vào đúng góc đó
          <select className={inputCls} value={logo} onChange={(e) => setLogo(e.target.value)}>
            <option value="">Không gắn logo</option>
            {images.map((a) => (
              <option key={a.id} value={a.id}>
                {shortTitle(a.title)}
              </option>
            ))}
          </select>
        </label>
      </fieldset>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={btnCls}
          disabled={running || picked.length === 0}
          onClick={() => void run()}
        >
          {running ? 'AI đang làm video…' : made ? 'Làm thêm một video khác' : 'Làm video tự động'}
        </button>
        {running && (
          <button
            type="button"
            className={btnGhostCls}
            onClick={() => {
              stop.current = true;
            }}
          >
            Dừng
          </button>
        )}
      </div>
      {started && (
        <ol className="grid gap-2" aria-label="Các bước làm video">
          {AUTO_VIDEO_STEPS.map((s) => {
            const st = states[s] ?? 'wait';
            return (
              <li key={s} className="grid gap-0.5">
                <span className={`text-xs ${CLS[st]}`}>
                  {ICON[st]} {AUTO_VIDEO_STEP_LABEL[s]}
                </span>
                {notes[s] && (
                  <span className="whitespace-pre-line pl-4 text-xs text-muted">{notes[s]}</span>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {made && (
        <Link className="text-sm text-accent underline" href={`/content/items?open=${made.itemId}`}>
          Mở “{shortTitle(made.title)}” ở Kho thành phẩm
        </Link>
      )}
    </div>
  );
}
