'use client';

import { useEffect, useRef, useState } from 'react';
import {
  AZURE_VOICE_STYLE_LABEL,
  LOCALIZATION_STATUS_LABEL,
  LOCALIZATION_VOICES,
  VOICE_INFO,
  voiceHasFixedStyle,
  VOICE_STYLE_PRESETS,
  SUBTITLE_LANGUAGE_LABEL,
  SUBTITLE_LANGUAGES,
  type AssetResponse,
  type LocalizationResponse,
  type LocalizationsResponse,
  type LocalizationStatus,
  type SubtitleLanguage,
} from '@maris/contracts';
import { btnGhostCls, inputCls } from '@/components/ui';
import { api } from '@/lib/api';

const MOVING: LocalizationStatus[] = ['transcribing', 'translating', 'dubbing'];
/** The steps of a run in order, as the list under the button shows them. */
const STEPS: { status: LocalizationStatus; label: string }[] = [
  { status: 'transcribing', label: 'Nhận dạng lời nói' },
  { status: 'translating', label: 'AI dịch phụ đề' },
  { status: 'dubbing', label: 'Lồng tiếng' },
];

/** Where a step stands for a run that has not failed. */
export function stepState(
  run: Pick<LocalizationResponse, 'status' | 'dub'>,
  step: LocalizationStatus,
): 'done' | 'running' | 'waiting' | 'skipped' {
  if (step === 'dubbing' && !run.dub) return 'skipped';
  if (run.status === 'ready') return 'done';
  const order = STEPS.map((s) => s.status);
  const at = order.indexOf(run.status);
  const i = order.indexOf(step);
  return i < at ? 'done' : i === at ? 'running' : 'waiting';
}

const MARK = { done: '✓', running: '…', waiting: '○', skipped: '–' } as const;

/**
 * One button that makes the video ready for another language (Sprint 60): the speech becomes a
 * subtitle, the AI translates it, and a voice reads it. When the run is done, the subtitle and
 * the voice track are chosen in the form around this box.
 */
export function LocalizeBox({
  asset,
  onReady,
  onError,
  autoRender,
  onAutoRender,
}: {
  asset: AssetResponse;
  /**
   * A finished run's subtitle and voice track. `fresh`: the run ended while this page was open or
   * the person asked for it, so it replaces what the form has; otherwise (a run that was already
   * done when the page opened) it only fills what is still empty.
   */
  onReady: (made: {
    subtitleId: string | null;
    voiceItemId: string | null;
    fresh: boolean;
    /** The run ended while this page was watching it (not picked again by hand). */
    ended?: boolean;
  }) => void;
  onError?: (e: unknown) => void;
  /** Process the video as soon as a run ends (Sprint 90); the form around this box does it. */
  autoRender?: boolean;
  onAutoRender?: (on: boolean) => void;
}) {
  const [run, setRun] = useState<LocalizationResponse | null>(null);
  const [language, setLanguage] = useState<SubtitleLanguage>('vi');
  const [dub, setDub] = useState(true);
  const [voice, setVoice] = useState<(typeof LOCALIZATION_VOICES)[number]>('auto');
  const [style, setStyle] = useState('');
  // The Azure voices read Vietnamese only.
  const voices = LOCALIZATION_VOICES.filter(
    (v) => v === 'auto' || language === 'vi' || !VOICE_INFO[v].azure,
  );
  const info = voice === 'auto' ? null : VOICE_INFO[voice];
  const fixedStyle = voice !== 'auto' && voiceHasFixedStyle(voice);
  const [busy, setBusy] = useState(false);
  const path = `/content/assets/${asset.id}/localize`;
  const moving = !!run && MOVING.includes(run.status);
  // A run seen moving on this page replaces the form's choice when it ends; each run is told once.
  const watched = useRef<string | null>(null);
  const told = useRef<string | null>(null);
  const ready = useRef(onReady);
  ready.current = onReady;

  useEffect(() => {
    watched.current = null;
    told.current = null;
    setRun(null);
    api<LocalizationsResponse>(path)
      .then((r) => setRun(r.localization))
      .catch(() => undefined);
  }, [path]);

  useEffect(() => {
    if (!run) return;
    if (MOVING.includes(run.status)) watched.current = run.id;
    else if (run.status === 'ready' && told.current !== run.id) {
      told.current = run.id;
      ready.current({
        subtitleId: run.subtitleId,
        voiceItemId: run.voiceItemId,
        fresh: watched.current === run.id,
        ended: watched.current === run.id,
      });
      watched.current = null;
    }
  }, [run]);

  useEffect(() => {
    if (!moving) return;
    const timer = setInterval(() => {
      api<LocalizationsResponse>(path)
        .then((r) => setRun(r.localization))
        .catch(() => undefined);
    }, 3000);
    return () => clearInterval(timer);
  }, [moving, path]);

  const start = async () => {
    setBusy(true);
    try {
      const made = await api<LocalizationResponse>(path, {
        method: 'POST',
        body: JSON.stringify({
          language,
          dub,
          voice: dub ? voice : 'auto',
          style: dub && !fixedStyle && style ? style : null,
        }),
      });
      watched.current = made.id;
      setRun(made);
    } catch (e) {
      onError?.(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded border border-line p-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-medium">Làm bản theo ngôn ngữ (tự động)</span>
        <select
          aria-label="Ngôn ngữ của bản mới"
          className={`${inputCls} !w-auto`}
          value={language}
          disabled={moving}
          onChange={(e) => {
            const next = e.target.value as SubtitleLanguage;
            setLanguage(next);
            if (next !== 'vi' && info?.azure) {
              setVoice('auto');
              setStyle('');
            }
          }}
        >
          {SUBTITLE_LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {SUBTITLE_LANGUAGE_LABEL[l]}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={dub}
            disabled={moving}
            onChange={(e) => setDub(e.target.checked)}
          />
          Lồng tiếng
        </label>
        {dub && (
          <>
            <select
              aria-label="Giọng đọc của bản mới"
              className={`${inputCls} !w-auto`}
              value={voice}
              disabled={moving}
              title="Giọng đọc lồng tiếng. Các giọng của Azure chỉ đọc tiếng Việt."
              onChange={(e) => {
                setVoice(e.target.value as (typeof LOCALIZATION_VOICES)[number]);
                // The styles of one voice are not those of another.
                setStyle('');
              }}
            >
              {voices.map((v) => (
                <option key={v} value={v}>
                  {v === 'auto' ? 'Giọng tự chọn' : VOICE_INFO[v].label}
                </option>
              ))}
            </select>
            {fixedStyle ? (
              <select
                aria-label="Phong cách đọc của bản mới"
                className={`${inputCls} !w-auto`}
                disabled
                title="Giọng này không đổi được phong cách (giọng cũ của Azure, hoặc giọng ElevenLabs đã có sẵn cách đọc). Hãy chọn giọng Grant, Harper hoặc một giọng OpenAI nếu cần phong cách."
              >
                <option>Giọng này không đổi phong cách</option>
              </select>
            ) : (
              <select
                aria-label="Phong cách đọc của bản mới"
                className={`${inputCls} !w-auto`}
                value={style}
                disabled={moving}
                title="Cách giọng đọc thể hiện. Giọng OpenAI đọc theo lời dặn; giọng Grant và Harper của Azure có vài phong cách riêng."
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
          </>
        )}
        {onAutoRender && (
          <label
            className="flex items-center gap-1"
            title="Khi phụ đề và giọng đọc làm xong, biểu mẫu bên dưới tự được gửi đi với các lựa chọn đang có (tỉ lệ khung hình, nhạc nền, logo…). Cần để trang này mở cho tới lúc đó."
          >
            <input
              type="checkbox"
              checked={!!autoRender}
              onChange={(e) => onAutoRender(e.target.checked)}
            />
            Xong thì tự xử lý video
          </label>
        )}
        <button type="button" className={btnGhostCls} onClick={start} disabled={busy || moving}>
          {moving ? 'Đang làm…' : run ? 'Làm lại' : 'Làm bản tự động'}
        </button>
      </div>
      <p className="mt-2 text-xs text-muted">
        Một lần bấm: máy Worker nghe lời nói thành phụ đề, AI dịch sang ngôn ngữ đã chọn, rồi giọng
        đọc AI đọc theo đúng thời điểm từng dòng. Phụ đề đã có được dùng lại. Dịch và lồng tiếng là
        các lần gọi AI có tính phí. Xong thì phụ đề và giọng đọc được chọn sẵn bên dưới; anh/chị
        chọn thêm nhạc nền ở ô “Nhạc nền” nếu muốn, xem lại rồi mới bấm xử lý video. Nếu đánh dấu
        “Xong thì tự xử lý video”, hãy chọn trước tỉ lệ khung hình, nhạc nền và các mục khác bên
        dưới, và để trang này mở: làm xong là video được giao cho Worker ngay.
      </p>
      {run ? (
        <div className="mt-2 text-xs">
          <p>
            Bản {SUBTITLE_LANGUAGE_LABEL[run.language]}
            {run.dub && run.voice && run.voice !== 'auto'
              ? `, giọng ${VOICE_INFO[run.voice].label.split(' ')[0]}`
              : ''}
            : {LOCALIZATION_STATUS_LABEL[run.status]}
            {run.note ? ` · ${run.note}` : ''}
          </p>
          {run.status !== 'failed' ? (
            <ul className="mt-1 list-none space-y-0.5">
              {STEPS.map((s) => {
                const state = stepState(run, s.status);
                return state === 'skipped' ? null : (
                  <li key={s.status} className={state === 'waiting' ? 'text-muted' : ''}>
                    {MARK[state]} {s.label}
                  </li>
                );
              })}
            </ul>
          ) : null}
          {run.status === 'ready' ? (
            <button
              type="button"
              className={`${btnGhostCls} mt-2`}
              onClick={() =>
                onReady({ subtitleId: run.subtitleId, voiceItemId: run.voiceItemId, fresh: true })
              }
            >
              Chọn phụ đề{run.voiceItemId ? ' và giọng đọc' : ''} của bản này
            </button>
          ) : null}
          {run.status === 'failed' ? (
            <p className="mt-1 text-danger">{run.errorMessage ?? 'Lỗi không rõ'}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
