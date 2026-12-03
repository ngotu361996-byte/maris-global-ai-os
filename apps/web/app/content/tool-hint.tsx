'use client';

import { useEffect, useRef, type ReactNode } from 'react';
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
 * to put on the frame. The tools in `spots` have a `HintSpot` of their own deep in the frame, which
 * comes into view instead of the frame's top (Sprint 85).
 */
export function useToolHint<T extends HTMLElement>(
  hint: ToolHint | null | undefined,
  tools: readonly CreativeToolKey[],
  apply?: (hint: ToolHint) => void,
  spots: readonly CreativeToolKey[] = [],
) {
  const ref = useRef<T>(null);
  const mine = hint && tools.includes(hint.tool) ? hint : null;
  useEffect(() => {
    if (!mine) return;
    apply?.(mine);
    if (spots.includes(mine.tool)) return;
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

/**
 * The part of a long frame where a step of the plan is done (Sprint 85): when the hint names one of
 * `tools`, this part comes to the middle of the view, with a ring and a line saying why. A real run
 * showed the need: the part that covers old text sits far below the top of its frame.
 */
export function HintSpot({
  hint,
  tools,
  children,
}: {
  hint: ToolHint | null;
  tools: readonly CreativeToolKey[];
  /** Left out: the part is what comes right below. */
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const mine = hint && tools.includes(hint.tool) ? hint : null;
  useEffect(() => {
    if (!mine) return;
    // After what the frame opened for this step has been drawn.
    const t = setTimeout(
      () => ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
      300,
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one run for each click on a step
  }, [mine?.at]);
  return (
    <div
      ref={ref}
      className={mine ? `rounded-md p-2 ${hintRing}` : undefined}
      data-testid={mine ? 'tool-spot' : undefined}
    >
      {mine && (
        <p className="mb-1 font-medium">
          Bước “{mine.label}” của kế hoạch làm ở {children ? 'đây' : 'ngay dưới đây'}.
        </p>
      )}
      {children}
    </div>
  );
}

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
