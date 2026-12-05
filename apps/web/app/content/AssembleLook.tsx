'use client';

import {
  ASSEMBLE_CAPTION_PLACE_LABEL,
  ASSEMBLE_CAPTION_PLACES,
  LOGO_POSITION_LABEL,
  LOGO_POSITIONS,
  type AssembleCaptionPlace,
  type AssetResponse,
  type VideoCover,
} from '@maris/contracts';
import { inputCls } from '@/components/ui';
import { shortTitle } from './AssembleSubtitles';
import type { CoversByAsset } from './AssembleCovers';

export type LogoPosition = (typeof LOGO_POSITIONS)[number];
/** The owner's logo on an assembled video (Sprint 114): an image of the library, where, how wide. */
export interface AssembleLogo {
  assetId: string;
  position: LogoPosition;
  sizePct: number;
}
/** Widths a logo may take, in percent of the frame's width (as on a processed video). */
const LOGO_SIZE = { min: 10, max: 40, default: 22 } as const;

/**
 * The corner where a video's own logo was found, for the owner's logo to go over it (Sprint 114):
 * an area touching two edges of the picture, or near them; top left when none is.
 */
export function logoCorner(covers: CoversByAsset): LogoPosition {
  const near = (c: VideoCover) => {
    const left = c.x <= 5;
    const right = c.x + c.w >= 95;
    const top = c.y <= 8;
    const bottom = c.y + c.h >= 92;
    if (top && left) return 'top-left';
    if (top && right) return 'top-right';
    if (bottom && left) return 'bottom-left';
    if (bottom && right) return 'bottom-right';
    return null;
  };
  for (const list of Object.values(covers))
    for (const c of list) {
      const at = near(c);
      if (at) return at;
    }
  return 'top-left';
}

/**
 * Where the lines of the script go, and the owner's logo (Sprint 114, asked by the owner: lines
 * that stay in one place, and their own logo where the source's was).
 */
export function AssembleLook({
  captionAt,
  onCaptionAt,
  logo,
  onLogo,
  images,
  covers,
}: {
  captionAt: AssembleCaptionPlace;
  onCaptionAt: (v: AssembleCaptionPlace) => void;
  logo: AssembleLogo | null;
  onLogo: (v: AssembleLogo | null) => void;
  /** Pictures of the library that may be the logo. */
  images: AssetResponse[];
  /** The areas covered in each video, to put the logo over the source's own. */
  covers: CoversByAsset;
}) {
  return (
    <div className="grid gap-2 rounded border border-line p-3 sm:col-span-2">
      <label>
        Lời của từng đoạn (kịch bản) nằm ở đâu
        <select
          className={`${inputCls} mt-1`}
          value={captionAt}
          onChange={(e) => onCaptionAt(e.target.value as AssembleCaptionPlace)}
        >
          {ASSEMBLE_CAPTION_PLACES.map((p) => (
            <option key={p} value={p}>
              {ASSEMBLE_CAPTION_PLACE_LABEL[p]}
            </option>
          ))}
        </select>
      </label>
      <p className="text-xs text-muted">
        {captionAt === 'fixed'
          ? 'Lời nằm yên một chỗ phía dưới, trong khung tối, không nhảy lên xuống. Chữ cũ ở chỗ khác vẫn được che riêng.'
          : 'Lời nằm trên dải che chữ cũ của từng lúc, nên có thể đổi chỗ khi chữ cũ đổi chỗ.'}
      </p>
      <label>
        Logo của anh/chị (đặt đè lên chỗ logo cũ)
        <select
          className={`${inputCls} mt-1`}
          value={logo?.assetId ?? ''}
          onChange={(e) => {
            const id = e.target.value;
            onLogo(
              id
                ? {
                    assetId: id,
                    position: logo?.position ?? logoCorner(covers),
                    sizePct: logo?.sizePct ?? LOGO_SIZE.default,
                  }
                : null,
            );
          }}
        >
          <option value="">Không gắn logo</option>
          {images.map((a) => (
            <option key={a.id} value={a.id}>
              {shortTitle(a.title)}
            </option>
          ))}
        </select>
      </label>
      {images.length === 0 && (
        <p className="text-xs text-muted">
          Chưa có ảnh nào trong kho. Tải logo lên kho nội dung gốc (ảnh PNG nền trong suốt là đẹp
          nhất) rồi chọn ở đây.
        </p>
      )}
      {logo && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-2">
            Chỗ đặt
            <select
              className={`${inputCls} !w-auto`}
              value={logo.position}
              onChange={(e) => onLogo({ ...logo, position: e.target.value as LogoPosition })}
            >
              {LOGO_POSITIONS.map((p) => (
                <option key={p} value={p}>
                  {LOGO_POSITION_LABEL[p]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            Rộng {logo.sizePct}% khung hình
            <input
              type="range"
              min={LOGO_SIZE.min}
              max={LOGO_SIZE.max}
              value={logo.sizePct}
              onChange={(e) => onLogo({ ...logo, sizePct: Number(e.target.value) })}
            />
          </label>
        </div>
      )}
    </div>
  );
}
