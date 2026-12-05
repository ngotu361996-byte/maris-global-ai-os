import { COVER_REVIEW_LIMITS, VIDEO_CHECK_LIMITS } from '@maris/contracts';

const once = (el: HTMLVideoElement, event: string, sec: number) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error('Trình duyệt đọc video quá lâu')), sec * 1000);
    const ok = () => finish();
    const bad = () => finish(new Error('Trình duyệt không đọc được video này'));
    function finish(err?: Error) {
      clearTimeout(timer);
      el.removeEventListener(event, ok);
      el.removeEventListener('error', bad);
      if (err) reject(err);
      else resolve();
    }
    el.addEventListener(event, ok);
    el.addEventListener('error', bad);
  });

/**
 * Takes frames of a video at evenly spaced moments and puts them on one JPEG sheet, each with its
 * number and second in the corner (Sprint 78). The browser does this because it can play the
 * video; the sheet is what the AI is shown beside the source image.
 */
export async function frameSheet(
  src: string,
  /** How many frames (Sprint 116: more for an assembled video, which has no image to compare). */
  count: number = VIDEO_CHECK_LIMITS.frames,
): Promise<{ file: File; times: number[] }> {
  const L = VIDEO_CHECK_LIMITS;
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const ready = once(video, 'loadeddata', 30);
  video.src = src;
  await ready;
  const { duration, videoWidth: w, videoHeight: h } = video;
  if (!Number.isFinite(duration) || duration <= 0 || !w || !h)
    throw new Error('Trình duyệt không đọc được độ dài hoặc khung hình của video này');

  // The middle of each of N equal parts, so the very first and last frames are not the only ones.
  const times = [
    ...new Set(
      Array.from({ length: Math.min(count, L.maxFrames) }, (_, i) =>
        Number((((i + 0.5) * duration) / Math.min(count, L.maxFrames)).toFixed(2)),
      ),
    ),
  ];
  const scale = Math.min(1, L.cellSide / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const cols = Math.min(L.cols, times.length);
  const rows = Math.ceil(times.length / cols);
  const canvas = document.createElement('canvas');
  canvas.width = cw * cols;
  canvas.height = ch * rows;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('Trình duyệt không vẽ được khung hình');
  g.fillStyle = '#000';
  g.fillRect(0, 0, canvas.width, canvas.height);
  const font = Math.max(14, Math.round(Math.min(cw, ch) / 14));
  g.font = `bold ${font}px sans-serif`;
  g.textBaseline = 'top';
  for (const [i, t] of times.entries()) {
    const seeked = once(video, 'seeked', 20);
    video.currentTime = t;
    await seeked;
    const x = (i % cols) * cw;
    const y = Math.floor(i / cols) * ch;
    g.drawImage(video, x, y, cw, ch);
    const label = `${i + 1} · ${t}s`;
    g.fillStyle = 'rgba(0,0,0,0.75)';
    g.fillRect(x, y, g.measureText(label).width + font, font * 1.5);
    g.fillStyle = '#fff';
    g.fillText(label, x + font / 2, y + font / 4);
  }
  video.removeAttribute('src');
  video.load();

  const jpeg = (quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  const max = L.maxSheetMb * 1024 * 1024;
  let blob = await jpeg(0.85);
  if (blob && blob.size > max) blob = await jpeg(0.6);
  if (!blob || blob.size > max) throw new Error('Không tạo được bảng khung hình của video');
  return { file: new File([blob], 'khung-hinh.jpg', { type: 'image/jpeg' }), times };
}

/** The second a cover's text shows at: the middle of its time, or of the video. */
export function coverMoment(c: { fromSec?: number; toSec?: number }, duration: number): number {
  const from = c.fromSec ?? 0;
  const to = Math.min(c.toSec ?? duration, duration);
  return Number(Math.max(0, Math.min(duration - 0.05, (from + Math.max(from, to)) / 2)).toFixed(2));
}

/**
 * One frame for each area to cover, taken while its text shows, with the area outlined in red
 * and numbered (Sprint 98): the sheet an AI is shown to say which areas are old text to cover.
 */
export async function coverSheet(
  src: string,
  covers: readonly {
    x: number;
    y: number;
    w: number;
    h: number;
    fromSec?: number;
    toSec?: number;
  }[],
): Promise<{ file: File; times: number[] }> {
  const L = COVER_REVIEW_LIMITS;
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const ready = once(video, 'loadeddata', 30);
  video.src = src;
  await ready;
  const { duration, videoWidth: w, videoHeight: h } = video;
  if (!Number.isFinite(duration) || duration <= 0 || !w || !h)
    throw new Error('Trình duyệt không đọc được độ dài hoặc khung hình của video này');
  const times = covers.map((c) => coverMoment(c, duration));
  const scale = Math.min(1, L.cellSide / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const cols = Math.min(L.cols, covers.length);
  const rows = Math.ceil(covers.length / cols);
  const canvas = document.createElement('canvas');
  canvas.width = cw * cols;
  canvas.height = ch * rows;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('Trình duyệt không vẽ được khung hình');
  g.fillStyle = '#000';
  g.fillRect(0, 0, canvas.width, canvas.height);
  const font = Math.max(14, Math.round(Math.min(cw, ch) / 14));
  g.font = `bold ${font}px sans-serif`;
  g.textBaseline = 'top';
  for (const [i, c] of covers.entries()) {
    const seeked = once(video, 'seeked', 20);
    video.currentTime = times[i]!;
    await seeked;
    const x = (i % cols) * cw;
    const y = Math.floor(i / cols) * ch;
    g.drawImage(video, x, y, cw, ch);
    // The area, a little outside it so the outline does not hide its letters.
    g.strokeStyle = '#ff2020';
    g.lineWidth = Math.max(2, Math.round(font / 5));
    g.strokeRect(
      x + (c.x / 100) * cw - g.lineWidth,
      y + (c.y / 100) * ch - g.lineWidth,
      (c.w / 100) * cw + 2 * g.lineWidth,
      (c.h / 100) * ch + 2 * g.lineWidth,
    );
    const label = `Vùng ${i + 1}`;
    g.fillStyle = 'rgba(0,0,0,0.75)';
    g.fillRect(x, y, g.measureText(label).width + font, font * 1.5);
    g.fillStyle = '#fff';
    g.fillText(label, x + font / 2, y + font / 4);
  }
  video.removeAttribute('src');
  video.load();
  const jpeg = (quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  const max = L.maxSheetMb * 1024 * 1024;
  let blob = await jpeg(0.85);
  if (blob && blob.size > max) blob = await jpeg(0.6);
  if (!blob || blob.size > max) throw new Error('Không tạo được bảng khung hình của video');
  return { file: new File([blob], 'vung-che.jpg', { type: 'image/jpeg' }), times };
}
