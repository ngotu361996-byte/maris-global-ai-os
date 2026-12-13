import { z } from 'zod';
import { emailSchema, passwordSchema } from './auth';

/**
 * B2B Engine V1.0 (GĐ07.4.9), Sprint B1: partner registration (M04), verification (M05) and
 * approval (M06) for MARIS LURE dealers, distributors, exclusive partners, affiliates and OEM
 * clients. Staff work under /b2b with b2b.* permissions; people of a partner company use the
 * portal under /partner and are never members of the tenant. Design: docs/b2b/.
 */

export const B2B_ENTITY_TYPES = [
  'dealer',
  'distributor',
  'exclusive',
  'affiliate',
  'oem_client',
] as const;
export type B2bEntityType = (typeof B2B_ENTITY_TYPES)[number];
export const B2B_ENTITY_LABEL: Record<B2bEntityType, string> = {
  dealer: 'Đại lý',
  distributor: 'Nhà phân phối',
  exclusive: 'Đối tác độc quyền',
  affiliate: 'Affiliate',
  oem_client: 'Khách hàng OEM',
};

export const B2B_STATUSES = [
  'submitted',
  'verifying',
  'approved',
  'rejected',
  'suspended',
] as const;
export type B2bCompanyStatus = (typeof B2B_STATUSES)[number];
export const B2B_STATUS_LABEL: Record<B2bCompanyStatus, string> = {
  submitted: 'Mới đăng ký',
  verifying: 'Đang xác minh',
  approved: 'Đã duyệt',
  rejected: 'Bị từ chối',
  suspended: 'Tạm ngưng',
};

export const B2B_PARTNER_ROLES = ['owner', 'buyer', 'finance', 'marketing', 'viewer'] as const;
export type B2bPartnerRole = (typeof B2B_PARTNER_ROLES)[number];
export const B2B_PARTNER_ROLE_LABEL: Record<B2bPartnerRole, string> = {
  owner: 'Chủ doanh nghiệp',
  buyer: 'Mua hàng',
  finance: 'Kế toán',
  marketing: 'Marketing',
  viewer: 'Chỉ xem',
};

export const B2B_VERIFICATION_KINDS = [
  'business_license',
  'tax_id',
  'address',
  'bank',
  'reference',
] as const;
export type B2bVerificationKind = (typeof B2B_VERIFICATION_KINDS)[number];
export const B2B_VERIFICATION_LABEL: Record<B2bVerificationKind, string> = {
  business_license: 'Giấy phép kinh doanh',
  tax_id: 'Mã số thuế',
  address: 'Địa chỉ',
  bank: 'Tài khoản ngân hàng',
  reference: 'Tham chiếu thương mại',
};
/** Papers that must have passed (newest check of each kind) before a partner can be approved. */
export const B2B_REQUIRED_VERIFICATIONS: readonly B2bVerificationKind[] = [
  'business_license',
  'tax_id',
];

/** Header that chooses the partner company a portal request acts for. */
export const PARTNER_COMPANY_HEADER = 'x-partner-company-id';

const country = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, 'Mã quốc gia 2 chữ cái (VN, US…)');
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));
const phone = z
  .string()
  .trim()
  .max(40)
  .regex(/^[0-9+().\s-]*$/, 'Số điện thoại chỉ gồm chữ số, dấu cách, + - ( ) .')
  .optional()
  .transform((v) => (v ? v : undefined));
const website = z
  .string()
  .trim()
  .max(300)
  .regex(/^(https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i, 'Địa chỉ website không đúng dạng')
  .optional()
  .or(z.literal('').transform(() => undefined));

export const companyFieldsSchema = z.object({
  legalName: z.string().trim().min(1).max(200),
  tradeName: optText(200),
  country,
  taxId: optText(50),
  entityType: z.enum(B2B_ENTITY_TYPES),
  website,
  phone,
  email: emailSchema.optional(),
  address: optText(500),
});

/** Public registration through a tenant's portal link (M04). The person becomes the company Owner. */
export const partnerRegisterSchema = z.object({
  portalKey: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, 'Đường dẫn đăng ký không đúng'),
  company: companyFieldsSchema,
  firstLocation: z.object({
    name: z.string().trim().min(1).max(200),
    country,
    region: optText(200),
    address: optText(500),
  }),
  owner: z.object({
    displayName: z.string().trim().min(1).max(120),
    email: emailSchema,
    password: passwordSchema,
  }),
});
export type PartnerRegister = z.infer<typeof partnerRegisterSchema>;

export interface PartnerRegisterResponse {
  companyId: string;
  status: B2bCompanyStatus;
  tenantName: string;
}

export const portalSettingsSchema = z.object({ registrationOpen: z.boolean() });
export type PortalSettingsUpdate = z.infer<typeof portalSettingsSchema>;
export interface PortalSettingsResponse {
  enabled: boolean;
  portalKey: string | null;
  registrationOpen: boolean;
  updatedAt: string | null;
}

export const listCompaniesSchema = z.object({
  status: z.enum(B2B_STATUSES).optional(),
  q: z.string().trim().max(100).optional(),
});
export type ListCompanies = z.infer<typeof listCompaniesSchema>;

export const addLocationSchema = z.object({
  name: z.string().trim().min(1).max(200),
  country,
  region: optText(200),
  address: optText(500),
  isDefault: z.boolean().default(false),
});
export type AddLocation = z.infer<typeof addLocationSchema>;

export const addVerificationSchema = z.object({
  kind: z.enum(B2B_VERIFICATION_KINDS),
  result: z.enum(['passed', 'failed']),
  note: z.string().trim().max(1000).default(''),
});
export type AddVerification = z.infer<typeof addVerificationSchema>;

/** Staff move a submitted company to checking (b2b.manage). */
export const reviewCompanySchema = z.object({ version: z.number().int().min(1) });
export type ReviewCompany = z.infer<typeof reviewCompanySchema>;

export const B2B_DECISIONS = ['approve', 'reject', 'suspend', 'reinstate'] as const;
export type B2bDecision = (typeof B2B_DECISIONS)[number];
/** The decision on a company (b2b.approve). The note is what the partner sees. */
export const decideCompanySchema = z.object({
  action: z.enum(B2B_DECISIONS),
  version: z.number().int().min(1),
  note: z.string().trim().max(1000).optional(),
});
export type DecideCompany = z.infer<typeof decideCompanySchema>;

export interface B2bLocationResponse {
  id: string;
  name: string;
  country: string;
  region: string | null;
  address: string | null;
  isDefault: boolean;
}

export interface B2bMemberResponse {
  userId: string;
  displayName: string;
  email: string;
  role: B2bPartnerRole;
  locationIds: string[];
}

export interface B2bVerificationResponse {
  id: string;
  kind: B2bVerificationKind;
  result: 'passed' | 'failed';
  note: string;
  checkedBy: string;
  checkedAt: string;
}

export interface B2bCompanyResponse {
  id: string;
  legalName: string;
  tradeName: string | null;
  country: string;
  taxId: string | null;
  entityType: B2bEntityType;
  status: B2bCompanyStatus;
  statusNote: string | null;
  createdAt: string;
  decidedAt: string | null;
  version: number;
}

export interface B2bCompanyDetail extends B2bCompanyResponse {
  website: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  locations: B2bLocationResponse[];
  members: B2bMemberResponse[];
  verifications: B2bVerificationResponse[];
  /** Required papers whose newest check has not passed: approval is refused while any is left. */
  missingVerifications: B2bVerificationKind[];
}

/** One company the signed-in person belongs to (portal). */
export interface PartnerMembershipResponse {
  companyId: string;
  tenantName: string;
  legalName: string;
  tradeName: string | null;
  status: B2bCompanyStatus;
  role: B2bPartnerRole;
}

/** The company in context, as its own people see it (portal). */
export interface PartnerCompanyResponse {
  id: string;
  legalName: string;
  tradeName: string | null;
  country: string;
  taxId: string | null;
  entityType: B2bEntityType;
  website: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  status: B2bCompanyStatus;
  statusNote: string | null;
  createdAt: string;
  decidedAt: string | null;
  role: B2bPartnerRole;
  locations: B2bLocationResponse[];
  /** Only the Owner sees the people of the company. */
  members: B2bMemberResponse[] | null;
}
