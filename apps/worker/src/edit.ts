import {
  EDIT_PREVIEW_MAX_SIDE,
  IMAGE_PRESET_INFO,
  IMAGE_SKILL_INFO,
  MEDIA_LIMITS,
  BACKDROP_LIMITS,
  type WorkerJobInput,
} from '@maris/contracts';
import type { MediaAiOp } from './media-ai';

type Sharp = (typeof import('sharp'))['default'];
export type EditInput = WorkerJobInput<'media.ai.image'>;
/** Runs one AI operation on a PNG and returns a PNG (the Media AI container, or a stand-in in tests). */
export type AiRunner = (op: MediaAiOp, png: Buffer) => Promise<Buffer>;

const READABLE = new Set(['jpeg', 'png', 'webp', 'gif']);

/** How dark the shadow is, how soft (of the background's width) and how far below (of its height). */
const SCENE_SHADOW = { opacity: 0.4, blur: 0.02, drop: 0.015 } as const;
/** Where the subject's feet are when it stands at the bottom, of the background's height. */
const SCENE_FLOOR = 0.94;

/**
 * Places a subject (a PNG whose background is transparent) on a background picture (Sprint 69):
 * its empty margins are cut away, it is sized to at most `sizePct` of the background's width and
 * height, and laid over a soft shadow of its own shape. The subject's pixels are only resized,
 * never redrawn, so a product stays the product.
 */
export async function placeOnScene(
  sharp: Sharp,
  subject: Buffer,
  background: Buffer,
  params: { sizePct: number; position: 'bottom' | 'center'; shadow: boolean },
  maxSide: number,
): Promise<{ png: Buffer; width: number; height: number; subjectWidth: number; subjectHeight: number }> {
  const opts = { limitInputPixels: MEDIA_LIMITS.maxInputPixels, failOn: 'error' as const };
  const bgMeta = await sharp(background, opts).metadata();
  if (!bgMeta.format || !READABLE.has(bgMeta.format))
    throw new Error(`Định dạng ảnh nền không hỗ trợ: ${bgMeta.format ?? 'không rõ'}`);
  const bg = await sharp(background, opts)
    .rotate()
    .resize(maxSide, maxSide, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .png()
    .toBuffer({ resolveWithObject: true });
  const W = bg.info.width;
  const H = bg.info.height;

  // The part of the subject that is not transparent.
  const alpha = await sharp(subject).ensureAlpha().extractChannel('alpha').raw().toBuffer({ resolveWithObject: true });
  const { width: aw, height: ah } = alpha.info;
  let [x0, y0, x1, y1] = [aw, ah, -1, -1];
  for (let y = 0; y < ah; y++)
    for (let x = 0; x < aw; x++)
      if (alpha.data[y * aw + x]! > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < x0) throw new Error('Không thấy chủ thể nào sau khi tách nền');
  const fitted = await sharp(subject)
    .ensureAlpha()
    .extract({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 })
    .resize(Math.max(1, Math.round((W * params.sizePct) / 100)), Math.max(1, Math.round((H * params.sizePct) / 100)), {
      fit: 'inside',
      kernel: 'lanczos3',
    })
    .png()
    .toBuffer({ resolveWithObject: true });
  const sw = fitted.info.width;
  const sh = fitted.info.height;
  const left = Math.round((W - sw) / 2);
  const top =
    params.position === 'center'
      ? Math.round((H - sh) / 2)
      : Math.max(0, Math.min(H - sh, Math.round(H * SCENE_FLOOR) - sh));

  const layers: { input: Buffer; left: number; top: number }[] = [];
  if (params.shadow) {
    // The subject's own shape, a little lower, blurred and darkened.
    const drop = Math.min(Math.round(H * SCENE_SHADOW.drop), H - sh - top);
    const shape = await sharp({ create: { width: W, height: H, channels: 3, background: '#000000' } })
      .composite([
        {
          input: await sharp(fitted.data).extractChannel('alpha').toColourspace('b-w').png().toBuffer(),
          left,
          top: top + Math.max(0, drop),
        },
      ])
      .png()
      .toBuffer();
    const soft = await sharp(shape)
      .extractChannel(0)
      .blur(Math.max(0.5, W * SCENE_SHADOW.blur))
      .linear(SCENE_SHADOW.opacity, 0)
      .raw()
      .toBuffer();
    layers.push({
      input: await sharp({ create: { width: W, height: H, channels: 3, background: '#000000' } })
        .joinChannel(soft, { raw: { width: W, height: H, channels: 1 } })
        .png()
        .toBuffer(),
      left: 0,
      top: 0,
    });
  }
  layers.push({ input: fitted.data, left, top });
  return {
    png: await sharp(bg.data).composite(layers).png().toBuffer(),
    width: W,
    height: H,
    subjectWidth: sw,
    subjectHeight: sh,
  };
}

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
  /** Fetches another image of the library a step names (the background of img.scene). */
  fetchImage?: (assetId: string) => Promise<Buffer>,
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
      case 'img.scene': {
        if (!fetchImage) throw new Error('Máy này chưa tải được ảnh nền');
        const placed = await placeOnScene(
          sharp,
          png,
          await fetchImage(s.params.assetId),
          s.params,
          input.preview ? EDIT_PREVIEW_MAX_SIDE : BACKDROP_LIMITS.maxSide,
        );
        png = placed.png;
        step(i, label, `${placed.width}×${placed.height}, chủ thể ${placed.subjectWidth}×${placed.subjectHeight}${s.params.shadow ? ', có bóng đổ' : ''}`);
        break;
      }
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
