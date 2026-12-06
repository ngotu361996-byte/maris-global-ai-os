import {
  ASSEMBLE_LIMITS,
  LOGO_POSITIONS,
  VIDEO_COVERS_MAX,
  type TextLevel,
  type VideoCover,
} from './worker-jobs';
import {
  storyboardCuts,
  type AssembleVideo,
  type StoryboardLine,
  type StoryboardReadResponse,
  type StoryboardScenesResponse,
} from './content';

/**
 * One button for a whole video (Sprint 119, chosen by the owner on 2026-12-06): from the source
 * videos ticked, AI looks at them, writes the script, reads it, picks the scenes, erases the old
 * text and assembles the video, then checks it. The steps are those of the assembly form
 * (Sprint 112–116); this is what the button fills in on its own.
 */
export const AUTO_VIDEO = {
  /** The voice the owner liked best (Sprint 117), when none was chosen before. */
  voiceDefault: 'eleven-nu',
  /** The sound of the source videos under the voice, as the form sets it after AI picks scenes. */
  clipVolume: 0.2,
  musicVolume: 0.2,
  /** Width of the owner's logo, in percent of the frame. */
  logoSizePct: 22,
  /** How often the page asks how the work of the workers stands. */
  pollMs: 4000,
} as const;

/** The steps the button goes through, in order, as the page shows them. */
export const AUTO_VIDEO_STEPS = ['look', 'write', 'read', 'pick', 'assemble', 'check'] as const;
export type AutoVideoStep = (typeof AUTO_VIDEO_STEPS)[number];
export const AUTO_VIDEO_STEP_LABEL: Record<AutoVideoStep, string> = {
  look: 'AI xem các video: chia cảnh, mô tả cảnh, tìm chữ cũ, nghe lời nói',
  write: 'AI viết kịch bản lời đọc',
  read: 'Đọc lời bằng giọng đã chọn',
  pick: 'AI chọn cảnh cho từng câu, cảnh sạch chữ trước',
  assemble: 'Dựng video: xóa chữ cũ, in lời mới, thêm giọng và nhạc',
  check: 'AI tự kiểm tra video vừa dựng',
};

const LEVEL_RANK: Record<TextLevel, number> = { clean: 0, easy: 1, hard: 2 };
const rank = (l: TextLevel | null) => (l ? LEVEL_RANK[l] : 1);

/**
 * The scenes of each line, made usable for an assembly: a line the AI gave no scene gets the
 * cleanest, then longest, scene not shown yet (any scene when all are shown); scenes that do not
 * exist are dropped; and while there are more scenes than parts allowed, the line with the most
 * gives up its last one.
 */
export function autoVideoLines(
  board: Pick<StoryboardScenesResponse, 'lines' | 'scenes'>,
): StoryboardLine[] {
  const known = new Set(board.scenes.map((s) => s.ref));
  const lines = board.lines.map((l) => ({
    text: l.text,
    scenes: l.scenes.filter((ref) => known.has(ref)),
  }));
  const length = (ref: number) => {
    const s = board.scenes.find((x) => x.ref === ref)!;
    return s.end - s.start;
  };
  const best = [...board.scenes].sort(
    (a, b) => rank(a.level) - rank(b.level) || b.end - b.start - (a.end - a.start),
  );
  for (const line of lines) {
    if (line.scenes.length > 0 || best.length === 0) continue;
    const used = new Set(lines.flatMap((l) => l.scenes));
    line.scenes = [(best.find((s) => !used.has(s.ref)) ?? best[0]!).ref];
  }
  for (;;) {
    const total = lines.reduce((n, l) => n + l.scenes.length, 0);
    if (total <= ASSEMBLE_LIMITS.clipsMax) break;
    const most = lines.reduce((a, b) => (b.scenes.length > a.scenes.length ? b : a));
    if (most.scenes.length <= 1) break;
    // The shortest of its scenes goes, so the line keeps the most picture.
    const shortest = most.scenes.reduce((a, b) => (length(b) < length(a) ? b : a));
    most.scenes = most.scenes.filter((r) => r !== shortest);
  }
  return lines;
}

/**
 * The assembly for a script read and its scenes picked: the parts cut to the time each line takes
 * to read, each with its line printed in one fixed place, the old text and logos found in its
 * video erased, the voice over all of it from the start, the sound of the source turned low and
 * the music (if any) under it, as the form fills it after AI picks the scenes. Throws, with a
 * reason a person can read, when no line has a scene.
 */
export function autoVideoAssembly(input: {
  board: Pick<StoryboardScenesResponse, 'lines' | 'scenes' | 'durations'>;
  read: Pick<StoryboardReadResponse, 'seconds' | 'itemId'>;
  /** The areas of old text found in each video, by its id; a video not searched has none. */
  covers: Readonly<Record<string, readonly VideoCover[]>>;
  musicAssetId?: string | null;
  /** The owner's logo, an image of the library, and the corner it goes in. */
  logo?: { assetId: string; position: (typeof LOGO_POSITIONS)[number] } | null;
  title?: string | null;
}): AssembleVideo {
  const lines = autoVideoLines(input.board);
  if (!lines.some((l) => l.scenes.length > 0))
    throw new Error('Các video chưa có cảnh nào dùng được. Hãy chia cảnh lại rồi thử lại.');
  const byRef = new Map(input.board.scenes.map((s) => [s.ref, s]));
  const cut = storyboardCuts(
    lines.map((l) => ({
      text: l.text,
      scenes: l.scenes.map((ref) => {
        const s = byRef.get(ref)!;
        return { assetId: s.assetId, startSec: s.start, endSec: s.end };
      }),
    })),
    input.read.seconds,
    input.board.durations,
  );
  const title = input.title?.trim().slice(0, 160) || null;
  return {
    clips: cut.clips.map((c) => {
      const covers = (input.covers[c.assetId] ?? [])
        .slice(0, VIDEO_COVERS_MAX)
        .map((v) => ({ ...v, mode: 'erase' as const }));
      return {
        assetId: c.assetId,
        startSec: c.startSec,
        endSec: c.endSec,
        caption: c.caption,
        ...(covers.length ? { covers } : {}),
      };
    }),
    transition: 'none',
    clipVolume: AUTO_VIDEO.clipVolume,
    musicAssetId: input.musicAssetId ?? null,
    musicVolume: AUTO_VIDEO.musicVolume,
    voiceItemId: input.read.itemId,
    voiceVolume: 1,
    voiceStartSec: 0,
    duckMusic: true,
    captionAt: 'fixed',
    ...(input.logo
      ? {
          logoAssetId: input.logo.assetId,
          logo: { position: input.logo.position, sizePct: AUTO_VIDEO.logoSizePct },
        }
      : {}),
    title,
  };
}
