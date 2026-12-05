'use client';

import { useMemo, useState } from 'react';
import {
  ASSEMBLY_SCRIPT,
  AZURE_VOICE_STYLE_LABEL,
  LOCALIZATION_VOICES,
  SUBTITLE_LANGUAGE_LABEL,
  SUBTITLE_LANGUAGES,
  VOICE_INFO,
  voiceHasFixedStyle,
  VOICE_STYLE_PRESETS,
  type AssemblyScriptInput,
  type AssemblyScriptResponse,
  type DubResponse,
  type SubtitleLanguage,
} from '@maris/contracts';
import { btnGhostCls, inputCls } from '@/components/ui';
import { api } from '@/lib/api';
import { clock } from './ScenePicker';
import { shortTitle } from './AssembleSubtitles';

type Line = AssemblyScriptResponse['lines'][number];

/**
 * The voice of an assembly made from several videos (Sprint 109): AI writes one line for each
 * part from the descriptions of its scenes, as long as the part lasts; the person reads the lines
 * over, then one voice reads each at the time its part shows. The audio item made is chosen as the
 * voice of the assembly.
 */
export function AssembleScript({
  parts,
  titles,
  introSec,
  fade,
  onVoice,
}: {
  /** The parts of the form, or why they cannot be sent yet. */
  parts: AssemblyScriptInput['parts'] | string;
  /** The titles of the videos, by id. */
  titles: Record<string, string>;
  /** The length of the opening picture; 0 without one. */
  introSec: number;
  fade: boolean;
  onVoice: (made: DubResponse) => void;
}) {
  const [goal, setGoal] = useState('');
  const [language, setLanguage] = useState<SubtitleLanguage>('vi');
  const [lines, setLines] = useState<Line[] | null>(null);
  const [voice, setVoice] = useState<(typeof LOCALIZATION_VOICES)[number]>('auto');
  const [style, setStyle] = useState('');
  const [busy, setBusy] = useState<'write' | 'read' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [made, setMade] = useState<string | null>(null);
  const voices = LOCALIZATION_VOICES.filter(
    (v) => v === 'auto' || language === 'vi' || !VOICE_INFO[v].azure,
  );
  const info = voice === 'auto' ? null : VOICE_INFO[voice];
  const fixedStyle = voice !== 'auto' && voiceHasFixedStyle(voice);
  const sources = useMemo(
    () => (typeof parts === 'string' ? [] : [...new Set(parts.map((p) => p.assetId))]),
    [parts],
  );

  const write = async () => {
    if (typeof parts === 'string') return setProblem(parts);
    setBusy('write');
    setProblem(null);
    setMade(null);
    try {
      const r = await api<AssemblyScriptResponse>('/content/assemble/script', {
        method: 'POST',
        body: JSON.stringify({ parts, introSec, fade, goal, language }),
      });
      setLines(r.lines);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'AI chưa viết được lời đọc');
    } finally {
      setBusy(null);
    }
  };

  const read = async () => {
    if (!lines) return;
    setBusy('read');
    setProblem(null);
    try {
      const r = await api<DubResponse>('/content/assemble/voice', {
        method: 'POST',
        body: JSON.stringify({
          lines: lines
            .filter((l) => l.text.trim())
            .map((l) => ({ startSec: l.startSec, endSec: l.endSec, text: l.text })),
          language,
          voice,
          style: fixedStyle ? null : style || null,
          sourceAssetIds: sources,
        }),
      });
      setMade(
        `Đã đọc ${r.lines} dòng (${Math.round(r.durationSec)} giây) và chọn làm giọng đọc của video.` +
          (r.late ? ` ${r.late} dòng bắt đầu trễ vì dòng trước dài: nên rút gọn lời.` : ''),
      );
      onVoice(r);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Chưa đọc được lời');
    } finally {
      setBusy(null);
    }
  };

  const setText = (i: number, text: string) =>
    setLines((cur) => cur && cur.map((l, k) => (k === i ? { ...l, text } : l)));

  return (
    <div className="grid gap-2 rounded border border-line p-3 text-sm">
      <p className="font-medium">AI viết lời đọc theo từng đoạn</p>
      <p className="text-xs text-muted">
        Khi các đoạn lấy từ nhiều video, giọng đọc gốc không khớp nữa. AI viết mỗi đoạn một câu,
        theo mô tả các cảnh của đoạn đó và vừa đủ dài với đoạn, rồi giọng đọc AI đọc từng câu đúng
        lúc đoạn đó hiện. Nên bấm “AI mô tả các cảnh” cho các video trước để lời sát hình hơn.
      </p>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
        <input
          className={inputCls}
          placeholder="Mục tiêu (không bắt buộc), ví dụ: giới thiệu máy câu, nhấn mạnh giá rẻ và bền"
          maxLength={ASSEMBLY_SCRIPT.goalMax}
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
        />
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
        <button type="button" className={btnGhostCls} onClick={write} disabled={!!busy}>
          {busy === 'write' ? 'AI đang viết…' : lines ? 'AI viết lại' : 'AI viết lời'}
        </button>
      </div>
      {lines && (
        <>
          <ol className="grid gap-2">
            {lines.map((l, i) => {
              const src = typeof parts === 'string' ? undefined : parts[l.part]?.assetId;
              const over = l.text.length > l.maxChars;
              return (
                <li key={i} className="grid gap-1">
                  <span className="text-xs text-muted">
                    Đoạn {l.part + 1}
                    {src && titles[src] ? ` · ${shortTitle(titles[src]!, 32)}` : ''} · đọc từ{' '}
                    {clock(l.startSec)} đến {clock(l.endSec)} ·{' '}
                    {l.maxChars === 0 ? (
                      'đoạn quá ngắn, để trống'
                    ) : (
                      <span className={over ? 'text-danger' : ''}>
                        {l.text.length}/{l.maxChars} ký tự
                      </span>
                    )}
                  </span>
                  <textarea
                    className={inputCls}
                    rows={2}
                    maxLength={ASSEMBLY_SCRIPT.lineMax}
                    value={l.text}
                    onChange={(e) => setText(i, e.target.value)}
                  />
                </li>
              );
            })}
          </ol>
          <p className="text-xs text-muted">
            Sửa lời nếu cần. Câu dài quá số ký tự gợi ý sẽ bị đọc nhanh hơn hoặc lấn sang đoạn sau.
            Để trống một ô thì đoạn đó không có lời.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Giọng đọc lời của các đoạn"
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
            <button
              type="button"
              className={btnGhostCls}
              onClick={read}
              disabled={!!busy || !lines.some((l) => l.text.trim())}
            >
              {busy === 'read' ? 'Đang đọc…' : 'Đọc thành giọng đọc'}
            </button>
          </div>
          <p className="text-xs text-muted">
            Viết lời và đọc lời là các lần gọi AI có tính phí. Nếu đổi đoạn, thời điểm hay ảnh mở
            đầu, hãy bấm “AI viết lại” để lời khớp lại.
          </p>
        </>
      )}
      {made && <p className="text-xs text-green-500">{made}</p>}
      {problem && <p className="text-xs text-danger">{problem}</p>}
    </div>
  );
}
