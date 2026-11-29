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
