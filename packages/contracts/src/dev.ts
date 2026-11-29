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
export type DevStepAction = 'tree' | 'read' | 'search' | 'write' | 'edit' | 'delete' | 'finish' | 'review' | 'invalid' | 'error';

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
