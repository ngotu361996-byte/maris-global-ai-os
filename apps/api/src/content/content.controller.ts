import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Readable } from 'node:stream';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  assetsQuery,
  createAssetSchema,
  createFolderSchema,
  createItemSchema,
  createVersionSchema,
  itemsQuery,
  publishSchema,
  renameFolderSchema,
  reviewSchema,
  updateAssetSchema,
  updateItemSchema,
  uploadAssetQuery,
  uploadVersionQuery,
  generateSchema,
  variantSchema,
  CONTENT_LIBRARIES,
  IMAGE_PRESETS,
  processImageSchema,
  findTextSchema,
  analyzeVideoSchema,
  processVideoSchema,
  voiceoverSchema,
  imageEditSchema,
  imageEraseSchema,
  imageBackgroundSchema,
  type ImageBackgroundInput,
  type ImageEraseInput,
  imageRelightSchema,
  videoCheckTimesSchema,
  videoGenSchema,
  creativeBriefSchema,
  creativePlanStepSchema,
  type CreativePlanStepInput,
  type CreativeBriefInput,
  type CreativeBriefResponse,
  type VideoGenInput,
  type VideoGenResponse,
  type VideoGensResponse,
  type ImageRelightInput,
  type ImageRelightResponse,
  imageTranslateSchema,
  type ImageTranslateInput,
  type ImageTranslateResponse,
  type ImageEditInput,
  type ImageEditResponse,
  dubSubtitleSchema,
  type DubResponse,
  type DubSubtitleInput,
  VIDEO_COVER,
  VIDEO_ASSEMBLED,
  VIDEO_SCENES,
  type AnalyzeVideo,
  type VideoAnalysisResponse,
  type VideoAnalysesResponse,
  type FindText,
  type ProcessVideo,
  type TextSearchResponse,
  type TextSearchesResponse,
  type VoiceoverInput,
  type VoiceoverResponse,
  type MediaJobResponse,
  type MediaJobsResponse,
  type MediaOutputResponse,
  type ProcessImage,
  type Generate,
  type Variant,
  type AssetResponse,
  type CreateAsset,
  type CreateFolder,
  type CreateItem,
  type CreateVersion,
  type FolderResponse,
  type ItemDetailResponse,
  type ItemResponse,
  type Publish,
  type Review,
  type UpdateAsset,
  type UpdateItem,
  createEditPlanSchema,
  decideEditPlanSchema,
  EDIT_RESULT_STAGES,
  type CreateEditPlan,
  type DecideEditPlan,
  type EditPlanResponse,
  type EditPlansResponse,
  createSubtitleSchema,
  SUBTITLE_FORMATS,
  transcriptResultSchema,
  translateSubtitleSchema,
  assembleVariantsSchema,
  editPlanVariantsSchema,
  type EditPlanVariants,
  type EditPlanVariantsResponse,
  assembleVideoSchema,
  assemblyDraftSchema,
  assemblyScriptSchema,
  storyboardSchema,
  storyboardVoiceSchema,
  storyboardReadSchema,
  storyboardScenesSchema,
  type StoryboardReadInput,
  type StoryboardReadResponse,
  type StoryboardScenesInput,
  type StoryboardScenesResponse,
  type StoryboardScriptResponse,
  type StoryboardInput,
  type StoryboardResponse,
  type StoryboardVoiceInput,
  type StoryboardVoiceResponse,
  assemblyVoiceSchema,
  type AssemblyScriptInput,
  type AssemblyScriptResponse,
  type AssemblyVoiceInput,
  type AssemblyDraftInput,
  type AssemblyDraftResponse,
  type AssembleVariants,
  type AssembleVideo,
  type AssemblyVariantsResponse,
  type AssembliesResponse,
  type AssemblyResponse,
  localizeSchema,
  type LocalizeInput,
  type LocalizationResponse,
  type LocalizationsResponse,
  updateSubtitleSchema,
  type CreateSubtitle,
  type Cue,
  type SubtitleDetailResponse,
  type SubtitlesResponse,
  type TranscriptResult,
  type TranslateSubtitle,
  type UpdateSubtitle,
  coverReviewQuerySchema,
  type CoverReviewResponse,
  captionDraftSchema,
  type CaptionDraft,
  type CaptionDraftResponse,
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { AuthGuard } from '../auth/auth.guard';
import {
  clientIp,
  CurrentTenant,
  CurrentUser,
  type AuthUser,
  type TenantContext,
} from '../common/request-context';
import { ZodPipe } from '../common/zod.pipe';
import { RateLimit } from '../ratelimit/rate-limit.guard';
import { RequirePermission, TenantGuard } from '../tenancy/tenant.guard';
import { ContentAiService } from './content-ai.service';
import { ContentAssembleService } from './content-assemble.service';
import { ContentLocalizeService } from './content-localize.service';
import { ContentMediaService } from './content-media.service';
import { ContentScenesService } from './content-scenes.service';
import { ContentCreativeService } from './content-creative.service';
import { ContentVideoGenService } from './content-video-gen.service';
import { ContentVisualCheckService } from './content-visual-check.service';
import { ContentCaptionService } from './content-caption.service';
import { ContentService } from './content.service';
import { ContentImageEditService } from './content-image-edit.service';
import { ContentVoiceService } from './content-voice.service';
import { EditPlansService } from './edit-plans.service';
import { SubtitlesService } from './subtitles.service';

const videoCheckQuery = z.object({ times: videoCheckTimesSchema }).strict();

const ctxOf = (user: AuthUser, tenant: TenantContext, req: Request): Ctx => ({
  tenantId: tenant.id,
  userId: user.id,
  ip: clientIp(req),
});

const libraryQuery = z.object({ library: z.enum(CONTENT_LIBRARIES) });
const subtitleFormatQuery = z.object({ format: z.enum(SUBTITLE_FORMATS).default('srt') });
const inlineQuery = z.object({ inline: z.enum(['0', '1']).default('0') });

/** File uploads are the raw body (application/octet-stream) with the name in X-File-Name. */
function uploadName(req: Request): string {
  if (!String(req.headers['content-type'] ?? '').startsWith('application/octet-stream'))
    throw new BadRequestException({
      code: 'FILE_BAD_REQUEST',
      message: 'Gửi tệp với Content-Type application/octet-stream',
    });
  let name = '';
  try {
    name = decodeURIComponent(String(req.headers['x-file-name'] ?? ''));
  } catch {
    /* handled below */
  }
  if (!name)
    throw new BadRequestException({
      code: 'FILE_BAD_REQUEST',
      message: 'Thiếu tên tệp (X-File-Name)',
    });
  return name;
}

/** Media is shown inline only when asked and safe; everything is sandboxed and never sniffed. */
function sendFile(
  res: Response,
  f: { stream: NodeJS.ReadableStream; size: number; name: string; mime: string; inlineOk: boolean },
  inline: boolean,
): void {
  res.setHeader('Content-Type', f.mime);
  res.setHeader('Content-Length', String(f.size));
  res.setHeader(
    'Content-Disposition',
    `${inline && f.inlineOk ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
  );
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  f.stream.pipe(res);
}

@Controller('content')
@UseGuards(AuthGuard, TenantGuard)
export class ContentController {
  constructor(
    private readonly content: ContentService,
    private readonly ai: ContentAiService,
    private readonly media: ContentMediaService,
    private readonly voice: ContentVoiceService,
    private readonly imageEdits: ContentImageEditService,
    private readonly plans: EditPlansService,
    private readonly subtitles: SubtitlesService,
    private readonly scenes: ContentScenesService,
    private readonly visual: ContentVisualCheckService,
    private readonly caption: ContentCaptionService,
    private readonly videoGen: ContentVideoGenService,
    private readonly creative: ContentCreativeService,
    private readonly localize: ContentLocalizeService,
    private readonly assembler: ContentAssembleService,
  ) {}

  // ---------------------------------------------------------------- folders

  @Get('folders')
  @RequirePermission('content.read')
  folders(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodPipe(libraryQuery)) q: z.infer<typeof libraryQuery>,
    @Req() req: Request,
  ): Promise<FolderResponse[]> {
    return this.content.listFolders(ctxOf(user, tenant, req), q.library);
  }

  @Post('folders')
  @RequirePermission('content.manage')
  createFolder(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodPipe(createFolderSchema)) body: CreateFolder,
    @Req() req: Request,
  ): Promise<FolderResponse> {
    return this.content.createFolder(ctxOf(user, tenant, req), body);
  }

  @Patch('folders/:id')
  @HttpCode(204)
  @RequirePermission('content.manage')
  renameFolder(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(renameFolderSchema)) body: { name: string },
    @Req() req: Request,
  ): Promise<void> {
    return this.content.renameFolder(ctxOf(user, tenant, req), id, body.name);
  }

  @Delete('folders/:id')
  @HttpCode(204)
  @RequirePermission('content.manage')
  deleteFolder(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.content.deleteFolder(ctxOf(user, tenant, req), id);
  }

  // ---------------------------------------------------------------- source library (M09)

  @Get('assets')
  @RequirePermission('content.read')
  assets(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodPipe(assetsQuery)) q: z.infer<typeof assetsQuery>,
    @Req() req: Request,
  ): Promise<AssetResponse[]> {
    return this.content.listAssets(ctxOf(user, tenant, req), q);
  }

  @Post('assets')
  @RequirePermission('content.manage')
  createAsset(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodPipe(createAssetSchema)) body: CreateAsset,
    @Req() req: Request,
  ): Promise<AssetResponse> {
    return this.content.createAsset(ctxOf(user, tenant, req), body);
  }

  @Post('assets/upload')
  @RequirePermission('content.manage')
  upload(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodPipe(uploadAssetQuery)) q: z.infer<typeof uploadAssetQuery>,
    @Req() req: Request,
  ): Promise<AssetResponse> {
    const name = uploadName(req);
    return this.content.uploadAsset(ctxOf(user, tenant, req), name, req, q);
  }

  @Get('assets/:id')
  @RequirePermission('content.read')
  asset(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<AssetResponse> {
    return this.content.getAsset(ctxOf(user, tenant, req), id);
  }

  @Get('assets/:id/file')
  @RequirePermission('content.read')
  async assetFile(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query(new ZodPipe(inlineQuery)) q: z.infer<typeof inlineQuery>,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    sendFile(res, await this.content.assetFile(ctxOf(user, tenant, req), id), q.inline === '1');
  }

  @Patch('assets/:id')
  @RequirePermission('content.manage')
  updateAsset(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(updateAssetSchema)) body: UpdateAsset,
    @Req() req: Request,
  ): Promise<AssetResponse> {
    return this.content.updateAsset(ctxOf(user, tenant, req), id, body);
  }

  @Post('assets/:id/verify')
  @HttpCode(200)
  @RequirePermission('content.approve')
  verify(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<AssetResponse> {
    return this.content.verifyAsset(ctxOf(user, tenant, req), id);
  }

  @Post('assets/:id/archive')
  @HttpCode(200)
  @RequirePermission('content.manage')
  archiveAsset(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<AssetResponse> {
    return this.content.setArchived(ctxOf(user, tenant, req), id, true);
  }

  @Post('assets/:id/restore')
  @HttpCode(200)
  @RequirePermission('content.manage')
  restoreAsset(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<AssetResponse> {
    return this.content.setArchived(ctxOf(user, tenant, req), id, false);
  }

  // ---------------------------------------------------------------- output library (M10)

  @Get('items')
  @RequirePermission('content.read')
  items(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodPipe(itemsQuery)) q: z.infer<typeof itemsQuery>,
    @Req() req: Request,
  ): Promise<ItemResponse[]> {
    return this.content.listItems(ctxOf(user, tenant, req), q);
  }

  @Post('items')
  @RequirePermission('content.manage')
  createItem(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodPipe(createItemSchema)) body: CreateItem,
    @Req() req: Request,
  ): Promise<ItemDetailResponse> {
    return this.content.createItem(ctxOf(user, tenant, req), body);
  }

  @Get('items/:id')
  @RequirePermission('content.read')
  item(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<ItemDetailResponse> {
    return this.content.getItem(ctxOf(user, tenant, req), id);
  }

  @Patch('items/:id')
  @RequirePermission('content.manage')
  updateItem(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(updateItemSchema)) body: UpdateItem,
    @Req() req: Request,
  ): Promise<ItemDetailResponse> {
    return this.content.updateItem(ctxOf(user, tenant, req), id, body);
  }

  @Post('items/:id/versions')
  @RequirePermission('content.manage')
  version(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(createVersionSchema)) body: CreateVersion,
    @Req() req: Request,
  ): Promise<ItemDetailResponse> {
    return this.content.createVersion(ctxOf(user, tenant, req), id, body);
  }

  @Post('items/:id/versions/upload')
  @RequirePermission('content.manage')
  uploadVersion(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query(new ZodPipe(uploadVersionQuery)) q: z.infer<typeof uploadVersionQuery>,
    @Req() req: Request,
  ): Promise<ItemDetailResponse> {
    const name = uploadName(req);
    const ids = z.array(z.uuid()).max(50).safeParse(q.sourceAssetIds);
    if (!ids.success)
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'sourceAssetIds không hợp lệ',
      });
    return this.content.uploadVersion(ctxOf(user, tenant, req), id, name, req, {
      sourceAssetIds: ids.data,
      note: q.note,
    });
  }

  @Get('items/:id/versions/:version/file')
  @RequirePermission('content.read')
  async versionFile(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('version', ParseIntPipe) version: number,
    @Query(new ZodPipe(inlineQuery)) q: z.infer<typeof inlineQuery>,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    sendFile(
      res,
      await this.content.versionFile(ctxOf(user, tenant, req), id, version),
      q.inline === '1',
    );
  }

  /** An AI compares an image item with the image it was made from (Sprint 76); it costs a little. */
  @Post('items/:id/visual-check')
  @HttpCode(201)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-visual-check', limit: 20, windowSec: 60, by: 'ip' })
  visualCheck(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<ItemDetailResponse> {
    return this.visual.check(ctxOf(user, tenant, req), id);
  }

  /**
   * The same for a video item (Sprint 78): the body is one JPEG sheet of frames of the video, taken
   * by the reviewer's browser; `times` says the moment of each frame.
   */
  @Post('items/:id/visual-check-video')
  @HttpCode(201)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-visual-check', limit: 20, windowSec: 60, by: 'ip' })
  visualCheckVideo(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query(new ZodPipe(videoCheckQuery)) q: z.infer<typeof videoCheckQuery>,
    @Req() req: Request,
  ): Promise<ItemDetailResponse> {
    uploadName(req);
    return this.visual.checkVideo(ctxOf(user, tenant, req), id, q.times, req);
  }

  /**
   * Which areas of a video to cover (Sprint 98): the body is one JPEG sheet with a frame for each
   * area the text search found, taken by the browser; `areas` says where each is and what was read.
   */
  @Post('assets/:id/review-covers')
  @HttpCode(200)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-visual-check', limit: 20, windowSec: 60, by: 'ip' })
  reviewCovers(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query(new ZodPipe(coverReviewQuerySchema)) q: z.output<typeof coverReviewQuerySchema>,
    @Req() req: Request,
  ): Promise<CoverReviewResponse> {
    uploadName(req);
    return this.visual.reviewCovers(ctxOf(user, tenant, req), id, q.areas, req);
  }

  @Post('items/:id/submit')
  @HttpCode(200)
  @RequirePermission('content.manage')
  submit(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<ItemDetailResponse> {
    return this.content.submit(ctxOf(user, tenant, req), id);
  }

  @Post('items/:id/approve')
  @HttpCode(200)
  @RequirePermission('content.approve')
  approve(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(reviewSchema)) body: Review,
    @Req() req: Request,
  ): Promise<ItemDetailResponse> {
    return this.content.approve(ctxOf(user, tenant, req), id, body);
  }

  @Post('items/:id/reject')
  @HttpCode(200)
  @RequirePermission('content.approve')
  reject(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(reviewSchema)) body: Review,
    @Req() req: Request,
  ): Promise<ItemDetailResponse> {
    return this.content.reject(ctxOf(user, tenant, req), id, body);
  }

  @Post('items/:id/publish')
  @HttpCode(200)
  @RequirePermission('content.approve')
  publish(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(publishSchema)) body: Publish,
    @Req() req: Request,
  ): Promise<ItemDetailResponse> {
    return this.content.publish(ctxOf(user, tenant, req), id, body);
  }

  @Post('items/:id/archive')
  @HttpCode(200)
  @RequirePermission('content.manage')
  archive(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<ItemDetailResponse> {
    return this.content.archive(ctxOf(user, tenant, req), id);
  }

  // ---------------------------------------------------------------- AI content writing

  @Post('items/:id/generate')
  @HttpCode(202)
  @RequirePermission('content.generate')
  generate(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(generateSchema)) body: Generate,
    @Req() req: Request,
  ): Promise<ItemDetailResponse> {
    return this.ai.generate(ctxOf(user, tenant, req), id, body);
  }

  /** A caption for posting the item, written by AI and only returned (Sprint 100). */
  @Post('items/:id/caption-draft')
  @HttpCode(200)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-caption', limit: 20, windowSec: 60, by: 'ip' })
  captionDraft(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(captionDraftSchema)) body: CaptionDraft,
    @Req() req: Request,
  ): Promise<CaptionDraftResponse> {
    return this.caption.draft(ctxOf(user, tenant, req), id, body);
  }

  @Post('items/:id/variants')
  @HttpCode(202)
  @RequirePermission('content.generate')
  variant(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(variantSchema)) body: Variant,
    @Req() req: Request,
  ): Promise<ItemDetailResponse> {
    return this.ai.variant(ctxOf(user, tenant, req), id, body);
  }

  @Post('generations/:id/cancel')
  @HttpCode(200)
  @RequirePermission('content.generate')
  cancelGeneration(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<ItemDetailResponse> {
    return this.ai.cancel(ctxOf(user, tenant, req), id, tenant.permissions.has('ai.approve'));
  }

  // ---------------------------------------------------------------- AI voice-over

  @Post('items/:id/voiceover')
  @HttpCode(201)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-voiceover', limit: 20, windowSec: 60, by: 'ip' })
  voiceover(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(voiceoverSchema)) body: VoiceoverInput,
    @Req() req: Request,
  ): Promise<VoiceoverResponse> {
    return this.voice.voiceover(ctxOf(user, tenant, req), id, body);
  }

  /** A cloud AI redraws an image of the library from a description (Sprint 72); it costs money. */
  @Post('assets/:id/ai-edit')
  @HttpCode(201)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-image-edit', limit: 20, windowSec: 60, by: 'ip' })
  imageEdit(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(imageEditSchema)) body: ImageEditInput,
    @Req() req: Request,
  ): Promise<ImageEditResponse> {
    return this.imageEdits.edit(ctxOf(user, tenant, req), id, body);
  }

  /** A cloud AI translates the text in an image of the library (Sprint 73); it costs money. */
  @Post('assets/:id/ai-translate')
  @HttpCode(201)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-image-translate', limit: 20, windowSec: 60, by: 'ip' })
  imageTranslate(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(imageTranslateSchema)) body: ImageTranslateInput,
    @Req() req: Request,
  ): Promise<ImageTranslateResponse> {
    return this.imageEdits.translate(ctxOf(user, tenant, req), id, body);
  }

  /** A cloud AI erases what is inside the marked rectangles of an image (Sprint 74); it costs money. */
  @Post('assets/:id/ai-erase')
  @HttpCode(201)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-image-erase', limit: 20, windowSec: 60, by: 'ip' })
  imageErase(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(imageEraseSchema)) body: ImageEraseInput,
    @Req() req: Request,
  ): Promise<ImageEditResponse> {
    return this.imageEdits.erase(ctxOf(user, tenant, req), id, body);
  }

  /** A cloud AI relights an image of the library (Sprint 75); it costs money. */
  @Post('assets/:id/ai-relight')
  @HttpCode(201)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-image-relight', limit: 20, windowSec: 60, by: 'ip' })
  imageRelight(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(imageRelightSchema)) body: ImageRelightInput,
    @Req() req: Request,
  ): Promise<ImageRelightResponse> {
    return this.imageEdits.relight(ctxOf(user, tenant, req), id, body);
  }

  /** A cloud AI draws a new background around the product of an image (Sprint 79); it costs money. */
  @Post('assets/:id/ai-background')
  @HttpCode(201)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-image-background', limit: 20, windowSec: 60, by: 'ip' })
  imageBackground(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(imageBackgroundSchema)) body: ImageBackgroundInput,
    @Req() req: Request,
  ): Promise<ImageEditResponse> {
    return this.imageEdits.background(ctxOf(user, tenant, req), id, body);
  }

  // ---------------------------------------------------------------- image and video processing

  @Post('assets/:id/process-image')
  @HttpCode(202)
  @RequirePermission('content.manage')
  processImage(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(processImageSchema)) body: ProcessImage,
    @Req() req: Request,
  ): Promise<MediaJobResponse> {
    return this.media.processImage(ctxOf(user, tenant, req), id, body);
  }

  @Post('assets/:id/process-video')
  @HttpCode(202)
  @RequirePermission('content.manage')
  processVideo(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(processVideoSchema)) body: ProcessVideo,
    @Req() req: Request,
  ): Promise<MediaJobResponse> {
    return this.media.processVideo(ctxOf(user, tenant, req), id, body);
  }

  @Post('assets/:id/find-text')
  @HttpCode(202)
  @RequirePermission('content.manage')
  findText(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(findTextSchema)) body: FindText,
    @Req() req: Request,
  ): Promise<TextSearchResponse> {
    return this.media.findText(ctxOf(user, tenant, req), id, body);
  }

  @Get('assets/:id/find-text')
  @RequirePermission('content.read')
  textSearches(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<TextSearchesResponse> {
    return this.media.textSearches(ctxOf(user, tenant, req), id);
  }

  @Post('assets/:id/analyze')
  @HttpCode(202)
  @RequirePermission('content.manage')
  analyze(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(analyzeVideoSchema)) body: AnalyzeVideo,
    @Req() req: Request,
  ): Promise<VideoAnalysisResponse> {
    return this.media.analyze(ctxOf(user, tenant, req), id, body);
  }

  @Post('assets/:id/analyze/describe')
  @HttpCode(201)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-scenes-describe', limit: 20, windowSec: 60, by: 'ip' })
  describeScenes(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<VideoAnalysisResponse> {
    return this.scenes.describe(ctxOf(user, tenant, req), id);
  }

  /** An AI proposes an assembly from the described scenes; nothing is queued (Sprint 67). */
  @Post('assets/:id/analyze/draft')
  @HttpCode(200)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-assembly-draft', limit: 20, windowSec: 60, by: 'ip' })
  draftAssembly(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(assemblyDraftSchema)) body: AssemblyDraftInput,
    @Req() req: Request,
  ): Promise<AssemblyDraftResponse> {
    return this.scenes.draft(ctxOf(user, tenant, req), id, body);
  }

  @Get('assets/:id/analyze')
  @RequirePermission('content.read')
  analyses(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<VideoAnalysesResponse> {
    return this.media.analyses(ctxOf(user, tenant, req), id);
  }

  @Get('assets/:id/media-jobs')
  @RequirePermission('content.read')
  mediaJobs(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<MediaJobsResponse> {
    return this.media.list(ctxOf(user, tenant, req), id);
  }

  @Post('media-jobs/:id/cancel')
  @HttpCode(200)
  @RequirePermission('content.manage')
  cancelMediaJob(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<MediaJobResponse> {
    return this.media.cancel(ctxOf(user, tenant, req), id);
  }

  // ---------------------------------------------------------------- edit plans (Media AI)

  @Get('assets/:id/edit-plans')
  @RequirePermission('content.read')
  editPlans(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<EditPlansResponse> {
    return this.plans.list(ctxOf(user, tenant, req), id);
  }

  @Post('assets/:id/edit-plans')
  @HttpCode(201)
  @RequirePermission('content.manage')
  createEditPlan(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(createEditPlanSchema)) body: CreateEditPlan,
    @Req() req: Request,
  ): Promise<EditPlanResponse> {
    return this.plans.create(ctxOf(user, tenant, req), id, body);
  }

  /** The same plan once per platform size (Sprint 71). */
  @Post('assets/:id/edit-plans/variants')
  @HttpCode(201)
  @RequirePermission('content.manage')
  @RateLimit({ name: 'content-edit-plan-variants', limit: 20, windowSec: 60, by: 'ip' })
  createEditPlanVariants(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(editPlanVariantsSchema)) body: EditPlanVariants,
    @Req() req: Request,
  ): Promise<EditPlanVariantsResponse> {
    return this.plans.variants(ctxOf(user, tenant, req), id, body);
  }

  @Get('edit-plans/:id')
  @RequirePermission('content.read')
  editPlan(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<EditPlanResponse> {
    return this.plans.get(ctxOf(user, tenant, req), id);
  }

  @Get('edit-plans/:id/preview')
  @RequirePermission('content.read')
  async editPlanPreview(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const p = await this.plans.previewFile(ctxOf(user, tenant, req), id);
    sendFile(
      res,
      {
        stream: Readable.from(p.data),
        size: p.data.length,
        name: 'preview',
        mime: p.mime,
        inlineOk: p.mime.startsWith('image/'),
      },
      true,
    );
  }

  @Post('edit-plans/:id/preview')
  @HttpCode(200)
  @RequirePermission('content.manage')
  retryEditPreview(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<EditPlanResponse> {
    return this.plans.retryPreview(ctxOf(user, tenant, req), id);
  }

  @Post('edit-plans/:id/approve')
  @HttpCode(200)
  @RequirePermission('content.approve')
  approveEditPlan(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(decideEditPlanSchema)) body: DecideEditPlan,
    @Req() req: Request,
  ): Promise<EditPlanResponse> {
    return this.plans.approve(ctxOf(user, tenant, req), id, body);
  }

  @Post('edit-plans/:id/reject')
  @HttpCode(200)
  @RequirePermission('content.approve')
  rejectEditPlan(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(decideEditPlanSchema)) body: DecideEditPlan,
    @Req() req: Request,
  ): Promise<EditPlanResponse> {
    return this.plans.reject(ctxOf(user, tenant, req), id, body);
  }

  // ---------------------------------------------------------------- subtitles (Media AI)

  @Get('assets/:id/subtitles')
  @RequirePermission('content.read')
  subtitleList(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<SubtitlesResponse> {
    return this.subtitles.list(ctxOf(user, tenant, req), id);
  }

  @Post('assets/:id/subtitles')
  @HttpCode(201)
  @RequirePermission('content.manage')
  createSubtitle(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(createSubtitleSchema)) body: CreateSubtitle,
    @Req() req: Request,
  ): Promise<SubtitleDetailResponse> {
    return this.subtitles.create(ctxOf(user, tenant, req), id, body);
  }

  /** The latest assembled videos and the workers that can assemble (Sprint 61). */
  @Get('assemble')
  @RequirePermission('content.read')
  assemblies(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
  ): Promise<AssembliesResponse> {
    return this.assembler.list(ctxOf(user, tenant, req));
  }

  /** Parts of videos of the library laid end to end into one video, with music under it. */
  @Post('assemble')
  @HttpCode(202)
  @RequirePermission('content.manage')
  @RateLimit({ name: 'content-assemble', limit: 20, windowSec: 60, by: 'ip' })
  assemble(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodPipe(assembleVideoSchema)) body: AssembleVideo,
    @Req() req: Request,
  ): Promise<AssemblyResponse> {
    return this.assembler.assemble(ctxOf(user, tenant, req), body);
  }

  /** AI dựng video (Sprint 110): a script, and the scenes of several videos for each line. */
  @Post('assemble/storyboard')
  @HttpCode(200)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-storyboard', limit: 20, windowSec: 60, by: 'ip' })
  storyboard(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodPipe(storyboardSchema)) body: StoryboardInput,
    @Req() req: Request,
  ): Promise<StoryboardResponse> {
    return this.scenes.storyboard(ctxOf(user, tenant, req), body);
  }

  /** The script read line after line, and its scenes cut to the time each line takes. */
  @Post('assemble/storyboard/voice')
  @HttpCode(201)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-dub', limit: 20, windowSec: 60, by: 'ip' })
  storyboardVoice(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodPipe(storyboardVoiceSchema)) body: StoryboardVoiceInput,
    @Req() req: Request,
  ): Promise<StoryboardVoiceResponse> {
    return this.voice.storyboardVoice(ctxOf(user, tenant, req), body);
  }

  /** AI dựng video in the owner's order (Sprint 112), step 1: the script alone. */
  @Post('assemble/storyboard/script')
  @HttpCode(200)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-storyboard', limit: 20, windowSec: 60, by: 'ip' })
  storyboardScript(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodPipe(storyboardSchema)) body: StoryboardInput,
    @Req() req: Request,
  ): Promise<StoryboardScriptResponse> {
    return this.scenes.storyboardScript(ctxOf(user, tenant, req), body);
  }

  /** Step 2: the script read aloud, each line owning the time it takes. */
  @Post('assemble/storyboard/read')
  @HttpCode(201)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-dub', limit: 20, windowSec: 60, by: 'ip' })
  storyboardRead(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodPipe(storyboardReadSchema)) body: StoryboardReadInput,
    @Req() req: Request,
  ): Promise<StoryboardReadResponse> {
    return this.voice.storyboardRead(ctxOf(user, tenant, req), body);
  }

  /** Step 4, once the videos are split and searched: the scenes of each line read. */
  @Post('assemble/storyboard/scenes')
  @HttpCode(200)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-storyboard', limit: 20, windowSec: 60, by: 'ip' })
  storyboardScenes(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodPipe(storyboardScenesSchema)) body: StoryboardScenesInput,
    @Req() req: Request,
  ): Promise<StoryboardScenesResponse> {
    return this.scenes.storyboardScenes(ctxOf(user, tenant, req), body);
  }

  /** An AI writes one line to read for each part of an assembly, sized to it (Sprint 109). */
  @Post('assemble/script')
  @HttpCode(200)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-assembly-script', limit: 20, windowSec: 60, by: 'ip' })
  assemblyScript(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodPipe(assemblyScriptSchema)) body: AssemblyScriptInput,
    @Req() req: Request,
  ): Promise<AssemblyScriptResponse> {
    return this.scenes.script(ctxOf(user, tenant, req), body);
  }

  /** The lines of an assembly read by one voice, each at its time, saved as an audio item. */
  @Post('assemble/voice')
  @HttpCode(201)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-dub', limit: 20, windowSec: 60, by: 'ip' })
  assemblyVoice(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodPipe(assemblyVoiceSchema)) body: AssemblyVoiceInput,
    @Req() req: Request,
  ): Promise<DubResponse> {
    return this.voice.assemblyVoice(ctxOf(user, tenant, req), body);
  }

  /** Several variants of one assembly at once, to try as advertisements (Sprint 66). */
  @Post('assemble/variants')
  @HttpCode(202)
  @RequirePermission('content.manage')
  @RateLimit({ name: 'content-assemble-variants', limit: 10, windowSec: 60, by: 'ip' })
  assembleVariants(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodPipe(assembleVariantsSchema)) body: AssembleVariants,
    @Req() req: Request,
  ): Promise<AssemblyVariantsResponse> {
    return this.assembler.variants(ctxOf(user, tenant, req), body);
  }

  @Post('assemble/:id/cancel')
  @HttpCode(200)
  @RequirePermission('content.manage')
  cancelAssembly(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<AssemblyResponse> {
    return this.assembler.cancel(ctxOf(user, tenant, req), id);
  }

  /** The AI Creative Director proposes a plan of work; nothing is queued (Sprint 82). */
  @Post('creative-brief')
  @HttpCode(200)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-creative-brief', limit: 20, windowSec: 60, by: 'ip' })
  creativeBrief(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodPipe(creativeBriefSchema)) body: CreativeBriefInput,
    @Req() req: Request,
  ): Promise<CreativeBriefResponse> {
    return this.creative.brief(ctxOf(user, tenant, req), body);
  }

  /** The plans the AI Creative Director proposed, kept so a person can come back (Sprint 84). */
  @Get('creative-plans')
  @RequirePermission('content.read')
  creativePlans(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
  ): Promise<CreativeBriefResponse[]> {
    return this.creative.list(ctxOf(user, tenant, req));
  }

  /** Ticks one step of a kept plan as done, or unticks it. Nothing is run. */
  @Patch('creative-plans/:id')
  @RequirePermission('content.generate')
  creativePlanStep(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(creativePlanStepSchema)) body: CreativePlanStepInput,
    @Req() req: Request,
  ): Promise<CreativeBriefResponse> {
    return this.creative.markStep(ctxOf(user, tenant, req), id, body);
  }

  @Delete('creative-plans/:id')
  @HttpCode(204)
  @RequirePermission('content.generate')
  deleteCreativePlan(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.creative.remove(ctxOf(user, tenant, req), id);
  }

  @Get('assets/:id/ai-video')
  @RequirePermission('content.read')
  videoGens(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<VideoGensResponse> {
    return this.videoGen.list(ctxOf(user, tenant, req), id);
  }

  /** A cloud AI (Kling) makes a short video from an image (Sprint 77); each run is paid. */
  @Post('assets/:id/ai-video')
  @HttpCode(201)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-video-gen', limit: 20, windowSec: 60, by: 'ip' })
  startVideoGen(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(videoGenSchema)) body: VideoGenInput,
    @Req() req: Request,
  ): Promise<VideoGenResponse> {
    return this.videoGen.start(ctxOf(user, tenant, req), id, body);
  }

  /** Asks Kling where a run is; a finished video becomes a draft item. */
  @Post('ai-videos/:id/refresh')
  @HttpCode(200)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-video-gen-refresh', limit: 60, windowSec: 60, by: 'ip' })
  refreshVideoGen(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<VideoGenResponse> {
    return this.videoGen.refresh(ctxOf(user, tenant, req), id);
  }

  @Get('assets/:id/localize')
  @RequirePermission('content.read')
  localizations(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<LocalizationsResponse> {
    return this.localize.list(ctxOf(user, tenant, req), id);
  }

  /** One run: speech to subtitle, AI translation, then a voice reading it (Sprint 60). */
  @Post('assets/:id/localize')
  @HttpCode(201)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-localize', limit: 20, windowSec: 60, by: 'ip' })
  startLocalization(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(localizeSchema)) body: LocalizeInput,
    @Req() req: Request,
  ): Promise<LocalizationResponse> {
    return this.localize.start(
      ctxOf(user, tenant, req),
      id,
      body,
      tenant.permissions.has('content.manage'),
    );
  }

  @Get('subtitles/:id')
  @RequirePermission('content.read')
  subtitle(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<SubtitleDetailResponse> {
    return this.subtitles.get(ctxOf(user, tenant, req), id);
  }

  @Patch('subtitles/:id')
  @RequirePermission('content.manage')
  updateSubtitle(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(updateSubtitleSchema)) body: UpdateSubtitle,
    @Req() req: Request,
  ): Promise<SubtitleDetailResponse> {
    return this.subtitles.update(ctxOf(user, tenant, req), id, body);
  }

  @Get('subtitles/:id/file')
  @RequirePermission('content.read')
  async subtitleFile(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query(new ZodPipe(subtitleFormatQuery)) q: z.infer<typeof subtitleFormatQuery>,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const f = await this.subtitles.file(ctxOf(user, tenant, req), id, q.format);
    const data = Buffer.from(f.body, 'utf8');
    sendFile(
      res,
      {
        stream: Readable.from(data),
        size: data.length,
        name: f.name,
        mime: f.mime,
        inlineOk: false,
      },
      false,
    );
  }

  @Post('subtitles/:id/retry')
  @HttpCode(200)
  @RequirePermission('content.manage')
  retrySubtitle(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<SubtitleDetailResponse> {
    return this.subtitles.retry(ctxOf(user, tenant, req), id);
  }

  @Post('subtitles/:id/translate')
  @HttpCode(201)
  @RequirePermission('content.generate')
  translateSubtitle(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(translateSubtitleSchema)) body: TranslateSubtitle,
    @Req() req: Request,
  ): Promise<SubtitleDetailResponse> {
    return this.subtitles.translate(ctxOf(user, tenant, req), id, body);
  }

  @Post('subtitles/:id/voiceover')
  @HttpCode(201)
  @RequirePermission('content.generate')
  @RateLimit({ name: 'content-dub', limit: 20, windowSec: 60, by: 'ip' })
  dubSubtitle(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(dubSubtitleSchema)) body: DubSubtitleInput,
    @Req() req: Request,
  ): Promise<DubResponse> {
    return this.voice.dub(ctxOf(user, tenant, req), id, body);
  }

  @Delete('subtitles/:id')
  @RequirePermission('content.manage')
  deleteSubtitle(
    @CurrentUser() user: AuthUser,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<{ deleted: true }> {
    return this.subtitles.remove(ctxOf(user, tenant, req), id);
  }
}

const outputQuery = z.object({
  preset: z.enum([...IMAGE_PRESETS, VIDEO_COVER, VIDEO_SCENES, VIDEO_ASSEMBLED]),
});
const stageQuery = z.object({ stage: z.enum(EDIT_RESULT_STAGES) });

/**
 * Files of a media job, for the worker running it (device key in X-Maris-Device, no session).
 * The worker calls in; it can read only the image or video, logo and voice-over of a job it runs
 * now.
 */
@Controller('agent/jobs')
export class ContentAgentController {
  constructor(
    private readonly media: ContentMediaService,
    private readonly plans: EditPlansService,
    private readonly subtitles: SubtitlesService,
  ) {}

  @Get(':id/files/:assetId')
  @RateLimit({ name: 'agent-file', limit: 120, windowSec: 60, by: 'ip' })
  async file(
    @Headers('x-maris-device') key: string | undefined,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('assetId', new ParseUUIDPipe()) assetId: string,
    @Res() res: Response,
  ): Promise<void> {
    sendFile(res, await this.media.agentFile(key, id, assetId), false);
  }

  @Get(':id/items/:itemId')
  @RateLimit({ name: 'agent-file', limit: 120, windowSec: 60, by: 'ip' })
  async item(
    @Headers('x-maris-device') key: string | undefined,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('itemId', new ParseUUIDPipe()) itemId: string,
    @Res() res: Response,
  ): Promise<void> {
    sendFile(res, await this.media.agentVoice(key, id, itemId), false);
  }

  @Post(':id/outputs')
  @RateLimit({ name: 'agent-output', limit: 120, windowSec: 60, by: 'ip' })
  output(
    @Headers('x-maris-device') key: string | undefined,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query(new ZodPipe(outputQuery)) q: z.infer<typeof outputQuery>,
    @Req() req: Request,
  ): Promise<MediaOutputResponse> {
    return this.media.agentOutput(key, id, q.preset, uploadName(req), req);
  }

  /** The preview or the full result of an edit plan's job (Media AI). */
  @Post(':id/edit-result')
  @RateLimit({ name: 'agent-output', limit: 120, windowSec: 60, by: 'ip' })
  editResult(
    @Headers('x-maris-device') key: string | undefined,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query(new ZodPipe(stageQuery)) q: z.infer<typeof stageQuery>,
    @Req() req: Request,
  ): Promise<{ planId: string; itemId: string | null; duplicate: boolean }> {
    return this.plans.agentResult(key, id, q.stage, uploadName(req), req);
  }

  /** The timed text of a transcription job (Media AI speech). */
  @Post(':id/transcript')
  @HttpCode(200)
  @RateLimit({ name: 'agent-output', limit: 120, windowSec: 60, by: 'ip' })
  transcript(
    @Headers('x-maris-device') key: string | undefined,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(transcriptResultSchema)) body: TranscriptResult,
  ): Promise<{ subtitleId: string; cues: number; duplicate: boolean }> {
    return this.subtitles.agentTranscript(key, id, body);
  }

  /** The subtitle a video job prints on its picture; for an assembly, the one named of a part. */
  @Get(':id/subtitle')
  @RateLimit({ name: 'agent-file', limit: 120, windowSec: 60, by: 'ip' })
  subtitle(
    @Headers('x-maris-device') key: string | undefined,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('subtitleId', new ParseUUIDPipe({ optional: true })) subtitleId?: string,
  ): Promise<{ cues: Cue[] }> {
    return this.subtitles.agentCues(key, id, subtitleId);
  }
}
