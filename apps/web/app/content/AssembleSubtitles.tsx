'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  SUBTITLE_LANGUAGE_LABEL,
  SUBTITLE_LANGUAGES,
  type SubtitleLanguage,
  type SubtitleResponse,
  type SubtitlesResponse,
} from '@maris/contracts';
import { inputCls } from '@/components/ui';
import { api } from '@/lib/api';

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
  const ids = useMemo(() => videos.map((v) => v.id).join(','), [videos]);

  useEffect(() => {
    if (!language) return;
    // The lists are read again on every choice: subtitles may have been made in the meantime.
    for (const id of ids ? ids.split(',') : [])
      api<SubtitlesResponse>(`/content/assets/${id}/subtitles`)
        .then((r) => setLists((cur) => ({ ...cur, [id]: r.subtitles })))
        .catch(() => undefined);
  }, [language, ids]);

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
                return (
                  <li key={v.id} className={s || !(v.id in lists) ? '' : 'text-amber-700'}>
                    {v.title}:{' '}
                    {!(v.id in lists)
                      ? 'đang xem…'
                      : s
                        ? `có phụ đề (${s.cueCount} dòng)`
                        : `chưa có phụ đề ${SUBTITLE_LANGUAGE_LABEL[language]}, đoạn của video này sẽ không có phụ đề. Làm phụ đề ở khung “Phụ đề” của video đó trước.`}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
