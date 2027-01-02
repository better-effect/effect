import { ledger, preserve } from './batch-ledger.ts';
import { approvedMembers } from './batch-plan.ts';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import type { BoardIssue, IssueSnapshot, TrackerError } from '@better-effect/zf-model';
import { isoOf } from '@better-effect/zf-model';
import { classifyFrom } from '@better-effect/zf-process-rules';
import { batchIssue, entryOf, HOLD, KIND, membersOf } from './batch-record.ts';
import { active, eligible, linkMember, latestMember } from './batch-member.ts';
import type { BatchContext } from './batch-member.ts';
import { ending, finishBatch } from './batch-finish.ts';
import { groupBatches, memberOf } from './batch-groups.ts';
import type { Member } from './batch-groups.ts';

function prepareBatch(context: BatchContext, batch: IssueSnapshot): Op<void, TrackerError> {
  return op<{ errors: TrackerError }>('batch-prepare')(async (ctx) => {
    const members = membersOf(batch.body);
    if (members.length === 0 || !batch.labels.includes(HOLD)) return;
    if (
      !(await ctx.use(active(context, batch))) ||
      !(await ctx.use(preserve(context, batch.number, batch.body)))
    )
      return;
    for (const entry of members) {
      if (!context.pass.mayGoOn()) return;
      if (!(await ctx.use(linkMember(context, batch, entry)))) {
        if (await ctx.use(active(context, batch)))
          await ctx.use(
            finishBatch(context, batch.number, {
              reason: 'membership changed',
              covered: new Set(),
            }),
          );
        return;
      }
    }
    if (await ctx.use(active(context, batch)))
      await ctx.use(context.ports.tracker.removeLabel(batch.number, HOLD));
  });
}

function createBatch(context: BatchContext, members: readonly Member[]): Op<boolean, TrackerError> {
  return op<{ errors: TrackerError }>('batch-create')(async (ctx) => {
    const { ports, pass } = context;
    const input = batchIssue(members);
    if (!input) return false;
    for (const { issue } of members) {
      const fresh = await ctx.use(eligible(context, entryOf(issue)));
      if (!fresh || fresh.labels.includes(HOLD)) return false;
      if (latestMember(await ctx.use(ports.tracker.comments(issue.number))) !== undefined)
        return false;
    }
    if (!pass.mayGoOn()) return false;
    const { number } = await ctx.use(ports.tracker.fileIssue(input));
    const batch = await ctx.use(ports.tracker.issue(number));
    if (batch.body === input.body) await ctx.use(prepareBatch(context, batch));
    return true;
  });
}

function resume(
  context: BatchContext,
  batch: Pick<IssueSnapshot, 'number' | 'body' | 'labels'>,
): Op<void, TrackerError> {
  return op<{ errors: TrackerError }>('batch-resume')(async (ctx) => {
    const end = await ctx.use(ending(context, batch.number));
    if (end !== undefined) return ctx.use(finishBatch(context, batch.number, end));
    if (batch.labels.includes(HOLD)) {
      const fresh = await ctx.use(context.ports.tracker.issue(batch.number));
      if (fresh.body !== batch.body) return;
      const recorded = await ctx.use(ledger(context, batch.number));
      if (
        recorded !== undefined &&
        JSON.stringify(recorded) !== JSON.stringify(membersOf(fresh.body))
      ) {
        if (
          (await ctx.use(context.ports.tracker.openPullOf(`issue-${String(batch.number)}`))) ===
          undefined
        )
          await ctx.use(
            finishBatch(context, batch.number, {
              reason: 'membership changed',
              covered: new Set<number>(),
            }),
          );
        return;
      }
      await ctx.use(prepareBatch(context, fresh));
    }
  });
}
function membersToReserve(
  batch: { readonly open: boolean; readonly body: string },
  record: ReturnType<typeof membersOf> | undefined,
): ReturnType<typeof membersOf> {
  return record ?? (batch.open ? membersOf(batch.body) : []);
}
function reconcile(context: BatchContext, start: number): Op<Set<number>, TrackerError> {
  return op<{ errors: TrackerError }>('batch-reconcile')(async (ctx) => {
    const { ports, pass } = context;
    const list = await ctx.use(ports.tracker.issuesWithLabel(KIND, isoOf(start)));
    const taken = new Set<number>();
    for (const batch of list.filter((row) => row.trusted).toSorted((a, b) => a.number - b.number)) {
      if (!pass.mayGoOn()) break;
      const record = await ctx.use(settle(ledger(context, batch.number)));
      const members = membersToReserve(batch, record.kind === 'ok' ? record.value : undefined);
      if (members.length === 0) continue;
      const overlap = members.some((m) => taken.has(m.number));
      for (const row of members) taken.add(row.number);
      if (overlap) {
        ports.log.event({ event: 'batch-overlap', detail: { issue: batch.number } });
        continue;
      }
      if (record.kind !== 'ok') continue;
      const result = await ctx.use(settle(resume(context, batch)));
      if (result.kind !== 'ok')
        ports.log.event({ event: 'batch-interrupted', detail: { issue: batch.number } });
    }
    return taken;
  });
}

function batchStart(opts: Parameters<typeof classifyFrom>[0]): number | undefined {
  return isRecord(opts) && opts['batching'] === true ? classifyFrom(opts) : undefined;
}
export function runBatches(
  context: BatchContext,
  issues: readonly BoardIssue[],
  board: readonly BoardIssue[],
): Op<readonly BoardIssue[]> {
  return op('triage-batches')(async (ctx) => {
    const { ports, pass } = context;
    const opts = ports.setup.options;
    const from = batchStart(opts);
    if (from === undefined) return issues;
    const reconciled = await ctx.use(settle(reconcile(context, from)));
    if (reconciled.kind !== 'ok') {
      ports.log.event({ event: 'batch-unreadable', detail: {} });
      return [];
    }
    const held = reconciled.value;
    const planned = await ctx.use(approvedMembers(context, board, from));
    const before = issues
      .filter((i) => Date.parse(i.createdAt) >= from)
      .flatMap((i) => memberOf(i));
    const candidates = [...before, ...planned].filter((m) => !held.has(m.issue.number));
    for (const group of groupBatches(candidates, 2000)) {
      if (!pass.mayGoOn()) break;
      const result = await ctx.use(settle(createBatch(context, group)));
      if (result.kind === 'ok' && !result.value) continue;
      for (const m of group) held.add(m.issue.number);
      if (result.kind !== 'ok')
        ports.log.event({
          event: 'batch-interrupted',
          detail: { issues: group.map((m) => m.issue.number) },
        });
    }
    return issues.filter((i) => !held.has(i.number));
  });
}
