import { LEASE_MS, SWEEP_LOG_WINDOW_MS, agentIDOf } from '@better-effect/zf-model';
import { parseEndLine, parseStartLine } from '@better-effect/zf-process-rules';
import { BEAT_FRESH_MS, DAY_MS } from '../config.ts';
import { jobLeases, liveLeases } from './jobs.ts';
import { firstDiff, groupOf, textOrder, timeOf } from './order.ts';
import { oldCards, startSlotRow } from './slots.ts';
import type { SlotContext } from './slots.ts';
import type { BoardComment, IssueFacts, MarkedComment, RunnerCard, SlotRow } from './types.ts';

type StartLine = NonNullable<ReturnType<typeof parseStartLine>>;
type EndLine = NonNullable<ReturnType<typeof parseEndLine>>;

function startGroups(
  sweepComments: readonly BoardComment[],
  now: number,
): readonly (readonly StartLine[])[] {
  const starts = sweepComments
    .filter((comment) => timeOf(comment.updatedAt) >= now - SWEEP_LOG_WINDOW_MS)
    .flatMap((comment) => parseStartLine(comment.body) ?? []);
  return [...groupOf(starts, (start) => `${start.login}/${start.machine}`).values()].map((group) =>
    group.toSorted((a, b) => timeOf(b.at) - timeOf(a.at)),
  );
}

function outcomesText(outcomes: ReadonlyMap<string, number>): string {
  const text = [...outcomes].map(([name, count]) => `${name}:${String(count)}`).join(',');
  return text === '' ? 'none' : text;
}

function lastSignOf(start: StartLine, markers: readonly MarkedComment[]): string {
  const signs = [start.at, ...(start.beat === undefined ? [] : [start.beat])];
  const all = [...signs, ...markers.map((entry) => entry.comment.updatedAt)];
  return all.toSorted((a, b) => timeOf(b) - timeOf(a)).at(0) ?? start.at;
}

function runsNow(start: StartLine, rows: readonly SlotRow[], ctx: SlotContext): boolean {
  if (start.beat !== undefined) return ctx.now - timeOf(start.beat) < BEAT_FRESH_MS;
  const prefix = `${start.login}/${start.machine}/`;
  return (
    rows.some((row) => row.status === 'WORKS') ||
    ctx.live.some((entry) => entry.lease.holder.startsWith(prefix)) ||
    ctx.now - timeOf(start.at) < LEASE_MS
  );
}

function cardOf(
  start: StartLine,
  end: EndLine | undefined,
  marked: readonly MarkedComment[],
  ctx: SlotContext,
): readonly RunnerCard[] {
  if (end !== undefined && timeOf(end.at) < ctx.now - DAY_MS) return [];
  const ids = start.slots.map((slot) => agentIDOf(start.login, start.machine, slot.slot));
  const markers = marked.filter(
    (entry) =>
      ids.includes(entry.marker.worker) && timeOf(entry.comment.updatedAt) >= timeOf(start.at),
  );
  const rows = start.slots.map((slot, index) =>
    startSlotRow(
      {
        slot: slot.slot,
        agentID: ids[index] ?? slot.slot,
        harness: slot.harness,
        model: slot.model,
      },
      slot.suffix,
      markers.filter((entry) => entry.marker.worker === ids[index]),
      end !== undefined,
      ctx,
    ),
  );
  const head = {
    login: start.login,
    machine: start.machine,
    startID: start.startId,
    prefix: start.prefix,
    startedAt: start.at,
  };
  if (end !== undefined) {
    const stop = {
      reason: end.reason,
      ...(end.cap ? { cap: end.cap } : {}),
      at: end.at,
      runs: end.runs,
      outcomes: outcomesText(end.outcomes),
    };
    return [{ ...head, status: 'STOPPED', stop, rows }];
  }
  if (runsNow(start, rows, ctx)) return [{ ...head, status: 'RUNS', rows }];
  return [{ ...head, status: 'NO STOP LINE', lastSign: lastSignOf(start, markers), rows }];
}

function rankOf(card: RunnerCard): number {
  if (card.status === 'RUNS') return 0;
  return card.status === 'NO START LINE' ? 2 : 1;
}

function cardOrder(a: RunnerCard, b: RunnerCard): number {
  const started = (card: RunnerCard): number =>
    card.startedAt === undefined ? 0 : timeOf(card.startedAt);
  return firstDiff(rankOf(a) - rankOf(b), started(b) - started(a), textOrder(a.login, b.login));
}

export function runnerCards(
  marked: readonly MarkedComment[],
  sweepComments: readonly BoardComment[],
  issues: readonly IssueFacts[],
  now: number,
): readonly RunnerCard[] {
  const ctx: SlotContext = { issues, live: liveLeases(jobLeases(sweepComments), now), now };
  const ends = new Map<string, EndLine>(
    sweepComments.flatMap((comment) => {
      const end = parseEndLine(comment.body);
      return end === undefined ? [] : [[end.startId, end] as const];
    }),
  );
  const cards = startGroups(sweepComments, now).flatMap((group) =>
    group.flatMap((start) => cardOf(start, ends.get(start.startId), marked, ctx)).slice(0, 1),
  );
  return [...cards, ...oldCards(marked, ctx)].toSorted(cardOrder);
}
