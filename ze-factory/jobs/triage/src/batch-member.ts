import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { sayOnce } from '@better-effect/zf-job-contract';
import type { JobPassPorts, JobPass } from '@better-effect/zf-job-contract';
import { LEASE_MS } from '@better-effect/zf-model';
import type { IssueSnapshot, TrackerError, TrackerComment } from '@better-effect/zf-model';
import {
  ANSWER_START,
  holderOf,
  parseMarker,
  markerKeyOfLine,
} from '@better-effect/zf-process-rules';
import { entryOf, HOLD, KIND } from './batch-record.ts';
import type { Entry } from './batch-record.ts';

export interface BatchContext {
  readonly ports: JobPassPorts;
  readonly pass: JobPass;
}
function hasHold(comments: readonly TrackerComment[], now: number): boolean {
  const trusted = comments.filter((c) => c.trusted);
  const markers = trusted.map(parseMarker).filter((m) => m !== undefined);
  let waiting = false;
  for (const comment of trusted.toSorted((a, b) => a.id - b.id)) {
    const first = comment.body.split(/\r?\n/u)[0] ?? '';
    if (first.startsWith('Batch released:')) return true;
    const key = markerKeyOfLine(first);
    if (key === 'question' || key === 'needs-a-person') waiting = true;
    if (ANSWER_START.test(first)) waiting = false;
  }
  return waiting || holderOf(markers, now, LEASE_MS) !== undefined;
}

export function eligible(
  { ports, pass }: BatchContext,
  entry: Entry,
): Op<IssueSnapshot | undefined, TrackerError> {
  return op<{ errors: TrackerError }>('batch-eligible')(async (ctx) => {
    const { tracker } = ports;
    const n = entry.number;
    const issue = await ctx.use(tracker.issue(n));
    if (
      issue.state !== 'open' ||
      entryOf(issue).digest !== entry.digest ||
      issue.assignees.length > 0
    )
      return undefined;
    if ((await ctx.use(tracker.claimRefs())).some((ref) => ref.endsWith(`-${String(n)}`)))
      return undefined;
    if ((await ctx.use(tracker.dependencies(n))).some((d) => d.open)) return undefined;
    if ((await ctx.use(tracker.dependents(n))).some((d) => d.open)) return undefined;
    if ((await ctx.use(tracker.openPullOf(`issue-${String(n)}`))) !== undefined) return undefined;
    const comments = await ctx.use(tracker.comments(n));
    if (hasHold(comments, ports.clock.now()) || !pass.mayGoOn()) return undefined;
    return issue;
  });
}

export function latestMember(comments: readonly TrackerComment[]): string | undefined {
  return comments
    .filter((c) => c.trusted && /^Batch member of #\d+$/u.test(c.body))
    .toSorted((a, b) => a.id - b.id)
    .at(-1)?.body;
}
export function available(context: BatchContext, batch: IssueSnapshot): Op<boolean, TrackerError> {
  return op<{ errors: TrackerError }>('batch-available')(async (ctx) => {
    const { ports, pass } = context;
    if (
      batch.assignees.length > 0 ||
      !batch.labels.includes(KIND) ||
      batch.labels.some((l) => l.startsWith('wait:') && l !== HOLD)
    )
      return false;
    if (
      (await ctx.use(ports.tracker.claimRefs())).some((ref) =>
        ref.endsWith(`-${String(batch.number)}`),
      )
    )
      return false;
    return (
      !hasHold(await ctx.use(ports.tracker.comments(batch.number)), ports.clock.now()) &&
      pass.mayGoOn()
    );
  });
}
export function active(
  { ports, pass }: BatchContext,
  batch: IssueSnapshot,
): Op<boolean, TrackerError> {
  return op<{ errors: TrackerError }>('batch-active')(async (ctx) => {
    const fresh = await ctx.use(ports.tracker.issue(batch.number));
    return (
      fresh.state === 'open' &&
      fresh.body === batch.body &&
      fresh.labels.includes(KIND) &&
      fresh.labels.includes(HOLD) &&
      (await ctx.use(available({ ports, pass }, fresh))) &&
      pass.mayGoOn()
    );
  });
}

export function linkMember(
  context: BatchContext,
  batch: IssueSnapshot,
  member: Entry,
): Op<boolean, TrackerError> {
  return op<{ errors: TrackerError }>('batch-link')(async (ctx) => {
    const { ports } = context;
    const { tracker } = ports;
    const n = member.number;
    const fresh = () =>
      op<{ errors: TrackerError }>('batch-link-read')(async (inner) => {
        if (!(await inner.use(active(context, batch)))) return undefined;
        return inner.use(eligible(context, member));
      });
    const first = await ctx.use(fresh());
    if (!first) return false;
    if (!(await ctx.use(reserve(context, batch, first)))) return false;
    const link = `Batch member of #${String(batch.number)}`;
    const before = await ctx.use(fresh());
    if (
      !before ||
      latestMember(await ctx.use(tracker.comments(n))) !== link ||
      !context.pass.mayGoOn()
    )
      return false;
    if (!before.labels.includes(HOLD)) await ctx.use(tracker.addLabel(n, HOLD));
    const parent = await ctx.use(tracker.parentIssue(n));
    const held = await ctx.use(fresh());
    if (!held?.labels.includes(HOLD)) return false;
    return ctx.use(attach(context, batch, held, parent));
  });
}
function attach(
  context: BatchContext,
  batch: IssueSnapshot,
  held: IssueSnapshot,
  parent: number | null,
): Op<boolean, TrackerError> {
  return op<{ errors: TrackerError }>('batch-attach')(async (ctx) => {
    const { tracker } = context.ports;
    const n = held.number;
    if (parent !== null) return true;
    const result = await ctx.use(settle(tracker.addSubIssue(batch.number, held.restId)));
    return result.kind === 'ok' || (await ctx.use(tracker.parentIssue(n))) === batch.number;
  });
}
function reserve(
  context: BatchContext,
  batch: IssueSnapshot,
  first: IssueSnapshot,
): Op<boolean, TrackerError> {
  return op<{ errors: TrackerError }>('batch-reserve')(async (ctx) => {
    const { ports } = context;
    const { tracker } = ports;
    const n = first.number;
    const link = `Batch member of #${String(batch.number)}`;
    const comments = await ctx.use(tracker.comments(n));
    const previous = latestMember(comments);
    if (previous !== undefined && previous !== link) return false;
    if (previous === undefined) {
      if (first.labels.includes(HOLD)) return false;
      await ctx.use(sayOnce(ports, { item: n, firstLine: link, lines: [] }));
    }
    return true;
  });
}
