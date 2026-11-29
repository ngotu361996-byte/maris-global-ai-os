import { z } from 'zod';

/**
 * Release Server and updates (spec Part 37, Phase 11). The system owner's install publishes signed
 * update packages; a licensed install learns of them from the issuer named in its license, checks
 * the signature with the key it already trusts for licenses, then the checksum of the file.
 */

export const UPDATE_CHANNELS = ['stable', 'beta', 'demo'] as const;
export type UpdateChannel = (typeof UPDATE_CHANNELS)[number];
export const UPDATE_CHANNEL_LABEL: Record<UpdateChannel, string> = {
  stable: 'Ổn định (Stable)',
  beta: 'Thử nghiệm (Beta)',
  demo: 'Trình diễn (DEMO)',
};

export const UPDATE_COMPONENTS = ['server', 'desktop', 'worker', 'code_runner', 'plugin', 'skill'] as const;
export type UpdateComponent = (typeof UPDATE_COMPONENTS)[number];
export const UPDATE_COMPONENT_LABEL: Record<UpdateComponent, string> = {
  server: 'Máy chủ MARIS',
  desktop: 'MARIS Desktop',
  worker: 'Worker, GPU Worker',
  code_runner: 'Code Runner',
  plugin: 'Plugin',
  skill: 'Skill',
};

/** Semantic Versioning 2.0 (no leading v). */
export const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export const sbomComponentSchema = z
  .object({
    name: z.string().trim().min(1).max(214),
    version: z.string().trim().min(1).max(100),
    license: z.string().trim().max(100).nullable().default(null),
  })
  .strict();
export type SbomComponent = z.infer<typeof sbomComponentSchema>;

export const updateCompatibilitySchema = z
  .object({
    /** The lowest server version the package works with (null: any). */
    minServerVersion: z.string().regex(SEMVER).nullable().default(null),
    /** The lowest installed version it can update from directly (null: any). */
    fromVersion: z.string().regex(SEMVER).nullable().default(null),
    notes: z.string().trim().max(2000).default(''),
  })
  .strict();
export type UpdateCompatibility = z.infer<typeof updateCompatibilitySchema>;

export const updatePackageCreateSchema = z
  .object({
    component: z.enum(UPDATE_COMPONENTS),
    /** Which plugin or skill; for the others the component itself. */
    name: z
      .string()
      .trim()
      .regex(/^[a-z0-9][a-z0-9._-]{0,79}$/, 'Tên chỉ gồm chữ thường, số, dấu chấm, gạch')
      .optional(),
    version: z.string().trim().regex(SEMVER, 'Phiên bản theo dạng X.Y.Z (Semantic Versioning)').optional(),
    channel: z.enum(UPDATE_CHANNELS),
    changelog: z.string().trim().max(20_000).default(''),
    compatibility: updateCompatibilitySchema.default({ minServerVersion: null, fromVersion: null, notes: '' }),
    migrationPlan: z.string().trim().max(10_000).default(''),
    rollbackPlan: z.string().trim().max(10_000).default(''),
    testReport: z.string().trim().max(20_000).default(''),
    sbom: z.array(sbomComponentSchema).max(5000).default([]),
    /** Build the package from a release in Release Manager (server only): its source, tests and SBOM. */
    fromReleaseId: z.string().uuid().optional(),
  })
  .strict();
export type UpdatePackageCreateInput = z.input<typeof updatePackageCreateSchema>;

export const updateRolloutSchema = z
  .object({
    /** Share of installs (0–100) that receive it; canary installs always do. */
    rolloutPercent: z.number().int().min(0).max(100),
    canary: z.array(z.string().uuid()).max(200).default([]),
    paused: z.boolean().default(false),
  })
  .strict();
export type UpdateRolloutInput = z.input<typeof updateRolloutSchema>;

export const updateWithdrawSchema = z.object({ reason: z.string().trim().min(1).max(2000) }).strict();
export type UpdateWithdrawInput = z.infer<typeof updateWithdrawSchema>;

/** What is signed for each package. Rollout is not part of it: it changes without re-signing. */
export interface UpdateManifest {
  format: 'maris-update/1';
  id: string;
  publisher: string;
  publisherName: string;
  component: UpdateComponent;
  name: string;
  version: string;
  channel: UpdateChannel;
  fileName: string;
  size: number;
  sha256: string;
  changelog: string;
  compatibility: UpdateCompatibility;
  migrationPlan: string;
  rollbackPlan: string;
  testReport: string;
  /** SHA-256 of the canonical SBOM, which is served beside the manifest. */
  sbomSha256: string;
  sbomCount: number;
  publishedAt: string;
}

export type UpdatePackageStatus = 'draft' | 'published' | 'withdrawn';
export const UPDATE_STATUS_LABEL: Record<UpdatePackageStatus, string> = {
  draft: 'Bản nháp',
  published: 'Đã phát hành',
  withdrawn: 'Đã rút',
};

export interface UpdatePackage {
  id: string;
  component: UpdateComponent;
  name: string;
  version: string;
  channel: UpdateChannel;
  status: UpdatePackageStatus;
  changelog: string;
  compatibility: UpdateCompatibility;
  migrationPlan: string;
  rollbackPlan: string;
  testReport: string;
  sbom: SbomComponent[];
  file: { name: string; size: number; sha256: string } | null;
  releaseId: string | null;
  releaseVersion: string | null;
  manifest: UpdateManifest | null;
  signature: string | null;
  keyFingerprint: string | null;
  rolloutPercent: number;
  canary: string[];
  paused: boolean;
  /** What still stops it from being published. */
  blockers: string[];
  withdrawnAt: string | null;
  withdrawReason: string | null;
  /** Installs that reported this version, and that were offered it. */
  installed: number;
  offered: number;
  createdByName: string;
  createdAt: string;
  publishedAt: string | null;
}

/** An install as the Release Server last saw it. */
export interface UpdateInstallation {
  installationId: string;
  customer: string;
  licenseId: string;
  channel: UpdateChannel;
  versions: Record<string, string>;
  lastSeen: string;
}

/** What an install sends to the Release Server. */
export const updateFeedRequestSchema = z
  .object({
    licenseId: z.string().uuid(),
    issuer: z.string().uuid(),
    installationId: z.string().uuid(),
    channel: z.enum(UPDATE_CHANNELS),
    /** Installed versions by `component:name`. */
    installed: z.record(z.string().max(100), z.string().regex(SEMVER)).default({}),
  })
  .strict();
export type UpdateFeedRequest = z.infer<typeof updateFeedRequestSchema>;

export interface UpdateOffer {
  manifest: UpdateManifest;
  signature: string;
  /** Offered because the installed version was withdrawn: go back to this one. */
  rollback: boolean;
  sbom: SbomComponent[];
}

/** The Release Server's signed answer. */
export interface UpdateFeed {
  format: 'maris-update-feed/1';
  installationId: string;
  channel: UpdateChannel;
  offers: UpdateOffer[];
  checkedAt: string;
}

export const updateSettingsSchema = z
  .object({
    channel: z.enum(UPDATE_CHANNELS),
    /** Download (and verify) new versions when they are found. Installing stays a person's step. */
    autoDownload: z.boolean(),
  })
  .strict();
export type UpdateSettingsInput = z.infer<typeof updateSettingsSchema>;

export type UpdateDownloadStatus = 'verified' | 'failed' | 'ready' | 'installed';
export const UPDATE_DOWNLOAD_STATUS_LABEL: Record<UpdateDownloadStatus, string> = {
  verified: 'Đã tải và xác minh',
  failed: 'Xác minh thất bại',
  ready: 'Sẵn sàng cài',
  installed: 'Đã cài',
};

export interface UpdateDownload {
  id: string;
  packageId: string;
  manifest: UpdateManifest;
  status: UpdateDownloadStatus;
  /** Why it failed (signature, checksum). */
  error: string | null;
  rollback: boolean;
  previousVersion: string | null;
  downloadedAt: string;
  readyAt: string | null;
  readyByName: string | null;
  installedAt: string | null;
}

/** Work that an update must not cut off (spec Part 37: no update during a critical task). */
export interface UpdateBusy {
  aiTasks: number;
  workflowRuns: number;
  workerJobs: number;
  devTasks: number;
}

export interface UpdateStatus {
  /** unmanaged: this install is the Release Server and takes no updates; none: no online license. */
  mode: 'unmanaged' | 'none' | 'client';
  feedUrl: string | null;
  channel: UpdateChannel;
  autoDownload: boolean;
  /** Installed versions by `component:name` (the server's is read from the running code). */
  installed: Record<string, string>;
  offers: (UpdateOffer & { verified: boolean })[];
  downloads: UpdateDownload[];
  lastCheck: { at: string; ok: boolean; message: string | null } | null;
  busy: UpdateBusy;
}

// ---------------------------------------------------------------- MARIS Desktop Pro (Sprint 43)

/** Public: what a Desktop (or anything else) checks before trusting an address as a MARIS server. */
export interface MarisAbout {
  product: 'MARIS';
  version: string;
  /** Public keys of the license issuer this server trusts (empty: the system owner's install). */
  issuerKeys: string[];
}

export const desktopUpdateQuerySchema = z.object({ version: z.string().regex(SEMVER) }).strict();
export type DesktopUpdateQuery = z.infer<typeof desktopUpdateQuerySchema>;

/**
 * A newer Desktop an administrator made ready on this server. `manifest` is the exact signed text
 * (canonical JSON of the `maris-update/1` manifest): the Desktop checks the Ed25519 signature
 * against the issuer key it pinned, then reads version, size and SHA-256 from that text.
 */
export interface DesktopUpdateOffer {
  downloadId: string;
  manifest: string;
  signature: string;
}
