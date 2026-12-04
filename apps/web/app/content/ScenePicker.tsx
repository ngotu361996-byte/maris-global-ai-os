'use client';

import { useEffect, useState } from 'react';
import {
  easyScenes,
  sceneRuns,
  sceneTextLevel,
  TEXT_LEVEL_LABEL,
  type AssetResponse,
  type TextLevel,
  type TextSearchesResponse,
  type VideoAnalysesResponse,
  type VideoAnalysisResponse,
} from '@maris/contracts';
import { btnGhostCls } from '@/components/ui';
import { api, fileUrl } from '@/lib/api';

/** Seconds as the cut fields read them: minutes:seconds, with tenths when there are any. */
export function clock(sec: number): string {
  const t = Math.max(0, Math.round(sec * 10) / 10);
  const m = Math.floor(t / 60);
  const s = Math.round((t - m * 60) * 10) / 10;
  const whole = Math.floor(s);
  const tenth = Math.round((s - whole) * 10);
  return `${m}:${String(whole).padStart(2, '0')}${tenth ? `.${tenth}` : ''}`;
}

/** The scenes a click chooses: one scene, then a second click stretches the choice to it. */
export function pickScenes(
  chosen: { from: number; to: number } | null,
  clicked: number,
): { from: number; to: number } {
  if (!chosen || chosen.from !== chosen.to) return { from: clicked, to: clicked };
  return { from: Math.min(chosen.from, clicked), to: Math.max(chosen.from, clicked) };
}

const LEVEL_CLS: Record<TextLevel, string> = {
  clean: 'text-green-500',
  easy: 'text-amber-500',
  hard: 'text-danger',
};

/**
 * The scenes of the source video (Sprint 58): a Worker finds where the picture changes and makes
 * one sheet with a picture of every scene. Clicking scenes fills in the part of the video to keep.
 */
export function ScenePicker({
  asset,
  onPick,
  onError,
  hint = 'Ô “Cắt từ” và “Đến” bên dưới tự điền theo.',
  clearSignal = 0,
  reload = 0,
  onSelect,
}: {
  /** Changing this number reads the scenes again, e.g. after the page asked for them (Sprint 106). */
  reload?: number;
  asset: AssetResponse;
  /**
   * Ticking scenes one by one (Sprint 106): each click turns one scene on or off, and this gets
   * the parts the ticked scenes make, a run of scenes next to each other being one part. With it
   * there is also a button that ticks every scene that is clean or easy to clean (Sprint 105).
   * Without it a click picks one stretch of scenes, given to `onPick`.
   */
  onSelect?: (cuts: { start: number; end: number | null }[]) => void;
  /** What a click on scenes does on the page that shows them. */
  hint?: string;
  /** Changing this number forgets the scenes clicked, e.g. once they have been used. */
  clearSignal?: number;
  /** The part to keep, in seconds; `end` null runs to the end of the video. */
  onPick?: (cut: { start: number; end: number | null } | null) => void;
  onError?: (e: unknown) => void;
}) {
  const [analysis, setAnalysis] = useState<VideoAnalysisResponse | null>(null);
  const [workers, setWorkers] = useState<number | null>(null);
  const [sheetUrl, setSheetUrl] = useState<string | null>(null);
  const [chosen, setChosen] = useState<{ from: number; to: number } | null>(null);
  /** The scenes ticked when several can be (Sprint 106). */
  const [ticked, setTicked] = useState<number[]>([]);
  const multi = !!onSelect;
  const [describing, setDescribing] = useState(false);
  const running = analysis?.status === 'queued' || analysis?.status === 'running';
  const path = `/content/assets/${asset.id}/analyze`;

  useEffect(() => {
    setChosen(null);
    setTicked([]);
    api<VideoAnalysesResponse>(path)
      .then((r) => {
        setAnalysis(r.analysis);
        setWorkers(r.workers.filter((w) => w.online).length);
      })
      .catch(() => setWorkers(null));
  }, [path]);

  useEffect(() => {
    if (!reload) return;
    api<VideoAnalysesResponse>(path)
      .then((r) => setAnalysis(r.analysis))
      .catch(() => undefined);
  }, [reload, path]);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      api<VideoAnalysesResponse>(path)
        .then((r) => setAnalysis(r.analysis))
        .catch(() => undefined);
    }, 2000);
    return () => clearInterval(timer);
  }, [running, path]);

  useEffect(() => {
    setChosen(null);
    setTicked([]);
  }, [clearSignal]);

  // When old text shows, from the latest search for it (Sprint 105): scenes are marked clean,
  // easy or hard to clean.
  const [spans, setSpans] = useState<TextSearchesResponse['search'] | null>(null);
  useEffect(() => {
    setSpans(null);
    api<TextSearchesResponse>(`/content/assets/${asset.id}/find-text`)
      .then((r) => setSpans(r.search))
      .catch(() => undefined);
  }, [asset.id]);

  const sheetItem = analysis?.sheet?.itemId ?? null;
  useEffect(() => {
    setSheetUrl(null);
    if (!sheetItem) return;
    let u: string | null = null;
    let gone = false;
    fileUrl(`/content/items/${sheetItem}/versions/1/file?inline=1`)
      .then((x) => {
        if (gone) return URL.revokeObjectURL(x);
        u = x;
        setSheetUrl(x);
      })
      .catch(() => setSheetUrl(null));
    return () => {
      gone = true;
      if (u) URL.revokeObjectURL(u);
    };
  }, [sheetItem]);

  /** Forgets the scenes clicked, and tells the page. */
  const forget = () => {
    setChosen(null);
    setTicked([]);
    onPick?.(null);
    onSelect?.([]);
  };

  const start = async () => {
    forget();
    try {
      setAnalysis(await api<VideoAnalysisResponse>(path, { method: 'POST', body: '{}' }));
    } catch (e) {
      onError?.(e);
    }
  };

  /** Asks an AI that looks at pictures to describe each scene (Sprint 59). */
  const describe = async () => {
    setDescribing(true);
    try {
      setAnalysis(
        await api<VideoAnalysisResponse>(`${path}/describe`, { method: 'POST', body: '{}' }),
      );
    } catch (e) {
      onError?.(e);
    } finally {
      setDescribing(false);
    }
  };

  const scenes = analysis?.scenes ?? null;
  const levels =
    scenes && spans?.spans ? scenes.map((sc) => sceneTextLevel(sc, spans.spans!)) : null;
  const easy = levels ? easyScenes(levels) : [];
  const notes = analysis?.notes ?? null;
  const sheet = analysis?.sheet ?? null;
  const tick = (next: number[]) => {
    if (!scenes) return;
    setTicked(next);
    onSelect?.(sceneRuns(scenes, next));
  };
  const click = (i: number) => {
    if (!scenes) return;
    if (multi) {
      tick(ticked.includes(i) ? ticked.filter((x) => x !== i) : [...ticked, i]);
      return;
    }
    const next = pickScenes(chosen, i);
    setChosen(next);
    const last = next.to === scenes.length - 1;
    onPick?.({ start: scenes[next.from]!.start, end: last ? null : scenes[next.to]!.end });
  };

  return (
    <div className="rounded border border-line p-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-medium">Các cảnh của video</span>
        <button type="button" className={btnGhostCls} onClick={start} disabled={running}>
          {running ? 'Đang chia cảnh…' : scenes ? 'Chia cảnh lại' : 'Chia cảnh'}
        </button>
        {scenes && sheet ? (
          <button type="button" className={btnGhostCls} onClick={describe} disabled={describing}>
            {describing ? 'AI đang xem các cảnh…' : notes ? 'AI mô tả lại' : 'AI mô tả các cảnh'}
          </button>
        ) : null}
        {running ? (
          <span className="text-xs text-muted">
            {analysis?.progress ?? 0}%{analysis?.progressNote ? ` · ${analysis.progressNote}` : ''}
          </span>
        ) : null}
        {workers === 0 && !running ? (
          <span className="text-xs text-muted">
            Chưa có máy Worker nào đang bật nhận việc này (cần FFmpeg và bản Worker mới).
          </span>
        ) : null}
        {chosen || ticked.length > 0 ? (
          <button type="button" className={btnGhostCls} onClick={forget}>
            Bỏ chọn cảnh
          </button>
        ) : null}
      </div>
      {analysis?.status === 'failed' || (analysis?.status === 'completed' && !scenes) ? (
        <p className="mt-2 text-xs text-danger">
          Không chia được cảnh: {analysis.errorMessage ?? 'không rõ lý do'}
        </p>
      ) : null}
      {scenes && !sheet ? (
        <p className="mt-2 text-xs text-muted">
          Bảng ảnh các cảnh không còn trong kho; bấm “Chia cảnh lại” để làm lại.
        </p>
      ) : null}
      {scenes ? (
        <>
          <p className="mt-2 text-xs text-muted">
            {multi
              ? `${scenes.length} cảnh, đã tích ${ticked.length}. Bấm từng cảnh để tích hoặc bỏ tích, không cần liền nhau; các cảnh liền nhau được tích gộp thành một đoạn.`
              : `${scenes.length} cảnh. Bấm một cảnh để giữ riêng cảnh đó; bấm thêm một cảnh khác để giữ từ cảnh này đến cảnh kia.`}{' '}
            {hint}
          </p>
          {levels ? (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <span className="text-muted">
                Theo chữ cũ AI tìm thấy: {levels.filter((l) => l === 'clean').length} cảnh sạch,{' '}
                {levels.filter((l) => l === 'easy').length} cảnh dễ che (nền trơn, xóa sạch),{' '}
                {levels.filter((l) => l === 'hard').length} cảnh khó che (chữ đè lên tay, sản phẩm).
              </span>
              {multi && easy.length > 0 ? (
                <button type="button" className={btnGhostCls} onClick={() => tick(easy)}>
                  Tích các cảnh sạch và dễ che ({easy.length} cảnh)
                </button>
              ) : null}
            </div>
          ) : spans === null || spans?.status === 'completed' ? (
            <p className="mt-2 text-xs text-muted">
              Bấm “AI tìm chữ cũ” cho video này để biết cảnh nào sạch, dễ che hay khó che.
            </p>
          ) : null}
          <div className="mt-2 flex flex-wrap gap-2">
            {scenes.map((s, i) => {
              const on = multi
                ? ticked.includes(i)
                : !!chosen && i >= chosen.from && i <= chosen.to;
              const col = sheet ? i % sheet.cols : 0;
              const row = sheet ? Math.floor(i / sheet.cols) : 0;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => click(i)}
                  aria-pressed={on}
                  title={`Cảnh ${i + 1}: ${clock(s.start)} đến ${clock(s.end)}${notes ? `. ${notes.scenes[i]}` : ''}`}
                  className={`rounded border p-1 text-left text-xs ${on ? 'border-accent' : 'border-line'}`}
                >
                  <span
                    className="block rounded bg-black/40"
                    style={{
                      width: sheet && sheet.cellW < sheet.cellH ? 68 : 120,
                      aspectRatio: sheet ? `${sheet.cellW} / ${sheet.cellH}` : '16 / 9',
                      ...(sheet && sheetUrl
                        ? {
                            backgroundImage: `url(${sheetUrl})`,
                            backgroundSize: `${sheet.cols * 100}% ${sheet.rows * 100}%`,
                            backgroundPosition: `${sheet.cols > 1 ? (col / (sheet.cols - 1)) * 100 : 0}% ${sheet.rows > 1 ? (row / (sheet.rows - 1)) * 100 : 0}%`,
                          }
                        : {}),
                    }}
                  />
                  <span className="mt-1 block">
                    {multi ? (on ? '☑ ' : '☐ ') : ''}Cảnh {i + 1} · {clock(s.start)}–{clock(s.end)}
                  </span>
                  <span className="block text-muted">
                    {Math.round((s.end - s.start) * 10) / 10} giây
                  </span>
                  {levels ? (
                    <span className={`block ${LEVEL_CLS[levels[i]!]}`}>
                      {TEXT_LEVEL_LABEL[levels[i]!]}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
          {notes ? (
            <div className="mt-3 text-xs">
              <p className="font-medium">AI mô tả ({notes.model})</p>
              {notes.summary ? <p className="mt-1 text-muted">{notes.summary}</p> : null}
              <ol className="mt-1 list-none space-y-1">
                {notes.scenes.map((t, i) => (
                  <li key={i}>
                    <span className="text-muted">
                      Cảnh {i + 1} · {clock(scenes[i]!.start)}–{clock(scenes[i]!.end)}:
                    </span>{' '}
                    {t}
                  </li>
                ))}
              </ol>
              <p className="mt-1 text-muted">
                AI chỉ nhìn một ảnh của mỗi cảnh nên có thể tả sai; hãy xem lại trước khi dùng.
              </p>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
