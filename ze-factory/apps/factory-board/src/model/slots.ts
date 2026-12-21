import { startedAtOf } from '@better-effect/zf-model';
import type { ClaimMarker, ParsedMarker } from '@better-effect/zf-process-rules';
import { DAY_MS, HEAD_LENGTH } from '../config.ts';
import type { LeaseEntry } from './jobs.ts';
import { given, groupOf, newestFirst, textOrder, timeOf } from './order.ts';
import type { IssueFacts, MarkedComment, RunnerCard, SlotRow } from './types.ts';

export interface SlotContext {
  readonly issues: readonly IssueFacts[];
  readonly live: readonly LeaseEntry[];
  readonly now: number;
}

export type SlotBase = Pick<SlotRow, 'slot' | 'agentID' | 'harness' | 'model'>;

const NO_RUN = 'no run yet';
const LEFT_AT_STOP = 'claim left at stop';

function commentOf(entry: MarkedComment): MarkedComment['comment'] {
  return entry.comment;
}

function itemOf(entry: MarkedComment, issues: readonly IssueFacts[]): Partial<SlotRow> {
  const title = issues.find((issue) => issue.number === entry.comment.issue)?.title;
  return {
    issue: entry.comment.issue,
    ...given('title', title),
    markerURL: entry.comment.url,
  };
}

function claimRow(
  base: SlotBase,
  entry: MarkedComment,
  claim: ClaimMarker,
  ctx: SlotContext,
  state: Pick<SlotRow, 'status'> & { readonly note?: string },
): SlotRow {
  const started = claim.run === undefined ? undefined : startedAtOf(claim.run);
  return {
    ...base,
    ...state,
    ...itemOf(entry, ctx.issues),
    stage: claim.stage,
    ...given('step', claim.step),
    ...given('head', claim.head?.slice(0, HEAD_LENGTH)),
    leaseUntil: claim.leaseUntil,
    ...given('runStartedAt', started),
  };
}

function outcomeOf(marker: ParsedMarker): string | undefined {
  if (marker.kind === 'trace') return marker.outcome;
  return marker.kind === 'released' ? marker.reason : undefined;
}

function liveClaim(entry: MarkedComment | undefined, now: number): ClaimMarker | undefined {
  const marker = entry?.marker;
  return marker?.kind === 'claim' && timeOf(marker.leaseUntil) > now ? marker : undefined;
}

export function markerRow(
  base: SlotBase,
  markers: readonly MarkedComment[],
  ctx: SlotContext,
): SlotRow {
  const newest = newestFirst(markers, commentOf).at(0);
  if (newest === undefined) return { ...base, status: 'IDLE', note: NO_RUN };
  if (newest.marker.kind === 'claim') {
    const works = liveClaim(newest, ctx.now) !== undefined;
    return claimRow(base, newest, newest.marker, ctx, { status: works ? 'WORKS' : 'EXPIRED' });
  }
  const traces = markers.filter((entry) => entry.marker.kind === 'trace');
  const item = newestFirst(traces, commentOf).at(0) ?? newest;
  return {
    ...base,
    status: 'IDLE',
    ...itemOf(item, ctx.issues),
    ...given('outcome', outcomeOf(item.marker)),
  };
}

function stoppedRow(base: SlotBase, markers: readonly MarkedComment[], ctx: SlotContext): SlotRow {
  const newest = newestFirst(markers, commentOf).at(0);
  const claim = liveClaim(newest, ctx.now);
  if (newest === undefined || claim === undefined) return { ...base, status: 'STOPPED' };
  return claimRow(base, newest, claim, ctx, { status: 'EXPIRED', note: LEFT_AT_STOP });
}

function jobRow(base: SlotBase, ctx: SlotContext): SlotRow {
  const held = newestFirst(
    ctx.live.filter((entry) => entry.lease.holder === base.agentID),
    (entry) => entry.comment,
  ).at(0);
  if (held === undefined) return { ...base, status: 'JOB', note: 'no live job' };
  const run = held.lease.run;
  return {
    ...base,
    status: 'JOB',
    note: held.lease.job,
    leaseUntil: held.lease.leaseUntil,
    ...given('runStartedAt', run === undefined ? undefined : startedAtOf(run)),
    markerURL: held.comment.url,
  };
}

export function startSlotRow(
  base: SlotBase,
  suffix: string,
  markers: readonly MarkedComment[],
  stopped: boolean,
  ctx: SlotContext,
): SlotRow {
  if (suffix === 'not-started') return { ...base, status: 'NOT STARTED' };
  if (suffix === 'job') return jobRow(base, ctx);
  return stopped ? stoppedRow(base, markers, ctx) : markerRow(base, markers, ctx);
}

function modelOf(entry: MarkedComment): string | undefined {
  return entry.marker.kind === 'released' ? undefined : entry.marker.model;
}

function workerRows(own: readonly MarkedComment[], ctx: SlotContext): readonly SlotRow[] {
  return [...groupOf(own, (entry) => entry.marker.worker)]
    .toSorted(([a], [b]) => textOrder(a, b))
    .map(([worker, markers]) => {
      const model = newestFirst(markers, commentOf)
        .map(modelOf)
        .find((name) => name !== undefined);
      return markerRow(
        { slot: worker, agentID: worker, harness: 'unknown', model: model ?? 'unknown' },
        markers,
        ctx,
      );
    });
}

export function oldCards(
  marked: readonly MarkedComment[],
  ctx: SlotContext,
): readonly RunnerCard[] {
  const recent = marked.filter(
    (entry) =>
      !entry.marker.worker.includes('/') && timeOf(entry.comment.updatedAt) >= ctx.now - DAY_MS,
  );
  return [...groupOf(recent, (entry) => entry.comment.author)].map(([login, own]) => ({
    login,
    machine: undefined,
    status: 'NO START LINE',
    rows: workerRows(own, ctx),
  }));
}
