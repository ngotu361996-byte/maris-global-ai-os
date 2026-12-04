'use client';

import { useState } from 'react';
import { CAPTION_LIMITS, type CaptionDraftResponse, type CaptionPlatform } from '@maris/contracts';
import { btnGhostCls, inputCls } from '@/components/ui';
import { api } from '@/lib/api';

/**
 * "AI viết chú thích" beside a caption box (Sprint 100): the AI writes a caption from what is
 * known of the item, which replaces what is in the box; the person edits it before posting.
 * Sprint 101: also for TikTok, and for YouTube, where the title and tags come with it.
 */
export function CaptionWriter({
  itemId,
  platform = 'meta',
  onCaption,
}: {
  itemId: string;
  platform?: CaptionPlatform;
  onCaption: (caption: string, draft: CaptionDraftResponse) => void;
}) {
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ warnings: string[]; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const write = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<CaptionDraftResponse>(`/content/items/${itemId}/caption-draft`, {
        method: 'POST',
        body: JSON.stringify({ hint, platform }),
      });
      onCaption(r.caption, r);
      setNote({
        warnings: r.warnings,
        text: `AI (${r.model}) đã viết${r.costUsd != null ? `, tốn ${r.costUsd.toFixed(4)} USD` : ''}. Hãy đọc và sửa lại trước khi đăng; bấm lần nữa để có bài khác.`,
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-1 grid gap-1 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <input
          className={`${inputCls} !w-auto min-w-0 flex-1`}
          value={hint}
          maxLength={CAPTION_LIMITS.hintMax}
          onChange={(e) => setHint(e.target.value)}
          placeholder="Gợi ý cho AI (không bắt buộc): ưu đãi, giọng văn, lời kêu gọi…"
        />
        <button type="button" className={btnGhostCls} disabled={busy} onClick={write}>
          {busy
            ? 'AI đang viết…'
            : platform === 'youtube'
              ? 'AI viết tiêu đề, mô tả, thẻ'
              : 'AI viết chú thích'}
        </button>
      </div>
      {note && (
        <p className="text-xs text-muted">
          {note.text}
          {note.warnings.length > 0 && (
            <span className="block text-amber-700">Cần kiểm tra: {note.warnings.join('; ')}</span>
          )}
        </p>
      )}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}
