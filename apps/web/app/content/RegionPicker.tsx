'use client';

import { useEffect, useRef, useState } from 'react';
import { IMAGE_ERASE_LIMITS, type AssetResponse, type ImageRegion } from '@maris/contracts';
import { fileUrl } from '@/lib/api';

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const round = (v: number) => Math.round(v * 10000) / 10000;

/**
 * Marks rectangles on an image by dragging (Sprint 74). Every rectangle is kept as shares of the
 * image's width and height, so it means the same whatever size the image is shown at.
 */
export function RegionPicker({
  asset,
  regions,
  onChange,
  max = IMAGE_ERASE_LIMITS.maxRegions,
  hint,
  keep = false,
}: {
  asset: AssetResponse;
  regions: ImageRegion[];
  onChange: (r: ImageRegion[]) => void;
  /** How many rectangles may be marked. */
  max?: number;
  /** Said above the image in place of the words about erasing. */
  hint?: string;
  /** The rectangles mark what is kept (green), not what is redrawn (red). */
  keep?: boolean;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let u: string | null = null;
    fileUrl(`/content/assets/${asset.id}/file?inline=1`)
      .then((x) => {
        u = x;
        setUrl(x);
      })
      .catch(() => setUrl(null));
    return () => {
      if (u) URL.revokeObjectURL(u);
    };
  }, [asset.id]);

  const at = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
  };
  const full = regions.length >= max;
  const shown = drag
    ? {
        x: Math.min(drag.x0, drag.x1),
        y: Math.min(drag.y0, drag.y1),
        w: Math.abs(drag.x1 - drag.x0),
        h: Math.abs(drag.y1 - drag.y0),
      }
    : null;
  const style = (r: { x: number; y: number; w: number; h: number }) => ({
    left: `${r.x * 100}%`,
    top: `${r.y * 100}%`,
    width: `${r.w * 100}%`,
    height: `${r.h * 100}%`,
  });

  if (!url) return <p className="text-muted">Đang tải ảnh…</p>;
  return (
    <div className="grid gap-2">
      <p className="text-muted">
        {hint ??
          `Kéo chuột trên ảnh để khoanh sát vật cần xóa (tối đa ${max} vùng). AI chỉ vẽ lại bên trong các vùng khoanh.`}
      </p>
      <div
        ref={box}
        data-testid="region-picker"
        className={`relative inline-block max-w-full select-none justify-self-start ${full ? '' : 'cursor-crosshair'}`}
        style={{ touchAction: 'none' }}
        onPointerDown={(e) => {
          if (full) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const p = at(e);
          setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
        }}
        onPointerMove={(e) => {
          if (!drag) return;
          const p = at(e);
          setDrag({ ...drag, x1: p.x, y1: p.y });
        }}
        onPointerUp={() => {
          if (
            shown &&
            shown.w >= IMAGE_ERASE_LIMITS.minSide &&
            shown.h >= IMAGE_ERASE_LIMITS.minSide
          )
            onChange([
              ...regions,
              { x: round(shown.x), y: round(shown.y), w: round(shown.w), h: round(shown.h) },
            ]);
          setDrag(null);
        }}
        onPointerCancel={() => setDrag(null)}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt={asset.title}
          draggable={false}
          className="block max-h-96 max-w-full rounded border border-line"
        />
        {regions.map((r, i) => (
          <div
            key={i}
            className={`pointer-events-none absolute border-2 text-xs font-semibold text-white ${keep ? 'border-green-500 bg-green-500/15' : 'border-red-500 bg-red-500/25'}`}
            style={style(r)}
          >
            <span className={`px-1 ${keep ? 'bg-green-700' : 'bg-red-600'}`}>
              {keep ? 'Giữ nguyên' : i + 1}
            </span>
          </div>
        ))}
        {shown && (
          <div
            className="pointer-events-none absolute border-2 border-dashed border-red-400"
            style={style(shown)}
          />
        )}
      </div>
      {regions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {regions.map((_, i) => (
            <button
              key={i}
              type="button"
              className="rounded border border-line px-2 py-1 text-xs"
              onClick={() => onChange(regions.filter((__, j) => j !== i))}
            >
              {keep ? 'Khoanh lại' : `Bỏ vùng ${i + 1}`}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
