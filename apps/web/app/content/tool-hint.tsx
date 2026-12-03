'use client';

import { useEffect, useRef } from 'react';
import type { CreativeToolKey } from '@maris/contracts';

/**
 * A step of the Creative Director's plan a person chose to do (Sprint 83): the tool to open and
 * what the plan says about it. `at` changes with each click, so the same step can be opened twice.
 */
export interface ToolHint {
  tool: CreativeToolKey;
  label: string;
  note: string;
  seconds: number | null;
  at: number;
}

/**
 * For a frame that holds some of the tools: when a hint names one of them, the frame fills in what
 * it can (`apply`) and comes into view. Gives back the hint when it is for this frame, and the ref
 * to put on the frame.
 */
export function useToolHint<T extends HTMLElement>(
  hint: ToolHint | null | undefined,
  tools: readonly CreativeToolKey[],
  apply?: (hint: ToolHint) => void,
) {
  const ref = useRef<T>(null);
  const mine = hint && tools.includes(hint.tool) ? hint : null;
  useEffect(() => {
    if (!mine) return;
    apply?.(mine);
    // After the frame has been drawn with what was filled in.
    const t = setTimeout(
      () => ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
      80,
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one run for each click on a step
  }, [mine?.at]);
  return { ref, mine };
}

export const hintRing = 'ring-2 ring-accent';

/** What the plan says, shown at the top of the frame the step was opened in. */
export function HintNote({ hint, filled }: { hint: ToolHint; filled?: string }) {
  return (
    <p className="mb-2 rounded-md border border-accent p-2 text-sm" data-testid="tool-hint">
      <strong>Từ kế hoạch của AI Đạo diễn sáng tạo: {hint.label}.</strong>{' '}
      {hint.note && `Lời dặn: ${hint.note} `}
      {filled ?? 'Hãy chọn các ô bên dưới theo lời dặn rồi bấm chạy.'} Chưa có gì được chạy: bạn xem
      lại rồi tự bấm.
    </p>
  );
}
