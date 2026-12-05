'use client';

import { useState, type FormEvent } from 'react';
import {
  AZURE_VOICE_STYLE_LABEL,
  VOICE_AUTO,
  VOICE_STYLE_PRESETS,
  type Voice,
  VOICE_DEFAULT_STYLE,
  AZURE_SPEECH_SECRET_NAME,
  ELEVENLABS_SECRET_NAME,
  VOICE_INFO,
  VOICEOVER_LIMITS,
  VOICES,
  type ItemDetailResponse,
  type VoiceoverResponse,
} from '@maris/contracts';
import { btnCls, inputCls } from '@/components/ui';
import { api } from '@/lib/api';

/**
 * AI voice-over for a text item (spec Part 12): reads the current version aloud with an OpenAI
 * voice and saves it as a new audio item (draft). On auto, voices take turns female and male.
 */
export function VoiceOver({
  detail,
  onMade,
  onError,
}: {
  detail: ItemDetailResponse;
  onMade: (itemId: string, msg: string) => void;
  onError: (e: unknown) => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [voice, setVoice] = useState<Voice | typeof VOICE_AUTO>(VOICE_AUTO);
  // Words for a voice of OpenAI; a style of its own for an Azure voice that has them (Sprint 86).
  const [style, setStyle] = useState('');
  const info = voice === VOICE_AUTO ? null : VOICE_INFO[voice];
  const text = detail.versions.find((v) => v.version === detail.currentVersion)?.body ?? '';
  const lang = detail.language === 'en' ? 'en' : 'vi';
  const tooLong = text.length > VOICEOVER_LIMITS.maxChars;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    try {
      const r = await api<VoiceoverResponse>(`/content/items/${detail.id}/voiceover`, {
        method: 'POST',
        body: JSON.stringify({
          voice,
          speed: Number(f.get('speed')),
          style: style.trim() || null,
        }),
      });
      onMade(
        r.itemId,
        `Đã tạo giọng đọc ${VOICE_INFO[r.voice].label} (${r.chars} ký tự, khoảng ${r.costUsd.toFixed(4)} USD). Nghe thử rồi gửi duyệt; sau đó chọn nó khi xử lý video ở Kho nội dung gốc.`,
      );
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mb-4 rounded-md border border-line p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Giọng đọc AI</h3>
        <button
          type="button"
          className="text-sm text-accent underline"
          onClick={() => setOpen(!open)}
        >
          {open ? 'Thu gọn' : 'Tạo giọng đọc từ nội dung này'}
        </button>
      </div>
      {open &&
        (!text.trim() ? (
          <p className="mt-2 text-sm text-muted">Mục này chưa có nội dung để đọc.</p>
        ) : tooLong ? (
          <p className="mt-2 text-sm text-danger">
            Nội dung dài {text.length} ký tự; giọng đọc nhận tối đa {VOICEOVER_LIMITS.maxChars}.
            Tách thành nhiều mục ngắn hơn.
          </p>
        ) : (
          <form onSubmit={submit} className="mt-2 grid gap-3 text-sm">
            <p className="text-xs text-muted">
              Đọc phiên bản hiện tại ({text.length} ký tự) bằng giọng OpenAI (
              {VOICEOVER_LIMITS.model}
              ), dùng AI Provider OpenAI đang bật và tính vào ngân sách AI. Kết quả là một mục âm
              thanh mới (bản nháp).
              {lang === 'vi' &&
                ` Các giọng có chữ “Azure” là giọng tiếng Việt của Azure Speech: cần secret tên “${AZURE_SPEECH_SECRET_NAME}” trong Secret Vault, và tiền trả cho Azure không tính vào ngân sách AI. Grant và Harper (MAI-Voice, bản thử nghiệm của Azure) đọc biểu cảm hơn và có phong cách riêng; giá của chúng Azure chưa công bố rõ nên số tiền MARIS ghi lại chỉ là ước lượng.`}
              {` Các giọng “ElevenLabs” đọc được mọi ngôn ngữ: cần secret tên “${ELEVENLABS_SECRET_NAME}” trong Secret Vault. Bốn giọng ElevenLabs-nữ, -nam, -nữ-2, -nam-2 là chỗ cho giọng riêng của anh/chị: thêm secret “elevenlabs.voice_nu”, “elevenlabs.voice_nam”, “elevenlabs.voice_nu_2” hoặc “elevenlabs.voice_nam_2” chứa mã giọng (Voice ID) lấy từ Voice Library. Jessica, Liam, Sarah, Brian, Charlie, Laura là giọng tiếng Anh có sẵn. ElevenLabs tính theo ký tự của gói tháng, số tiền MARIS ghi lại chỉ là ước lượng.`}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                Giọng
                <select
                  name="voice"
                  className={inputCls}
                  value={voice}
                  onChange={(e) => {
                    setVoice(e.target.value as Voice | typeof VOICE_AUTO);
                    // The styles of one voice are not those of another.
                    setStyle('');
                  }}
                >
                  <option value={VOICE_AUTO}>Tự động: luân phiên nữ và nam</option>
                  {VOICES.filter((v) => lang === 'vi' || !VOICE_INFO[v].azure).map((v) => (
                    <option key={v} value={v}>
                      {VOICE_INFO[v].label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Tốc độ
                <select name="speed" className={inputCls} defaultValue="1">
                  <option value="0.85">Chậm (0,85×)</option>
                  <option value="1">Bình thường</option>
                  <option value="1.15">Hơi nhanh (1,15×)</option>
                  <option value="1.3">Nhanh (1,3×)</option>
                </select>
              </label>
            </div>
            {info?.eleven ? (
              <p className="text-xs text-muted">
                Giọng ElevenLabs đọc theo cách riêng của giọng, không nhận phong cách hay tốc độ.
              </p>
            ) : info?.azure && !info.styles ? (
              <p className="text-xs text-muted">
                Giọng này của Azure không đổi được phong cách đọc. Hãy chọn giọng Grant, Harper hoặc
                một giọng OpenAI nếu cần phong cách.
              </p>
            ) : info?.styles ? (
              <label>
                Phong cách đọc của giọng này
                <select
                  className={inputCls}
                  value={style}
                  onChange={(e) => setStyle(e.target.value)}
                >
                  <option value="">Mặc định</option>
                  {info.styles
                    .filter((st) => st !== 'neutral')
                    .map((st) => (
                      <option key={st} value={st}>
                        {AZURE_VOICE_STYLE_LABEL[st]}
                      </option>
                    ))}
                </select>
              </label>
            ) : (
              <label>
                Phong cách đọc (để trống dùng mặc định)
                <select
                  aria-label="Phong cách có sẵn"
                  className={`${inputCls} mb-1`}
                  value={VOICE_STYLE_PRESETS.find((p) => p.text === style)?.text ?? ''}
                  onChange={(e) => setStyle(e.target.value)}
                >
                  <option value="">Chọn một phong cách có sẵn, hoặc tự viết bên dưới</option>
                  {VOICE_STYLE_PRESETS.map((p) => (
                    <option key={p.key} value={p.text}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <textarea
                  rows={2}
                  maxLength={300}
                  placeholder={VOICE_DEFAULT_STYLE[lang]}
                  className={inputCls}
                  value={style}
                  onChange={(e) => setStyle(e.target.value)}
                />
              </label>
            )}
            <div>
              <button className={btnCls} disabled={busy}>
                {busy ? 'Đang tạo giọng đọc…' : 'Tạo giọng đọc'}
              </button>
            </div>
          </form>
        ))}
    </section>
  );
}
