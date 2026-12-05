'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  SUBTITLE_LANGUAGE_LABEL,
  SUBTITLE_LANGUAGES,
  SUBTITLE_LIMITS,
  SUBTITLE_SOURCE_LABEL,
  SUBTITLE_STATUS_LABEL,
  TRANSCRIBE_LANGUAGES,
  AZURE_VOICE_STYLE_LABEL,
  VOICE_INFO,
  voiceHasFixedStyle,
  VOICE_STYLE_PRESETS,
  VOICES,
  type AssetResponse,
  type Cue,
  type DubResponse,
  type SubtitleDetailResponse,
  type SubtitleLanguage,
  type SubtitleResponse,
  type SubtitlesResponse,
  type TranscribeLanguage,
  type Voice,
} from '@maris/contracts';
import { btnCls, btnGhostCls, inputCls } from '@/components/ui';
import { HintNote, hintRing, useToolHint, type ToolHint } from './tool-hint';
import { api, apiDownload } from '@/lib/api';
import { parseClock } from './VideoProcessor';

/** inputCls is full width; a class added beside `w-full` does not reliably win, so replace it. */
const narrowCls = inputCls.replace('w-full', 'w-auto');

/** Most subtitles are translated into Vietnamese; a Vietnamese one into English. */
const defaultTarget = (s: SubtitleResponse): SubtitleLanguage =>
  s.language === 'vi' ? 'en' : 'vi';

const langLabel = (l: TranscribeLanguage) =>
  l === 'auto' ? 'Tự nhận biết' : SUBTITLE_LANGUAGE_LABEL[l];

/** 75.5 → "1:15.5" (what people type back into the editor). */
function clock(t: number): string {
  const m = Math.floor(t / 60);
  const s = Math.round((t - m * 60) * 10) / 10;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function statusText(s: SubtitleResponse): string {
  const j = s.job;
  if (s.status === 'transcribing') {
    if (!j || j.status === 'queued')
      return 'Đang chờ máy Worker có Media AI (gói speech) nhận việc';
    return `${j.deviceName ?? 'Worker'} đang nhận dạng lời nói (${j.progress}%)${j.progressNote ? `: ${j.progressNote}` : ''}`;
  }
  if (s.status === 'translating') return 'AI đang dịch, thường mất dưới một phút';
  if (s.status === 'failed') return `Lỗi: ${s.errorMessage ?? 'không rõ'}`;
  return `${s.cueCount} dòng · dài ${clock(s.durationSec)}`;
}

interface Row {
  start: string;
  end: string;
  text: string;
}

/** Hand editing of one ready subtitle: time and text of each line, saved with its revision. */
function CueEditor({
  subtitle,
  onSaved,
  onError,
}: {
  subtitle: SubtitleResponse;
  onSaved: (msg: string) => void;
  onError: (e: unknown) => void;
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [revision, setRevision] = useState(subtitle.revision);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<SubtitleDetailResponse>(`/content/subtitles/${subtitle.id}`)
      .then((d) => {
        setRevision(d.revision);
        setRows(d.cues.map((c) => ({ start: clock(c.start), end: clock(c.end), text: c.text })));
      })
      .catch(onError);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per subtitle
  }, [subtitle.id]);

  if (!rows) return <p className="text-muted">Đang tải phụ đề…</p>;
  const set = (i: number, patch: Partial<Row>) =>
    setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  async function save() {
    const cues: Cue[] = [];
    for (const [i, r] of rows!.entries()) {
      const start = parseClock(r.start);
      const end = parseClock(r.end);
      if (start === null || end === null || Number.isNaN(start) || Number.isNaN(end))
        return onError(new Error(`Dòng ${i + 1}: thời điểm ghi dạng phút:giây, ví dụ 1:05.5`));
      if (!r.text.trim()) continue;
      cues.push({ start, end, text: r.text });
    }
    cues.sort((a, b) => a.start - b.start);
    setBusy(true);
    try {
      const d = await api<SubtitleResponse>(`/content/subtitles/${subtitle.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ cues, revision }),
      });
      setRevision(d.revision);
      onSaved('Đã lưu phụ đề.');
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 grid gap-2">
      <p className="text-muted">
        Sửa chữ hoặc thời điểm (phút:giây). Xóa hết chữ của một dòng để bỏ dòng đó.
      </p>
      <div className="max-h-96 overflow-auto rounded border border-line">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-bg text-left text-muted">
            <tr>
              <th className="w-8 p-1">#</th>
              <th className="w-24 p-1">Bắt đầu</th>
              <th className="w-24 p-1">Kết thúc</th>
              <th className="p-1">Nội dung</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-line align-top">
                <td className="p-1 text-muted">{i + 1}</td>
                <td className="p-1">
                  <input
                    aria-label={`Bắt đầu dòng ${i + 1}`}
                    className={inputCls}
                    value={r.start}
                    onChange={(e) => set(i, { start: e.target.value })}
                  />
                </td>
                <td className="p-1">
                  <input
                    aria-label={`Kết thúc dòng ${i + 1}`}
                    className={inputCls}
                    value={r.end}
                    onChange={(e) => set(i, { end: e.target.value })}
                  />
                </td>
                <td className="p-1">
                  <textarea
                    aria-label={`Nội dung dòng ${i + 1}`}
                    className={inputCls}
                    rows={1}
                    maxLength={SUBTITLE_LIMITS.cueTextMax}
                    value={r.text}
                    onChange={(e) => set(i, { text: e.target.value })}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnCls} disabled={busy} onClick={() => void save()}>
          {busy ? 'Đang lưu…' : 'Lưu phụ đề'}
        </button>
        <button
          type="button"
          className={btnGhostCls}
          disabled={busy || rows.length >= SUBTITLE_LIMITS.cuesMax}
          onClick={() => {
            const last = rows[rows.length - 1];
            const at = last ? (parseClock(last.end) ?? 0) : 0;
            const t = Number.isNaN(at) ? 0 : at;
            setRows([...rows, { start: clock(t), end: clock(t + 2), text: '' }]);
          }}
        >
          Thêm dòng
        </button>
      </div>
    </div>
  );
}

/**
 * Subtitles of a video or audio file (Sprint 53): made from its speech by a Media AI worker,
 * brought in from an SRT/VTT file, edited by hand, translated by AI, downloaded, and printed onto
 * a processed video (in “Xử lý video”).
 */
export function SubtitlePanel({
  asset,
  canManage = true,
  onDone,
  onError,
  hint,
}: {
  asset: AssetResponse;
  /** Hides the buttons that change subtitles (the API checks the rights in any case). */
  canManage?: boolean;
  onDone: (msg: string) => void;
  onError: (e: unknown) => void;
  /** A step of the AI plan to do here (Sprint 83). */
  hint?: ToolHint | null;
}) {
  const plan = useToolHint<HTMLElement>(hint, ['vid.subtitle']);
  const [data, setData] = useState<SubtitlesResponse | null>(null);
  const [language, setLanguage] = useState<TranscribeLanguage>('auto');
  const [importLang, setImportLang] = useState<SubtitleLanguage>('vi');
  const [target, setTarget] = useState<Record<string, SubtitleLanguage>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dubVoice, setDubVoice] = useState<Voice | 'auto'>('auto');
  // How the voice should read (Sprint 86): words for a voice of OpenAI, a style of the voice's own
  // for the Azure voices that have them. Empty: the default.
  const [dubStyle, setDubStyle] = useState('');
  const [dubbing, setDubbing] = useState<string | null>(null);
  // The Azure voices read Vietnamese only (Sprint 80); for another language the choice falls back.
  const azureOk = (s: { language: string | null }) => !s.language || s.language === 'vi';
  const voiceFor = (s: { language: string | null }): Voice | 'auto' =>
    dubVoice !== 'auto' && VOICE_INFO[dubVoice].azure && !azureOk(s) ? 'auto' : dubVoice;

  const load = useCallback(
    () =>
      api<SubtitlesResponse>(`/content/assets/${asset.id}/subtitles`)
        .then(setData)
        .catch(() => {}),
    [asset.id],
  );
  useEffect(() => void load(), [load]);
  const active = data?.subtitles.some(
    (s) => s.status === 'transcribing' || s.status === 'translating',
  );
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => void load(), 3000);
    return () => clearInterval(t);
  }, [active, load]);

  async function act(fn: () => Promise<unknown>, msg: string) {
    setBusy(true);
    try {
      await fn();
      await load();
      onDone(msg);
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  }
  const send = (path: string, method: string, body?: unknown) =>
    api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

  /** Reads every line of the subtitle aloud at its time: one voice track for the video. */
  async function dub(s: SubtitleResponse) {
    setBusy(true);
    setDubbing(s.id);
    try {
      const r = await api<DubResponse>(`/content/subtitles/${s.id}/voiceover`, {
        method: 'POST',
        body: JSON.stringify({ voice: voiceFor(s), style: dubStyle || null }),
      });
      const notes = [
        r.hurried ? `${r.hurried} dòng được đọc nhanh hơn cho kịp dòng sau` : '',
        r.late ? `${r.late} dòng bắt đầu trễ vì dòng trước quá dài` : '',
      ].filter(Boolean);
      onDone(
        `Đã tạo giọng đọc “${r.title}” (${r.lines} dòng, dài ${clock(r.durationSec)}${notes.length ? `; ${notes.join(', ')}` : ''}). ` +
          'Chọn nó ở ô “Giọng đọc lồng vào” trong Xử lý video, chọn “Thay hẳn tiếng gốc”, rồi bấm Xử lý.',
      );
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
      setDubbing(null);
    }
  }

  async function importFile(file: File) {
    if (file.size > SUBTITLE_LIMITS.importMaxChars * 4)
      return onError(new Error('Tệp phụ đề quá lớn'));
    const text = await file.text();
    await act(
      () =>
        send(`/content/assets/${asset.id}/subtitles`, 'POST', {
          mode: 'import',
          language: importLang,
          file: text,
        }),
      `Đã nhập phụ đề từ ${file.name}.`,
    );
  }

  const blocked =
    asset.rightsStatus === 'restricted'
      ? 'Tệp này được đánh dấu “Không được dùng” nên không làm phụ đề được.'
      : asset.archivedAt
        ? 'Tệp đã được lưu trữ.'
        : null;
  const online = data?.workers.filter((w) => w.online) ?? [];

  return (
    <section
      ref={plan.ref}
      className={`mb-4 rounded-md border border-line p-3 text-sm ${plan.mine ? hintRing : ''}`}
    >
      <h3 className="mb-2 font-semibold">Phụ đề</h3>
      {plan.mine && <HintNote hint={plan.mine} />}
      {blocked ? (
        <p className="text-muted">{blocked}</p>
      ) : (
        canManage && (
          <div className="grid gap-3">
            {data && online.length === 0 && (
              <p className="text-amber-700">
                Chưa có máy Worker nào nhận dạng lời nói được. Trên máy Worker, chạy{' '}
                <code>pnpm worker media-ai setup --pack speech</code> (cần Docker, tải khoảng 1,6
                GB) rồi chạy lại Worker. Việc vẫn được lưu và chờ máy nhận.
              </p>
            )}
            <div className="flex flex-wrap items-end gap-2">
              <label className="grid gap-1">
                Ngôn ngữ người nói
                <select
                  className={inputCls}
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as TranscribeLanguage)}
                >
                  {TRANSCRIBE_LANGUAGES.map((l) => (
                    <option key={l} value={l}>
                      {langLabel(l)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className={btnCls}
                disabled={busy}
                onClick={() =>
                  act(
                    () =>
                      send(`/content/assets/${asset.id}/subtitles`, 'POST', {
                        mode: 'transcribe',
                        language,
                      }),
                    'Đã giao việc. Máy Worker sẽ nghe lời nói và tạo phụ đề; video dài có thể mất vài phút.',
                  )
                }
              >
                Tạo phụ đề từ lời nói
              </button>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="grid gap-1">
                Ngôn ngữ của tệp
                <select
                  className={inputCls}
                  value={importLang}
                  onChange={(e) => setImportLang(e.target.value as SubtitleLanguage)}
                >
                  {SUBTITLE_LANGUAGES.map((l) => (
                    <option key={l} value={l}>
                      {SUBTITLE_LANGUAGE_LABEL[l]}
                    </option>
                  ))}
                </select>
              </label>
              <label className={`${btnGhostCls} cursor-pointer`}>
                Nhập tệp SRT/VTT
                <input
                  type="file"
                  accept=".srt,.vtt,text/vtt,application/x-subrip"
                  className="hidden"
                  disabled={busy}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void importFile(f);
                  }}
                />
              </label>
            </div>
          </div>
        )
      )}

      {data && data.subtitles.length === 0 && (
        <p className="mt-2 text-muted">Chưa có phụ đề nào.</p>
      )}
      {data && data.subtitles.length > 0 && (
        <ul className="mt-3 grid gap-3">
          {data.subtitles.map((s) => (
            <li key={s.id} className="rounded border border-line p-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <strong>
                  {/* The language first: titles of one video's subtitles look alike. */}
                  {s.language ? SUBTITLE_LANGUAGE_LABEL[s.language] : 'Chưa rõ ngôn ngữ'} ·{' '}
                  {s.title}
                </strong>
                <span className="text-muted">{SUBTITLE_STATUS_LABEL[s.status]}</span>
              </div>
              <p className="text-muted">
                {SUBTITLE_SOURCE_LABEL[s.source]} · {s.createdByName}
                {s.updatedByName ? ` · sửa bởi ${s.updatedByName}` : ''}
              </p>
              <p>{statusText(s)}</p>
              {s.status === 'ready' && s.errorMessage && (
                <p className="text-amber-700">{s.errorMessage}</p>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {s.status === 'ready' && (
                  <>
                    {canManage && (
                      <button
                        type="button"
                        className={btnGhostCls}
                        onClick={() => setEditing(editing === s.id ? null : s.id)}
                      >
                        {editing === s.id ? 'Đóng' : 'Sửa'}
                      </button>
                    )}
                    {(['srt', 'vtt'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        className={btnGhostCls}
                        onClick={() =>
                          apiDownload(`/content/subtitles/${s.id}/file?format=${f}`).catch(onError)
                        }
                      >
                        Tải {f.toUpperCase()}
                      </button>
                    ))}
                    {canManage && (
                      <>
                        <select
                          aria-label="Dịch sang"
                          className={narrowCls}
                          value={target[s.id] ?? defaultTarget(s)}
                          onChange={(e) =>
                            setTarget({ ...target, [s.id]: e.target.value as SubtitleLanguage })
                          }
                        >
                          {SUBTITLE_LANGUAGES.filter((l) => l !== s.language).map((l) => (
                            <option key={l} value={l}>
                              {SUBTITLE_LANGUAGE_LABEL[l]}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className={btnCls}
                          disabled={busy}
                          onClick={() =>
                            act(
                              () =>
                                send(`/content/subtitles/${s.id}/translate`, 'POST', {
                                  language: target[s.id] ?? defaultTarget(s),
                                }),
                              'AI đang dịch phụ đề. Bản dịch là một phụ đề mới, bản gốc giữ nguyên.',
                            )
                          }
                        >
                          AI dịch
                        </button>
                        <select
                          aria-label="Giọng đọc"
                          className={narrowCls}
                          value={voiceFor(s)}
                          title="Các giọng có chữ “Azure” là giọng tiếng Việt của Azure Speech, chỉ đọc phụ đề tiếng Việt và cần key Azure trong Secret Vault. Grant và Harper (MAI-Voice, bản thử nghiệm của Azure) đọc biểu cảm hơn và có phong cách riêng."
                          onChange={(e) => {
                            setDubVoice(e.target.value as Voice | 'auto');
                            // The styles of one voice are not those of another.
                            setDubStyle('');
                          }}
                        >
                          <option value="auto">Giọng tự chọn</option>
                          {VOICES.filter((v) => azureOk(s) || !VOICE_INFO[v].azure).map((v) => (
                            <option key={v} value={v}>
                              {VOICE_INFO[v].label}
                            </option>
                          ))}
                        </select>
                        {(() => {
                          const v = voiceFor(s);
                          const info = v === 'auto' ? null : VOICE_INFO[v];
                          // The older Azure voices and ElevenLabs cannot be told how to read.
                          if (v !== 'auto' && voiceHasFixedStyle(v))
                            return (
                              <select
                                aria-label="Phong cách đọc"
                                className={narrowCls}
                                disabled
                                title="Giọng này không đổi được phong cách (giọng cũ của Azure, hoặc giọng ElevenLabs đã có sẵn cách đọc). Hãy chọn giọng Grant, Harper hoặc một giọng OpenAI nếu cần phong cách."
                              >
                                <option>Giọng này không đổi phong cách</option>
                              </select>
                            );
                          return (
                            <select
                              aria-label="Phong cách đọc"
                              className={narrowCls}
                              value={dubStyle}
                              title="Cách giọng đọc thể hiện. Giọng OpenAI đọc theo lời dặn; giọng Grant và Harper của Azure có vài phong cách riêng."
                              onChange={(e) => setDubStyle(e.target.value)}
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
                          );
                        })()}
                        <button
                          type="button"
                          className={btnCls}
                          disabled={busy}
                          title="AI đọc từng dòng phụ đề này đúng thời điểm của nó, thành một bản giọng đọc để lồng vào video"
                          onClick={() => void dub(s)}
                        >
                          {dubbing === s.id ? `Đang đọc ${s.cueCount} dòng…` : 'Lồng tiếng'}
                        </button>
                      </>
                    )}
                  </>
                )}
                {canManage && s.status === 'failed' && s.source === 'speech' && (
                  <button
                    type="button"
                    className={btnCls}
                    disabled={busy}
                    onClick={() =>
                      act(
                        () => send(`/content/subtitles/${s.id}/retry`, 'POST'),
                        'Đã giao lại việc.',
                      )
                    }
                  >
                    Chạy lại
                  </button>
                )}
                {canManage && s.status !== 'translating' && (
                  <button
                    type="button"
                    className={btnGhostCls}
                    disabled={busy}
                    onClick={() => {
                      if (confirm(`Xóa phụ đề “${s.title}”?`))
                        void act(
                          () => send(`/content/subtitles/${s.id}`, 'DELETE'),
                          'Đã xóa phụ đề.',
                        );
                    }}
                  >
                    Xóa
                  </button>
                )}
              </div>
              {editing === s.id && s.status === 'ready' && (
                <CueEditor
                  key={s.id}
                  subtitle={s}
                  onSaved={(m) => {
                    void load();
                    onDone(m);
                  }}
                  onError={onError}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
