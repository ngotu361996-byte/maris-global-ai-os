'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ASSEMBLE_LIMITS,
  ASSEMBLE_TEXT_COLOR,
  ASSEMBLE_TEXT_OUTLINE,
  ASSEMBLE_TEXT_POSITION_LABEL,
  type SubtitleLanguage,
  ASSEMBLE_TEXT_POSITIONS,
  ASSEMBLE_TEXT_WHEN_LABEL,
  ASSEMBLE_TEXT_WHENS,
  ASSEMBLE_TRANSITION_LABEL,
  ASSEMBLE_TRANSITIONS,
  ASSEMBLE_VARIANTS,
  ASSEMBLY_DRAFT,
  IMAGE_FIT_LABEL,
  IMAGE_FITS,
  IMAGE_PRESET_INFO,
  ITEM_STATUS_LABEL,
  VIDEO_PRESETS,
  VIDEO_QUALITIES,
  VIDEO_QUALITY_LABEL,
  WORKER_JOB_STATUS_LABEL,
  type AssembleCaptionPlace,
  type AssembleTextPosition,
  type AssembleTextWhen,
  type AssembleTransition,
  type AssembleVariants,
  type AssembleVideo,
  type AssemblyDraftResponse,
  type AssemblyVariantsResponse,
  type AssembliesResponse,
  type AssemblyResponse,
  type AssetResponse,
  type ItemResponse,
  type VideoAnalysesResponse,
  type VideoAnalysisResponse,
  type VideoPreset,
} from '@maris/contracts';
import { btnCls, btnGhostCls, inputCls, Panel } from '@/components/ui';
import { HintNote, useToolHint, type ToolHint } from './tool-hint';
import { api } from '@/lib/api';
import { clock, ScenePicker } from './ScenePicker';
import { AssembleCovers, bandCovers, type CoversByAsset } from './AssembleCovers';
import { AssembleLook, type AssembleLogo } from './AssembleLook';
import { AssembleSubtitles, shortTitle, type SubtitleByAsset } from './AssembleSubtitles';
import { parseClock } from './VideoProcessor';
import { AssembleScript } from './AssembleScript';
import { StoryboardBox } from './StoryboardBox';

/** One row of the form: a video and the part of it to keep, as the person typed it. */
/** A part of a source video that ticked scenes make, in seconds; `end` null runs to the end. */
type SceneCut = { start: number; end: number | null };

export interface PartRow {
  key: number;
  assetId: string;
  start: string;
  end: string;
  /** The line of the script printed over the part (Sprint 110); it replaces its subtitles. */
  caption?: string;
}

/**
 * The rows as the parts of a request, or the reason (for the person) they cannot be sent. An empty
 * start is the beginning of the video and an empty end is its end.
 */
export function partsOf(
  rows: PartRow[],
  /** Hide the old text of each part's video: the areas found in it, by the id of the video. */
  covers?: CoversByAsset,
  /** Print the subtitles of each part's video over it: the subtitle, by the id of the video. */
  subtitles?: SubtitleByAsset,
): AssembleVideo['clips'] | string {
  if (rows.length === 0) return 'Thêm ít nhất một đoạn.';
  const clips: AssembleVideo['clips'] = [];
  for (const [i, r] of rows.entries()) {
    const n = i + 1;
    if (!r.assetId) return `Đoạn ${n}: chưa chọn video.`;
    const startSec = parseClock(r.start) ?? 0;
    const endSec = parseClock(r.end);
    if (Number.isNaN(startSec) || Number.isNaN(endSec))
      return `Đoạn ${n}: thời điểm viết dạng phút:giây, ví dụ 0:05 hoặc 1:20.`;
    if (endSec !== null && endSec - startSec < ASSEMBLE_LIMITS.clipMinSec)
      return `Đoạn ${n}: điểm kết thúc phải sau điểm bắt đầu ít nhất ${ASSEMBLE_LIMITS.clipMinSec} giây.`;
    if (covers && !covers[r.assetId])
      return `Đoạn ${n}: video này chưa được tìm chữ cũ. Bấm “AI tìm chữ cũ…” và chờ tìm xong, hoặc bỏ đánh dấu “Che chữ cũ trong các đoạn”.`;
    clips.push({
      assetId: r.assetId,
      startSec,
      endSec,
      ...(covers?.[r.assetId]?.length ? { covers: covers[r.assetId] } : {}),
      ...(r.caption?.trim()
        ? { caption: r.caption.trim() }
        : subtitles?.[r.assetId]
          ? { subtitleId: subtitles[r.assetId] }
          : {}),
    });
  }
  return clips;
}

/** One text of the form, as the person typed it. */
export interface TextRow {
  key: number;
  text: string;
  when: AssembleTextWhen;
  position: AssembleTextPosition;
  seconds: number;
}

/** Where the form below the scenes is kept in the browser between visits. */
const FORM_KEY = 'maris.assemble.form';
interface SavedForm {
  folderId: string | null;
  sceneAssets: string[];
  allVideos: boolean;
  rows: PartRow[];
  scripted: string | null;
  voice: string;
  voicePct: number;
  voiceStart: string;
  duck: boolean;
  music: string;
  musicPct: number;
  clipPct: number;
  intro: string;
  introSec: number;
  outro: string;
  outroSec: number;
  transition: AssembleTransition;
  preset: VideoPreset;
  fit: (typeof IMAGE_FITS)[number];
  quality: (typeof VIDEO_QUALITIES)[number];
  title: string;
  texts: TextRow[];
  hideText: boolean;
  band: string | null;
  textColor: string;
  textOutline: string;
  subLanguage: SubtitleLanguage | '';
  captionAt: AssembleCaptionPlace;
  logo: AssembleLogo | null;
}

const usable = (a: AssetResponse) => !!a.file && !a.archivedAt && a.rightsStatus !== 'restricted';
const STATUS_CLS: Record<AssemblyResponse['status'], string> = {
  queued: 'border-line text-muted',
  running: 'border-accent text-accent',
  completed: 'border-green-600 text-green-500',
  failed: 'border-danger text-danger',
  cancelled: 'border-line text-muted',
};
const MOVING: AssemblyResponse['status'][] = ['queued', 'running'];
const span = (c: AssemblyResponse['clips'][number]) =>
  c.startSec === 0 && c.endSec === null
    ? 'cả video'
    : `${clock(c.startSec)} đến ${c.endSec === null ? 'hết' : clock(c.endSec)}`;

/**
 * Assembling one video from parts of several videos of the library (Sprint 61): the parts in
 * order, the frame, and music under them. A Media Worker with FFmpeg makes one video item in
 * draft.
 */
export function AssemblePanel({
  selected,
  onDone,
  onError,
  hint,
  hintAssetId,
  folderId = '',
  folderName = '',
  fresh = null,
}: {
  /**
   * The folder open on the page (Sprint 107): work starts from its videos. They are listed first
   * and ticked for scenes when the folder is opened.
   */
  folderId?: string;
  folderName?: string;
  /** Videos just uploaded (Sprint 107): the frame opens with them ticked for scenes. */
  fresh?: { ids: string[]; at: number } | null;
  /** The content open on the page; a video can be added as a part with one click. */
  selected: AssetResponse | null;
  onDone: (msg: string) => void;
  onError: (e: unknown) => void;
  /** A step of the AI plan to do here (Sprint 83). */
  hint?: ToolHint | null;
  /** The video that step is about. */
  hintAssetId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [videos, setVideos] = useState<AssetResponse[]>([]);
  const [audios, setAudios] = useState<AssetResponse[]>([]);
  /** Pictures of the library, for the opening and closing pictures (Sprint 103). */
  const [images, setImages] = useState<AssetResponse[]>([]);
  const [intro, setIntro] = useState('');
  const [introSec, setIntroSec] = useState<number>(ASSEMBLE_LIMITS.stillSecDefault);
  const [outro, setOutro] = useState('');
  const [outroSec, setOutroSec] = useState<number>(ASSEMBLE_LIMITS.stillSecDefault);
  const [voices, setVoices] = useState<ItemResponse[]>([]);
  const [voice, setVoice] = useState('');
  const [voicePct, setVoicePct] = useState(100);
  const [voiceStart, setVoiceStart] = useState('');
  const [duck, setDuck] = useState(true);
  /**
   * The videos whose scenes are shown (Sprint 64; several since Sprint 106), the parts the scenes
   * ticked in each make, and the video AI proposes an assembly from.
   */
  const [sceneAssets, setSceneAssets] = useState<string[]>([]);
  const [sceneCuts, setSceneCuts] = useState<Record<string, SceneCut[]>>({});
  const [sceneClear, setSceneClear] = useState(0);
  const [draftAsset, setDraftAsset] = useState('');
  /** Splitting the ticked videos into scenes all at once (Sprint 106). */
  const [splitting, setSplitting] = useState(false);
  const [splitNote, setSplitNote] = useState<string | null>(null);
  const [sceneReload, setSceneReload] = useState(0);
  /** Every video of the library in the list to tick, not only those of the open folder. */
  const [allVideos, setAllVideos] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  /** The steps after the scenes: AI dựng video fills them and scrolls there (Sprint 110). */
  const steps = useRef<HTMLDivElement>(null);
  // An assembly proposed by AI from the described scenes (Sprint 67).
  const [draftGoal, setDraftGoal] = useState('');
  const [draftSec, setDraftSec] = useState<number>(ASSEMBLY_DRAFT.secDefault);
  const [drafting, setDrafting] = useState(false);
  const [draftNote, setDraftNote] = useState<string | null>(null);
  /** Variants (Sprint 66): the parts (by row key) that each open one, end texts a line each, voices. */
  const [varOpen, setVarOpen] = useState(false);
  const [varOpenings, setVarOpenings] = useState<number[]>([]);
  const [varEndTexts, setVarEndTexts] = useState('');
  const [varVoices, setVarVoices] = useState<string[]>([]);
  const [data, setData] = useState<AssembliesResponse | null>(null);
  const [rows, setRows] = useState<PartRow[]>([]);
  const [next, setNext] = useState(1);
  const [preset, setPreset] = useState<VideoPreset>('story');
  const [fit, setFit] = useState<(typeof IMAGE_FITS)[number]>('cover');
  const [quality, setQuality] = useState<(typeof VIDEO_QUALITIES)[number]>('standard');
  const [music, setMusic] = useState('');
  const [musicPct, setMusicPct] = useState(20);
  const [clipPct, setClipPct] = useState(100);
  const [title, setTitle] = useState('');
  const [transition, setTransition] = useState<AssembleTransition>('none');
  const [texts, setTexts] = useState<TextRow[]>([]);
  const [hideText, setHideText] = useState(false);
  // Old text erased and filled in, the new lines just where it was (Sprint 116, chosen by the
  // owner on 12-06 after comparing it with a dark box; a band of colour before, Sprint 111).
  const [band, setBand] = useState<string | null>('erase');
  const [textColor, setTextColor] = useState<string>(ASSEMBLE_TEXT_COLOR);
  const [textOutline, setTextOutline] = useState<string>(ASSEMBLE_TEXT_OUTLINE);
  const [coversBy, setCoversBy] = useState<CoversByAsset>({});
  // Lines of the script at one fixed place, and the owner's logo (Sprint 114).
  const [captionAt, setCaptionAt] = useState<AssembleCaptionPlace>('fixed');
  const [logo, setLogo] = useState<AssembleLogo | null>(null);
  const [subLanguage, setSubLanguage] = useState<SubtitleLanguage | ''>('');
  const [subtitlesBy, setSubtitlesBy] = useState<SubtitleByAsset>({});
  const [busy, setBusy] = useState(false);
  const plan = useToolHint<HTMLDivElement>(hint, ['vid.assemble', 'vid.variants'], (h) => {
    setOpen(true);
    if (hintAssetId) {
      setSceneAssets((cur) => (cur.includes(hintAssetId) ? cur : [...cur, hintAssetId]));
      setDraftAsset(hintAssetId);
    }
    setDraftGoal(h.note.slice(0, ASSEMBLY_DRAFT.goalMax));
  });
  const [problem, setProblem] = useState<string | null>(null);
  /**
   * The voice AI read from the script (Sprint 110) and filled in with its parts: while it is the
   * voice chosen, every part lasts as long as its line was read, so the voice starts where the
   * first part does (after the opening picture), parts are laid end to end, and stay in order.
   */
  const [scripted, setScripted] = useState<string | null>(null);
  const synced = !!scripted && voice === scripted;
  useEffect(() => {
    if (!synced) return;
    setVoiceStart(intro ? String(introSec) : '');
    setTransition('none');
    setVarOpenings([]);
  }, [synced, intro, introSec]);

  // The form below the scenes (the ticked videos, parts, voice, music, pictures, look) is kept in
  // this browser too, so reloading the page does not lose an assembly half made (steps 2 to 5 are
  // kept by StoryboardBox, for the videos ticked).
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    if (!open || restored) return;
    try {
      const raw = window.localStorage.getItem(FORM_KEY);
      const k = raw ? (JSON.parse(raw) as Partial<SavedForm>) : null;
      if (k) {
        if (Array.isArray(k.sceneAssets)) {
          setSceneAssets(k.sceneAssets);
          // The folder these videos were ticked from does not tick its own over them again.
          if (k.folderId && k.folderId === folderId) ticked.current = k.folderId;
        }
        if (typeof k.allVideos === 'boolean') setAllVideos(k.allVideos);
        if (Array.isArray(k.rows)) {
          setRows(k.rows);
          setNext(Math.max(1, ...k.rows.map((r) => r.key + 1)));
        }
        if (k.scripted !== undefined) setScripted(k.scripted);
        if (typeof k.voice === 'string') setVoice(k.voice);
        if (typeof k.voicePct === 'number') setVoicePct(k.voicePct);
        if (typeof k.voiceStart === 'string') setVoiceStart(k.voiceStart);
        if (typeof k.duck === 'boolean') setDuck(k.duck);
        if (typeof k.music === 'string') setMusic(k.music);
        if (typeof k.musicPct === 'number') setMusicPct(k.musicPct);
        if (typeof k.clipPct === 'number') setClipPct(k.clipPct);
        if (typeof k.intro === 'string') setIntro(k.intro);
        if (typeof k.introSec === 'number') setIntroSec(k.introSec);
        if (typeof k.outro === 'string') setOutro(k.outro);
        if (typeof k.outroSec === 'number') setOutroSec(k.outroSec);
        if (k.transition) setTransition(k.transition);
        if (k.preset) setPreset(k.preset);
        if (k.fit) setFit(k.fit);
        if (k.quality) setQuality(k.quality);
        if (typeof k.title === 'string') setTitle(k.title);
        if (Array.isArray(k.texts)) setTexts(k.texts);
        if (typeof k.hideText === 'boolean') setHideText(k.hideText);
        if (k.band !== undefined) setBand(k.band);
        if (typeof k.textColor === 'string') setTextColor(k.textColor);
        if (typeof k.textOutline === 'string') setTextOutline(k.textOutline);
        if (k.subLanguage !== undefined) setSubLanguage(k.subLanguage);
        if (k.captionAt) setCaptionAt(k.captionAt);
        if (k.logo !== undefined) setLogo(k.logo);
      }
    } catch {
      // Nothing kept, or storage is off: start afresh.
    }
    setRestored(true);
    // Read once, when the frame first opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, restored]);
  useEffect(() => {
    if (!restored) return;
    const kept: SavedForm = {
      folderId: folderId || null,
      sceneAssets,
      allVideos,
      rows,
      scripted,
      voice,
      voicePct,
      voiceStart,
      duck,
      music,
      musicPct,
      clipPct,
      intro,
      introSec,
      outro,
      outroSec,
      transition,
      preset,
      fit,
      quality,
      title,
      texts,
      hideText,
      band,
      textColor,
      textOutline,
      subLanguage,
      captionAt,
      logo,
    };
    try {
      window.localStorage.setItem(FORM_KEY, JSON.stringify(kept));
    } catch {
      // Storage full or off: the form stays for this visit only.
    }
  }, [
    restored,
    folderId,
    sceneAssets,
    allVideos,
    rows,
    scripted,
    voice,
    voicePct,
    voiceStart,
    duck,
    music,
    musicPct,
    clipPct,
    intro,
    introSec,
    outro,
    outroSec,
    transition,
    preset,
    fit,
    quality,
    title,
    texts,
    hideText,
    band,
    textColor,
    textOutline,
    subLanguage,
    captionAt,
    logo,
  ]);

  const refresh = useCallback(
    () =>
      api<AssembliesResponse>('/content/assemble')
        .then(setData)
        .catch(() => undefined),
    [],
  );
  // Videos just uploaded open the frame and are ticked for scenes (Sprint 107).
  useEffect(() => {
    if (!fresh || fresh.ids.length === 0) return;
    setOpen(true);
    setSceneAssets((cur) => [...cur, ...fresh.ids.filter((id) => !cur.includes(id))]);
    setSceneReload((n) => n + 1);
    frame.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [fresh]);

  // Opening a folder ticks its videos for scenes (Sprint 107), once per folder.
  const ticked = useRef('');
  useEffect(() => {
    if (!folderId || ticked.current === folderId || !open || videos.length === 0) return;
    ticked.current = folderId;
    setAllVideos(false);
    const mine = videos.filter((v) => v.folderId === folderId).map((v) => v.id);
    setSceneAssets(mine);
    setSceneCuts({});
  }, [folderId, open, videos]);

  // Voice-overs are audio items of the output library (read aloud or dubbed by AI, or uploaded).
  const readVoices = () =>
    api<ItemResponse[]>('/content/items?kind=audio&limit=200')
      .then((v) =>
        setVoices(
          v.filter(
            (x) => x.currentVersion >= 1 && x.status !== 'rejected' && x.status !== 'archived',
          ),
        ),
      )
      .catch(() => undefined);

  useEffect(() => {
    if (!open) return;
    void refresh();
    api<AssetResponse[]>('/content/assets?kind=video&limit=200')
      .then((a) => setVideos(a.filter(usable)))
      .catch(onError);
    api<AssetResponse[]>('/content/assets?kind=audio&limit=200')
      .then((a) => setAudios(a.filter(usable)))
      .catch(onError);
    api<AssetResponse[]>('/content/assets?kind=image&limit=200')
      .then((a) => setImages(a.filter(usable)))
      .catch(onError);
    void readVoices();
    // onError is a new function on every render of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, refresh, fresh]);

  /** The parts as the AI that writes their voice gets them (Sprint 109). */
  const scriptParts = useMemo(() => {
    const clips = partsOf(rows);
    return typeof clips === 'string'
      ? clips
      : clips.map((c) => ({ assetId: c.assetId, startSec: c.startSec, endSec: c.endSec }));
  }, [rows]);
  const titleOf = useMemo(() => Object.fromEntries(videos.map((v) => [v.id, v.title])), [videos]);
  const moving = !!data?.assemblies.some((a) => MOVING.includes(a.status));
  useEffect(() => {
    if (!open || !moving) return;
    const timer = setInterval(refresh, 3000);
    return () => clearInterval(timer);
  }, [open, moving, refresh]);

  const add = (assetId: string, cut?: { start: number; end: number | null }) => {
    if (rows.length >= ASSEMBLE_LIMITS.clipsMax) return;
    setProblem(null);
    setRows((cur) => [
      ...cur,
      {
        key: next,
        assetId,
        start: cut && cut.start > 0 ? clock(cut.start) : '',
        end: cut && cut.end !== null ? clock(cut.end) : '',
      },
    ]);
    setNext((n) => n + 1);
  };
  /**
   * Asks AI for an assembly of the video whose scenes are shown and fills the form with it: the
   * parts, the opening and closing texts, and a title when there is none. Nothing is made yet.
   */
  const draft = async (assetId: string) => {
    setDrafting(true);
    setProblem(null);
    setDraftNote(null);
    try {
      const r = await api<AssemblyDraftResponse>(`/content/assets/${assetId}/analyze/draft`, {
        method: 'POST',
        body: JSON.stringify({ goal: draftGoal, maxSec: draftSec }),
      });
      setRows(
        r.clips.map((c, i) => ({
          key: next + i,
          assetId: c.assetId,
          start: c.startSec > 0 ? clock(c.startSec) : '',
          end: c.endSec !== null ? clock(c.endSec) : '',
        })),
      );
      setTexts((cur) => [
        // A text shown for the whole video is the person's own; the AI writes the two ends.
        ...cur.filter((t) => t.when === 'whole'),
        ...r.texts.map((t, i) => ({ key: next + r.clips.length + i, ...t })),
      ]);
      setNext((n) => n + r.clips.length + r.texts.length);
      if (r.title && !title.trim()) setTitle(r.title);
      setSceneCuts({});
      setSceneClear((n) => n + 1);
      setDraftNote(
        `AI đề xuất ${r.clips.length} đoạn (cảnh ${r.clips.map((c) => c.scene).join(', ')}), dài khoảng ${r.totalSec} giây.${
          r.dropped ? ` Đã bỏ ${r.dropped} cảnh cuối để không dài quá ${draftSec} giây.` : ''
        }${r.why ? ` Lý do: ${r.why}` : ''} Xem lại các đoạn và chữ bên dưới, sửa nếu cần, rồi bấm “Dựng video”.`,
      );
    } catch (e) {
      onError(e);
    } finally {
      setDrafting(false);
    }
  };
  const change = (key: number, patch: Partial<PartRow>) => {
    setProblem(null);
    setRows((cur) => cur.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };
  const move = (i: number, by: -1 | 1) =>
    setRows((cur) => {
      const j = i + by;
      if (j < 0 || j >= cur.length) return cur;
      const out = [...cur];
      [out[i], out[j]] = [out[j]!, out[i]!];
      return out;
    });

  // The videos of the parts, each once, for the list of old text to hide.
  const partIds = [...new Set(rows.map((r) => r.assetId).filter(Boolean))].join(',');
  const partVideos = useMemo(
    () =>
      (partIds ? partIds.split(',') : []).map((id) => ({
        id,
        title: videos.find((v) => v.id === id)?.title ?? 'Video',
      })),
    [partIds, videos],
  );

  /** The assembly as the form has it now, or null after saying what is wrong with it. */
  function request(): AssembleVideo | null {
    const clips = partsOf(
      rows,
      hideText ? bandCovers(coversBy, band) : undefined,
      subLanguage ? subtitlesBy : undefined,
    );
    if (typeof clips === 'string') {
      setProblem(clips);
      return null;
    }
    // A voice read from the script starts with the first part, after the opening picture.
    const voiceStartSec = !voice
      ? 0
      : synced
        ? intro
          ? introSec
          : 0
        : (parseClock(voiceStart) ?? 0);
    if (Number.isNaN(voiceStartSec) || voiceStartSec > ASSEMBLE_LIMITS.totalMaxSec) {
      setProblem(
        'Giọng đọc bắt đầu ở: viết dạng giây hoặc phút:giây, ví dụ 5 hoặc 0:05, trong độ dài của video.',
      );
      return null;
    }
    setProblem(null);
    return {
      clips,
      preset,
      fit,
      quality,
      clipVolume: clipPct / 100,
      musicAssetId: music || null,
      musicVolume: musicPct / 100,
      voiceItemId: voice || null,
      voiceVolume: voicePct / 100,
      voiceStartSec,
      duckMusic: duck,
      textColor,
      textOutline,
      captionAt,
      logoAssetId: logo?.assetId ?? null,
      ...(logo ? { logo: { position: logo.position, sizePct: logo.sizePct } } : {}),
      title: title.trim() || null,
      transition: synced ? 'none' : transition,
      intro: intro ? { assetId: intro, seconds: introSec } : null,
      outro: outro ? { assetId: outro, seconds: outroSec } : null,
      texts: texts
        .filter((t) => t.text.trim())
        .map((t) => ({
          text: t.text.trim(),
          when: t.when,
          position: t.position,
          seconds: t.seconds,
        })),
    };
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = request();
    if (!body) return;
    setBusy(true);
    try {
      await api<AssemblyResponse>('/content/assemble', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      onDone('Đã gửi việc dựng video. Video mới sẽ nằm ở kho thành phẩm, trạng thái Nháp.');
      await refresh();
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  }

  /** What changes from one variant to the next, as the form has it (Sprint 66). */
  const variantSpec = {
    openings: synced
      ? []
      : rows.map((r, i) => (varOpenings.includes(r.key) ? i : -1)).filter((i) => i >= 0),
    endTexts: varEndTexts
      .split('\n')
      .map((t) => t.trim())
      .filter(Boolean),
    voiceItemIds: varVoices,
  };
  const variantCount =
    (new Set(variantSpec.openings).size || 1) *
    (new Set(variantSpec.endTexts).size || 1) *
    (new Set(variantSpec.voiceItemIds).size || 1);
  const variantsOk = variantCount >= ASSEMBLE_VARIANTS.min && variantCount <= ASSEMBLE_VARIANTS.max;

  async function submitVariants() {
    const body = request();
    if (!body) return;
    setBusy(true);
    try {
      const made = await api<AssemblyVariantsResponse>('/content/assemble/variants', {
        method: 'POST',
        body: JSON.stringify({ ...body, variants: variantSpec } satisfies AssembleVariants),
      });
      onDone(
        `Đã gửi ${made.assemblies.length} việc dựng video, mỗi việc một biến thể. Các video mới sẽ nằm ở kho thành phẩm, trạng thái Nháp.`,
      );
      await refresh();
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  }

  const cancel = (id: string) =>
    api(`/content/assemble/${id}/cancel`, { method: 'POST' }).then(refresh).catch(onError);

  const online = data?.workers.filter((w) => w.online) ?? [];
  const canAddSelected = !!selected && selected.kind === 'video' && usable(selected);
  /** The videos to tick: those of the open folder, unless all are asked for. */
  const listed = folderId && !allVideos ? videos.filter((v) => v.folderId === folderId) : videos;
  const sceneVideos = sceneAssets.flatMap((id) => videos.filter((v) => v.id === id));
  const draftVideo = sceneVideos.find((v) => v.id === draftAsset) ?? sceneVideos[0] ?? null;
  /** Every part the ticked scenes make, video by video in the order they were added. */
  const tickedCuts = sceneVideos.flatMap((v) =>
    (sceneCuts[v.id] ?? []).map((cut) => ({ assetId: v.id, cut })),
  );
  const room = Math.max(0, ASSEMBLE_LIMITS.clipsMax - rows.length);
  const addTicked = () => {
    const taken = tickedCuts.slice(0, room);
    if (taken.length === 0) return;
    setProblem(
      taken.length < tickedCuts.length
        ? `Chỉ thêm được ${taken.length} trong ${tickedCuts.length} đoạn vì một video dựng có tối đa ${ASSEMBLE_LIMITS.clipsMax} đoạn.`
        : null,
    );
    setRows((cur) => [
      ...cur,
      ...taken.map(({ assetId, cut }, i) => ({
        key: next + i,
        assetId,
        start: cut.start > 0 ? clock(cut.start) : '',
        end: cut.end !== null ? clock(cut.end) : '',
      })),
    ]);
    setNext((n) => n + taken.length);
    // The ticks are used: the next ticks start a new choice.
    setSceneCuts({});
    setSceneClear((n) => n + 1);
  };
  /** Asks for the scenes of every ticked video that has none yet and is not being split. */
  const splitAll = async () => {
    setSplitting(true);
    setSplitNote(null);
    let asked = 0;
    let done = 0;
    try {
      for (const v of sceneVideos) {
        const path = `/content/assets/${v.id}/analyze`;
        const { analysis } = await api<VideoAnalysesResponse>(path);
        const busyNow = analysis?.status === 'queued' || analysis?.status === 'running';
        if (analysis?.scenes || busyNow) {
          done += 1;
          continue;
        }
        await api<VideoAnalysisResponse>(path, { method: 'POST', body: '{}' });
        asked += 1;
      }
      setSplitNote(
        asked > 0
          ? `Đã gửi chia cảnh ${asked} video${done ? `; ${done} video đã có cảnh hoặc đang chia nên giữ nguyên` : ''}. Các cảnh hiện ra dưới từng video khi xong.`
          : 'Các video đã tích đều đã có cảnh hoặc đang chia.',
      );
    } catch (e) {
      onError(e);
    } finally {
      setSceneReload((n) => n + 1);
      setSplitting(false);
    }
  };
  const tickSceneVideo = (id: string, on: boolean) => {
    if (on) setSceneAssets((cur) => (cur.includes(id) ? cur : [...cur, id]));
    else dropSceneVideo(id);
  };
  const dropSceneVideo = (id: string) => {
    setSceneAssets((cur) => cur.filter((x) => x !== id));
    setSceneCuts((cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => k !== id)));
  };

  return (
    <Panel title="Dựng video từ nhiều đoạn">
      <div ref={frame} />
      <div ref={plan.ref} />
      {plan.mine && (
        <HintNote
          hint={plan.mine}
          filled="Đã mở phần dựng video, chọn sẵn video để xem cảnh và điền mục tiêu cho “AI đề xuất bản dựng”."
        />
      )}
      {!open ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <p className="text-muted">
            Ghép các đoạn của một hay nhiều video thành một video mới, có thể thêm nhạc nền.
          </p>
          <button type="button" className={btnGhostCls} onClick={() => setOpen(true)}>
            {folderId
              ? `Mở phần dựng video với các video trong thư mục “${folderName}”`
              : 'Mở phần dựng video'}
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="grid min-w-0 gap-3 text-sm [&>*]:min-w-0">
          {data && online.length === 0 && (
            <p className="rounded border border-yellow-600 p-2 text-xs text-yellow-500">
              Chưa có Worker nào đang bật nhận việc dựng video. Việc sẽ chờ tới khi có: cập nhật
              MARIS (git pull, pnpm install, pnpm build) rồi chạy lại Worker trên máy có FFmpeg.
            </p>
          )}
          <AssembleStep n={1} title="Chọn các video nguồn">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <span>
                {folderId && !allVideos
                  ? `Video trong thư mục “${folderName}” (${listed.length}). Tích các video muốn dùng:`
                  : 'Tích một hay nhiều video nguồn muốn dùng:'}
              </span>
              {folderId && (
                <button type="button" className="underline" onClick={() => setAllVideos((x) => !x)}>
                  {allVideos ? 'Chỉ hiện video trong thư mục này' : 'Hiện mọi video trong kho'}
                </button>
              )}
              {listed.length > 1 && (
                <button
                  type="button"
                  className="underline"
                  onClick={() =>
                    setSceneAssets((cur) => [
                      ...cur,
                      ...listed.map((v) => v.id).filter((id) => !cur.includes(id)),
                    ])
                  }
                >
                  Tích hết
                </button>
              )}
            </div>
            <div
              role="group"
              aria-label="Video nguồn để chia cảnh"
              className="grid max-h-40 gap-1 overflow-y-auto rounded border border-line p-2 sm:grid-cols-2"
            >
              {listed.length === 0 ? (
                <span className="text-xs text-muted">
                  {folderId && !allVideos
                    ? 'Thư mục này chưa có video. Tải video lên ở phần “Thêm nội dung gốc” phía trên.'
                    : 'Kho chưa có video nào.'}
                </span>
              ) : (
                listed.map((v) => (
                  <label key={v.id} className="flex min-w-0 items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={sceneAssets.includes(v.id)}
                      onChange={(e) => tickSceneVideo(v.id, e.target.checked)}
                    />
                    <span className="truncate">{shortTitle(v.title)}</span>
                  </label>
                ))
              )}
            </div>
          </AssembleStep>
          <StoryboardBox
            Step={AssembleStep}
            first={2}
            videos={sceneAssets.map((id) => ({ id, title: titleOf[id] ?? 'Video' }))}
            onReload={() => setSceneReload((n) => n + 1)}
            onApply={(made) => {
              let key = next;
              setRows(
                made.clips.map((c) => ({
                  key: key++,
                  assetId: c.assetId,
                  start: c.startSec > 0 ? clock(c.startSec) : '',
                  end: clock(c.endSec),
                  caption: c.caption,
                })),
              );
              setNext(key);
              setTransition('none');
              setSubLanguage('');
              setHideText(true);
              setBand('erase');
              void readVoices().then(() => setVoice(made.itemId));
              setScripted(made.itemId);
              setVarOpenings([]);
              setVoiceStart(intro ? String(introSec) : '');
              setClipPct((p) => Math.min(p, 20));
              steps.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          />
          <div ref={steps} />
          <AssembleStep n={6} title="Xem lại các đoạn sẽ nối thành video">
            <details className="rounded border border-line p-2">
              <summary className="cursor-pointer text-xs text-muted">
                Hoặc tự chọn cảnh bằng tay (không cần AI viết lời)
              </summary>
              <div className="mt-2 grid min-w-0 gap-2 [&>*]:min-w-0">
                {sceneVideos.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className={btnGhostCls}
                      disabled={splitting}
                      onClick={() => void splitAll()}
                    >
                      {splitting
                        ? 'Đang gửi chia cảnh…'
                        : `Chia cảnh các video đã tích (${sceneVideos.length} video)`}
                    </button>
                    <button
                      type="button"
                      className={btnGhostCls}
                      disabled={tickedCuts.length === 0 || room === 0}
                      onClick={addTicked}
                    >
                      {tickedCuts.length > 0
                        ? `+ Thêm các cảnh đã chọn (${tickedCuts.length} đoạn)`
                        : '+ Thêm các cảnh đã chọn'}
                    </button>
                  </div>
                )}
                {splitNote && (
                  <p role="status" className="text-xs text-muted">
                    {splitNote}
                  </p>
                )}
                {sceneVideos.length > 0 ? (
                  sceneVideos.map((v, n) => (
                    <div key={v.id} className="grid gap-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="min-w-0 truncate font-medium">
                          Video {n + 1}: {shortTitle(v.title)}
                        </span>
                        <button
                          type="button"
                          className={btnGhostCls}
                          onClick={() => dropSceneVideo(v.id)}
                        >
                          Bỏ video này
                        </button>
                      </div>
                      <ScenePicker
                        asset={v}
                        onSelect={(cuts) => setSceneCuts((cur) => ({ ...cur, [v.id]: cuts }))}
                        clearSignal={sceneClear}
                        reload={sceneReload}
                        onError={onError}
                        hint="Tích cảnh ở một hay nhiều video, rồi bấm “Thêm các cảnh đã chọn” ở trên. Ô “Từ” và “Đến” của đoạn vẫn sửa tay được."
                      />
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-muted">
                    Không cần gõ thời điểm: tích các video ở trên, bấm “Chia cảnh các video đã tích”
                    nếu video chưa được chia, rồi tích các cảnh muốn lấy.
                  </p>
                )}
                {draftVideo && (
                  <div className="grid gap-2 border-t border-line pt-2">
                    <p className="text-xs text-muted">
                      Hoặc để AI chọn cảnh, xếp thứ tự và viết chữ giúp (cần bấm “AI mô tả các cảnh”
                      trước). AI chỉ điền vào biểu mẫu; anh/chị xem lại rồi mới dựng.
                    </p>
                    <div className="flex flex-wrap items-end gap-2">
                      {sceneVideos.length > 1 && (
                        <label className="min-w-40">
                          <span className="mb-1 block text-xs">AI đề xuất từ video</span>
                          <select
                            className={inputCls}
                            value={draftVideo.id}
                            onChange={(e) => setDraftAsset(e.target.value)}
                          >
                            {sceneVideos.map((v, n) => (
                              <option key={v.id} value={v.id}>
                                Video {n + 1}: {shortTitle(v.title)}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <label className="min-w-40 flex-1">
                        <span className="mb-1 block text-xs">
                          Mục tiêu của video (có thể bỏ trống)
                        </span>
                        <input
                          className={inputCls}
                          value={draftGoal}
                          maxLength={ASSEMBLY_DRAFT.goalMax}
                          placeholder="Ví dụ: giới thiệu cần câu cho người mới"
                          onChange={(e) => setDraftGoal(e.target.value)}
                        />
                      </label>
                      <label>
                        <span className="mb-1 block text-xs">Dài tối đa (giây)</span>
                        <input
                          type="number"
                          className={`${inputCls} !w-24`}
                          min={ASSEMBLY_DRAFT.secMin}
                          max={ASSEMBLY_DRAFT.secMax}
                          value={draftSec}
                          onChange={(e) =>
                            setDraftSec(
                              Math.min(
                                ASSEMBLY_DRAFT.secMax,
                                Math.max(ASSEMBLY_DRAFT.secMin, Number(e.target.value) || 0),
                              ),
                            )
                          }
                        />
                      </label>
                      <button
                        type="button"
                        className={btnGhostCls}
                        disabled={drafting}
                        onClick={() => void draft(draftVideo.id)}
                      >
                        {drafting ? 'AI đang đề xuất…' : 'AI đề xuất bản dựng'}
                      </button>
                    </div>
                    {rows.length > 0 && !draftNote && (
                      <p className="text-xs text-muted">
                        Lưu ý: đề xuất của AI sẽ thay các đoạn đang có trong danh sách.
                      </p>
                    )}
                    {draftNote && (
                      <p role="status" className="rounded border border-accent p-2 text-xs">
                        {draftNote}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </details>
            <p className="text-xs text-muted">
              Các đoạn được nối theo thứ tự từ trên xuống. Để trống “Từ” là lấy từ đầu video, để
              trống “Đến” là lấy tới hết. Tối đa {ASSEMBLE_LIMITS.clipsMax} đoạn, tổng dài không quá{' '}
              {ASSEMBLE_LIMITS.totalMaxSec / 60} phút.
            </p>
            {rows.length > 0 && (
              <ol className="grid gap-2">
                {rows.map((r, i) => (
                  <li
                    key={r.key}
                    className="flex flex-wrap items-center gap-2 rounded border border-line p-2"
                  >
                    <span className="w-14 text-xs text-muted">Đoạn {i + 1}</span>
                    <select
                      aria-label={`Video của đoạn ${i + 1}`}
                      className={`${inputCls} !w-auto min-w-40 max-w-xs flex-1`}
                      value={r.assetId}
                      onChange={(e) => change(r.key, { assetId: e.target.value })}
                    >
                      <option value="">Chọn video…</option>
                      {videos.map((v) => (
                        <option key={v.id} value={v.id}>
                          {shortTitle(v.title)}
                        </option>
                      ))}
                    </select>
                    <label className="flex items-center gap-1">
                      Từ
                      <input
                        className={`${inputCls} !w-20`}
                        placeholder="0:00"
                        value={r.start}
                        onChange={(e) => change(r.key, { start: e.target.value })}
                      />
                    </label>
                    <label className="flex items-center gap-1">
                      Đến
                      <input
                        className={`${inputCls} !w-20`}
                        placeholder="hết"
                        value={r.end}
                        onChange={(e) => change(r.key, { end: e.target.value })}
                      />
                    </label>
                    <button
                      type="button"
                      className={`${btnGhostCls} px-2 py-0.5 text-xs`}
                      onClick={() => move(i, -1)}
                      disabled={i === 0}
                      aria-label={`Đưa đoạn ${i + 1} lên`}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className={`${btnGhostCls} px-2 py-0.5 text-xs`}
                      onClick={() => move(i, 1)}
                      disabled={i === rows.length - 1}
                      aria-label={`Đưa đoạn ${i + 1} xuống`}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className={`${btnGhostCls} px-2 py-0.5 text-xs`}
                      onClick={() => setRows((cur) => cur.filter((x) => x.key !== r.key))}
                    >
                      Bỏ
                    </button>
                    {r.caption !== undefined && (
                      <label className="flex w-full min-w-0 items-center gap-2 text-xs">
                        <span className="shrink-0 text-muted">Lời in trên đoạn</span>
                        <input
                          className={`${inputCls} min-w-0 flex-1`}
                          maxLength={ASSEMBLE_LIMITS.captionMaxChars}
                          value={r.caption}
                          placeholder="Để trống: không in lời"
                          onChange={(e) => change(r.key, { caption: e.target.value })}
                        />
                      </label>
                    )}
                  </li>
                ))}
              </ol>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={btnGhostCls}
                onClick={() => add('')}
                disabled={rows.length >= ASSEMBLE_LIMITS.clipsMax}
              >
                + Thêm đoạn
              </button>
              {canAddSelected && (
                <button
                  type="button"
                  className={`${btnGhostCls} max-w-full truncate`}
                  onClick={() => add(selected.id)}
                  disabled={rows.length >= ASSEMBLE_LIMITS.clipsMax}
                >
                  + Thêm video đang mở: {shortTitle(selected.title)}
                </button>
              )}
            </div>
          </AssembleStep>
          <AssembleStep n={7} title="Nhạc nền và âm thanh: tiếng gốc, nhạc, giọng đọc">
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                Tiếng gốc của các đoạn: {clipPct === 0 ? 'tắt' : `${clipPct}%`}
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  className="mt-1 w-full"
                  value={clipPct}
                  onChange={(e) => setClipPct(Number(e.target.value))}
                />
              </label>
              <label>
                Nhạc nền (tệp âm thanh hoặc video trong kho này)
                <select
                  className={`${inputCls} mt-1`}
                  value={music}
                  onChange={(e) => setMusic(e.target.value)}
                >
                  <option value="">Không dùng nhạc nền</option>
                  {audios.map((a) => (
                    <option key={a.id} value={a.id}>
                      {shortTitle(a.title)}
                    </option>
                  ))}
                  {videos.length > 0 && (
                    <optgroup label="Lấy tiếng của một video">
                      {videos.map((v) => (
                        <option key={v.id} value={v.id}>
                          {shortTitle(v.title)}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>
              {music && (
                <label>
                  Âm lượng nhạc nền: {musicPct}%
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    className="mt-1 w-full"
                    value={musicPct}
                    onChange={(e) => setMusicPct(Number(e.target.value))}
                  />
                </label>
              )}
              <label>
                Giọng đọc (mục âm thanh trong kho thành phẩm)
                <select
                  className={`${inputCls} mt-1`}
                  value={voice}
                  onChange={(e) => setVoice(e.target.value)}
                >
                  <option value="">Không lồng giọng đọc</option>
                  {voices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {shortTitle(v.title)}
                    </option>
                  ))}
                </select>
              </label>
              {voice && (
                <label>
                  Âm lượng giọng đọc: {voicePct}%
                  <input
                    type="range"
                    min={10}
                    max={100}
                    step={5}
                    className="mt-1 w-full"
                    value={voicePct}
                    onChange={(e) => setVoicePct(Number(e.target.value))}
                  />
                </label>
              )}
              {voice && (
                <label>
                  Giọng đọc bắt đầu ở (giây hoặc phút:giây)
                  <input
                    className={`${inputCls} mt-1`}
                    placeholder="0:00 (đầu video)"
                    disabled={synced}
                    title={
                      synced
                        ? 'Giọng đọc theo kịch bản tự bắt đầu cùng đoạn đầu tiên (sau ảnh mở đầu nếu có)'
                        : undefined
                    }
                    value={voiceStart}
                    onChange={(e) => {
                      setProblem(null);
                      setVoiceStart(e.target.value);
                    }}
                  />
                </label>
              )}
            </div>
            <AssembleScript
              parts={scriptParts}
              titles={titleOf}
              introSec={intro ? introSec : 0}
              fade={transition === 'fade'}
              onVoice={(made) => {
                void readVoices().then(() => setVoice(made.itemId));
                setVoiceStart('');
                setClipPct((p) => Math.min(p, 30));
              }}
            />
            {voice && (
              <div className="grid gap-1 text-xs text-muted">
                <p>
                  Giọng đọc phát từ đầu video, hoặc từ thời điểm ghi ở ô “Giọng đọc bắt đầu ở”, và
                  bị cắt ở chỗ video kết thúc. Muốn chỉ nghe giọng đọc thì kéo “Tiếng gốc của các
                  đoạn” về 0.
                </p>
                {music && (
                  <label className="flex items-center gap-2 text-sm text-inherit">
                    <input
                      type="checkbox"
                      checked={duck}
                      onChange={(e) => setDuck(e.target.checked)}
                    />
                    Nhạc nền tự nhỏ lại khi có giọng đọc
                  </label>
                )}
              </div>
            )}
            {music && (
              <p className="text-xs text-muted">
                Nhạc ngắn hơn video thì tự lặp lại và nhỏ dần ở cuối. Chỉ dùng nhạc anh/chị có quyền
                sử dụng.
              </p>
            )}
          </AssembleStep>
          <AssembleStep n={8} title="Che chữ cũ và phụ đề (chỉnh thêm)">
            <div className="grid gap-3 sm:grid-cols-2">
              <AssembleCovers
                videos={partVideos}
                on={hideText}
                onToggle={setHideText}
                band={band}
                onBand={setBand}
                onCovers={(c) => {
                  setCoversBy(c);
                  // What was wrong may have been a search that is done now.
                  setProblem(null);
                }}
                onError={onError}
              />
              <AssembleSubtitles
                videos={partVideos}
                language={subLanguage}
                onLanguage={setSubLanguage}
                onSubtitles={setSubtitlesBy}
                hidesText={hideText}
              />
              <AssembleLook
                captionAt={captionAt}
                onCaptionAt={setCaptionAt}
                logo={logo}
                onLogo={setLogo}
                images={images}
                covers={hideText ? coversBy : {}}
              />
            </div>
          </AssembleStep>
          <AssembleStep n={9} title="Chữ trên video (tiêu đề mở đầu, lời kêu gọi cuối video)">
            {texts.map((t, i) => {
              const set = (patch: Partial<TextRow>) =>
                setTexts((cur) => cur.map((x) => (x.key === t.key ? { ...x, ...patch } : x)));
              return (
                <div
                  key={t.key}
                  className="flex flex-wrap items-center gap-2 rounded border border-line p-2"
                >
                  <input
                    aria-label={`Chữ ${i + 1}`}
                    className={`${inputCls} min-w-48 flex-1`}
                    placeholder="Ví dụ: Mua ngay hôm nay"
                    maxLength={ASSEMBLE_LIMITS.textMaxChars}
                    value={t.text}
                    onChange={(e) => set({ text: e.target.value })}
                  />
                  <select
                    aria-label={`Lúc hiện chữ ${i + 1}`}
                    className={`${inputCls} !w-auto`}
                    value={t.when}
                    onChange={(e) => set({ when: e.target.value as AssembleTextWhen })}
                  >
                    {ASSEMBLE_TEXT_WHENS.map((w) => (
                      <option key={w} value={w}>
                        {ASSEMBLE_TEXT_WHEN_LABEL[w]}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={`Vị trí chữ ${i + 1}`}
                    className={`${inputCls} !w-auto`}
                    value={t.position}
                    onChange={(e) => set({ position: e.target.value as AssembleTextPosition })}
                  >
                    {ASSEMBLE_TEXT_POSITIONS.map((x) => (
                      <option key={x} value={x}>
                        {ASSEMBLE_TEXT_POSITION_LABEL[x]}
                      </option>
                    ))}
                  </select>
                  {t.when !== 'whole' && (
                    <label className="flex items-center gap-1">
                      <input
                        type="number"
                        aria-label={`Số giây hiện chữ ${i + 1}`}
                        className={`${inputCls} !w-16`}
                        min={1}
                        max={ASSEMBLE_LIMITS.textSecMax}
                        value={t.seconds}
                        onChange={(e) =>
                          set({
                            seconds: Math.min(
                              ASSEMBLE_LIMITS.textSecMax,
                              Math.max(1, Math.round(Number(e.target.value) || 1)),
                            ),
                          })
                        }
                      />
                      giây
                    </label>
                  )}
                  <button
                    type="button"
                    className={`${btnGhostCls} px-2 py-0.5 text-xs`}
                    onClick={() => setTexts((cur) => cur.filter((x) => x.key !== t.key))}
                  >
                    Bỏ
                  </button>
                </div>
              );
            })}
            <div>
              <button
                type="button"
                className={btnGhostCls}
                disabled={texts.length >= ASSEMBLE_LIMITS.textsMax}
                onClick={() => {
                  setTexts((cur) => [
                    ...cur,
                    {
                      key: next,
                      text: '',
                      when: cur.some((x) => x.when === 'start') ? 'end' : 'start',
                      position: 'bottom',
                      seconds: 3,
                    },
                  ]);
                  setNext((n) => n + 1);
                }}
              >
                + Thêm chữ
              </button>
            </div>
            {(texts.length > 0 || subLanguage) && (
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="flex items-center gap-2">
                  Màu chữ
                  <input
                    type="color"
                    aria-label="Màu chữ"
                    value={textColor}
                    onChange={(e) => setTextColor(e.target.value)}
                  />
                </label>
                <label className="flex items-center gap-2">
                  Màu viền chữ
                  <input
                    type="color"
                    aria-label="Màu viền chữ"
                    value={textOutline}
                    onChange={(e) => setTextOutline(e.target.value)}
                  />
                </label>
                <span className="text-muted">Dùng cho cả chữ gõ ở trên và phụ đề đã dịch.</span>
              </div>
            )}
            {texts.some((t) => t.position === 'cover') && (
              <p className={`mt-1 text-xs ${hideText ? 'text-muted' : 'text-amber-700'}`}>
                {hideText
                  ? 'Chữ “Trên vùng che chữ cũ” nằm gọn trong vùng che của đoạn đang chiếu và tự thu nhỏ cho vừa. Đoạn nào không có vùng che thì chữ nằm phía dưới.'
                  : 'Muốn chữ nằm trên vùng che thì đánh dấu “Che chữ cũ trong các đoạn” ở trên. Chưa đánh dấu thì chữ này nằm phía dưới.'}
              </p>
            )}
          </AssembleStep>
          <AssembleStep n={10} title="Ảnh mở đầu, ảnh kết và chuyển cảnh">
            <div className="grid gap-3 sm:grid-cols-2">
              <StillPicker
                label="Ảnh mở đầu (ảnh bìa, trong kho nội dung gốc)"
                none="Không có ảnh mở đầu"
                images={images}
                value={intro}
                seconds={introSec}
                onChange={(v, sec) => {
                  setIntro(v);
                  setIntroSec(sec);
                }}
              />
              <StillPicker
                label="Ảnh kết (khung cuối video, trong kho nội dung gốc)"
                none="Không có ảnh kết"
                images={images}
                value={outro}
                seconds={outroSec}
                onChange={(v, sec) => {
                  setOutro(v);
                  setOutroSec(sec);
                }}
              />
              <label>
                Chuyển cảnh giữa các đoạn
                <select
                  className={`${inputCls} mt-1`}
                  value={synced ? 'none' : transition}
                  disabled={synced}
                  onChange={(e) => setTransition(e.target.value as AssembleTransition)}
                >
                  {ASSEMBLE_TRANSITIONS.map((t) => (
                    <option key={t} value={t}>
                      {ASSEMBLE_TRANSITION_LABEL[t]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {(intro || outro) && (
              <p className="text-xs text-muted">
                Ảnh hiện đứng yên trước đoạn đầu tiên hoặc sau đoạn cuối, vừa khung như các đoạn.
                Chữ “Mở đầu video” hiện trên ảnh mở đầu, chữ “Cuối video” hiện trên ảnh kết (ví dụ
                tên sản phẩm, số điện thoại).{' '}
                {synced
                  ? 'Nhạc nền tính từ đầu video, tức là từ ảnh mở đầu.'
                  : 'Giọng đọc và nhạc nền tính từ đầu video, tức là từ ảnh mở đầu.'}
              </p>
            )}
            {synced && (
              <p className="text-xs text-muted">
                Video làm theo kịch bản: mỗi đoạn dài đúng bằng câu đọc trên nó, nên các đoạn nối
                thẳng (mờ dần sẽ làm lời chạy trước hình) và giọng đọc tự bắt đầu cùng đoạn đầu
                tiên, sau ảnh mở đầu nếu có. Muốn dùng mờ dần thì chọn giọng đọc khác ở trên.
              </p>
            )}
            {!synced && transition === 'fade' && (
              <p className="text-xs text-muted">
                Mỗi chỗ nối mờ dần trong {ASSEMBLE_LIMITS.transitionSec} giây (hai đoạn chồng lên
                nhau), nên mỗi đoạn cần dài ít nhất {ASSEMBLE_LIMITS.transitionSec * 2} giây và
                video ngắn đi một chút.
              </p>
            )}
          </AssembleStep>
          <AssembleStep n={11} title="Khung hình, chất lượng và tên video">
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                Khung hình
                <select
                  className={`${inputCls} mt-1`}
                  value={preset}
                  onChange={(e) => setPreset(e.target.value as VideoPreset)}
                >
                  {VIDEO_PRESETS.map((p) => (
                    <option key={p} value={p}>
                      {p === 'original'
                        ? 'Theo khung của đoạn đầu tiên'
                        : `${IMAGE_PRESET_INFO[p].label} (${IMAGE_PRESET_INFO[p].hint})`}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Khi đoạn khác khung
                <select
                  className={`${inputCls} mt-1`}
                  value={fit}
                  onChange={(e) => setFit(e.target.value as (typeof IMAGE_FITS)[number])}
                >
                  {IMAGE_FITS.map((f) => (
                    <option key={f} value={f}>
                      {IMAGE_FIT_LABEL[f].replace(/ảnh/g, 'hình')}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Chất lượng
                <select
                  className={`${inputCls} mt-1`}
                  value={quality}
                  onChange={(e) => setQuality(e.target.value as (typeof VIDEO_QUALITIES)[number])}
                >
                  {VIDEO_QUALITIES.map((q) => (
                    <option key={q} value={q}>
                      {VIDEO_QUALITY_LABEL[q]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sm:col-span-2">
                Tên video mới (để trống thì đặt theo đoạn đầu tiên)
                <input
                  className={`${inputCls} mt-1`}
                  maxLength={160}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
            </div>
          </AssembleStep>
          <fieldset className="grid gap-2 rounded border border-line p-2">
            <legend className="px-1">Làm nhiều biến thể để thử quảng cáo</legend>
            {!varOpen ? (
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-xs text-muted">
                  Từ một bản dựng, làm ra vài video chỉ khác nhau ở cảnh mở đầu, chữ kêu gọi cuối
                  video hoặc giọng đọc, để xem bản nào hiệu quả hơn.
                </p>
                <button type="button" className={btnGhostCls} onClick={() => setVarOpen(true)}>
                  Chọn các biến thể
                </button>
              </div>
            ) : (
              <>
                <p className="text-xs text-muted">
                  Mỗi cách kết hợp các lựa chọn dưới đây thành một video riêng (ví dụ 2 cảnh mở đầu
                  và 2 chữ kêu gọi cho ra 4 video). Mọi thứ khác lấy theo bản dựng ở trên. Tối đa{' '}
                  {ASSEMBLE_VARIANTS.max} video một lần.
                </p>
                {rows.length > 1 && synced && (
                  <p className="text-xs text-muted">
                    Video làm theo kịch bản giữ đúng thứ tự các đoạn để lời khớp hình, nên không đổi
                    cảnh mở đầu được. Vẫn làm biến thể bằng chữ kêu gọi cuối video.
                  </p>
                )}
                {rows.length > 1 && !synced && (
                  <div>
                    <p className="mb-1">Cảnh mở đầu: mỗi đoạn được chọn sẽ mở đầu một biến thể</p>
                    <div className="flex flex-wrap gap-3">
                      {rows.map((r, i) => (
                        <label key={r.key} className="flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={varOpenings.includes(r.key)}
                            onChange={(e) =>
                              setVarOpenings((cur) =>
                                e.target.checked ? [...cur, r.key] : cur.filter((k) => k !== r.key),
                              )
                            }
                          />
                          Đoạn {i + 1}
                        </label>
                      ))}
                    </div>
                  </div>
                )}
                <label>
                  Chữ kêu gọi cuối video: mỗi dòng một biến thể
                  <textarea
                    className={`${inputCls} mt-1`}
                    rows={3}
                    placeholder={'Mua ngay hôm nay\nNhắn tin để được tư vấn'}
                    value={varEndTexts}
                    onChange={(e) => setVarEndTexts(e.target.value)}
                  />
                </label>
                {voices.length > 0 && (
                  <div>
                    <p className="mb-1">Giọng đọc: mỗi giọng được chọn đọc một biến thể</p>
                    <div className="flex max-h-32 flex-wrap gap-3 overflow-y-auto">
                      {voices.map((v) => (
                        <label key={v.id} className="flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={varVoices.includes(v.id)}
                            onChange={(e) =>
                              setVarVoices((cur) =>
                                e.target.checked ? [...cur, v.id] : cur.filter((k) => k !== v.id),
                              )
                            }
                          />
                          {shortTitle(v.title)}
                        </label>
                      ))}
                    </div>
                  </div>
                )}
                <p className={`text-xs ${variantsOk ? 'text-muted' : 'text-amber-700'}`}>
                  {variantCount < ASSEMBLE_VARIANTS.min
                    ? 'Chọn ít nhất hai cách khác nhau ở một mục để có từ hai biến thể.'
                    : variantCount > ASSEMBLE_VARIANTS.max
                      ? `Các lựa chọn cho ra ${variantCount} video, nhiều hơn mức tối đa ${ASSEMBLE_VARIANTS.max}. Bớt lựa chọn đi.`
                      : `Sẽ dựng ${variantCount} video.`}
                </p>
              </>
            )}
          </fieldset>
          {problem && <p className="text-xs text-danger">{problem}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={btnCls} disabled={busy || rows.length === 0}>
              {busy ? 'Đang gửi…' : 'Dựng video'}
            </button>
            {varOpen && (
              <button
                type="button"
                className={btnGhostCls}
                disabled={busy || rows.length === 0 || !variantsOk}
                onClick={submitVariants}
              >
                Dựng {variantsOk ? variantCount : ''} biến thể
              </button>
            )}
          </div>
          {data && data.assemblies.length > 0 && (
            <ul className="mt-2 grid gap-2">
              {data.assemblies.map((a) => (
                <li
                  key={a.id}
                  className="min-w-0 rounded border border-line p-2 [overflow-wrap:anywhere]"
                >
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`rounded border px-1.5 py-0.5 ${STATUS_CLS[a.status]}`}>
                      {WORKER_JOB_STATUS_LABEL[a.status]}
                      {a.status === 'running' ? ` ${a.progress}%` : ''}
                    </span>
                    <span>{shortTitle(a.title)}</span>
                    <span className="text-muted">
                      {new Date(a.createdAt).toLocaleString('vi-VN')}
                      {a.deviceName ? ` · ${a.deviceName}` : ''}
                      {a.musicAssetId ? ' · có nhạc nền' : ''}
                      {a.voiceItemId ? ' · có giọng đọc' : ''}
                      {a.transition === 'fade' ? ' · chuyển cảnh mờ dần' : ''}
                      {a.texts ? ` · ${a.texts} dòng chữ` : ''}
                      {a.intro ? ' · có ảnh mở đầu' : ''}
                      {a.outro ? ' · có ảnh kết' : ''}
                    </span>
                    {MOVING.includes(a.status) && !a.cancelRequested && (
                      <button
                        type="button"
                        className={`${btnGhostCls} px-2 py-0.5 text-xs`}
                        onClick={() => cancel(a.id)}
                      >
                        Hủy
                      </button>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {a.clips
                      .map((c, i) => `${i + 1}. ${c.title ?? 'Video đã xóa'} (${span(c)})`)
                      .join(' · ')}
                  </p>
                  {a.status === 'running' && a.progressNote && (
                    <p className="mt-1 text-xs text-muted">{a.progressNote}</p>
                  )}
                  {a.status === 'queued' &&
                    (a.waitingNote ? (
                      <p className="mt-1 text-xs text-amber-700">{a.waitingNote}</p>
                    ) : (
                      <p className="mt-1 text-xs text-muted">Đang chờ một Worker nhận việc.</p>
                    ))}
                  {a.errorMessage && <p className="mt-1 text-xs text-danger">{a.errorMessage}</p>}
                  {a.output && (
                    <p className="mt-1 text-xs">
                      <Link
                        className="text-accent underline"
                        href={`/content/items?open=${a.output.itemId}`}
                      >
                        Mở video “{a.output.title}” để xem và duyệt
                      </Link>{' '}
                      <span className="text-muted">({ITEM_STATUS_LABEL[a.output.status]})</span>
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </form>
      )}
    </Panel>
  );
}

/** A picture of the library shown still for a few seconds at one end of the video (Sprint 103). */
/** One numbered step of the assembly form (Sprint 106): the steps go in the order work is done. */
function AssembleStep({
  n,
  title,
  children,
}: {
  n: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="grid min-w-0 gap-2 rounded border border-line p-3 [&>*]:min-w-0">
      <h3 className="font-medium">
        {n}. {title}
      </h3>
      {children}
    </section>
  );
}

function StillPicker({
  label,
  none,
  images,
  value,
  seconds,
  onChange,
}: {
  label: string;
  none: string;
  images: AssetResponse[];
  value: string;
  seconds: number;
  onChange: (assetId: string, seconds: number) => void;
}) {
  return (
    <div className="grid gap-1">
      <label>
        {label}
        <select
          className={`${inputCls} mt-1`}
          value={value}
          onChange={(e) => onChange(e.target.value, seconds)}
        >
          <option value="">{none}</option>
          {images.map((a) => (
            <option key={a.id} value={a.id}>
              {shortTitle(a.title)}
            </option>
          ))}
        </select>
      </label>
      {value && (
        <label className="text-sm">
          Hiện trong {seconds} giây
          <input
            type="range"
            min={ASSEMBLE_LIMITS.stillSecMin}
            max={ASSEMBLE_LIMITS.stillSecMax}
            step={0.5}
            className="mt-1 w-full"
            value={seconds}
            onChange={(e) => onChange(value, Number(e.target.value))}
          />
        </label>
      )}
    </div>
  );
}
