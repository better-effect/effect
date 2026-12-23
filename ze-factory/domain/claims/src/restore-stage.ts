import { timeout } from '@better-effect/core';
import { op, settle, panic, causeOf } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { issueOfPull, SKIPPED_KINDS } from '@better-effect/tools-pick';
import type { Board } from '@better-effect/tools-pick';
import type { PullSnapshot } from '@better-effect/zf-model';
import { holderOf } from '@better-effect/zf-process-rules';
import { markersOf, tried } from './claim-io.ts';
import { readSnapshot } from './candidate-snapshot.ts';
import type { CandidatePorts } from './candidate-ports.ts';
import { historyStage } from './stage-history.ts';

const RESTORE_TIMEOUT_MS = 30000;
export const PERSON_BUILT: Readonly<RegExp> = Object.freeze(
  /\b(?:person|human)[ -](?:built|only)|\b(?:person|human) builds (?:it|this)/iu,
);
export const UNSTAGED_EXCLUDED_LABELS: readonly string[] = Object.freeze([
  ...SKIPPED_KINDS,
  'kind:decision',
  'kind:question-queue',
  'kind:sweep-log',
  'kind:release',
  'release',
  'wait:owner',
  'blocked',
]);
function missing(labels: readonly string[]): boolean {
  return !labels.some((l) => l.startsWith('stage:') || UNSTAGED_EXCLUDED_LABELS.includes(l));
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
function restore(
  ports: CandidatePorts,
  issue: number,
  pull: number | undefined,
): Op<readonly string[] | undefined> {
  return op('restore-issue-stage')(async (ctx) => {
    const read = await ctx.use(readSnapshot(ports, { issue, pull }));
    if (read.kind !== 'ok') return undefined;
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
        s.claimRefs.some((ref) => ref.endsWith(`-${String(issue)}`) && ref.includes('claim/')) ||
        holderOf(markersOf(s.issueComments), s.readAt, ports.leaseMs) !== undefined;
      if (claimed()) return undefined;
      const stage = historyStage(s);
      if (stage === undefined || PERSON_BUILT.test(s.issue.body)) return undefined;
      return stage;
    };
    const stage = readyStage();
    if (stage === undefined) return undefined;
    const fresh = await ctx.use(tried(ports, () => ports.tracker.issue(issue)));
    const changed = () =>
      !fresh.ok ||
      fresh.value.state !== 'open' ||
      !missing(fresh.value.labels) ||
      fresh.value.body !== s.issue.body ||
      fresh.value.labels.join() !== s.issue.labels.join();
    if (changed()) return undefined;
    const label = `stage:${stage}`;
    const wrote = await ctx.use(tried(ports, () => ports.tracker.addLabel(issue, label), false));
    if (!wrote.ok) return undefined;
    const back = await ctx.use(tried(ports, () => ports.tracker.issue(issue)));
    if (
      !back.ok ||
      back.value.state !== 'open' ||
      back.value.labels.filter((l) => l.startsWith('stage:')).join() !== label
    )
      return undefined;
    ports.log.event({ event: 'issue-stage-restored', detail: { issue, label } });
    return back.value.labels;
  });
}

function restoreBatch(ports: CandidatePorts, board: Board): Op<Board> {
  return op('restore-missing-stages')(async (ctx) => {
    const seen = ports.memory.issueStageChecks;
    const issues = [...board.issues];
    const pending = issues.filter((i) => missing(i.labels));
    const current = new Set(pending.map((i) => i.number));
    seen.forEach((_, n) => {
      if (!current.has(n)) seen.delete(n);
    });
    const hot = (labels: readonly string[]) => Number(labels.includes('priority:hotfix'));
    const ordered = pending.toSorted((a, b) =>
      hot(b.labels) !== hot(a.labels)
        ? hot(b.labels) - hot(a.labels)
        : (seen.get(a.number)?.at ?? -1) - (seen.get(b.number)?.at ?? -1),
    );
    let budget = 5;
    for (const i of ordered) {
      const pendingRead = () => {
        const pulls = board.pulls.filter((p) => issueOfPull(p) === i.number);
        if (pulls.length > 1) return undefined;
        const pull = pulls[0];
        const key = [
          i.updatedAt,
          i.labels.join(),
          pull?.number,
          pull?.updatedAt,
          pull?.headSha,
        ].join('/');
        const last = seen.get(i.number);
        if (last?.key === key && board.now - last.at < (hot(i.labels) === 1 ? 60000 : 900000))
          return undefined;
        return { key, pull };
      };
      const check = pendingRead();
      if (!check) continue;
      const { key, pull } = check;
      if (budget-- === 0) break;
      seen.set(i.number, { key, at: board.now });

      if (!pull && hot(i.labels) === 0) {
        const history = await ctx.use(tried(ports, () => ports.tracker.comments(i.number)));
        if (!history.ok || history.value.length === 0) {
          continue;
        }
      }
      const labels = await ctx.use(restore(ports, i.number, pull?.number));
      if (labels) issues[issues.indexOf(i)] = { ...i, labels };
    }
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
