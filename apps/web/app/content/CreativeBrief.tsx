'use client';

import { useState } from 'react';
import { CREATIVE_BRIEF, type AssetResponse, type CreativeBriefResponse } from '@maris/contracts';
import { btnCls, inputCls, Notice, Panel } from '@/components/ui';
import { api } from '@/lib/api';

const usd = (n: number) => `${n.toFixed(2)} USD`;

/**
 * The AI Creative Director (Sprint 82): a person says what they need, an AI proposes which files of
 * the library to work on with which tool. The plan is only a proposal: each step is run by a person
 * in the tool it names, after opening the file.
 */
export function CreativeBrief({
  folderId,
  onOpen,
  onError,
}: {
  /** The folder being looked at, or '' for the whole library. */
  folderId: string;
  /** Opens the file of a step, with the step so its tool can be opened and filled in. */
  onOpen: (asset: AssetResponse, step: CreativeBriefResponse['steps'][number]) => void;
  onError: (e: unknown) => void;
}) {
  const [request, setRequest] = useState('');
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState<CreativeBriefResponse | null>(null);
  // Said here too: the page's own notices are at its top, out of sight from this form.
  const [problem, setProblem] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setProblem(null);
    try {
      setPlan(
        await api<CreativeBriefResponse>('/content/creative-brief', {
          method: 'POST',
          body: JSON.stringify({ request, ...(folderId ? { folderId } : {}) }),
        }),
      );
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Lỗi không xác định');
      onError(e);
    } finally {
      setBusy(false);
    }
  }
  async function open(step: CreativeBriefResponse['steps'][number]) {
    try {
      onOpen(await api<AssetResponse>(`/content/assets/${step.assetId}`), step);
    } catch (e) {
      onError(e);
    }
  }

  return (
    <Panel title="AI Đạo diễn sáng tạo: lập kế hoạch từ một yêu cầu">
      <div className="grid gap-2 text-sm">
        <p className="text-muted">
          Viết điều bạn cần, AI xem tên và mô tả của ảnh, video trong{' '}
          {folderId ? 'thư mục đang mở' : 'kho'} (tối đa {CREATIVE_BRIEF.assetsMax} tệp mới nhất,
          không gửi tệp) rồi đề xuất nên dùng công cụ nào trên tệp nào. Đây chỉ là đề xuất: chưa có
          gì được làm hay tốn tiền cho tới khi bạn mở công cụ của từng bước và tự bấm chạy.
        </p>
        <label className="grid gap-1">
          Bạn cần gì
          <textarea
            className={inputCls}
            rows={3}
            maxLength={CREATIVE_BRIEF.requestMax}
            value={request}
            onChange={(e) => setRequest(e.target.value)}
            placeholder="Ví dụ: Làm 3 video dọc 5 giây cho phao câu đỏ để chạy quảng cáo TikTok, kèm một ảnh bìa có nền hồ nước"
          />
        </label>
        <div>
          <button
            type="button"
            className={btnCls}
            disabled={busy || request.trim().length < CREATIVE_BRIEF.requestMin}
            onClick={run}
          >
            {busy ? 'AI đang lập kế hoạch…' : 'AI lập kế hoạch'}
          </button>
        </div>
        {problem && <Notice kind="error">{problem}</Notice>}
        {plan && (
          <div className="grid gap-2" aria-label="Kế hoạch AI đề xuất">
            {plan.summary && <p>{plan.summary}</p>}
            {plan.steps.length === 0 ? (
              <p className="text-muted">AI không đề xuất bước nào.</p>
            ) : (
              <>
                <ol className="grid gap-1">
                  {plan.steps.map((s, i) => (
                    <li key={i} className="rounded-md border border-line p-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong>
                          {i + 1}. {s.label}
                          {s.count > 1 ? ` × ${s.count}` : ''}
                          {s.seconds ? ` (${s.seconds} giây mỗi video)` : ''}
                        </strong>
                        <span className="text-muted">
                          {s.costUsd === null
                            ? 'trả tiền AI theo lượng dùng'
                            : s.costUsd === 0
                              ? 'không tốn tiền'
                              : `khoảng ${usd(s.costUsd)}`}{' '}
                          · khoảng {s.minutes} phút
                        </span>
                      </div>
                      <p>
                        Trên {s.assetKind === 'image' ? 'ảnh' : 'video'} “{s.assetTitle}”
                        {s.note ? `: ${s.note}` : ''}
                      </p>
                      <p className="text-muted">
                        <button type="button" className="underline" onClick={() => open(s)}>
                          Mở công cụ này
                        </button>{' '}
                        (khung “{s.where}”, có điền sẵn những gì điền được).
                      </p>
                    </li>
                  ))}
                </ol>
                <p>
                  Ước tính cả kế hoạch: khoảng {usd(plan.totalUsd)}
                  {plan.unpriced > 0 &&
                    `, chưa kể ${plan.unpriced} bước trả tiền AI theo lượng dùng`}
                  ; khoảng {plan.totalMinutes} phút máy chạy.
                </p>
              </>
            )}
            <p className="text-muted">
              Chi phí và thời gian là ước lượng thô: video Kling tính theo kiểu Flash 720p, ảnh AI
              khoảng 0,05 USD mỗi ảnh, số phút chưa đo trên máy của bạn.
              {plan.dropped > 0 &&
                ` MARIS đã bỏ ${plan.dropped} bước AI đề xuất sai (công cụ hoặc tệp không có, hoặc sai loại tệp).`}{' '}
              AI đã xem {plan.assets} tệp ({plan.model}).
            </p>
          </div>
        )}
      </div>
    </Panel>
  );
}
