'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  LOCALIZATION_STATUS_LABEL,
  SUBTITLE_LANGUAGE_LABEL,
  type LocalizationResponse,
  type LocalizationsResponse,
  type LocalizationStatus,
  SUBTITLE_LANGUAGES,
  type SubtitleLanguage,
  type SubtitleResponse,
  type SubtitlesResponse,
} from '@maris/contracts';
import { btnGhostCls, inputCls } from '@/components/ui';
import { api } from '@/lib/api';

const MOVING: LocalizationStatus[] = ['transcribing', 'translating', 'dubbing'];

/** A title cut to fit one line of a list: video titles copied from a platform can be very long. */
export function shortTitle(title: string, max = 48): string {
  const t = title.replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

/** The subtitles to print over the parts of each video of an assembly, by the id of the video. */
export type SubtitleByAsset = Record<string, string>;

/** The ready subtitles of a video in a language: the newest one with lines, if any. */
export function subtitleIn(
  list: readonly SubtitleResponse[] | undefined,
  language: SubtitleLanguage,
): SubtitleResponse | null {
  return (
    (list ?? []).find((s) => s.language === language && s.status === 'ready' && s.cueCount > 0) ??
    null
  );
}

/**
 * Printing the subtitles of the videos an assembly is made from over their parts (Sprint 93): one
 * language for the whole assembly; each video gives its newest ready subtitles in it. On a part
 * that hides old text the lines are placed on the hidden area.
 */
export function AssembleSubtitles({
  videos,
  language,
  onLanguage,
  onSubtitles,
  hidesText,
}: {
  /** The videos of the parts, each once. */
  videos: { id: string; title: string }[];
  language: SubtitleLanguage | '';
  onLanguage: (language: SubtitleLanguage | '') => void;
  onSubtitles: (subtitles: SubtitleByAsset) => void;
  /** "Che chữ cũ trong các đoạn" is on. */
  hidesText: boolean;
}) {
  const [lists, setLists] = useState<Record<string, SubtitleResponse[]>>({});
  /** Subtitles being made from here (Sprint 108): AI listens to each video and translates. */
  const [runs, setRuns] = useState<Record<string, LocalizationResponse>>({});
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ids = useMemo(() => videos.map((v) => v.id).join(','), [videos]);

  const read = (id: string) =>
    api<SubtitlesResponse>(`/content/assets/${id}/subtitles`)
      .then((r) => setLists((cur) => ({ ...cur, [id]: r.subtitles })))
      .catch(() => undefined);
  const readAll = () => {
    for (const id of ids ? ids.split(',') : []) void read(id);
  };

  useEffect(() => {
    if (!language) return;
    // The lists are read again on every choice: subtitles may have been made in the meantime.
    readAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read when the choice or videos change
  }, [language, ids]);

  // While subtitles are being made, follow each run and read the list again when it ends.
  const making = Object.values(runs).some((x) => MOVING.includes(x.status));
  useEffect(() => {
    if (!making) return;
    const timer = setInterval(() => {
      for (const [id, run] of Object.entries(runs)) {
        if (!MOVING.includes(run.status)) continue;
        api<LocalizationsResponse>(`/content/assets/${id}/localize`)
          .then((x) => {
            if (!x.localization) return;
            const next = x.localization;
            setRuns((cur) => ({ ...cur, [id]: next }));
            if (!MOVING.includes(next.status)) void read(id);
          })
          .catch(() => undefined);
      }
    }, 4000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- poll the runs that are moving
  }, [making, runs]);

  const missing = language
    ? videos.filter(
        (v) =>
          v.id in lists &&
          !subtitleIn(lists[v.id], language) &&
          !(runs[v.id] && MOVING.includes(runs[v.id]!.status)),
      )
    : [];
  /** Asks for subtitles in the chosen language for every video that has none, voice not read. */
  const makeMissing = async () => {
    if (!language) return;
    setAsking(true);
    setProblem(null);
    const failed: string[] = [];
    for (const v of missing) {
      try {
        const run = await api<LocalizationResponse>(`/content/assets/${v.id}/localize`, {
          method: 'POST',
          body: JSON.stringify({ language, dub: false }),
        });
        setRuns((cur) => ({ ...cur, [v.id]: run }));
      } catch (e) {
        failed.push(`${shortTitle(v.title, 32)}: ${e instanceof Error ? e.message : 'lỗi'}`);
      }
    }
    if (failed.length) setProblem(`Không gửi được: ${failed.join('; ')}`);
    setAsking(false);
  };

  useEffect(() => {
    const out: SubtitleByAsset = {};
    if (language)
      for (const v of videos) {
        const s = subtitleIn(lists[v.id], language);
        if (s) out[v.id] = s.id;
      }
    onSubtitles(out);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tell when the lists or the choice change
  }, [lists, language, ids]);

  return (
    <div className="rounded border border-line p-3 sm:col-span-2">
      <label className="flex flex-wrap items-center gap-2">
        In phụ đề của từng video lên các đoạn
        <select
          aria-label="Ngôn ngữ phụ đề của video dựng"
          className={`${inputCls} !w-auto`}
          value={language}
          onChange={(e) => onLanguage(e.target.value as SubtitleLanguage | '')}
        >
          <option value="">Không in phụ đề</option>
          {SUBTITLE_LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {SUBTITLE_LANGUAGE_LABEL[l]}
            </option>
          ))}
        </select>
      </label>
      {language && (
        <div className="mt-2 text-xs">
          <p className="text-muted">
            Mỗi đoạn mang phụ đề {SUBTITLE_LANGUAGE_LABEL[language]} mới nhất của video gốc, đúng
            phần lời nằm trong đoạn đó.{' '}
            {hidesText
              ? 'Đoạn có vùng che thì phụ đề nằm gọn trên vùng che; đoạn không có thì nằm phía dưới.'
              : 'Phụ đề nằm phía dưới. Muốn phụ đề nằm trên vùng che chữ cũ thì đánh dấu “Che chữ cũ trong các đoạn”.'}
          </p>
          {videos.length === 0 ? (
            <p className="mt-1 text-muted">Chưa có đoạn nào.</p>
          ) : (
            <ul className="mt-1 list-none space-y-0.5">
              {videos.map((v) => {
                const s = subtitleIn(lists[v.id], language);
                const run = runs[v.id];
                const moving = !!run && MOVING.includes(run.status);
                return (
                  <li
                    key={v.id}
                    title={v.title}
                    className={s || moving || !(v.id in lists) ? '' : 'text-amber-700'}
                  >
                    {shortTitle(v.title)}:{' '}
                    {!(v.id in lists)
                      ? 'đang xem…'
                      : s
                        ? `có phụ đề (${s.cueCount} dòng)`
                        : moving
                          ? `AI đang làm phụ đề: ${LOCALIZATION_STATUS_LABEL[run.status]}${run.note ? ` · ${run.note}` : ''}`
                          : run?.status === 'failed'
                            ? `chưa làm được phụ đề: ${run.errorMessage ?? 'lỗi không rõ'}`
                            : `chưa có phụ đề ${SUBTITLE_LANGUAGE_LABEL[language]}, đoạn của video này sẽ không có phụ đề.`}
                  </li>
                );
              })}
            </ul>
          )}
          {videos.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {missing.length > 0 && (
                <button
                  type="button"
                  className={btnGhostCls}
                  disabled={asking}
                  onClick={() => void makeMissing()}
                >
                  {asking
                    ? 'Đang gửi…'
                    : `AI làm phụ đề ${SUBTITLE_LANGUAGE_LABEL[language]} cho ${missing.length} video còn thiếu`}
                </button>
              )}
              <button type="button" className={btnGhostCls} onClick={readAll}>
                Xem lại phụ đề
              </button>
              {missing.length > 0 && (
                <span className="text-muted">
                  Máy Worker nghe lời nói thành phụ đề, AI dịch sang{' '}
                  {SUBTITLE_LANGUAGE_LABEL[language]} (có tính phí, không đọc giọng). Phụ đề đã có
                  được dùng lại.
                </span>
              )}
            </div>
          )}
          {problem && <p className="mt-1 text-danger">{problem}</p>}
        </div>
      )}
    </div>
  );
}
