import { randomBytes } from 'node:crypto';
import {
  B2B_REQUIRED_VERIFICATIONS,
  type B2bCompanyStatus,
  type B2bDecision,
  type B2bInviteStatus,
  type B2bVerificationKind,
} from '@maris/contracts';

/**
 * Rules of partner registration and approval (B2B Sprint B1), kept pure so they are tested alone.
 */

/** A registration link key: 24 URL-safe characters (144 random bits). */
export function newPortalKey(): string {
  return randomBytes(18).toString('base64url');
}

/** Required papers whose newest check has not passed. */
export function missingVerifications(
  checks: readonly { kind: B2bVerificationKind; result: 'passed' | 'failed'; checkedAt: Date }[],
): B2bVerificationKind[] {
  const newest = new Map<B2bVerificationKind, { result: string; at: number }>();
  for (const c of checks) {
    const seen = newest.get(c.kind);
    if (!seen || c.checkedAt.getTime() >= seen.at)
      newest.set(c.kind, { result: c.result, at: c.checkedAt.getTime() });
  }
  return B2B_REQUIRED_VERIFICATIONS.filter((k) => newest.get(k)?.result !== 'passed');
}

/** Which status a decision moves a company from, and to. */
export const DECISION_MOVES: Record<
  B2bDecision,
  { from: readonly B2bCompanyStatus[]; to: B2bCompanyStatus }
> = {
  approve: { from: ['verifying'], to: 'approved' },
  reject: { from: ['submitted', 'verifying'], to: 'rejected' },
  suspend: { from: ['approved'], to: 'suspended' },
  reinstate: { from: ['suspended'], to: 'approved' },
};

/** The status after the decision, or null when the decision does not apply to the current status. */
export function decide(current: B2bCompanyStatus, action: B2bDecision): B2bCompanyStatus | null {
  const move = DECISION_MOVES[action];
  return move.from.includes(current) ? move.to : null;
}

/** Papers can be checked until the company is rejected. */
export function canVerify(status: B2bCompanyStatus): boolean {
  return status !== 'rejected';
}

/** Where an invitation stands (B2B Sprint B2). */
export function inviteStatus(
  i: { acceptedAt: Date | null; revokedAt: Date | null; expiresAt: Date },
  now: Date,
): B2bInviteStatus {
  if (i.acceptedAt) return 'accepted';
  if (i.revokedAt) return 'revoked';
  return i.expiresAt.getTime() <= now.getTime() ? 'expired' : 'pending';
}

/** The tier of a company can only change while it is approved or suspended (b2b.approve). */
export function canSetTier(status: B2bCompanyStatus): boolean {
  return status === 'approved' || status === 'suspended';
}
