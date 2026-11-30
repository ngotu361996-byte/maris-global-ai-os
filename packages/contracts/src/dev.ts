import { z } from 'zod';

/**
 * AI Development Studio (spec Part 28, 31, M36), Sprint 35: repositories and the Git Manager.
 * Every change happens in a workspace, a Git worktree on its own `maris/...` branch.
 */

export const DEV_LIMITS = {
  /** Largest file shown or saved in the editor. */
  fileBytes: 1_000_000,
  treeEntries: 2_000,
  searchResults: 200,
  diffBytes: 2_000_000,
  logCommits: 50,
  cloneMinutes: 10,
} as const;

export type DevRepoStatus = 'cloning' | 'ready' | 'failed';
export type DevWorkspaceStatus = 'open' | 'discarded';

export const DEV_REPO_STATUS_LABEL: Record<DevRepoStatus, string> = {
  cloning: 'Đang tải về',
  ready: 'Sẵn sàng',
  failed: 'Lỗi',
};

/** A Git branch name MARIS accepts as a base (no options, no ranges, no ref tricks). */
const branchName = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^(?!-)(?!.*\.\.)(?!.*\/\/)(?!.*@\{)(?!.*\.lock$)(?!.*\/$)(?!.*\.$)[A-Za-z0-9._/-]+$/, 'Tên nhánh không hợp lệ');

const secretName = z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,99}$/, 'chữ thường, số, . _ -; tối đa 100 ký tự');

export const devRepoCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    /** Empty: a new repository created in MARIS. */
    remoteUrl: z.string().trim().max(500).url('Địa chỉ kho không hợp lệ').optional(),
    /** A Secret Vault name holding an access token, for private repositories. */
    secretName: secretName.optional(),
    /** Empty: the remote's default branch (or "main" for a new repository). */
    defaultBranch: branchName.optional(),
  })
  .refine((v) => !v.secretName || v.remoteUrl, { message: 'Token chỉ dùng khi tải kho từ xa', path: ['secretName'] });
export type DevRepoCreateInput = z.infer<typeof devRepoCreateSchema>;

export interface DevRepo {
  id: string;
  name: string;
  remoteUrl: string | null;
  secretName: string | null;
  defaultBranch: string;
  status: DevRepoStatus;
  error: string | null;
  fetchedAt: string | null;
  createdAt: string;
  openWorkspaces: number;
}

export interface DevRepoDetail extends DevRepo {
  /** Branches of the remote (or of the repository when it has no remote). */
  branches: string[];
  workspaces: DevWorkspace[];
}

export const devWorkspaceCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  /** Empty: the repository's default branch. */
  base: branchName.optional(),
});
export type DevWorkspaceCreateInput = z.infer<typeof devWorkspaceCreateSchema>;

export interface DevWorkspace {
  id: string;
  repoId: string;
  title: string;
  branch: string;
  baseBranch: string;
  baseCommit: string;
  status: DevWorkspaceStatus;
  pushedCommit: string | null;
  pushedAt: string | null;
  createdBy: string;
  createdAt: string;
}

/** A file changed in the worktree and not committed yet (git status). */
export interface DevChange {
  path: string;
  state: 'added' | 'modified' | 'deleted' | 'renamed';
}

export interface DevCommit {
  sha: string;
  message: string;
  author: string;
  at: string;
}

export interface DevWorkspaceDetail extends DevWorkspace {
  repoName: string;
  head: string;
  uncommitted: DevChange[];
  /** Commits on the workspace branch since its base. */
  commits: DevCommit[];
  remoteUrl: string | null;
}

export const devPathQuerySchema = z.object({ path: z.string().max(1000).default('') });
export type DevPathQuery = z.infer<typeof devPathQuerySchema>;

export interface DevTreeEntry {
  name: string;
  path: string;
  kind: 'file' | 'dir';
  size: number | null;
}

export interface DevTreeResponse {
  path: string;
  entries: DevTreeEntry[];
  truncated: boolean;
}

export interface DevFile {
  path: string;
  /** null when the file is binary or larger than DEV_LIMITS.fileBytes. */
  content: string | null;
  /** SHA-256 of the bytes, sent back on save to detect a change made in between. */
  hash: string;
  size: number;
  binary: boolean;
  tooLarge: boolean;
}

export const devFileWriteSchema = z.object({
  path: z.string().min(1).max(1000),
  content: z.string().max(DEV_LIMITS.fileBytes),
  /** Hash of the content the editor started from; null for a new file. */
  baseHash: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
});
export type DevFileWriteInput = z.infer<typeof devFileWriteSchema>;

export const devSearchQuerySchema = z.object({ q: z.string().trim().min(2).max(200) });
export type DevSearchQuery = z.infer<typeof devSearchQuerySchema>;

export interface DevSearchHit {
  path: string;
  line: number;
  text: string;
}

export interface DevSearchResponse {
  hits: DevSearchHit[];
  truncated: boolean;
}

export interface DevDiffFile {
  path: string;
  oldPath: string | null;
  state: 'added' | 'modified' | 'deleted' | 'renamed';
  additions: number;
  deletions: number;
  binary: boolean;
  /** Unified diff of the file; empty for binary files. */
  patch: string;
}

/** Everything the workspace changed since its base commit, committed or not. */
export interface DevDiffResponse {
  base: string;
  files: DevDiffFile[];
  truncated: boolean;
}

export const devCommitSchema = z.object({ message: z.string().trim().min(1).max(2000) });
export type DevCommitInput = z.infer<typeof devCommitSchema>;

export interface DevPushResponse {
  branch: string;
  commit: string;
}

// ------------------------------------------------------------------------------------------
// Sprint 36: Universal Coding Engine (spec Part 29, 31). An AI works on one workspace, by
// reading, searching and changing its files only; a second AI can check the change.

export const DEV_TASK_LIMITS = {
  maxSteps: 100,
  defaultSteps: 30,
  maxCostUsd: 50,
  defaultCostUsd: 2,
  /** Times the reviewer can send the change back to the coder. */
  reviewRounds: 2,
} as const;

export type DevTaskStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
export type DevTaskMode = 'single' | 'dual';
export type DevStepAction = 'tree' | 'read' | 'search' | 'write' | 'edit' | 'delete' | 'test' | 'finish' | 'review' | 'invalid' | 'error';

export const DEV_TASK_STATUS_LABEL: Record<DevTaskStatus, string> = {
  queued: 'Đang chờ',
  running: 'Đang làm',
  completed: 'Xong',
  failed: 'Lỗi',
  cancelled: 'Đã dừng',
};

export const DEV_TASK_MODE_LABEL: Record<DevTaskMode, string> = {
  single: 'Một AI',
  dual: 'Hai AI (một AI viết, một AI kiểm tra chéo)',
};

const devTaskAiSchema = z.object({
  providerId: z.string().uuid(),
  /** Empty: the provider's default model. */
  model: z.string().trim().min(1).max(200).optional(),
});

export const devTaskCreateSchema = z
  .object({
    instruction: z.string().trim().min(1).max(8000),
    mode: z.enum(['single', 'dual']).default('single'),
    coder: devTaskAiSchema,
    reviewer: devTaskAiSchema.optional(),
    /** When the coder's AI fails, carry on with the other enabled AIs. */
    failover: z.boolean().default(false),
    maxSteps: z.number().int().min(1).max(DEV_TASK_LIMITS.maxSteps).default(DEV_TASK_LIMITS.defaultSteps),
    maxCostUsd: z.number().positive().max(DEV_TASK_LIMITS.maxCostUsd).default(DEV_TASK_LIMITS.defaultCostUsd),
    /** An earlier task of the same workspace that this one carries on (often with another AI). */
    continueFrom: z.string().uuid().optional(),
  })
  .refine((v) => (v.mode === 'dual') === !!v.reviewer, { message: 'Chế độ hai AI cần chọn AI kiểm tra', path: ['reviewer'] });
export type DevTaskCreateInput = z.input<typeof devTaskCreateSchema>;

export interface DevTaskAi {
  providerId: string;
  model: string;
  /** The provider's name, when it still exists. */
  name: string | null;
}

export interface DevTaskReview {
  verdict: 'approve' | 'changes';
  notes: string;
}

export interface DevTask {
  id: string;
  workspaceId: string;
  instruction: string;
  mode: DevTaskMode;
  coder: DevTaskAi;
  reviewer: DevTaskAi | null;
  failover: boolean;
  /** The AI may run the tests of the repository. */
  canTest: boolean;
  continueFrom: string | null;
  status: DevTaskStatus;
  stage: string;
  summary: string | null;
  review: DevTaskReview | null;
  rounds: number;
  stepsTaken: number;
  maxSteps: number;
  maxCostUsd: number;
  costUsd: number;
  errorCode: string | null;
  createdBy: string;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface DevTaskStep {
  seq: number;
  role: 'coder' | 'reviewer';
  providerId: string | null;
  model: string | null;
  action: DevStepAction;
  path: string | null;
  thought: string | null;
  observation: string | null;
  ok: boolean;
  costUsd: number | null;
  createdAt: string;
}

export interface DevTaskDetail extends DevTask {
  steps: DevTaskStep[];
}

/** An AI the studio can use: an enabled AI Provider. */
export interface DevAiOption {
  providerId: string;
  name: string;
  kind: string;
  defaultModel: string;
  /** Enabled models from the Model Registry for this provider. */
  models: string[];
}

// ------------------------------------------------------------------------------------------
// Sprint 37: Test Center and Error Center. Tests run on a Code Runner worker, in Docker.

export const DEV_TEST_IMAGES = ['node:22', 'node:22-alpine', 'python:3.12', 'python:3.12-slim'] as const;
export type DevTestImage = (typeof DEV_TEST_IMAGES)[number];
export const DEV_TEST_SERVICES = ['postgres', 'redis'] as const;
export type DevTestService = (typeof DEV_TEST_SERVICES)[number];
/** Service containers a test can reach by host name, with fixed test-only credentials. */
export const DEV_TEST_SERVICE_INFO: Record<DevTestService, { image: string; label: string; hint: string; env: Record<string, string> }> = {
  postgres: {
    image: 'postgres:16-alpine',
    label: 'PostgreSQL 16',
    hint: 'Máy chủ postgres, cổng 5432, người dùng test, mật khẩu test, CSDL test',
    env: { POSTGRES_USER: 'test', POSTGRES_PASSWORD: 'test', POSTGRES_DB: 'test' },
  },
  redis: { image: 'redis:7-alpine', label: 'Redis 7', hint: 'Máy chủ redis, cổng 6379', env: {} },
};

export const DEV_TEST_LIMITS = {
  maxSteps: 10,
  maxStepMinutes: 60,
  defaultStepMinutes: 15,
  memoryMb: 4096,
  cpus: 2,
  pids: 2048,
  tmpMb: 1024,
  /** Output kept for all steps together (the end of each step's output). */
  outputTotalBytes: 48 * 1024,
  snapshotMaxBytes: 300 * 1024 * 1024,
  maxErrors: 100,
  /** Build DEMO: pages shot per run, and the size of one screenshot. */
  demoMaxPages: 8,
  demoImageMaxBytes: 5 * 1024 * 1024,
  demoMaxReadySeconds: 600,
} as const;

/**
 * Build DEMO (spec Part 30, steps 14 and 15): after the steps pass, the Code Runner starts the
 * built application in its sandbox (no Internet) and a headless browser in another container takes
 * a screenshot of each page, for the people who approve the change.
 */
export const DEV_DEMO_BROWSER_IMAGE = 'mcr.microsoft.com/playwright:v1.49.1-noble';
export const devDemoSchema = z
  .object({
    /** Starts the built application and keeps it running (e.g. "corepack pnpm start"). */
    command: z.string().trim().min(1).max(2000),
    /** The port it listens on, inside its container; also given to it as PORT. */
    port: z.number().int().min(1024).max(65535),
    /** Paths to show, e.g. "/" or "/login". */
    pages: z
      .array(z.string().trim().regex(/^\/[^\s#]{0,199}$/, 'Đường dẫn bắt đầu bằng /, không có khoảng trắng'))
      .min(1, 'Cần ít nhất một trang')
      .max(DEV_TEST_LIMITS.demoMaxPages)
      .transform((p) => [...new Set(p)]),
    /** How long the application may take to answer its first page. */
    readySeconds: z.number().int().min(10).max(DEV_TEST_LIMITS.demoMaxReadySeconds).default(120),
  })
  .strict();
export type DevDemo = z.infer<typeof devDemoSchema>;

const envKey = z.string().regex(/^[A-Z_][A-Z0-9_]{0,63}$/, 'Tên biến: chữ in hoa, số, _');

export const devTestProfileSchema = z
  .object({
    image: z.enum(DEV_TEST_IMAGES).default('node:22'),
    /** Runs first, with Internet access when setupNetwork is on (to install dependencies). */
    setup: z.string().trim().max(2000).nullable().default(null),
    setupNetwork: z.boolean().default(true),
    steps: z
      .array(z.object({ name: z.string().trim().min(1).max(60), command: z.string().trim().min(1).max(2000) }))
      .min(1, 'Cần ít nhất một bước')
      .max(DEV_TEST_LIMITS.maxSteps),
    /** Not secret: shown to everyone who can read the studio and stored in plain text. */
    env: z.record(envKey, z.string().max(500)).default({}).refine((e) => Object.keys(e).length <= 30, 'Tối đa 30 biến'),
    services: z
      .array(z.enum(DEV_TEST_SERVICES))
      .max(DEV_TEST_SERVICES.length)
      .default([])
      .transform((s) => [...new Set(s)]),
    stepMinutes: z.number().int().min(1).max(DEV_TEST_LIMITS.maxStepMinutes).default(DEV_TEST_LIMITS.defaultStepMinutes),
    /** Build DEMO after the steps pass; null: tests only. */
    demo: devDemoSchema.nullable().default(null),
  })
  .strict();
export type DevTestProfile = z.infer<typeof devTestProfileSchema>;
export type DevTestProfileInput = z.input<typeof devTestProfileSchema>;

/** PUT /dev/repos/:id/test-profile: null removes the profile. */
export const devTestProfileSaveSchema = z.object({ profile: devTestProfileSchema.nullable() });
export type DevTestProfileSave = z.input<typeof devTestProfileSaveSchema>;

/** A starting point for a Node.js repository using pnpm. */
export const DEV_TEST_PROFILE_NODE: DevTestProfile = {
  image: 'node:22',
  setup: 'corepack pnpm install --frozen-lockfile',
  setupNetwork: true,
  steps: [
    { name: 'Build', command: 'corepack pnpm build' },
    { name: 'Kiểm thử', command: 'corepack pnpm test' },
  ],
  env: { CI: 'true' },
  services: [],
  stepMinutes: DEV_TEST_LIMITS.defaultStepMinutes,
  demo: null,
};

export type DevTestPhase = 'services' | 'setup' | 'step' | 'demo';

/** One page of a DEMO build. */
export interface DevDemoPage {
  index: number;
  page: string;
  /** HTTP status of the page, null when it did not answer. */
  status: number | null;
  ok: boolean;
  error: string | null;
  /** A screenshot was received (GET /dev/test-runs/:id/previews/:index). */
  hasImage: boolean;
}
export interface DevTestStepResult {
  name: string;
  phase: DevTestPhase;
  /** null: did not end by itself (timed out, cancelled) or was skipped. */
  exitCode: number | null;
  timedOut: boolean;
  skipped: boolean;
  durationMs: number;
  /** The end of what the step printed (stdout and stderr together). */
  output: string;
  truncated: boolean;
}

export type DevTestErrorKind = 'compile' | 'lint' | 'test' | 'runtime' | 'other';
export interface DevTestError {
  step: string;
  kind: DevTestErrorKind;
  file: string | null;
  line: number | null;
  column: number | null;
  code: string | null;
  message: string;
}

export type DevTestStatus = 'queued' | 'running' | 'passed' | 'failed' | 'error' | 'cancelled';
export const DEV_TEST_STATUS_LABEL: Record<DevTestStatus, string> = {
  queued: 'Chờ máy chạy',
  running: 'Đang chạy',
  passed: 'Đạt',
  failed: 'Lỗi kiểm thử',
  error: 'Không chạy được',
  cancelled: 'Đã dừng',
};

export interface DevTestRun {
  id: string;
  workspaceId: string;
  taskId: string | null;
  headCommit: string;
  treeSha: string;
  profile: DevTestProfile;
  status: DevTestStatus;
  steps: DevTestStepResult[];
  errors: DevTestError[];
  errorCount: number;
  /** Why it could not run, or what the worker is doing now. */
  note: string | null;
  workerJobId: string | null;
  device: string | null;
  durationMs: number | null;
  /** Build DEMO: one entry per page of the profile; null when the run had no DEMO. */
  demo: DevDemoPage[] | null;
  createdBy: string;
  createdAt: string;
  finishedAt: string | null;
}

/** One workspace in the Error Center: its last finished test run that did not pass. */
export interface DevErrorEntry {
  run: DevTestRun;
  workspaceTitle: string;
  branch: string;
  repoId: string;
  repoName: string;
}

/** Instructions for a coding AI to fix the errors of a run. */
export function fixInstruction(errors: DevTestError[]): string {
  const lines = errors
    .slice(0, 30)
    .map((e) => `- [${e.step}] ${e.file ? `${e.file}${e.line ? `:${e.line}` : ''} ` : ''}${e.code ? `${e.code} ` : ''}${e.message}`);
  return [`Sửa các lỗi kiểm thử sau, rồi chạy lại kiểm thử cho tới khi đạt:`, ...lines].join('\n').slice(0, 8000);
}

// ---------------------------------------------------------------------------------------------
// Sprint 38: self-upgrade with approval, Approval Center and Release Manager (spec Part 28, 30).

export type DevUpgradeLevel = 1 | 2 | 3;
export const DEV_UPGRADE_LEVEL_LABEL: Record<DevUpgradeLevel, string> = {
  1: 'Cấp 1: cấu hình, prompt, workflow, agent, tài liệu',
  2: 'Cấp 2: plugin, skill, connector, ứng dụng mở rộng',
  3: 'Cấp 3: lõi hệ thống, database, backend, bảo mật',
};

export type DevUpgradeStatus = 'review' | 'approved' | 'rejected' | 'released' | 'rolled_back' | 'withdrawn';
export const DEV_UPGRADE_STATUS_LABEL: Record<DevUpgradeStatus, string> = {
  review: 'Chờ duyệt',
  approved: 'Đã duyệt',
  rejected: 'Từ chối',
  released: 'Đã phát hành',
  rolled_back: 'Đã hoàn tác',
  withdrawn: 'Đã rút',
};

export type DevCheckStatus = 'ok' | 'warn' | 'fail' | 'info';

export interface DevUpgradeCheck {
  key: string;
  status: DevCheckStatus;
  label: string;
  detail: string;
}

export interface DevUpgradeFile {
  path: string;
  state: string;
  added: number;
  removed: number;
  level: DevUpgradeLevel;
  reason: string;
}

export const DEV_VERSION_RE = /^v\d{1,4}\.\d{1,4}\.\d{1,6}$/;

export const devUpgradeCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().max(8000).default(''),
    /** A person may raise the level MARIS computed, never lower it. */
    level: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  })
  .strict();
export type DevUpgradeCreateInput = z.input<typeof devUpgradeCreateSchema>;

export const devUpgradeDecisionSchema = z
  .object({
    decision: z.enum(['approve', 'reject']),
    note: z.string().trim().max(2000).default(''),
  })
  .strict();
export type DevUpgradeDecisionInput = z.input<typeof devUpgradeDecisionSchema>;

export const devReleaseCreateSchema = z
  .object({
    /** vX.Y.Z; left out, MARIS picks the next one (level 3: minor, else patch). */
    version: z.string().trim().regex(DEV_VERSION_RE, 'Phiên bản dạng v1.2.3').optional(),
  })
  .strict();
export type DevReleaseCreateInput = z.input<typeof devReleaseCreateSchema>;

export const devRollbackSchema = z.object({ note: z.string().trim().max(2000).default('') }).strict();
export type DevRollbackInput = z.input<typeof devRollbackSchema>;

export interface DevUpgrade {
  id: string;
  repoId: string;
  repoName: string;
  workspaceId: string;
  workspaceTitle: string;
  branch: string;
  title: string;
  description: string;
  level: DevUpgradeLevel;
  computedLevel: DevUpgradeLevel;
  status: DevUpgradeStatus;
  baseBranch: string;
  baseCommit: string;
  headCommit: string;
  treeSha: string;
  files: DevUpgradeFile[];
  checks: DevUpgradeCheck[];
  testRunId: string | null;
  costUsd: number;
  createdBy: string;
  createdByName: string;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  /** Why it cannot be released now (empty: it can). */
  blockers: string[];
  /** The version a release would get when none is given. */
  nextVersion: string;
  createdAt: string;
}

export interface DevRelease {
  id: string;
  repoId: string;
  repoName: string;
  upgradeId: string;
  upgradeTitle: string;
  level: DevUpgradeLevel;
  version: string;
  branch: string;
  commit: string;
  previousCommit: string;
  notes: string;
  manifest: Record<string, unknown>;
  signature: string;
  keyFingerprint: string;
  /** The signature checks out against the tenant's public key. */
  verified: boolean;
  pushed: boolean;
  status: 'released' | 'rolled_back';
  rollbackCommit: string | null;
  rolledBackByName: string | null;
  rolledBackAt: string | null;
  createdByName: string;
  createdAt: string;
}

export interface DevSigningKey {
  algorithm: 'ed25519';
  /** SPKI DER, base64. */
  publicKey: string;
  fingerprint: string;
  createdAt: string;
}
