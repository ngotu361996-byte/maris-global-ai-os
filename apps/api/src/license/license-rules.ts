import { createHash, createPublicKey, verify } from 'node:crypto';
import {
  LICENSE_CORE_PREFIXES,
  LICENSE_PREFIX_MODULE,
  LICENSE_MODULES,
  LICENSE_TEXT_PREFIX,
  type LicenseLimits,
  type LicenseModule,
  type LicensePayload,
  type LicenseState,
} from '@maris/contracts';

/**
 * Rules of the License Engine (spec Part 35), kept apart so they can be tested on their own: the
 * license text format, signature check, the state on a date, and what a state allows.
 */

export const EXPIRING_DAYS = 14;
export const GRACE_DAYS = 7;
const DAY = 86_400_000;
const NO_LIMITS: LicenseLimits = { users: null, devices: null, aiUsdPerMonth: null, storageGb: null };
/** Without a usable license: the owner alone, no devices, no AI, no new files. */
export const LOCKED_LIMITS: LicenseLimits = { users: 1, devices: 0, aiUsdPerMonth: 0, storageGb: 0 };

/** JSON with sorted keys: the exact bytes a signature covers. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.keys(value as Record<string, unknown>)
      .sort()
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  return JSON.stringify(value);
}

/** SHA-256 of the public key (SPKI DER), the first 16 bytes in hex, grouped by 4. */
export function fingerprint(publicKeyB64: string): string {
  return createHash('sha256').update(Buffer.from(publicKeyB64, 'base64')).digest('hex').slice(0, 32).match(/.{4}/g)!.join(':');
}

export function verifySigned(publicKeyB64: string, payload: unknown, signature: string): boolean {
  try {
    const key = createPublicKey({ key: Buffer.from(publicKeyB64, 'base64'), format: 'der', type: 'spki' });
    return verify(null, Buffer.from(canonical(payload)), key, Buffer.from(signature, 'base64'));
  } catch {
    return false;
  }
}

export interface LicenseDoc {
  payload: LicensePayload;
  signature: string;
  keyFingerprint: string;
}

export function encodeLicense(doc: LicenseDoc): string {
  return LICENSE_TEXT_PREFIX + Buffer.from(JSON.stringify(doc)).toString('base64url');
}

/** Reads a license text; null when it is not one (the signature is checked separately). */
export function decodeLicense(text: string): LicenseDoc | null {
  const t = text.replace(/\s+/g, '');
  if (!t.startsWith(LICENSE_TEXT_PREFIX)) return null;
  try {
    const doc = JSON.parse(Buffer.from(t.slice(LICENSE_TEXT_PREFIX.length), 'base64url').toString('utf8')) as LicenseDoc;
    const p = doc?.payload;
    if (!p || p.format !== 'maris-license/1' || typeof doc.signature !== 'string' || typeof p.id !== 'string') return null;
    return doc;
  } catch {
    return null;
  }
}

/** The trusted key that signed it, or null. */
export function trustedSigner(doc: LicenseDoc, trusted: string[]): string | null {
  return trusted.find((k) => verifySigned(k, doc.payload, doc.signature)) ?? null;
}

/** Keys in MARIS_LICENSE_PUBLIC_KEYS: base64 SPKI, separated by commas or spaces. */
export function parseTrustedKeys(env: string | undefined): string[] {
  return (env ?? '')
    .split(/[\s,]+/)
    .map((k) => k.trim())
    .filter((k) => {
      try {
        return createPublicKey({ key: Buffer.from(k, 'base64'), format: 'der', type: 'spki' }).asymmetricKeyType === 'ed25519';
      } catch {
        return false;
      }
    });
}

/** The state of an activated license on a date. */
export function licenseState(
  p: Pick<LicensePayload, 'startsAt' | 'expiresAt' | 'installationId'> | null,
  o: { managed: boolean; revoked: boolean; installationId: string; now?: Date },
): { state: LicenseState; daysLeft: number | null } {
  if (!o.managed) return { state: 'unmanaged', daysLeft: null };
  if (!p) return { state: 'missing', daysLeft: null };
  if (o.revoked) return { state: 'revoked', daysLeft: null };
  if (p.installationId && p.installationId !== o.installationId) return { state: 'wrong_installation', daysLeft: null };
  const now = (o.now ?? new Date()).getTime();
  if (Date.parse(p.startsAt) > now) return { state: 'not_started', daysLeft: null };
  if (!p.expiresAt) return { state: 'active', daysLeft: null };
  const left = (Date.parse(p.expiresAt) - now) / DAY;
  if (left > EXPIRING_DAYS) return { state: 'active', daysLeft: Math.floor(left) };
  if (left > 0) return { state: 'expiring', daysLeft: Math.floor(left) };
  if (left > -GRACE_DAYS) return { state: 'grace', daysLeft: Math.floor(left) };
  return { state: 'expired', daysLeft: Math.floor(left) };
}

export const usableState = (s: LicenseState) => s === 'unmanaged' || s === 'active' || s === 'expiring' || s === 'grace';

/** What a state allows: the license's limits and modules, everything (unmanaged), or nothing. */
export function effective(state: LicenseState, p: Pick<LicensePayload, 'limits' | 'modules'> | null): { limits: LicenseLimits; modules: LicenseModule[] } {
  if (state === 'unmanaged') return { limits: NO_LIMITS, modules: [...LICENSE_MODULES] };
  if (!usableState(state) || !p) return { limits: LOCKED_LIMITS, modules: [] };
  return { limits: { ...NO_LIMITS, ...p.limits }, modules: p.modules.filter((m) => (LICENSE_MODULES as readonly string[]).includes(m)) };
}

/** Whether a permission is open under the granted modules (the install's own management always is). */
export function permissionAllowed(permission: string, modules: readonly string[]): boolean {
  const prefix = permission.split('.')[0]!;
  return (
    (LICENSE_CORE_PREFIXES as readonly string[]).includes(prefix) ||
    modules.includes(prefix) ||
    modules.includes(LICENSE_PREFIX_MODULE[prefix] ?? '')
  );
}
