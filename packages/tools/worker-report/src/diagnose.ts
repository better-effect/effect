import type { SessionTelemetry, Verdict, WorkerRow } from '@better-effect/tools-otel-report';
import type { Claim, DiagnosisLimits, Facts, HarnessProcess, SlotRuns, Worktree } from './model.ts';

export const DEFAULT_DIAGNOSIS_LIMITS: DiagnosisLimits = Object.freeze({
  silence: 900_000,
  failedAtStart: 60_000,
});
export const WORKTREE_NAME = Object.freeze(/^(?<stage>[a-z][a-z-]*?)-(?<issue>\d+)(?:-\d+)?$/u);
export const ISSUE_BRANCH = Object.freeze(/^issue-(?<issue>\d+)$/u);
export const SHARED_PROCESS_HARNESSES: readonly string[] = Object.freeze(['codex', 'opencode']);
export const NEXT_STEPS: Readonly<Record<string, string>> = Object.freeze({
  'hung-tool': 'restart the slot; the next run takes the claim over',
  'hung-model': 'restart the slot; the next run takes the claim over',
  died: 'restart the slot; the next run takes the claim over',
  'provider-errors': 'no restart; name the vendor and the status in the watch note',
  unpushed: 'push the commits to the issue branch',
  uncommitted: 'name the worktree and the files on the issue; the next worker continues there',
  'git-broken': 'repair the worktree before the next run',
  'claim-without-worker': 'the lease ran out; a worker takes the claim over',
  'queued-behind-failed-run': 'stop the queued run and start the slot again',
  'failed-at-start': 'read the first lines of the failed run; the provider refused it',
});

export interface WorktreeName {
  readonly stage: string;
  readonly issue: number;
}

export function nameOfWorktree(path: string): WorktreeName | undefined {
  const groups = WORKTREE_NAME.exec(path.split('/').at(-1) ?? '')?.groups;
  if (groups === undefined) return undefined;
  return { stage: groups['stage'] ?? '', issue: Number(groups['issue']) };
}

export function issueOfWorktree(worktree: Worktree): number | undefined {
  const fromBranch = ISSUE_BRANCH.exec(worktree.branch ?? '')?.groups?.['issue'];
  if (fromBranch !== undefined) return Number(fromBranch);
  return nameOfWorktree(worktree.path)?.issue;
}

function worktreeOfClaim(claim: Claim, worktrees: readonly Worktree[]): Worktree | undefined {
  return worktrees
    .filter((worktree) => {
      const name = nameOfWorktree(worktree.path);
      return name?.issue === claim.issue && name.stage === claim.stage;
    })
    .toSorted((first, second) => second.path.localeCompare(first.path))[0];
}

export function isAlive(
  session: SessionTelemetry,
  directory: string | undefined,
  processes: readonly HarnessProcess[] | undefined,
): boolean | undefined {
  if (processes === undefined) return undefined;
  const own = processes.filter((process) => process.harness === session.key.harness);
  if (SHARED_PROCESS_HARNESSES.includes(session.key.harness)) return own.length > 0;
  if (directory === undefined) return undefined;
  return own.some((process) => process.directory === directory);
}

function worktreeVerdicts(worktree: Worktree | undefined): readonly Verdict[] {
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

export function runVerdicts(
  runs: SlotRuns | undefined,
  limits: DiagnosisLimits,
): readonly Verdict[] {
  const [newest, previous] = runs?.runs ?? [];
  if (newest === undefined) return [];
  if (newest.status === 'queued' && previous?.status === 'failed') {
    return [{ kind: 'queued-behind-failed-run' }];
  }
  const lasted = newest.completedAt - newest.requestedAt;
  if (newest.status === 'failed' && lasted >= 0 && lasted < limits.failedAtStart) {
    return [{ kind: 'failed-at-start' }];
  }
  return [];
}

function nextOf(verdicts: readonly Verdict[]): string {
  const first = verdicts.find((verdict) => NEXT_STEPS[verdict.kind] !== undefined);
  return first === undefined ? '' : (NEXT_STEPS[first.kind] ?? '');
}

function rowOf(
  parts: Omit<WorkerRow, 'verdicts' | 'next' | 'branch' | 'pullRequest'>,
  verdicts: readonly Verdict[],
  facts: Facts,
): WorkerRow {
  const found = verdicts.length === 0 ? [{ kind: 'ok' } as const] : verdicts;
  return {
    ...parts,
    branch: parts.issue === undefined ? undefined : `issue-${String(parts.issue)}`,
    pullRequest: parts.issue === undefined ? undefined : facts.pulls.get(parts.issue),
    verdicts: found,
    next: nextOf(found),
  };
}

export function newestClaimOf(
  worker: string | undefined,
  claims: readonly Claim[],
): Claim | undefined {
  return claims
    .filter((claim) => claim.worker === worker)
    .toSorted((first, second) => second.leaseUntil - first.leaseUntil)[0];
}

function isDead(
  session: SessionTelemetry,
  alive: boolean | undefined,
  claim: Claim | undefined,
  now: number,
): boolean {
  if (alive !== false) return false;
  return session.state.kind !== 'idle' || (claim !== undefined && claim.leaseUntil > now);
}

function isHung(session: SessionTelemetry): boolean {
  return session.verdict.kind === 'hung-tool' || session.verdict.kind === 'hung-model';
}

function ownVerdicts(session: SessionTelemetry, died: boolean): readonly Verdict[] {
  const telemetry =
    session.verdict.kind === 'ok' || (died && isHung(session)) ? [] : [session.verdict];
  return died ? [{ kind: 'died' }, ...telemetry] : telemetry;
}

function attendedVerdicts(worktree: Worktree | undefined, unattended: boolean): readonly Verdict[] {
  const all = worktreeVerdicts(worktree);
  return unattended ? all : all.filter((verdict) => verdict.kind === 'git-broken');
}

function sessionRow(session: SessionTelemetry, facts: Facts, limits: DiagnosisLimits): WorkerRow {
  const claim = newestClaimOf(session.slot, facts.claims ?? []);
  const worktree = claim === undefined ? undefined : worktreeOfClaim(claim, facts.worktrees ?? []);
  const alive = isAlive(session, facts.directories.get(session.key.sessionID), facts.processes);
  const died = isDead(session, alive, claim, facts.now);
  const silent = facts.now - session.lastEventAt > limits.silence;
  const verdicts: readonly Verdict[] = [
    ...ownVerdicts(session, died),
    ...attendedVerdicts(worktree, alive === false || isHung(session) || silent),
    ...runVerdicts(
      facts.runs?.find((runs) => runs.slot === session.slot),
      limits,
    ),
  ];
  return rowOf(
    { worker: session.slot, issue: claim?.issue, worktree: worktree?.path, session },
    verdicts,
    facts,
  );
}

function newestOfEachSlot(sessions: readonly SessionTelemetry[]): readonly SessionTelemetry[] {
  const seen = new Set<string>();
  return sessions.filter((session) => {
    if (session.slot === undefined) return session.verdict.kind !== 'ok';
    if (seen.has(session.slot)) return false;
    seen.add(session.slot);
    return true;
  });
}

function claimRows(facts: Facts, attached: ReadonlySet<number>): readonly WorkerRow[] {
  const local = new Set((facts.runs ?? []).map((runs) => runs.slot));
  return (facts.claims ?? [])
    .filter((claim) => local.has(claim.worker) && claim.leaseUntil < facts.now)
    .filter((claim) => !attached.has(claim.issue))
    .map((claim) => {
      const worktree = worktreeOfClaim(claim, facts.worktrees ?? []);
      return rowOf(
        { worker: claim.worker, issue: claim.issue, worktree: worktree?.path, session: undefined },
        [{ kind: 'claim-without-worker' }, ...worktreeVerdicts(worktree)],
        facts,
      );
    });
}

export function isOpenWork(issue: number | undefined, facts: Facts): boolean {
  if (issue === undefined) return false;
  return facts.pulls.has(issue) || facts.remoteBranches?.has(`issue-${String(issue)}`) === true;
}

function unclaimed(facts: Facts, used: ReadonlySet<string>): readonly Worktree[] {
  return (facts.worktrees ?? [])
    .filter((worktree) => !used.has(worktree.path) && worktreeVerdicts(worktree).length > 0)
    .filter((worktree) => {
      const name = nameOfWorktree(worktree.path);
      return (
        name !== undefined &&
        !(facts.claims ?? []).some(
          (claim) => claim.issue === name.issue && claim.stage === name.stage,
        )
      );
    });
}

function orphanRows(facts: Facts, used: ReadonlySet<string>): readonly WorkerRow[] {
  return unclaimed(facts, used)
    .filter((worktree) => isOpenWork(issueOfWorktree(worktree), facts))
    .map((worktree) =>
      rowOf(
        {
          worker: undefined,
          issue: issueOfWorktree(worktree),
          worktree: worktree.path,
          session: undefined,
        },
        worktreeVerdicts(worktree),
        facts,
      ),
    );
}

export function leftoverWorktrees(facts: Facts): readonly Worktree[] {
  return unclaimed(facts, new Set()).filter(
    (worktree) => !isOpenWork(issueOfWorktree(worktree), facts),
  );
}

function runRows(
  facts: Facts,
  workers: ReadonlySet<string>,
  limits: DiagnosisLimits,
): readonly WorkerRow[] {
  return (facts.runs ?? [])
    .filter((runs) => !workers.has(runs.slot) && runVerdicts(runs, limits).length > 0)
    .map((runs) =>
      rowOf(
        { worker: runs.slot, issue: undefined, worktree: undefined, session: undefined },
        runVerdicts(runs, limits),
        facts,
      ),
    );
}

export function diagnose(
  facts: Facts,
  limits: DiagnosisLimits = DEFAULT_DIAGNOSIS_LIMITS,
): readonly WorkerRow[] {
  const sessions = newestOfEachSlot(facts.sessions ?? []).map((session) =>
    sessionRow(session, facts, limits),
  );
  const workers = new Set(
    sessions.flatMap((row) => (row.worker === undefined ? [] : [row.worker])),
  );
  const attached = new Set(sessions.flatMap((row) => (row.issue === undefined ? [] : [row.issue])));
  const claims = claimRows(facts, attached);
  const used = new Set(
    [...sessions, ...claims].flatMap((row) => (row.worktree === undefined ? [] : [row.worktree])),
  );
  return [...sessions, ...claims, ...orphanRows(facts, used), ...runRows(facts, workers, limits)];
}

export function isFault(row: WorkerRow): boolean {
  return row.verdicts.some((verdict) => verdict.kind !== 'ok');
}
