import { z } from 'zod';

/**
 * License Engine (spec Part 35, Phase 11). A license is a signed document (Ed25519) issued by the
 * MARIS install of the system owner and activated on another install. An install trusts only the
 * public keys it was given at installation (MARIS_LICENSE_PUBLIC_KEYS); with none, licensing is off
 * (the system owner's own install).
 */

/** Modules a license can grant: the first part of a permission key (ai.chat → ai). */
export const LICENSE_MODULES = ['ai', 'infra', 'content', 'meta', 'inbox', 'crm', 'ads', 'google', 'tiktok', 'commerce', 'web', 'finance', 'dev'] as const;
export type LicenseModule = (typeof LICENSE_MODULES)[number];
export const LICENSE_MODULE_LABEL: Record<LicenseModule, string> = {
  ai: 'AI, Agent, Skill, Workflow, Plugin',
  infra: 'Hạ tầng, Worker, GPU',
  content: 'Nội dung, Video và hình ảnh AI',
  meta: 'Meta (Facebook, Instagram)',
  inbox: 'Hộp thư khách hàng',
  crm: 'CRM và bán hàng',
  ads: 'Quảng cáo',
  google: 'Google, YouTube',
  tiktok: 'TikTok',
  commerce: 'Shopify, POSCake',
  web: 'Website và SEO',
  finance: 'Tài chính',
  dev: 'AI Development Studio',
};
/** Permission prefixes licensed as part of another module: B2B wholesale is part of commerce. */
export const LICENSE_PREFIX_MODULE: Readonly<Record<string, LicenseModule>> = { b2b: 'commerce' };
/** Permission prefixes every install keeps, licensed or not: managing the install itself, and the DEMO acceptance. */
export const LICENSE_CORE_PREFIXES = ['tenant', 'members', 'roles', 'audit', 'secrets', 'license', 'updates', 'acceptance'] as const;

export const licenseLimitsSchema = z
  .object({
    users: z.number().int().min(1).max(100_000).nullable(),
    devices: z.number().int().min(0).max(100_000).nullable(),
    aiUsdPerMonth: z.number().min(0).max(10_000_000).nullable(),
    storageGb: z.number().min(0).max(1_000_000).nullable(),
  })
  .strict();
export type LicenseLimits = z.infer<typeof licenseLimitsSchema>;
export const LICENSE_LIMIT_LABEL: Record<keyof LicenseLimits, string> = {
  users: 'Người dùng',
  devices: 'Thiết bị (máy, Worker, GPU, Code Runner)',
  aiUsdPerMonth: 'Chi phí AI mỗi tháng (USD)',
  storageGb: 'Dung lượng tệp (GB)',
};

export const LICENSE_PLANS = {
  starter: { label: 'Starter', limits: { users: 3, devices: 2, aiUsdPerMonth: 30, storageGb: 20 }, modules: ['ai', 'content', 'meta', 'inbox', 'crm'] },
  business: {
    label: 'Business',
    limits: { users: 15, devices: 10, aiUsdPerMonth: 300, storageGb: 200 },
    modules: ['ai', 'infra', 'content', 'meta', 'inbox', 'crm', 'ads', 'google', 'tiktok', 'commerce', 'web', 'finance'],
  },
  enterprise: { label: 'Enterprise', limits: { users: null, devices: null, aiUsdPerMonth: null, storageGb: null }, modules: [...LICENSE_MODULES] },
} satisfies Record<string, { label: string; limits: LicenseLimits; modules: LicenseModule[] }>;

/** What is signed. */
export interface LicensePayload {
  format: 'maris-license/1';
  id: string;
  /** The issuing tenant, and where installs report and learn of a revocation (null: offline). */
  issuer: string;
  issuerName: string;
  checkUrl: string | null;
  customer: string;
  plan: string;
  issuedAt: string;
  startsAt: string;
  /** null: no end. */
  expiresAt: string | null;
  /** The install (tenant id) it is bound to; null: the first install that activates it. */
  installationId: string | null;
  limits: LicenseLimits;
  modules: LicenseModule[];
}

export const LICENSE_TEXT_PREFIX = 'MARIS-LICENSE-1.';

export const licenseIssueSchema = z
  .object({
    customer: z.string().trim().min(1).max(200),
    plan: z.string().trim().min(1).max(60),
    startsAt: z.string().datetime({ offset: true }).optional(),
    expiresAt: z.string().datetime({ offset: true }).nullable(),
    installationId: z.string().uuid().nullable().default(null),
    limits: licenseLimitsSchema,
    modules: z.array(z.enum(LICENSE_MODULES)).max(LICENSE_MODULES.length),
    /** Lets the install check in with this server (revocation, usage). Off: an offline license. */
    online: z.boolean().default(true),
    note: z.string().trim().max(2000).default(''),
  })
  .strict();
export type LicenseIssueInput = z.input<typeof licenseIssueSchema>;

export const licenseRevokeSchema = z.object({ reason: z.string().trim().min(1).max(2000) }).strict();
export type LicenseRevokeInput = z.infer<typeof licenseRevokeSchema>;

export const licenseActivateSchema = z.object({ license: z.string().trim().min(20).max(20_000) }).strict();
export type LicenseActivateInput = z.infer<typeof licenseActivateSchema>;

/** What an install sends when it checks in. */
export const licenseCheckSchema = z
  .object({
    licenseId: z.string().uuid(),
    issuer: z.string().uuid(),
    installationId: z.string().uuid(),
    usage: z
      .object({
        users: z.number().int().min(0).max(10_000_000),
        devices: z.number().int().min(0).max(10_000_000),
        aiUsdThisMonth: z.number().min(0).max(1e12),
        storageGb: z.number().min(0).max(1e12),
      })
      .strict(),
    version: z.string().max(40).optional(),
  })
  .strict();
export type LicenseCheckInput = z.infer<typeof licenseCheckSchema>;

/** The issuer's signed answer to a check-in. */
export interface LicenseCheckAnswer {
  format: 'maris-license-check/1';
  licenseId: string;
  installationId: string;
  status: 'valid' | 'revoked';
  reason: string | null;
  checkedAt: string;
}

export type LicenseState = 'unmanaged' | 'missing' | 'not_started' | 'active' | 'expiring' | 'grace' | 'expired' | 'revoked' | 'wrong_installation';
export const LICENSE_STATE_LABEL: Record<LicenseState, string> = {
  unmanaged: 'Bản cài của chủ hệ thống (không cần bản quyền)',
  missing: 'Chưa kích hoạt bản quyền',
  not_started: 'Bản quyền chưa tới ngày bắt đầu',
  active: 'Đang hiệu lực',
  expiring: 'Sắp hết hạn',
  grace: 'Đã hết hạn, đang trong 7 ngày gia hạn',
  expired: 'Đã hết hạn',
  revoked: 'Đã bị thu hồi',
  wrong_installation: 'Bản quyền cấp cho bản cài khác',
};

export interface LicenseUsage {
  users: number;
  devices: number;
  aiUsdThisMonth: number;
  storageGb: number;
}

export interface LicenseStatus {
  state: LicenseState;
  /** Whether the licensed modules and limits apply (false: only core functions work). */
  usable: boolean;
  installationId: string;
  license: (LicensePayload & { keyFingerprint: string; activatedAt: string; activatedByName: string }) | null;
  /** What applies now: the license's, or none (null = no limit). */
  limits: LicenseLimits;
  modules: LicenseModule[];
  usage: LicenseUsage;
  daysLeft: number | null;
  lastCheck: { at: string; ok: boolean; message: string | null } | null;
  trustedKeys: string[];
}

export interface LicenseIssuer {
  algorithm: 'ed25519';
  publicKey: string;
  fingerprint: string;
  createdAt: string;
}

export interface IssuedLicense {
  id: string;
  customer: string;
  plan: string;
  payload: LicensePayload;
  text: string;
  status: 'issued' | 'revoked';
  revokedAt: string | null;
  revokeReason: string | null;
  note: string;
  lastCheckAt: string | null;
  lastUsage: LicenseUsage | null;
  installations: { id: string; firstSeen: string; lastSeen: string }[];
  createdByName: string;
  createdAt: string;
}
