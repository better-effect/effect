import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { sayOnce } from '@better-effect/zf-job-contract';
import type {
  TrackerError,
  TrackerComment,
  IssueSnapshot,
  PullSnapshot,
} from '@better-effect/zf-model';
import { entryOf, HOLD, membersOf } from './batch-record.ts';
import type { Entry } from './batch-record.ts';
import { ledger, DONE } from './batch-ledger.ts';
import { eligible, available, latestMember } from './batch-member.ts';
import type { BatchContext } from './batch-member.ts';

export interface BatchEnd {
  readonly reason: string;
  readonly covered: ReadonlySet<number>;
}
export function coverageOf(comments: readonly TrackerComment[], head: string): ReadonlySet<number> {
  const verdict = comments
    .filter((c) => c.trusted && c.body.startsWith('VERDICT:'))
    .toSorted((a, b) => a.id - b.id)
    .at(-1);
  const lines = verdict?.body.split(/\r?\n/u) ?? [];
  const fields = lines[2]?.split(/\s+/u) ?? [];
  if (
    lines[0] !== 'VERDICT: APPROVED' ||
    !fields.includes('stage=code-review') ||
    !fields.includes(`sha=${head}`)
  )
    return new Set();
  return evidenceLines(lines.slice(3));
}

function evidenceLines(lines: readonly string[]): ReadonlySet<number> {
  const covered = new Set<number>();
  let fence = '';
  for (const line of lines) {
    const mark = /^\s*(`{3,}|~{3,})/u.exec(line)?.[1];
    if (mark !== undefined) {
      if (fence === '') fence = mark;
      else if (mark === fence) fence = '';
      continue;
    }
    if (fence !== '') continue;
    const hit = /^BATCH VERIFIED #([1-9]\d*) \| \S.+$/u.exec(line);
    if (hit) covered.add(Number(hit[1]));
  }
  return covered;
}
function belongs(context: BatchContext, pr: PullSnapshot, n: number): boolean {
  return (
    pr.trusted &&
    pr.headRepository === context.ports.setup.repository &&
    pr.branch === `issue-${String(n)}` &&
    pr.baseBranch === context.ports.state().baseRef.replace(/^origin\//u, '') &&
    pr.body.split(/\r?\n/u)[0]?.trimEnd().toLowerCase() === `closes #${String(n)}`
  );
}
function cancellation(batch: IssueSnapshot): BatchEnd | undefined {
  return batch.state === 'closed' ? { reason: 'cancelled', covered: new Set<number>() } : undefined;
}
function retire(context: BatchContext, pr: PullSnapshot, batch: IssueSnapshot): boolean {
  return (
    belongs(context, pr, batch.number) &&
    pr.state === 'open' &&
    (batch.state === 'closed' || pr.mergeable === 'false')
  );
}
export function ending(context: BatchContext, n: number): Op<BatchEnd | undefined, TrackerError> {
  return op<{ errors: TrackerError }>('batch-ending')(async (ctx) => {
    const { tracker } = context.ports;
    const batch = await ctx.use(tracker.issue(n));
    const branch = `issue-${String(n)}`;
    const open = await ctx.use(tracker.openPullOf(branch));
    if (open !== undefined) {
      const pr = await ctx.use(tracker.pull(open));
      if (!retire(context, pr, batch)) return cancellation(batch);
      const current = await ctx.use(tracker.issue(n));
      if (current.body !== batch.body || !(await ctx.use(available(context, current))))
        return undefined;
      const latest = await ctx.use(tracker.pull(open));
      if (
        latest.headSha !== pr.headSha ||
        !retire(context, latest, current) ||
        !context.pass.mayGoOn()
      )
        return undefined;
      await ctx.use(tracker.closePull(open));
      if ((await ctx.use(tracker.pull(open))).state !== 'closed') return undefined;
      return { reason: 'retired batch PR', covered: new Set<number>() };
    }
    return ctx.use(ended(context, batch));
  });
}
function ended(
  context: BatchContext,
  batch: IssueSnapshot,
): Op<BatchEnd | undefined, TrackerError> {
  return op<{ errors: TrackerError }>('batch-ended')(async (ctx) => {
    const { tracker } = context.ports;
    const end = await ctx.use(tracker.endedPullOf(`issue-${String(batch.number)}`));
    if (end !== undefined && !end.crossRepository) {
      const pr = await ctx.use(tracker.pull(end.number));
      if (!belongs(context, pr, batch.number) || pr.state !== end.state) return cancellation(batch);
      if (pr.state === 'merged') {
        const comments = await ctx.use(tracker.pullComments(pr.number));
        return {
          reason: `merged #${String(pr.number)}`,
          covered: coverageOf(comments, pr.headSha),
        };
      }
    }
    if (batch.state === 'closed' || (end?.state === 'closed' && !end.crossRepository))
      return { reason: 'cancelled', covered: new Set<number>() };
    return undefined;
  });
}

function release(
  context: BatchContext,
  batch: number,
  entry: Entry,
  end: BatchEnd,
): Op<void, TrackerError> {
  return op<{ errors: TrackerError }>('batch-release')(async (ctx) => {
    const { ports, pass } = context;
    const { tracker } = ports;
    const n = entry.number;
    const comments = await ctx.use(tracker.comments(n));
    if (latestMember(comments) !== `Batch member of #${String(batch)}`) return;
    const member = await ctx.use(tracker.issue(n));
    if (!pass.mayGoOn()) return;
    if (!member.labels.includes(HOLD)) return ctx.use(unhold(context, n, batch, end.reason));
    if (end.covered.has(n) && entryOf(member).digest === entry.digest) {
      const current = await ctx.use(eligible(context, entry));
      if (current?.labels.includes(HOLD) === true && pass.mayGoOn())
        await ctx.use(tracker.closeIssue(n, 'completed'));
    }
    await ctx.use(unhold(context, n, batch, end.reason));
  });
}
function unhold(
  context: BatchContext,
  n: number,
  batch: number,
  reason: string,
): Op<void, TrackerError> {
  return op<{ errors: TrackerError }>('batch-unhold')(async (ctx) => {
    const { ports, pass } = context;
    const { tracker } = ports;
    const now = await ctx.use(tracker.issue(n));
    if (now.state === 'open' && pass.mayGoOn()) {
      await ctx.use(
        sayOnce(ports, {
          item: n,
          firstLine: `Batch released: #${String(batch)}`,
          lines: [reason, 'Continue this issue individually.'],
        }),
      );
    }
    const last = await ctx.use(tracker.issue(n));
    if (
      last.labels.includes(HOLD) &&
      latestMember(await ctx.use(tracker.comments(n))) === `Batch member of #${String(batch)}` &&
      pass.mayGoOn()
    )
      await ctx.use(tracker.removeLabel(n, HOLD));
  });
}

export function finishBatch(
  context: BatchContext,
  n: number,
  end: BatchEnd,
): Op<void, TrackerError> {
  return op<{ errors: TrackerError }>('batch-finish')(async (ctx) => {
    const { ports, pass } = context;
    const batch = await ctx.use(ports.tracker.issue(n));

    if (!(await ctx.use(available(context, batch)))) return;
    const members = await ctx.use(ledger(context, n));
    if (!members) return;
    const matches = JSON.stringify(members) === JSON.stringify(membersOf(batch.body));
    if (!matches) ports.log.event({ event: 'batch-record-changed', detail: { issue: n } });
    if (members.length === 0) return;
    for (const member of members) {
      if (!pass.mayGoOn()) return;
      await ctx.use(
        release(
          context,
          n,
          member,
          matches ? end : { reason: 'membership changed', covered: new Set<number>() },
        ),
      );
    }
    if (await ctx.use(released(context, n, members))) await ctx.use(complete(context, batch, end));
  });
}
function complete(
  context: BatchContext,
  batch: IssueSnapshot,
  end: BatchEnd,
): Op<void, TrackerError> {
  return op<{ errors: TrackerError }>('batch-complete')(async (ctx) => {
    const { ports, pass } = context;
    const n = batch.number;
    const fresh = await ctx.use(ports.tracker.issue(n));
    if (
      fresh.state === 'open' &&
      fresh.body === batch.body &&
      (await ctx.use(available(context, fresh))) &&
      pass.mayGoOn()
    ) {
      await ctx.use(
        ports.tracker.closeIssue(n, end.reason.startsWith('merged') ? 'completed' : 'not planned'),
      );
    }
    const closed = await ctx.use(ports.tracker.issue(n));
    if (closed.state === 'closed' && pass.mayGoOn())
      await ctx.use(sayOnce(ports, { item: n, firstLine: DONE, lines: [] }));
  });
}

function released(
  context: BatchContext,
  n: number,
  members: readonly Entry[],
): Op<boolean, TrackerError> {
  return op<{ errors: TrackerError }>('batch-released')(async (ctx) => {
    const { tracker, log } = context.ports;
    for (const member of members) {
      if (!context.pass.mayGoOn()) return false;
      const issue = await ctx.use(tracker.issue(member.number));
      if (!issue.labels.includes(HOLD)) continue;
      const link = latestMember(await ctx.use(tracker.comments(member.number)));
      if (link === undefined || link === `Batch member of #${String(n)}`) {
        log.event({
          event: 'batch-release-incomplete',
          detail: { issue: n, member: member.number },
        });
        return false;
      }
    }
    return true;
  });
}
