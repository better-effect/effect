import type { SessionTelemetry, Verdict, WorkerRow } from '@better-effect/tools-otel-report';
import type { Claim, DiagnosisLimits, Facts, HarnessProcess, SlotRuns, Worktree } from './model.ts';
import {
  aliveByLink,
  isEndedEarly,
  linkOf,
  loopOf,
  slotByThread,
  slotVerdicts,
} from './run-verdicts.ts';

export const DEFAULT_DIAGNOSIS_LIMITS: DiagnosisLimits = Object.freeze({
  silence: 900_000,
  failedAtStart: 60_000,
  restartLoop: 3,
  endedEarly: 180_000,
  endedEarlyTools: 3,
  looping: 5,
  loopingCalls: 10,
});
export const PULL_REQUEST_STAGES: readonly string[] = Object.freeze([
  'red-review',
  'green',
  'code-review',
  'merge',
]);
export const WORKTREE_NAME = Object.freeze(/^(?<stage>[a-z][a-z-]*?)-(?<issue>\d+)(?:-\d+)?$/u);
export const ISSUE_BRANCH = Object.freeze(/^issue-(?<issue>\d+)$/u);
export const SHARED_PROCESS_HARNESSES: readonly string[] = Object.freeze(['codex', 'opencode']);
export const NEXT_STEPS: Readonly<Record<string, string>> = Object.freeze({
  'hung-tool': 'restart the slot; the next run takes the claim over',
  'hung-model': 'restart the slot; the next run takes the claim over',
  died: 'restart the slot; the next run takes the claim over',
  'provider-errors': 'no restart; name the vendor and the status in the watch note',
  'provider-stopped':
    'no restart; the provider stopped the session, the slot runs again after the limit resets',
  unpushed: 'push the commits to the issue branch',
  uncommitted: 'name the worktree and the files on the issue; the next worker continues there',
  'git-broken': 'repair the worktree before the next run',
  'claim-without-worker': 'the lease ran out; a worker takes the claim over',
  'queued-behind-failed-run': 'stop the queued run and start the slot again',
  'failed-at-start': 'read the first lines of the failed run; the provider refused it',
  'waiting-for-answer': 'answer or cancel the pending request of the thread',
  'usage-limit': 'no restart; the slot runs again after the limit resets',
  'restart-loop': 'do not restart again; name the slot as stuck in the watch note',
  'ended-early': 'start the slot again; its run ended with no work',
  looping: 'stop the run and start the slot again',
  'wrong-place': 'move the work out of the main clone into a worktree',
  'stalled-pr': 'open the PR of the branch, or wake its mover',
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
  now = 0,
): readonly Verdict[] {
  return slotVerdicts(runs, limits, now);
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

export function aliveOf(session: SessionTelemetry, facts: Facts): boolean | undefined {
  if (SHARED_PROCESS_HARNESSES.includes(session.key.harness)) {
    const linked = aliveByLink(linkOf(session, facts.links));
    if (linked !== undefined || facts.links !== undefined) return linked;
  }
  return isAlive(session, facts.directories.get(session.key.sessionID), facts.processes);
}

function workVerdicts(
  session: SessionTelemetry,
  runs: SlotRuns | undefined,
  claim: Claim | undefined,
  limits: DiagnosisLimits,
): readonly Verdict[] {
  const loop = loopOf(session, limits);
  return [
    ...(isEndedEarly(session, runs, claim !== undefined, limits)
      ? [{ kind: 'ended-early' } as const]
      : []),
    ...(loop === undefined ? [] : [loop]),
  ];
}

function sessionRow(session: SessionTelemetry, facts: Facts, limits: DiagnosisLimits): WorkerRow {
  const claim = newestClaimOf(session.slot, facts.claims ?? []);
  const worktree = claim === undefined ? undefined : worktreeOfClaim(claim, facts.worktrees ?? []);
  const alive = aliveOf(session, facts);
  const died = isDead(session, alive, claim, facts.now);
  const silent = facts.now - session.lastEventAt > limits.silence;
  const runs = facts.runs?.find((slot) => slot.slot === session.slot);
  const verdicts: readonly Verdict[] = [
    ...ownVerdicts(session, died),
    ...workVerdicts(session, runs, claim, limits),
    ...attendedVerdicts(worktree, alive === false || isHung(session) || silent),
    ...runVerdicts(runs, limits, facts.now),
  ];
  return rowOf(
    { worker: session.slot, issue: claim?.issue, worktree: worktree?.path, session },
    verdicts,
    facts,
  );
}

function withSlots(facts: Facts): readonly SessionTelemetry[] {
  return (facts.sessions ?? []).map((session) => {
    if (session.slot !== undefined) return session;
    const slot = slotByThread(linkOf(session, facts.links), facts.runs);
    return slot === undefined ? session : { ...session, slot };
  });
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
    .filter((runs) => !workers.has(runs.slot) && runVerdicts(runs, limits, facts.now).length > 0)
    .map((runs) =>
      rowOf(
        { worker: runs.slot, issue: undefined, worktree: undefined, session: undefined },
        runVerdicts(runs, limits, facts.now),
        facts,
      ),
    );
}

function stalledRows(facts: Facts): readonly WorkerRow[] {
  if (facts.claims === undefined || facts.remoteBranches === undefined) return [];
  const seen = new Set<number>();
  return (facts.worktrees ?? []).flatMap((worktree) => {
    const name = nameOfWorktree(worktree.path);
    if (name === undefined || !PULL_REQUEST_STAGES.includes(name.stage)) return [];
    const pushed = facts.remoteBranches?.has(`issue-${String(name.issue)}`) === true;
    if (!pushed || facts.pulls.has(name.issue) || seen.has(name.issue)) return [];
    seen.add(name.issue);
    return [
      rowOf(
        { worker: undefined, issue: name.issue, worktree: worktree.path, session: undefined },
        [{ kind: 'stalled-pr' }],
        facts,
      ),
    ];
  });
}

export function wrongPlace(clone: Worktree | undefined): string | undefined {
  if (clone === undefined) return undefined;
  if (clone.unpushed > 0) return `${String(clone.unpushed)} commits in the main clone`;
  if (clone.changed.length > 0)
    return `${String(clone.changed.length)} changed files in the main clone`;
  return undefined;
}

function placeRows(facts: Facts): readonly WorkerRow[] {
  const reason = wrongPlace(facts.mainClone);
  const place =
    reason === undefined
      ? []
      : [
          rowOf(
            {
              worker: undefined,
              issue: undefined,
              worktree: facts.mainClone?.path,
              session: undefined,
            },
            [{ kind: 'wrong-place', reason }],
            facts,
          ),
        ];
  return [...place, ...stalledRows(facts)];
}

export function diagnose(
  facts: Facts,
  limits: DiagnosisLimits = DEFAULT_DIAGNOSIS_LIMITS,
): readonly WorkerRow[] {
  const sessions = newestOfEachSlot(withSlots(facts)).map((session) =>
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
  return [
    ...sessions,
    ...claims,
    ...orphanRows(facts, used),
    ...runRows(facts, workers, limits),
    ...placeRows(facts),
  ];
}

export function isFault(row: WorkerRow): boolean {
  return row.verdicts.some((verdict) => verdict.kind !== 'ok');
}
