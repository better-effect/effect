import { all, timeout } from '@better-effect/core';
import { op, settle, panic, causeOf } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { staysParked } from './parking.ts';
import {
  parkedP3,
  issueOfPull,
  PERSON_BUILT_LABEL,
  SKIPPED_KINDS,
} from '@better-effect/tools-pick';
import type { Board } from '@better-effect/tools-pick';
import { STAGE_PREFIX, WAIT_LABEL } from '@better-effect/tools-pick/model';
import { isUnsent } from '@better-effect/zf-model';
import type { PullSnapshot, TrackerError } from '@better-effect/zf-model';
import { holderOf } from '@better-effect/zf-process-rules';
import { limitedOnce, markersOf, tried } from './claim-io.ts';
import { readSnapshot } from './candidate-snapshot.ts';
import type { CandidatePorts } from './candidate-ports.ts';
import { hasStageHistory, historyStage } from './stage-history.ts';

const RESTORE_TIMEOUT_MS = 30000;
const RESTORE_BUDGET = 5;
export const PERSON_BUILT: Readonly<RegExp> = Object.freeze(
  /\b(?:person|human)[ -](?:built|only)|\b(?:person|human) builds (?:it|this)/iu,
);
export const UNSTAGED_EXCLUDED_LABELS: readonly string[] = Object.freeze([
  ...SKIPPED_KINDS,
  'kind:decision',
  'kind:question-queue',
  'kind:sweep-log',
  'kind:release',
  PERSON_BUILT_LABEL,
  'release',
  WAIT_LABEL,
  'wait:batch',
  'blocked',
]);
function missing(labels: readonly string[]): boolean {
  return !labels.some((l) => l.startsWith(STAGE_PREFIX) || UNSTAGED_EXCLUDED_LABELS.includes(l));
}
function closesIssue(pull: PullSnapshot, repository: string): number | undefined {
  return issueOfPull({
    number: pull.number,
    draft: pull.draft,
    branch: pull.branch,
    headSha: pull.headSha,
    body: pull.body,
    trusted: pull.trusted,
    sameRepository: pull.headRepository.toLowerCase() === repository.toLowerCase(),
  });
}
function forgetUnsent(ports: CandidatePorts, issue: number, error: TrackerError): void {
  if (isUnsent(error)) ports.memory.issueStageChecks.delete(issue);
}
function restore(
  ports: CandidatePorts,
  issue: number,
  pull: number | undefined,
): Op<readonly string[] | undefined> {
  return op('restore-issue-stage')(async (ctx) => {
    const read = await ctx.use(readSnapshot(ports, { issue, pull }));
    if (read.kind !== 'ok') {
      forgetUnsent(ports, issue, read.error);
      return undefined;
    }
    const s = read.snapshot;
    const { repository } = ports.state.get();
    const readyStage = (): string | undefined => {
      if (
        s.issue.state !== 'open' ||
        !missing(s.issue.labels) ||
        (s.pull && (s.pull.state !== 'open' || closesIssue(s.pull, repository) !== issue))
      )
        return undefined;
      const claimed = () =>
        s.claimRefs.some(
          (ref) => ref.endsWith(`-${String(issue)}`) && /(?:^|\/)claim\/(?!job-)/u.test(ref),
        ) || holderOf(markersOf(s.issueComments), s.readAt, ports.leaseMs) !== undefined;
      if (claimed()) return undefined;
      const stage = historyStage(s);
      if (stage === undefined || PERSON_BUILT.test(s.issue.body)) return undefined;
      return stage;
    };
    const stage = readyStage();
    if (stage === undefined) return undefined;
    const fresh = await ctx.use(tried(ports, () => ports.tracker.issue(issue)));
    if (!fresh.ok) {
      forgetUnsent(ports, issue, fresh.error);
      return undefined;
    }
    const changed = () =>
      fresh.value.state !== 'open' ||
      !missing(fresh.value.labels) ||
      fresh.value.body !== s.issue.body ||
      fresh.value.labels.join() !== s.issue.labels.join();
    if (changed() || (await ctx.use(staysParked(ports.tracker, fresh.value)))) return undefined;
    const label = `${STAGE_PREFIX}${stage}`;
    const wrote = await ctx.use(
      tried(limitedOnce(ports), () => ports.tracker.addLabel(issue, label), false),
    );
    if (!wrote.ok) {
      forgetUnsent(ports, issue, wrote.error);
      return undefined;
    }
    const back = await ctx.use(tried(ports, () => ports.tracker.issue(issue)));
    if (
      !back.ok ||
      back.value.state !== 'open' ||
      back.value.labels.filter((l) => l.startsWith(STAGE_PREFIX)).join() !== label
    )
      return undefined;
    ports.log.event({ event: 'issue-stage-restored', detail: { issue, label } });
    return back.value.labels;
  });
}

type BoardIssue = Board['issues'][number];

interface Candidate {
  readonly issue: BoardIssue;
  readonly pull: BoardPull | undefined;
}

type BoardPull = Board['pulls'][number];

function hotOf(labels: readonly string[]): number {
  return Number(labels.includes('priority:hotfix'));
}

function pendingRead(
  ports: CandidatePorts,
  board: Board,
  issue: BoardIssue,
): { readonly key: string; readonly pull: BoardPull | undefined } | undefined {
  const seen = ports.memory.issueStageChecks;
  const pulls = board.pulls.filter((p) => issueOfPull(p) === issue.number);
  if (pulls.length > 1) return undefined;
  const pull = pulls[0];
  const key = [
    issue.updatedAt,
    issue.labels.join(),
    pull?.number,
    pull?.updatedAt,
    pull?.headSha,
  ].join('/');
  const last = seen.get(issue.number);
  const wait = hotOf(issue.labels) === 1 ? 60000 : 900000;
  if (last?.key === key && board.now - last.at < wait) return undefined;
  return { key, pull };
}

function candidatesOf(ports: CandidatePorts, board: Board): readonly Candidate[] {
  const seen = ports.memory.issueStageChecks;
  const pending = board.issues.filter((i) => !parkedP3(i) && missing(i.labels));
  const current = new Set(pending.map((i) => i.number));
  seen.forEach((_, n) => {
    if (!current.has(n)) seen.delete(n);
  });
  const ordered = pending.toSorted((a, b) =>
    hotOf(b.labels) !== hotOf(a.labels)
      ? hotOf(b.labels) - hotOf(a.labels)
      : (seen.get(a.number)?.at ?? -1) - (seen.get(b.number)?.at ?? -1),
  );
  const taken: Candidate[] = [];
  for (const issue of ordered) {
    const check = pendingRead(ports, board, issue);
    if (check === undefined) continue;
    if (taken.length === RESTORE_BUDGET) break;
    seen.set(issue.number, { key: check.key, at: board.now });
    taken.push({ issue, pull: check.pull });
  }
  return taken;
}

function restoreOne(
  ports: CandidatePorts,
  candidate: Candidate,
): Op<readonly string[] | undefined> {
  return op('restore-one-issue')(async (ctx) => {
    const { issue, pull } = candidate;
    if (pull === undefined && hotOf(issue.labels) === 0) {
      const history = await ctx.use(tried(ports, () => ports.tracker.comments(issue.number)));
      if (!history.ok) {
        forgetUnsent(ports, issue.number, history.error);
        return undefined;
      }
      if (!hasStageHistory(history.value)) return undefined;
    }
    return ctx.use(restore(ports, issue.number, pull?.number));
  });
}

function restoreBatch(ports: CandidatePorts, board: Board): Op<Board> {
  return op('restore-missing-stages')(async (ctx) => {
    const taken = candidatesOf(ports, board);
    const found = await ctx.use(
      all(
        taken.map((candidate) => restoreOne(ports, candidate)),
        { concurrency: RESTORE_BUDGET },
      ),
    );
    const restored = new Map<number, readonly string[]>();
    for (const [index, labels] of found.entries()) {
      const candidate = taken[index];
      if (candidate !== undefined && labels !== undefined) {
        restored.set(candidate.issue.number, labels);
      }
    }
    const issues = board.issues.map((issue) => {
      const labels = restored.get(issue.number);
      return labels === undefined ? issue : { ...issue, labels };
    });
    return { ...board, issues };
  });
}

export function restoreMissingStages(ports: CandidatePorts, board: Board): Op<Board> {
  return op('restore-stage-pass')(async (ctx) => {
    const result = await ctx.use(settle(timeout(restoreBatch(ports, board), RESTORE_TIMEOUT_MS)));
    if (result.kind === 'ok') return result.value;
    if (result.kind === 'aborted') return panic(causeOf(result));
    ports.log.event({ event: 'issue-stage-recovery-failed', detail: { reason: result.kind } });
    return board;
  });
}
