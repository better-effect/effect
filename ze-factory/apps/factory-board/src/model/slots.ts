import { startedAtOf } from '@better-effect/zf-model';
import type { ClaimMarker, ParsedMarker } from '@better-effect/zf-process-rules';
import { DAY_MS, HEAD_LENGTH } from '../config.ts';
import type { LeaseEntry } from './jobs.ts';
import { given, groupOf, newestFirst, slotOrder, timeOf } from './order.ts';
import type { IssueFacts, MarkedComment, RunnerCard, SlotRow } from './types.ts';

export interface SlotContext {
  readonly issues: readonly IssueFacts[];
  readonly live: readonly LeaseEntry[];
  readonly now: number;
}

export type SlotBase = Pick<SlotRow, 'slot' | 'agentID' | 'harness' | 'model'>;

const NO_RUN = 'no run yet';
export const LEFT_AT_STOP = 'claim left at stop';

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
  const trace = newestFirst(
    markers.filter((entry) => entry.marker.kind === 'trace'),
    commentOf,
  ).at(0);
  const sameRun = trace?.marker.kind === 'trace' && trace.marker.run === newest.marker.run;
  const item = trace !== undefined && (newest.marker.kind === 'trace' || sameRun) ? trace : newest;
  return {
    ...base,
    status: 'IDLE',
    ...itemOf(item, ctx.issues),
    ...given('outcome', outcomeOf(item.marker)),
    lastAt: item.comment.createdAt,
  };
}

function stoppedRow(base: SlotBase, markers: readonly MarkedComment[], ctx: SlotContext): SlotRow {
  const newest = newestFirst(markers, commentOf).at(0);
  const marker = newest?.marker;
  if (newest === undefined || marker?.kind !== 'claim') return { ...base, status: 'STOPPED' };
  return claimRow(base, newest, marker, ctx, { status: 'EXPIRED', note: LEFT_AT_STOP });
}

function leftRows(card: RunnerCard): readonly (readonly [string, number])[] {
  const stopped = card.stop === undefined ? undefined : timeOf(card.stop.at);
  if (stopped === undefined) return [];
  return card.rows.flatMap((row) =>
    row.note === LEFT_AT_STOP && row.markerURL !== undefined
      ? [[row.markerURL, stopped] as const]
      : [],
  );
}

export function leftAtStop(runners: readonly RunnerCard[]): ReadonlyMap<string, number> {
  return new Map(runners.flatMap(leftRows));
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

export function modelOf(entry: MarkedComment): string | undefined {
  return entry.marker.kind === 'released' ? undefined : entry.marker.model;
}

export function ownerOf(markers: readonly MarkedComment[]): string | undefined {
  const own = markers.filter(
    ({ marker }) => marker.kind !== 'released' || marker.reason !== 'lease-expired',
  );
  return newestFirst(own, commentOf).at(0)?.comment.author;
}

function workerRow(worker: string, markers: readonly MarkedComment[], ctx: SlotContext): SlotRow {
  const model = newestFirst(markers, commentOf)
    .map(modelOf)
    .find((name) => name !== undefined);
  const base = { slot: worker, agentID: worker, harness: 'unknown', model: model ?? 'unknown' };
  return markerRow(base, markers, ctx);
}

export function oldCards(
  marked: readonly MarkedComment[],
  ctx: SlotContext,
): readonly RunnerCard[] {
  const recent = marked.filter(
    (entry) =>
      !entry.marker.worker.includes('/') && timeOf(entry.comment.updatedAt) >= ctx.now - DAY_MS,
  );
  const workers = [...groupOf(recent, (entry) => entry.marker.worker)].flatMap(
    ([worker, markers]) => {
      const login = ownerOf(markers);
      return login === undefined ? [] : [{ login, row: workerRow(worker, markers, ctx) }];
    },
  );
  return [...groupOf(workers, (item) => item.login)].map(([login, items]) => ({
    login,
    machine: undefined,
    status: 'NO START LINE',
    rows: items.map((item) => item.row).toSorted((a, b) => slotOrder(a.slot, b.slot)),
  }));
}
