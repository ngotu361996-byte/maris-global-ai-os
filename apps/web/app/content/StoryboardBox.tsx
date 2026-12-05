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
  VOICE_STYLE_PRESETS,
  type StoryboardResponse,
  type StoryboardVoiceResponse,
  type SubtitleLanguage,
  type TextSearchesResponse,
  type VideoAnalysesResponse,
} from '@maris/contracts';
import { btnCls, btnGhostCls, inputCls } from '@/components/ui';
import { api } from '@/lib/api';
import { clock } from './ScenePicker';
import { shortTitle } from './AssembleSubtitles';

/** Where one video stands before AI can write from it. */
interface Prep {
  scenes: 'none' | 'moving' | 'done' | 'failed';
  notes: 'none' | 'moving' | 'done' | 'failed';
  text: 'none' | 'moving' | 'done' | 'failed';
  error: string | null;
}
const MOVING = ['queued', 'running'];
const LENGTHS = [15, 30, 45, 60] as const;
const LEVEL_CLS = { clean: 'text-green-500', easy: 'text-accent', hard: 'text-danger' } as const;

/**
 * AI dựng video (Sprint 110), script first: the videos ticked (e.g. those of a folder) are made
 * ready (split into scenes, scenes described, old text searched), AI writes the lines and picks the
 * scenes of each, the person checks the table, and the lines are read aloud with the scenes cut to
 * the time each takes. The result fills the assembly form below, to check and make.
 */
export function StoryboardBox({
  videos,
  onApply,
  onReload,
}: {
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
  const [board, setBoard] = useState<StoryboardResponse | null>(null);
  const [busy, setBusy] = useState<'write' | 'read' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [made, setMade] = useState<string | null>(null);
  /** Videos whose scenes were sent to be described here, so each is sent once. */
  const described = useRef(new Set<string>());
  const voices = LOCALIZATION_VOICES.filter(
    (v) => v === 'auto' || language === 'vi' || !VOICE_INFO[v].azure,
  );
  const info = voice === 'auto' ? null : VOICE_INFO[voice];
  const fixedStyle = !!info?.azure && !info.styles;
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
    (p) => p.scenes === 'moving' || p.notes === 'moving' || p.text === 'moving',
  );
  useEffect(() => {
    if (!ids) return;
    void check(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again when the videos change
  }, [ids]);
  useEffect(() => {
    if (!preparing && !moving) return;
    const timer = setInterval(async () => {
      const now = await check(false, true).catch(() => null);
      if (
        now &&
        !Object.values(now).some(
          (p) => p.scenes === 'moving' || p.notes === 'moving' || p.text === 'moving',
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

  const write = async () => {
    setBusy('write');
    setProblem(null);
    setMade(null);
    try {
      setBoard(
        await api<StoryboardResponse>('/content/assemble/storyboard', {
          method: 'POST',
          body: JSON.stringify({ assetIds: videos.map((v) => v.id), goal, targetSec, language }),
        }),
      );
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'AI chưa viết được kịch bản');
    } finally {
      setBusy(null);
    }
  };

  const picks = board ? board.lines.reduce((n, l) => n + l.scenes.length, 0) : 0;
  const setLine = (i: number, change: Partial<StoryboardResponse['lines'][number]>) =>
    setBoard(
      (b) => b && { ...b, lines: b.lines.map((l, k) => (k === i ? { ...l, ...change } : l)) },
    );

  const read = async () => {
    if (!board) return;
    const lines = board.lines.filter((l) => l.text.trim() && l.scenes.length);
    if (lines.length === 0) return setProblem('Chưa có câu nào kèm cảnh.');
    setBusy('read');
    setProblem(null);
    try {
      const r = await api<StoryboardVoiceResponse>('/content/assemble/storyboard/voice', {
        method: 'POST',
        body: JSON.stringify({
          lines: lines.map((l) => ({
            text: l.text.trim(),
            scenes: l.scenes.map((ref) => {
              const sc = board.scenes[ref]!;
              return { assetId: sc.assetId, startSec: sc.start, endSec: sc.end };
            }),
          })),
          language,
          voice,
          style: fixedStyle ? null : style || null,
        }),
      });
      setMade(
        `Đã đọc ${r.lines} câu, video dài khoảng ${Math.round(r.totalSec)} giây với ${r.clips.length} đoạn. Các đoạn, lời in trên đoạn và giọng đọc đã được điền vào khung dựng bên dưới: xem lại rồi bấm “Dựng video”.` +
          (r.late
            ? ` ${r.late} câu bị trễ vì cảnh ngắn hơn lời: nên rút gọn câu đó hoặc thêm cảnh.`
            : ''),
      );
      onApply(r);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Chưa đọc được lời');
    } finally {
      setBusy(null);
    }
  };

  const STEP: Record<Prep['scenes'], string> = {
    none: 'chưa',
    moving: 'đang làm…',
    done: 'xong',
    failed: 'lỗi',
  };

  return (
    <div className="grid gap-3 rounded border border-accent p-3">
      <div>
        <p className="font-medium">AI dựng video: viết lời trước, hình theo lời</p>
        <p className="text-xs text-muted">
          AI viết kịch bản lời đọc, chọn cho mỗi câu những cảnh hợp nhất từ các video đã tích ở bước
          1, đọc từng câu rồi cắt cảnh đúng bằng thời gian đọc, nên lời và hình luôn khớp. Lời đọc
          cũng được in lên video thay cho phụ đề. Xong thì mọi thứ được điền vào các bước bên dưới
          để anh/chị xem lại trước khi dựng.
        </p>
      </div>
      {videos.length === 0 ? (
        <p className="text-xs text-amber-700">Tích các video của sản phẩm ở bước 1 trước.</p>
      ) : (
        <>
          <div className="grid gap-1 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className={btnGhostCls}
                onClick={prepare}
                disabled={preparing || moving}
              >
                {preparing || moving
                  ? 'Đang chuẩn bị video…'
                  : `1. Chuẩn bị ${videos.length} video (chia cảnh, AI mô tả cảnh, tìm chữ cũ)`}
              </button>
              <span className="text-muted">
                Sẵn sàng {ready.length}/{videos.length} video. Cần Worker đang chạy; để trang này mở
                tới khi xong.
              </span>
            </div>
            <ul className="grid gap-0.5 text-muted">
              {videos.map((v, i) => {
                const p = preps[v.id];
                return (
                  <li key={v.id} className="truncate" title={v.title}>
                    Video {i + 1}: {shortTitle(v.title, 40)}
                    {p &&
                      ` · chia cảnh ${STEP[p.scenes]} · mô tả cảnh ${STEP[p.notes]} · tìm chữ cũ ${STEP[p.text]}`}
                    {p?.error && <span className="text-danger"> · {p.error}</span>}
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
            <input
              className={inputCls}
              placeholder="Mục tiêu, ví dụ: bán máy câu cho người mới, nhấn mạnh giá rẻ và bền"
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
          <div>
            <button
              type="button"
              className={btnGhostCls}
              onClick={write}
              disabled={!!busy || ready.length === 0}
              title={ready.length === 0 ? 'Chuẩn bị video trước' : undefined}
            >
              {busy === 'write'
                ? 'AI đang viết…'
                : board
                  ? '2. AI viết lại kịch bản'
                  : '2. AI viết kịch bản và chọn cảnh'}
            </button>
          </div>
          {board && (
            <>
              {board.skipped.length > 0 && (
                <p className="text-xs text-amber-700">
                  Không dùng:{' '}
                  {board.skipped.map((v) => `${shortTitle(v.title, 32)} (${v.reason})`).join('; ')}
                </p>
              )}
              <ol className="grid gap-2">
                {board.lines.map((l, i) => (
                  <li key={i} className="grid gap-1 rounded border border-line p-2">
                    <div className="flex items-center gap-2 text-xs text-muted">
                      <span>Câu {i + 1}</span>
                      <span>
                        {l.text.length}/{STORYBOARD.lineMax} ký tự
                      </span>
                      <button
                        type="button"
                        className="ml-auto underline"
                        onClick={() =>
                          setBoard((b) => b && { ...b, lines: b.lines.filter((_, k) => k !== i) })
                        }
                      >
                        Bỏ câu này
                      </button>
                    </div>
                    <textarea
                      className={inputCls}
                      rows={2}
                      maxLength={STORYBOARD.lineMax}
                      value={l.text}
                      onChange={(e) => setLine(i, { text: e.target.value })}
                    />
                    {l.scenes.map((ref, k) => {
                      const sc = board.scenes[ref]!;
                      return (
                        <div key={k} className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
                          <select
                            aria-label={`Cảnh ${k + 1} của câu ${i + 1}`}
                            className={`${inputCls} !w-auto min-w-0 max-w-full flex-1`}
                            value={ref}
                            onChange={(e) =>
                              setLine(i, {
                                scenes: l.scenes.map((x, j) =>
                                  j === k ? Number(e.target.value) : x,
                                ),
                              })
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
                          {l.scenes.length > 1 && (
                            <button
                              type="button"
                              className="underline"
                              onClick={() =>
                                setLine(i, { scenes: l.scenes.filter((_, j) => j !== k) })
                              }
                            >
                              Bỏ cảnh
                            </button>
                          )}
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
                          if (free) setLine(i, { scenes: [...l.scenes, free.ref] });
                        }}
                      >
                        + Thêm cảnh cho câu này
                      </button>
                    )}
                    <p
                      className="truncate text-xs text-muted"
                      title={l.scenes.map((r) => title(board.scenes[r]!.assetId)).join(', ')}
                    >
                      Cảnh cho thấy: {l.scenes.map((r) => board.scenes[r]!.note).join(' / ')}
                    </p>
                  </li>
                ))}
              </ol>
              <p className="text-xs text-muted">
                {picks}/{STORYBOARD.picksMax} cảnh. Sửa câu, đổi cảnh ở ô chọn, rồi chọn giọng và
                bấm đọc. Mỗi cảnh chỉ được cắt dài bằng thời gian đọc câu của nó.
              </p>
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
                <button type="button" className={btnCls} onClick={read} disabled={!!busy}>
                  {busy === 'read'
                    ? 'Đang đọc và cắt cảnh…'
                    : '3. Đọc lời, cắt cảnh và điền vào khung dựng'}
                </button>
              </div>
              <p className="text-xs text-muted">
                Viết kịch bản, mô tả cảnh và đọc lời là các lần gọi AI có tính phí.
              </p>
            </>
          )}
        </>
      )}
      {made && <p className="text-xs text-green-500">{made}</p>}
      {problem && <p className="text-xs text-danger">{problem}</p>}
    </div>
  );
}
