'use client';

import { useEffect, useRef, useState } from 'react';
import {
  AZURE_VOICE_STYLE_LABEL,
  LOCALIZATION_VOICES,
  STORYBOARD,
  SUBTITLE_LANGUAGE_LABEL,
  SUBTITLE_LANGUAGES,
  TEXT_LEVEL_LABEL,
  VOICE_INFO,
  voiceHasFixedStyle,
  VOICE_STYLE_PRESETS,
  storyboardCuts,
  storyboardShort,
  sceneTextLevel,
  type StoryboardReadResponse,
  type StoryboardScenesResponse,
  type StoryboardScriptResponse,
  type StoryboardVoiceResponse,
  type TextLevel,
  type SubtitleLanguage,
  type SubtitlesResponse,
  type TextSearchesResponse,
  type VideoAnalysesResponse,
} from '@maris/contracts';
import { btnCls, btnGhostCls, inputCls } from '@/components/ui';
import { api } from '@/lib/api';
import { clock } from './ScenePicker';
import { shortTitle } from './AssembleSubtitles';

/** Where one video stands before its scenes can be picked. */
interface Prep {
  scenes: 'none' | 'moving' | 'done' | 'failed';
  notes: 'none' | 'moving' | 'done' | 'failed';
  text: 'none' | 'moving' | 'done' | 'failed';
  /**
   * What is said in the video, turned into text (Sprint 115); `off` when no worker can listen,
   * which does not hold the other steps up.
   */
  speech?: 'none' | 'moving' | 'done' | 'failed' | 'off';
  error: string | null;
  /** Its scenes by how much old text they show, once split and searched. */
  levels?: Record<TextLevel, number>;
  /** What the search read in the places it will cover (old subtitles, a logo, a title). */
  found?: string[];
}
const MOVING = ['queued', 'running'];
/** What steps 2 to 5 keep in the browser between visits. */
interface Saved {
  goal: string;
  targetSec: number;
  language: SubtitleLanguage;
  voice: (typeof LOCALIZATION_VOICES)[number];
  style: string;
  script: string[];
  said: { res: StoryboardReadResponse; lines: string[] } | null;
  board: StoryboardScenesResponse | null;
}
const LENGTHS = [15, 30, 45, 60] as const;
const LEVEL_CLS = { clean: 'text-green-500', easy: 'text-accent', hard: 'text-danger' } as const;

/**
 * AI dựng video in the owner's order (Sprint 112), one numbered step each: the script is written
 * (by AI or by hand) and read aloud first; the videos ticked are then split into scenes, the scenes
 * described and searched for old text and logos; AI then picks the scenes of each line, the
 * cleanest first, cut to the time the line was read. The result fills the assembly form below.
 */
export function StoryboardBox({
  videos,
  onApply,
  onReload,
  Step,
  first,
}: {
  /** How a numbered step of the form is drawn, and the number of the first one here. */
  Step: (p: { n: number; title: string; children: React.ReactNode }) => React.ReactNode;
  first: number;
  /** The videos to work from, each once. */
  videos: { id: string; title: string }[];
  onApply: (made: StoryboardVoiceResponse) => void;
  /** Scenes were made or described here: the scene lists below read them again. */
  onReload: () => void;
}) {
  const [goal, setGoal] = useState('');
  const [targetSec, setTargetSec] = useState<number>(STORYBOARD.targetSecDefault);
  const [language, setLanguage] = useState<SubtitleLanguage>('vi');
  const [voice, setVoice] = useState<(typeof LOCALIZATION_VOICES)[number]>('auto');
  const [style, setStyle] = useState('');
  const [preps, setPreps] = useState<Record<string, Prep>>({});
  const [preparing, setPreparing] = useState(false);
  const [script, setScript] = useState<string[]>([]);
  const [said, setSaid] = useState<{ res: StoryboardReadResponse; lines: string[] } | null>(null);
  const [board, setBoard] = useState<StoryboardScenesResponse | null>(null);
  const [busy, setBusy] = useState<'write' | 'read' | 'pick' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [made, setMade] = useState<string | null>(null);
  /** What the AI had of the videos when it last wrote the script (Sprint 115). */
  const [looked, setLooked] = useState<StoryboardScriptResponse['looked'] | null>(null);
  /** Videos whose scenes were sent to be described here, so each is sent once. */
  const described = useRef(new Set<string>());
  const voices = LOCALIZATION_VOICES.filter(
    (v) => v === 'auto' || language === 'vi' || !VOICE_INFO[v].azure,
  );
  const info = voice === 'auto' ? null : VOICE_INFO[voice];
  const fixedStyle = voice !== 'auto' && voiceHasFixedStyle(voice);
  const ids = videos.map((v) => v.id).join(',');
  const title = (id: string) => videos.find((v) => v.id === id)?.title ?? 'Video';
  const videoNo = (id: string) => videos.findIndex((v) => v.id === id) + 1;

  /**
   * Reads where each video stands. `start` sends the videos without scenes or a text search to be
   * split and searched; `describe` asks AI to describe the scenes of each video split.
   */
  const check = async (start: boolean, describe = start) => {
    const next: Record<string, Prep> = {};
    for (const v of videos) {
      const p: Prep = { scenes: 'none', notes: 'none', text: 'none', error: null };
      try {
        let a = (await api<VideoAnalysesResponse>(`/content/assets/${v.id}/analyze`)).analysis;
        if (start && (!a || a.status === 'failed' || a.status === 'cancelled')) {
          await api(`/content/assets/${v.id}/analyze`, { method: 'POST', body: '{}' });
          a = (await api<VideoAnalysesResponse>(`/content/assets/${v.id}/analyze`)).analysis;
        }
        p.scenes = !a
          ? 'none'
          : MOVING.includes(a.status)
            ? 'moving'
            : a.status === 'completed'
              ? 'done'
              : 'failed';
        if (p.scenes === 'done') {
          if (a!.notes) p.notes = 'done';
          else if (describe || described.current.has(v.id)) {
            if (!described.current.has(v.id)) {
              described.current.add(v.id);
              p.notes = 'moving';
              // Describing is one AI call that answers within the request.
              void api(`/content/assets/${v.id}/analyze/describe`, { method: 'POST', body: '{}' })
                .then(() => onReload())
                .catch((e) =>
                  setPreps((cur) => ({
                    ...cur,
                    [v.id]: {
                      ...(cur[v.id] ?? p),
                      notes: 'failed',
                      error: e instanceof Error ? e.message : 'AI chưa mô tả được',
                    },
                  })),
                );
            } else p.notes = preps[v.id]?.notes === 'failed' ? 'failed' : 'moving';
          }
        }
        let t = (await api<TextSearchesResponse>(`/content/assets/${v.id}/find-text`)).search;
        if (start && (!t || t.status === 'failed' || t.status === 'cancelled')) {
          await api(`/content/assets/${v.id}/find-text`, { method: 'POST', body: '{}' }).catch(
            () => undefined,
          );
          t = (await api<TextSearchesResponse>(`/content/assets/${v.id}/find-text`)).search;
        }
        p.text = !t
          ? 'none'
          : MOVING.includes(t.status)
            ? 'moving'
            : t.status === 'completed'
              ? 'done'
              : 'failed';
        // What is said in the video (Sprint 115), for the AI that writes the script.
        const subs = await api<SubtitlesResponse>(`/content/assets/${v.id}/subtitles`);
        let heard = subs.subtitles.find((x) => x.source === 'speech');
        const listens = subs.workers.some((w) => w.online);
        if (start && listens && (!heard || heard.status === 'failed')) {
          await api(`/content/assets/${v.id}/subtitles`, {
            method: 'POST',
            body: JSON.stringify({ mode: 'transcribe' }),
          }).catch(() => undefined);
          heard = (
            await api<SubtitlesResponse>(`/content/assets/${v.id}/subtitles`)
          ).subtitles.find((x) => x.source === 'speech');
        }
        p.speech = !heard
          ? listens
            ? 'none'
            : 'off'
          : heard.status === 'transcribing'
            ? 'moving'
            : heard.status === 'ready'
              ? 'done'
              : 'failed';
        if (p.scenes === 'done' && a?.scenes && p.text === 'done' && t?.spans) {
          const levels: Record<TextLevel, number> = { clean: 0, easy: 0, hard: 0 };
          for (const sc of a.scenes) levels[sceneTextLevel(sc, t.spans)]++;
          p.levels = levels;
          p.found = (t.texts ?? []).filter(Boolean);
        }
      } catch (e) {
        p.error = e instanceof Error ? e.message : 'Lỗi';
      }
      next[v.id] = p;
    }
    setPreps((cur) => {
      // A failure seen by the describe call above stays.
      const out = { ...next };
      for (const [id, p] of Object.entries(cur))
        if (out[id] && p.notes === 'failed' && out[id]!.notes !== 'done')
          out[id] = { ...out[id]!, notes: 'failed', error: p.error };
      return out;
    });
    return next;
  };

  const moving = Object.values(preps).some(
    (p) =>
      p.scenes === 'moving' || p.notes === 'moving' || p.text === 'moving' || p.speech === 'moving',
  );
  useEffect(() => {
    if (!ids) return;
    void check(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again when the videos change
  }, [ids]);

  // The work of steps 2 to 5 is kept in this browser for the same videos (Sprint 112): splitting
  // the videos takes a while, and leaving or reloading the page must not lose the script, the
  // voice already paid for, or the scenes picked.
  const saveKey = ids ? `maris.storyboard.${[...ids.split(',')].sort().join(',')}` : null;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  useEffect(() => {
    if (!saveKey) return;
    try {
      const raw = window.localStorage.getItem(saveKey);
      const kept = raw ? (JSON.parse(raw) as Partial<Saved>) : null;
      if (kept) {
        if (typeof kept.goal === 'string') setGoal(kept.goal);
        if (typeof kept.targetSec === 'number') setTargetSec(kept.targetSec);
        if (kept.language) setLanguage(kept.language);
        if (kept.voice) setVoice(kept.voice);
        if (typeof kept.style === 'string') setStyle(kept.style);
        if (Array.isArray(kept.script)) setScript(kept.script);
        setSaid(kept.said ?? null);
        setBoard(kept.board ?? null);
      }
    } catch {
      // Nothing kept, or storage is off: start afresh.
    }
    setLoadedKey(saveKey);
  }, [saveKey]);
  useEffect(() => {
    if (!saveKey || loadedKey !== saveKey) return;
    const kept: Saved = { goal, targetSec, language, voice, style, script, said, board };
    try {
      window.localStorage.setItem(saveKey, JSON.stringify(kept));
    } catch {
      // Storage full or off: the work stays for this visit only.
    }
  }, [saveKey, loadedKey, goal, targetSec, language, voice, style, script, said, board]);
  useEffect(() => {
    if (!preparing && !moving) return;
    const timer = setInterval(async () => {
      const now = await check(false, true).catch(() => null);
      if (
        now &&
        !Object.values(now).some(
          (p) =>
            p.scenes === 'moving' ||
            p.notes === 'moving' ||
            p.text === 'moving' ||
            p.speech === 'moving',
        )
      ) {
        setPreparing(false);
        onReload();
      }
    }, 4000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- poll while something is moving
  }, [preparing, moving, ids]);

  const prepare = async () => {
    setProblem(null);
    setPreparing(true);
    await check(true);
  };
  const ready = videos.filter(
    (v) => preps[v.id]?.scenes === 'done' && preps[v.id]?.notes === 'done',
  );
  // Seen in full: described, searched for text, and heard where a worker can listen.
  const seen = ready.filter(
    (v) => preps[v.id]?.text === 'done' && preps[v.id]?.speech !== 'moving',
  );
  const heardCount = videos.filter((v) => preps[v.id]?.speech === 'done').length;
  const speechOff = videos.some((v) => preps[v.id]?.speech === 'off');

  const lines = script.map((l) => l.replace(/\s+/g, ' ').trim());
  const fresh = !!said && said.lines.join('\n') === lines.join('\n');

  const write = async () => {
    setBusy('write');
    setProblem(null);
    setMade(null);
    try {
      const r = await api<StoryboardScriptResponse>('/content/assemble/storyboard/script', {
        method: 'POST',
        body: JSON.stringify({ assetIds: videos.map((v) => v.id), goal, targetSec, language }),
      });
      setScript(r.lines);
      setLooked(r.looked);
      setBoard(null);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'AI chưa viết được kịch bản');
    } finally {
      setBusy(null);
    }
  };

  const read = async () => {
    const kept = lines.filter(Boolean);
    if (kept.length === 0) return setProblem('Kịch bản chưa có câu nào.');
    setBusy('read');
    setProblem(null);
    setMade(null);
    try {
      const res = await api<StoryboardReadResponse>('/content/assemble/storyboard/read', {
        method: 'POST',
        body: JSON.stringify({
          lines: kept,
          language,
          voice,
          style: fixedStyle ? null : style || null,
        }),
      });
      setScript(kept);
      setSaid({ res, lines: kept });
      setBoard(null);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Chưa đọc được lời');
    } finally {
      setBusy(null);
    }
  };

  const pick = async () => {
    if (!said) return;
    setBusy('pick');
    setProblem(null);
    setMade(null);
    try {
      setBoard(
        await api<StoryboardScenesResponse>('/content/assemble/storyboard/scenes', {
          method: 'POST',
          body: JSON.stringify({
            assetIds: videos.map((v) => v.id),
            lines: said.lines.map((text, i) => {
              const s = said.res.slots[i]!;
              return { text, seconds: Math.max(0.1, Math.round((s.end - s.start) * 100) / 100) };
            }),
            language,
          }),
        }),
      );
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'AI chưa chọn được cảnh');
    } finally {
      setBusy(null);
    }
  };

  const picks = board ? board.lines.reduce((n, l) => n + l.scenes.length, 0) : 0;
  const setLine = (i: number, scenes: number[]) =>
    setBoard((b) => b && { ...b, lines: b.lines.map((l, k) => (k === i ? { ...l, scenes } : l)) });
  const cut =
    board && said
      ? storyboardCuts(
          board.lines.map((l) => ({
            text: l.text,
            scenes: l.scenes.map((ref) => {
              const sc = board.scenes[ref]!;
              return { assetId: sc.assetId, startSec: sc.start, endSec: sc.end };
            }),
          })),
          said.res.seconds,
          board.durations,
        )
      : null;
  const short = cut && said ? storyboardShort(cut.clips, said.res.slots) : [];
  const empty = board ? board.lines.findIndex((l) => l.scenes.length === 0) : -1;
  const lacking = short.findIndex((n) => n > 0);

  const apply = () => {
    if (!said || !cut) return;
    const r: StoryboardVoiceResponse = {
      ...said.res,
      clips: cut.clips,
      times: said.res.times,
      totalSec: said.res.totalSec,
    };
    setMade(
      `Đã điền ${cut.clips.length} đoạn, video dài khoảng ${Math.round(said.res.totalSec)} giây. Các đoạn, lời in trên đoạn và giọng đọc đã nằm trong khung dựng bên dưới: chọn nhạc ở bước tiếp theo rồi bấm “Dựng video”.`,
    );
    onApply(r);
  };

  const STEP: Record<Prep['scenes'], string> = {
    none: 'chưa',
    moving: 'đang làm…',
    done: 'xong',
    failed: 'lỗi',
  };
  const none = videos.length === 0 && (
    <p className="text-xs text-amber-700">Tích các video của sản phẩm ở bước 1 trước.</p>
  );
  const notes = (
    <>
      {made && <p className="text-xs text-green-500">{made}</p>}
      {problem && <p className="text-xs text-danger">{problem}</p>}
    </>
  );

  return (
    <>
      <Step n={first} title="Kịch bản lời đọc">
        <p className="text-xs text-muted">
          AI viết lời đọc trước, từ mục tiêu và nội dung các video đã tích. Anh/chị sửa từng câu,
          thêm hay bỏ câu tùy ý. Mỗi câu nên nói về một điều nhìn thấy được, để sau này chọn cảnh
          khớp với lời.
        </p>
        {none || (
          <>
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                className={`${inputCls} sm:col-span-2`}
                placeholder="Mục tiêu, ví dụ: bán phao câu cho người mới, nhấn mạnh nhạy và bền"
                maxLength={STORYBOARD.goalMax}
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
              />
              <select
                aria-label="Độ dài video"
                className={`${inputCls} !w-auto`}
                value={targetSec}
                onChange={(e) => setTargetSec(Number(e.target.value))}
              >
                {LENGTHS.map((n) => (
                  <option key={n} value={n}>
                    Khoảng {n} giây
                  </option>
                ))}
              </select>
              <select
                aria-label="Ngôn ngữ lời đọc"
                className={`${inputCls} !w-auto`}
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
            </div>
            <div className="grid gap-1 rounded border border-line p-2 text-xs">
              <p className="text-muted">
                Để kịch bản đúng với sản phẩm, cho AI xem các video trước: chia cảnh và mô tả cảnh,
                đọc chữ in trên video, nghe lời nói trong video. AI dịch ý những điều đó sang lời
                đọc.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className={btnGhostCls}
                  onClick={prepare}
                  disabled={preparing || moving}
                >
                  {preparing || moving
                    ? 'AI đang xem các video…'
                    : `Cho AI xem trước ${videos.length} video`}
                </button>
                <span className="text-muted">
                  Đã xem xong {seen.length}/{videos.length} video
                  {heardCount > 0 ? `, nghe được lời ${heardCount} video` : ''}
                  {speechOff ? '. Chưa có Worker nghe lời nói, AI chỉ xem hình và đọc chữ' : ''}.
                </span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnGhostCls} onClick={write} disabled={!!busy}>
                {busy === 'write'
                  ? 'AI đang viết…'
                  : script.length
                    ? 'AI viết lại kịch bản'
                    : 'AI viết kịch bản'}
              </button>
              {script.length < STORYBOARD.linesMax && (
                <button
                  type="button"
                  className="text-xs underline"
                  onClick={() => setScript((cur) => [...cur, ''])}
                >
                  + Tự thêm một câu
                </button>
              )}
            </div>
            {script.length > 0 && (
              <ol className="grid gap-2">
                {script.map((l, i) => (
                  <li key={i} className="grid gap-1">
                    <div className="flex items-center gap-2 text-xs text-muted">
                      <span>Câu {i + 1}</span>
                      <span>
                        {l.length}/{STORYBOARD.lineMax} ký tự
                      </span>
                      <button
                        type="button"
                        className="ml-auto underline"
                        onClick={() => setScript((cur) => cur.filter((_, k) => k !== i))}
                      >
                        Bỏ câu này
                      </button>
                    </div>
                    <textarea
                      aria-label={`Câu ${i + 1}`}
                      className={inputCls}
                      rows={2}
                      maxLength={STORYBOARD.lineMax}
                      value={l}
                      onChange={(e) =>
                        setScript((cur) => cur.map((x, k) => (k === i ? e.target.value : x)))
                      }
                    />
                  </li>
                ))}
              </ol>
            )}
            {looked && script.length > 0 && (
              <p className="text-xs text-muted">
                AI đã dựa vào: mô tả cảnh của {looked.filter((l) => l.described).length}, lời nói
                của {looked.filter((l) => l.heard).length}, chữ trên video của{' '}
                {looked.filter((l) => l.read).length} trong {looked.length} video.
              </p>
            )}
            <p className="text-xs text-muted">Viết kịch bản là một lần gọi AI có tính phí.</p>
          </>
        )}
      </Step>

      <Step n={first + 1} title="Giọng đọc">
        {script.length === 0 ? (
          <p className="text-xs text-muted">Viết kịch bản ở bước {first} trước.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Giọng đọc"
                className={`${inputCls} !w-auto`}
                value={voice}
                onChange={(e) => {
                  setVoice(e.target.value as (typeof LOCALIZATION_VOICES)[number]);
                  setStyle('');
                }}
              >
                {voices.map((v) => (
                  <option key={v} value={v}>
                    {v === 'auto' ? 'Giọng tự chọn' : VOICE_INFO[v].label}
                  </option>
                ))}
              </select>
              {!fixedStyle && (
                <select
                  aria-label="Phong cách đọc"
                  className={`${inputCls} !w-auto`}
                  value={style}
                  onChange={(e) => setStyle(e.target.value)}
                >
                  <option value="">Phong cách mặc định</option>
                  {info?.styles
                    ? info.styles
                        .filter((st) => st !== 'neutral')
                        .map((st) => (
                          <option key={st} value={st}>
                            {AZURE_VOICE_STYLE_LABEL[st]}
                          </option>
                        ))
                    : VOICE_STYLE_PRESETS.map((p) => (
                        <option key={p.key} value={p.text}>
                          {p.label}
                        </option>
                      ))}
                </select>
              )}
              <button type="button" className={btnGhostCls} onClick={read} disabled={!!busy}>
                {busy === 'read' ? 'Đang đọc…' : said ? 'Đọc lại kịch bản' : 'Đọc kịch bản'}
              </button>
            </div>
            {said && fresh && (
              <p className="text-xs text-green-500">
                Đã đọc {said.res.lines} câu, dài khoảng {Math.round(said.res.totalSec)} giây (giọng{' '}
                {said.res.voice}). Mỗi câu sẽ được ghép với cảnh dài đúng bằng thời gian đọc.
              </p>
            )}
            {said && !fresh && (
              <p className="text-xs text-amber-700">
                Kịch bản đã sửa sau khi đọc: bấm “Đọc lại kịch bản” để giọng khớp lời.
              </p>
            )}
            <p className="text-xs text-muted">Đọc lời là một lần gọi AI có tính phí.</p>
          </>
        )}
      </Step>

      <Step n={first + 2} title="Chia cảnh, tìm chữ và logo cũ trong từng cảnh">
        <p className="text-xs text-muted">
          Mỗi video được chia thành các cảnh, AI mô tả từng cảnh, rồi tìm chữ cũ, logo và phụ đề
          trong video để biết cảnh nào sạch, cảnh nào phải che. Chỉ chỗ có chữ mới bị che.
        </p>
        {none || (
          <div className="grid gap-1 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className={btnGhostCls}
                onClick={prepare}
                disabled={preparing || moving}
              >
                {preparing || moving
                  ? 'Đang chia cảnh và tìm chữ…'
                  : `Chia cảnh và tìm chữ, logo trong ${videos.length} video`}
              </button>
              <span className="text-muted">
                Xong {ready.length}/{videos.length} video. Cần Worker đang chạy; để trang này mở tới
                khi xong.
              </span>
            </div>
            <ul className="grid gap-1 text-muted">
              {videos.map((v, i) => {
                const p = preps[v.id];
                return (
                  <li key={v.id} className="min-w-0">
                    <div className="truncate" title={v.title}>
                      Video {i + 1}: {shortTitle(v.title, 40)}
                      {p &&
                        ` · chia cảnh ${STEP[p.scenes]} · mô tả cảnh ${STEP[p.notes]} · tìm chữ ${STEP[p.text]}${p.speech && p.speech !== 'off' ? ` · nghe lời ${STEP[p.speech]}` : ''}`}
                      {p?.error && <span className="text-danger"> · {p.error}</span>}
                    </div>
                    {p?.levels && (
                      <div>
                        <span className={LEVEL_CLS.clean}>
                          {p.levels.clean} cảnh {TEXT_LEVEL_LABEL.clean.toLowerCase()}
                        </span>
                        {' · '}
                        <span className={LEVEL_CLS.easy}>
                          {p.levels.easy} {TEXT_LEVEL_LABEL.easy.toLowerCase()}
                        </span>
                        {' · '}
                        <span className={LEVEL_CLS.hard}>
                          {p.levels.hard} {TEXT_LEVEL_LABEL.hard.toLowerCase()}
                        </span>
                        {p.found && p.found.length > 0 && (
                          <span className="block truncate" title={p.found.join(' / ')}>
                            Sẽ che:{' '}
                            {p.found
                              .slice(0, 4)
                              .map((t) => `“${t}”`)
                              .join(', ')}
                            {p.found.length > 4 ? ` và ${p.found.length - 4} chỗ khác` : ''}
                          </span>
                        )}
                        {p.found && p.found.length === 0 && (
                          <span className="block">Không thấy chữ hay logo cũ: không che gì.</span>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </Step>

      <Step n={first + 3} title="Chọn cảnh cho từng câu">
        {!said || !fresh ? (
          <p className="text-xs text-muted">Đọc kịch bản ở bước {first + 1} trước.</p>
        ) : ready.length === 0 ? (
          <p className="text-xs text-muted">Chia cảnh và tìm chữ ở bước {first + 2} trước.</p>
        ) : (
          <>
            <div>
              <button type="button" className={btnGhostCls} onClick={pick} disabled={!!busy}>
                {busy === 'pick'
                  ? 'AI đang chọn cảnh…'
                  : board
                    ? 'AI chọn lại cảnh'
                    : 'AI chọn cảnh cho từng câu'}
              </button>
            </div>
            <p className="text-xs text-muted">
              AI ưu tiên cảnh sạch (không có chữ cũ), rồi đến cảnh dễ che. Mỗi cảnh được cắt dài
              đúng bằng thời gian đọc câu của nó.
            </p>
          </>
        )}
        {board && said && fresh && (
          <>
            {board.skipped.length > 0 && (
              <p className="text-xs text-amber-700">
                Không dùng:{' '}
                {board.skipped.map((v) => `${shortTitle(v.title, 32)} (${v.reason})`).join('; ')}
              </p>
            )}
            <ol className="grid gap-2">
              {board.lines.map((l, i) => {
                const slot = said.res.slots[i]!;
                return (
                  <li key={i} className="grid gap-1 rounded border border-line p-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                      <span>Câu {i + 1}</span>
                      <span>cần {Math.round((slot.end - slot.start) * 10) / 10} giây hình</span>
                      {short[i]! > 0 && (
                        <span className="text-danger">
                          thiếu {short[i]} giây: thêm cảnh cho câu này
                        </span>
                      )}
                    </div>
                    <p className="text-sm">{l.text}</p>
                    {l.scenes.map((ref, k) => {
                      const sc = board.scenes[ref]!;
                      return (
                        <div key={k} className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
                          <select
                            aria-label={`Cảnh ${k + 1} của câu ${i + 1}`}
                            className={`${inputCls} !w-auto min-w-0 max-w-full flex-1`}
                            value={ref}
                            onChange={(e) =>
                              setLine(
                                i,
                                l.scenes.map((x, j) => (j === k ? Number(e.target.value) : x)),
                              )
                            }
                          >
                            {board.scenes.map((s) => (
                              <option key={s.ref} value={s.ref}>
                                Video {videoNo(s.assetId)} · {clock(s.start)}–{clock(s.end)}
                                {s.level ? ` · ${TEXT_LEVEL_LABEL[s.level]}` : ''} ·{' '}
                                {s.note.slice(0, 60)}
                              </option>
                            ))}
                          </select>
                          {sc.level && (
                            <span className={LEVEL_CLS[sc.level]}>
                              {TEXT_LEVEL_LABEL[sc.level]}
                            </span>
                          )}
                          <button
                            type="button"
                            className="underline"
                            onClick={() =>
                              setLine(
                                i,
                                l.scenes.filter((_, j) => j !== k),
                              )
                            }
                          >
                            Bỏ cảnh
                          </button>
                        </div>
                      );
                    })}
                    {l.scenes.length < STORYBOARD.scenesPerLine && picks < STORYBOARD.picksMax && (
                      <button
                        type="button"
                        className="justify-self-start text-xs underline"
                        onClick={() => {
                          const free = board.scenes.find(
                            (s) => !board.lines.some((x) => x.scenes.includes(s.ref)),
                          );
                          if (free) setLine(i, [...l.scenes, free.ref]);
                        }}
                      >
                        + Thêm cảnh cho câu này
                      </button>
                    )}
                    {l.scenes.length > 0 && (
                      <p
                        className="truncate text-xs text-muted"
                        title={l.scenes.map((r) => title(board.scenes[r]!.assetId)).join(', ')}
                      >
                        Cảnh cho thấy: {l.scenes.map((r) => board.scenes[r]!.note).join(' / ')}
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className={btnCls}
                onClick={apply}
                disabled={empty >= 0 || lacking >= 0}
              >
                Điền vào khung dựng
              </button>
              <span className="text-xs text-muted">
                {empty >= 0
                  ? `Câu ${empty + 1} chưa có cảnh.`
                  : lacking >= 0
                    ? `Câu ${lacking + 1} còn thiếu hình: thêm cảnh để lời và hình khớp nhau.`
                    : `${picks}/${STORYBOARD.picksMax} cảnh.`}
              </span>
            </div>
          </>
        )}
        {notes}
      </Step>
    </>
  );
}
