import { canSetTier, decide, inviteStatus, missingVerifications, newPortalKey } from './rules';

const at = (s: string) => new Date(`2026-12-${s}T00:00:00Z`);

describe('B2B rules', () => {
  it('makes URL-safe registration keys that differ', () => {
    const a = newPortalKey();
    expect(a).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(newPortalKey()).not.toBe(a);
  });

  it('needs a passed business license and tax id, the newest check of each counting', () => {
    expect(missingVerifications([])).toEqual(['business_license', 'tax_id']);
    expect(
      missingVerifications([
        { kind: 'business_license', result: 'passed', checkedAt: at('01') },
        { kind: 'tax_id', result: 'failed', checkedAt: at('01') },
        { kind: 'tax_id', result: 'passed', checkedAt: at('02') },
        { kind: 'bank', result: 'failed', checkedAt: at('02') },
      ]),
    ).toEqual([]);
    // A newer failed check undoes an older pass.
    expect(
      missingVerifications([
        { kind: 'business_license', result: 'passed', checkedAt: at('01') },
        { kind: 'business_license', result: 'failed', checkedAt: at('03') },
        { kind: 'tax_id', result: 'passed', checkedAt: at('01') },
      ]),
    ).toEqual(['business_license']);
  });

  it('moves a company only along the reviewed path', () => {
    expect(decide('verifying', 'approve')).toBe('approved');
    expect(decide('submitted', 'approve')).toBeNull();
    expect(decide('submitted', 'reject')).toBe('rejected');
    expect(decide('approved', 'reject')).toBeNull();
    expect(decide('approved', 'suspend')).toBe('suspended');
    expect(decide('suspended', 'reinstate')).toBe('approved');
    expect(decide('rejected', 'reinstate')).toBeNull();
  });

  it('tells where an invitation stands', () => {
    const now = at('14');
    const open = { acceptedAt: null, revokedAt: null, expiresAt: at('20') };
    expect(inviteStatus(open, now)).toBe('pending');
    expect(inviteStatus({ ...open, expiresAt: at('14') }, now)).toBe('expired');
    expect(inviteStatus({ ...open, revokedAt: at('13') }, now)).toBe('revoked');
    expect(inviteStatus({ ...open, acceptedAt: at('13'), expiresAt: at('01') }, now)).toBe(
      'accepted',
    );
  });

  it('sets a tier only on approved or suspended partners', () => {
    expect(canSetTier('approved')).toBe(true);
    expect(canSetTier('suspended')).toBe(true);
    expect(canSetTier('submitted')).toBe(false);
    expect(canSetTier('verifying')).toBe(false);
    expect(canSetTier('rejected')).toBe(false);
  });
});
