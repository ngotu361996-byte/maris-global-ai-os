import { generateKeyPairSync, sign } from 'node:crypto';
import { LICENSE_TEXT_PREFIX, type LicensePayload } from '@maris/contracts';
import {
  LOCKED_LIMITS,
  canonical,
  decodeLicense,
  effective,
  encodeLicense,
  fingerprint,
  licenseState,
  parseTrustedKeys,
  permissionAllowed,
  trustedSigner,
  usableState,
  verifySigned,
} from './license-rules';

const DAY = 86_400_000;
const INSTALL = '11111111-1111-4111-8111-111111111111';

function keyPair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { pub: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'), privateKey };
}

function payload(over: Partial<LicensePayload> = {}): LicensePayload {
  return {
    format: 'maris-license/1',
    id: '22222222-2222-4222-8222-222222222222',
    issuer: '33333333-3333-4333-8333-333333333333',
    issuerName: 'Chủ hệ thống',
    checkUrl: null,
    customer: 'Khách A',
    plan: 'starter',
    issuedAt: '2026-11-01T00:00:00.000Z',
    startsAt: '2026-11-01T00:00:00.000Z',
    expiresAt: '2027-11-01T00:00:00.000Z',
    installationId: null,
    limits: { users: 3, devices: 2, aiUsdPerMonth: 30, storageGb: 20 },
    modules: ['ai', 'crm'],
    ...over,
  };
}

describe('license rules', () => {
  it('signs canonical JSON, whatever the key order', () => {
    expect(canonical({ b: 1, a: [2, { d: null, c: 'x' }], u: undefined })).toBe('{"a":[2,{"c":"x","d":null}],"b":1}');
    const k = keyPair();
    const p = payload();
    const sig = sign(null, Buffer.from(canonical(p)), k.privateKey).toString('base64');
    const reordered = Object.fromEntries(Object.entries(p).reverse());
    expect(verifySigned(k.pub, reordered, sig)).toBe(true);
    expect(verifySigned(k.pub, { ...p, plan: 'enterprise' }, sig)).toBe(false);
    expect(verifySigned('not-a-key', p, sig)).toBe(false);
    expect(fingerprint(k.pub)).toMatch(/^([0-9a-f]{4}:){7}[0-9a-f]{4}$/);
  });

  it('reads back a license text, and rejects what is not one', () => {
    const k = keyPair();
    const other = keyPair();
    const p = payload();
    const doc = { payload: p, signature: sign(null, Buffer.from(canonical(p)), k.privateKey).toString('base64'), keyFingerprint: fingerprint(k.pub) };
    const text = encodeLicense(doc);
    expect(text.startsWith(LICENSE_TEXT_PREFIX)).toBe(true);
    // Line breaks from copying do not matter.
    const back = decodeLicense(`${text.slice(0, 30)}\n  ${text.slice(30)}`);
    expect(back?.payload).toEqual(p);
    expect(trustedSigner(back!, [other.pub, k.pub])).toBe(k.pub);
    expect(trustedSigner(back!, [other.pub])).toBeNull();
    expect(decodeLicense('hello')).toBeNull();
    expect(decodeLicense(`${LICENSE_TEXT_PREFIX}!!!`)).toBeNull();
    expect(decodeLicense(LICENSE_TEXT_PREFIX + Buffer.from(JSON.stringify({ payload: { ...p, format: 'x' }, signature: 's' })).toString('base64url'))).toBeNull();
  });

  it('trusts only Ed25519 public keys from the environment', () => {
    const a = keyPair();
    const b = keyPair();
    const rsa = generateKeyPairSync('rsa', { modulusLength: 1024 }).publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
    expect(parseTrustedKeys(`${a.pub}, ${b.pub}\n junk ${rsa}`)).toEqual([a.pub, b.pub]);
    expect(parseTrustedKeys(undefined)).toEqual([]);
  });

  it('gives the state on a date', () => {
    const p = payload({ startsAt: '2026-11-01T00:00:00.000Z', expiresAt: '2026-12-31T00:00:00.000Z' });
    const end = Date.parse(p.expiresAt!);
    const at = (ms: number, o: Partial<{ managed: boolean; revoked: boolean; installationId: string }> = {}) =>
      licenseState(p, { managed: true, revoked: false, installationId: INSTALL, now: new Date(ms), ...o });
    expect(licenseState(p, { managed: false, revoked: true, installationId: INSTALL }).state).toBe('unmanaged');
    expect(licenseState(null, { managed: true, revoked: false, installationId: INSTALL }).state).toBe('missing');
    expect(at(end - 30 * DAY, { revoked: true }).state).toBe('revoked');
    expect(licenseState({ ...p, installationId: '44444444-4444-4444-8444-444444444444' }, { managed: true, revoked: false, installationId: INSTALL }).state).toBe('wrong_installation');
    expect(at(Date.parse(p.startsAt) - 1000).state).toBe('not_started');
    expect(at(end - 30 * DAY)).toEqual({ state: 'active', daysLeft: 30 });
    expect(at(end - 14 * DAY).state).toBe('expiring');
    expect(at(end - 1000).state).toBe('expiring');
    expect(at(end + 1000).state).toBe('grace');
    expect(at(end + 7 * DAY - 1000).state).toBe('grace');
    expect(at(end + 7 * DAY).state).toBe('expired');
    expect(licenseState({ ...p, expiresAt: null }, { managed: true, revoked: false, installationId: INSTALL })).toEqual({ state: 'active', daysLeft: null });
    expect(['unmanaged', 'active', 'expiring', 'grace'].every((s) => usableState(s as never))).toBe(true);
    expect(['missing', 'not_started', 'expired', 'revoked', 'wrong_installation'].some((s) => usableState(s as never))).toBe(false);
  });

  it('applies the license limits and modules only while it is usable', () => {
    const p = payload({ limits: { users: 3, devices: null, aiUsdPerMonth: 30, storageGb: 20 }, modules: ['ai', 'crm', 'bogus' as never] });
    expect(effective('unmanaged', null).limits.users).toBeNull();
    expect(effective('unmanaged', null).modules).toContain('dev');
    expect(effective('grace', p)).toEqual({ limits: { users: 3, devices: null, aiUsdPerMonth: 30, storageGb: 20 }, modules: ['ai', 'crm'] });
    expect(effective('expired', p)).toEqual({ limits: LOCKED_LIMITS, modules: [] });
    expect(effective('active', null)).toEqual({ limits: LOCKED_LIMITS, modules: [] });
  });

  it('keeps the install management open whatever the modules', () => {
    expect(permissionAllowed('members.manage', [])).toBe(true);
    expect(permissionAllowed('license.manage', [])).toBe(true);
    expect(permissionAllowed('crm.read', [])).toBe(false);
    expect(permissionAllowed('crm.read', ['crm'])).toBe(true);
    expect(permissionAllowed('dev.code', ['ai'])).toBe(false);
  });
});
