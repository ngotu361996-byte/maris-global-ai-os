import { decide, missingVerifications, newPortalKey } from './rules';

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
});
