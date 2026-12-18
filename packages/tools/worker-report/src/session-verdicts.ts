import type { SessionTelemetry, Verdict } from '@better-effect/tools-otel-report';
import type { Claim, Worktree } from './model.ts';

export function worktreeVerdicts(worktree: Worktree | undefined): readonly Verdict[] {
  if (worktree === undefined) return [];
  return [
    ...(worktree.unpushed > 0 ? [{ kind: 'unpushed', commits: worktree.unpushed } as const] : []),
    ...(worktree.changed.length > 0
      ? [{ kind: 'uncommitted', files: worktree.changed.length } as const]
      : []),
    ...(worktree.broken === undefined
      ? []
      : [{ kind: 'git-broken', reason: worktree.broken } as const]),
  ];
}

export function isDead(
  session: SessionTelemetry,
  alive: boolean | undefined,
  claim: Claim | undefined,
  now: number,
): boolean {
  if (alive !== false) return false;
  return session.state.kind !== 'idle' || (claim !== undefined && claim.leaseUntil > now);
}

export function isHung(session: SessionTelemetry): boolean {
  return session.verdict.kind === 'hung-tool' || session.verdict.kind === 'hung-model';
}

export function ownVerdicts(session: SessionTelemetry, died: boolean): readonly Verdict[] {
  const telemetry =
    session.verdict.kind === 'ok' || (died && isHung(session)) ? [] : [session.verdict];
  return died ? [{ kind: 'died' }, ...telemetry] : telemetry;
}

export function attendedVerdicts(
  worktree: Worktree | undefined,
  unattended: boolean,
): readonly Verdict[] {
  const all = worktreeVerdicts(worktree);
  return unattended ? all : all.filter((verdict) => verdict.kind === 'git-broken');
}
