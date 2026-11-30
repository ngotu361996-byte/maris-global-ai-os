import {
  EDIT_PREVIEW_MAX_SIDE,
  IMAGE_PRESET_INFO,
  IMAGE_SKILL_INFO,
  MEDIA_LIMITS,
  type WorkerJobInput,
} from '@maris/contracts';
import type { MediaAiOp } from './media-ai';

type Sharp = (typeof import('sharp'))['default'];
export type EditInput = WorkerJobInput<'media.ai.image'>;
/** Runs one AI operation on a PNG and returns a PNG (the Media AI container, or a stand-in in tests). */
export type AiRunner = (op: MediaAiOp, png: Buffer) => Promise<Buffer>;

const READABLE = new Set(['jpeg', 'png', 'webp', 'gif']);

export interface EditedImage {
  data: Buffer;
  width: number;
  height: number;
  ext: 'jpg' | 'webp' | 'png';
}

/**
 * Runs an edit plan on one image, step by step: AI steps in the Media AI container, the others with
 * sharp. A preview is made from the image shrunk to EDIT_PREVIEW_MAX_SIDE and skips upscaling, so it
 * is quick and cheap. Metadata (GPS position and the rest) is not copied to the result.
 */
export async function runEditPlan(
  sharp: Sharp,
  source: Buffer,
  input: EditInput,
  ai: AiRunner,
  step: (index: number, label: string, note: string) => void,
): Promise<EditedImage> {
  const opts = { limitInputPixels: MEDIA_LIMITS.maxInputPixels, failOn: 'error' as const };
  const meta = await sharp(source, opts).metadata();
  if (!meta.format || !READABLE.has(meta.format))
    throw new Error(`Định dạng ảnh không hỗ trợ: ${meta.format ?? 'không rõ'}`);
  let img = sharp(source, opts).rotate();
  if (input.preview)
    img = img.resize(EDIT_PREVIEW_MAX_SIDE, EDIT_PREVIEW_MAX_SIDE, { fit: 'inside', withoutEnlargement: true });
  let png: Buffer = await img.png().toBuffer();

  for (const [i, s] of input.steps.entries()) {
    const label = IMAGE_SKILL_INFO[s.skill].label;
    const size = await sharp(png).metadata();
    const w = size.width ?? 0;
    const h = size.height ?? 0;
    switch (s.skill) {
      case 'img.remove_bg':
        png = await ai('remove_bg', png);
        step(i, label, `${w}×${h}`);
        break;
      case 'img.upscale': {
        if (input.preview) {
          step(i, label, 'bỏ qua ở bản xem trước');
          break;
        }
        if (Math.max(w, h) >= s.params.onlyBelow) {
          step(i, label, `bỏ qua: ảnh ${w}×${h} đã đủ lớn`);
          break;
        }
        png = await ai('upscale', png);
        if (s.params.scale === 2)
          png = await sharp(png).resize(w * 2, h * 2, { kernel: 'lanczos3' }).png().toBuffer();
        step(i, label, `${w}×${h} → ${w * s.params.scale}×${h * s.params.scale}`);
        break;
      }
      case 'img.background':
        png = await sharp(png).flatten({ background: s.params.color }).png().toBuffer();
        step(i, label, s.params.color);
        break;
      case 'img.resize_platform': {
        const info = IMAGE_PRESET_INFO[s.params.preset];
        const scale = input.preview ? Math.min(1, EDIT_PREVIEW_MAX_SIDE / Math.max(info.width!, info.height!)) : 1;
        const tw = Math.round(info.width! * scale);
        const th = Math.round(info.height! * scale);
        png = await sharp(png)
          .resize(tw, th, {
            fit: s.params.fit,
            position: s.params.fit === 'cover' ? 'attention' : 'centre',
            background: s.params.background,
          })
          .png()
          .toBuffer();
        step(i, label, `${info.label} ${tw}×${th}`);
        break;
      }
    }
  }

  const out = sharp(png);
  const done =
    input.format === 'png'
      ? { data: await out.png({ compressionLevel: 9 }).toBuffer(), ext: 'png' as const }
      : input.format === 'webp'
        ? { data: await out.webp({ quality: 90 }).toBuffer(), ext: 'webp' as const }
        : { data: await out.flatten({ background: '#ffffff' }).jpeg({ quality: 90, mozjpeg: true }).toBuffer(), ext: 'jpg' as const };
  const m = await sharp(done.data).metadata();
  return { ...done, width: m.width ?? 0, height: m.height ?? 0 };
}
